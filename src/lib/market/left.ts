import type { Trade } from '../../types';
import { weekClose } from './history';
import { levelName, type Candle } from './levels';
import { isReference, isStandard, NEAR_R, playOut, STOPPED_R, type Ending, type Later } from './model';
import { M5, unpackCandles } from './series';
import { barsOf, marketRecord, stopSource, tookOf, type StoredMarket } from './stored';

/**
 * İşlemin hedefleri ve masada kalan R'nin hesabı. Dört ayrı şey vardır ve karıştırılmaz: eski kayıttaki Target etiketi (fiyatı yazmaz,
 * hesapta kullanılmaz), platformda yazan TP (emirdeki ilk hali, okunmadıysa kapanıştaki), fiyattan bulunan 3M referansı ve yalnızca aday olan
 * seviye (model · isReference). İşlem penceresi, Masada Kalan R, Çıkış Testi, Stop Sonrası Hedef, listeler ve dışa aktarım bu kararı buradan
 * alır: aday hiçbir hesaba referans diye girmez. TP'ye varmadan elle kapatılan işlem TP'siyle, ötekiler referansla kıyaslanır; hangisi olduğu
 * yazar. Kıyasın iki yanı da fiyattandır: aynı giriş, aynı stop, aynı R. Stop platformda yazmıyorsa tahmindir (`est`): işlem penceresinde
 * öyle yazar, toplamlara girmez. Saf fonksiyonlar.
 */
export interface Aim { source: 'tp' | 'ref'; price: number; /** Girişe uzaklığı, kayıttaki stopa göre */ r: number; name: string }

const farOf = (m: StoredMarket, price: number): number | null => (m.stop === null || m.stop === m.entry ? null : (price - m.entry) / (m.entry - m.stop));
const aim = (source: Aim['source'], price: number | undefined, name: string, m: StoredMarket): Aim | null => {
  const r = price ? farOf(m, price) : null;
  return r !== null && r > 0 ? { source, price: price!, r, name } : null;
};
/** Platformda yazan TP: emirdeki ilk hali, okunmadıysa kapanıştaki. Kapanıştaki, işlem sürerken taşınmış olabilir. Grafik de bunu çizer */
export const tpOf = (t: Pick<Trade, 'fill'>): number | undefined => t.fill?.first?.target ?? t.fill?.target;
export const brokerAim = (t: Pick<Trade, 'fill'>, m: StoredMarket): Aim | null => aim('tp', tpOf(t), 'TP', m);
/**
 * TP'nin R'si, fiyat kaydına bakmadan: TP ile stopun girişe uzaklığı. `first`: hangileri emirle verilen ilk halleri; planı yalnızca ikisi birden
 * doğrular. Biri yazmıyorsa ya da girişin yanlış yanındaysa null
 */
export function plannedAim({ fill, type }: Pick<Trade, 'fill' | 'type'>): { r: number; first: { stop: boolean; target: boolean } } | null {
  const [stop, target] = [fill?.first?.stop ?? fill?.stop, tpOf({ fill })];
  if (!fill || !stop || !target) return null;
  const sign = type === 'LONG' ? 1 : -1;
  const [risk, reward] = [(fill.entry - stop) * sign, (target - fill.entry) * sign];
  return risk > 0 && reward > 0 ? { r: reward / risk, first: { stop: !!fill.first?.stop, target: !!fill.first?.target } } : null;
}

/** Fiyattan bulunan seviye. `lack` boşsa 3M referansıdır; `far` uzatma (önceki gün, hafta, ay), `near` 2R'den yakın karşı uç: ikisi de yalnızca adaydır */
export interface Found extends Aim { lack: 'far' | 'near' | null }
export function foundAim(m: StoredMarket): Found | null {
  const goal = m.plan?.goal;
  const a = goal ? aim('ref', goal.price, levelName(goal), m) : null;
  return a && goal ? { ...a, lack: isReference(goal, a.r) ? null : isStandard(goal) ? 'near' : 'far' } : null;
}
/** Hesaplara giren referans hedef: planlanan değil, stratejiye göre beklenen. Yalnızca adayı olan işlemde null */
export const referenceAim = (m: StoredMarket): Aim | null => { const f = foundAim(m); return f && !f.lack ? f : null; };

/** Referansı olmayan işlemler ve nedenleri; `none` hiç seviye bulunamadı */
export type Lacks = Record<'far' | 'near' | 'none', number>;
export const NO_LACK: Lacks = { far: 0, near: 0, none: 0 };
export const lackOf = (m: StoredMarket): keyof Lacks => foundAim(m)?.lack ?? 'none';
/** Kapsam satırındaki yazısı: "3 işlemin yalnızca aday hedefi var (…)" */
export const lackText = ({ far, near, none }: Lacks, whose = 'işlemin'): string[] => [
  far && `${far} ${whose} yalnızca aday hedefi var (uzun vadeli yön girişte doğrulanamıyor)`, near && `${near} ${whose} karşı ucu 2R'den yakın`, none && `${none} ${whose} hedefi bilinmiyor`,
].filter((x): x is string => !!x);

export interface LeftView {
  /** Gerçek çıkış, fiyattan */
  took: number;
  aim: Aim | null;
  /** Hedefe kadar tutulsaydı. `both`: hedef ve stop aynı mumda görüldü, hangisinin önce geldiği bilinmez, sonucu yoktur */
  kept: { r: number; by: Ending; at: number | null } | { r: null; by: 'both'; at: number } | null;
  /** Hedefte kapandıysa (ya da hedefi bilinmiyorsa) sonrası */
  later: Later | null;
  /** Sonu henüz yaşanmadı */
  wait: boolean;
  /** Stop platformda yazmıyor: R'lerin hepsi tahmin */
  est: boolean;
}

/** Stopun değdiği mum hedefi de içeriyor mu */
const together = (bars: readonly Candle[], at: number, goal: number, short: boolean): boolean => {
  const b = bars.find((x) => x.t === at);
  return !!b && (short ? b.l <= goal : b.h >= goal);
};

const views = new WeakMap<Trade, LeftView | null>();
/** İşlemin masada kalan R'si; fiyatları bilinmeyen işlemde null. Ne TP'si ne geçerli referansı olan işlemin `aim`'i yoktur, yalnızca sonrası yazılabilir. Stop olan işlemde ne `kept` ne `later` vardır */
export function leftOf(t: Trade): LeftView | null {
  let v = views.get(t);
  if (v === undefined) views.set(t, (v = viewOf(t)));
  return v;
}

function viewOf(t: Trade): LeftView | null {
  const m = marketRecord(t);
  const took = m && tookOf(m);
  if (!m?.left || took === null || m.stop === null || m.out === null) return null;
  const short = t.type === 'SHORT';
  const [tp, ref] = [brokerAim(t, m), referenceAim(m)];
  const base = { took, aim: ref ?? tp, kept: null, later: null, wait: false, est: stopSource(t) !== 'platform' };
  if (took <= STOPPED_R) return base;
  const out = m.out;

  const early = !!tp && tp.r - took > NEAR_R;
  if (early) {
    const bars = barsOf(m);
    const closed = bars.findIndex((b) => b.t <= out && out < b.t + M5);
    const played = closed < 0 ? null : playOut(bars, closed + 1, m.entry, m.stop, tp.price, short, weekClose(out));
    if (played) return { ...base, aim: tp, kept: played.by === 'stop' && together(bars, played.at, tp.price, short) ? { r: null, by: 'both', at: played.at } : played };
    // Saklanan mumlar TP'nin sonuna yetmiyorsa referansla kıyaslanır
  }
  const { exit, later, wait } = m.left;
  // Kayıttaki sonuç referansa göredir (onuncu sürüme kadar adaya göre de ölçülürdü): referans yoksa yalnızca TP'sinde kapanan ölçülür
  if (!ref) return { ...base, aim: early ? null : tp, later: later ?? null };
  if (wait) return { ...base, wait: true };
  if (!exit) return { ...base, later: later ?? null };
  const at = exit.at ?? null;
  if (exit.by === 'stop' && at !== null && together(unpackCandles(m.bars), at, ref.price, short)) return { ...base, kept: { r: null, by: 'both', at } };
  // Saklanan fark iki ondalıktır; hedef ve stop fiyatının R'si doğrudan bulunur
  return { ...base, kept: { r: exit.by === 'stop' ? -1 : exit.by === 'target' ? ref.r : took + exit.r, by: exit.by, at } };
}
