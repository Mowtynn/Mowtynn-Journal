import type { Trade } from '../../types';
import { weekClose } from './history';
import { levelName, type Candle } from './levels';
import { NEAR_R, playOut, STOPPED_R, type Ending, type Later } from './model';
import { M5, unpackCandles } from './series';
import { barsOf, marketRecord, stopSource, tookOf, type StoredMarket } from './stored';

/**
 * İşlemin hedefleri ve masada kalan R'nin hesabı. Üç ayrı hedef vardır ve karıştırılmaz: eski kayıttaki Target etiketi (fiyatı yazmaz,
 * hesapta kullanılmaz), platformda yazan TP (emirdeki ilk hali, okunmadıysa kapanıştaki) ve fiyattan bulunan referans hedef (model · goalOf).
 * TP'ye varmadan elle kapatılan işlem TP'siyle, ötekiler referansla kıyaslanır; hangisi olduğu yazar. Kıyasın iki yanı da fiyattandır: aynı
 * giriş, aynı stop, aynı R. Stop platformda yazmıyorsa tahmindir (`est`): işlem penceresinde öyle yazar, toplamlara girmez. Saf fonksiyonlar.
 */
export interface Aim { source: 'tp' | 'ref'; price: number; /** Girişe uzaklığı, kayıttaki stopa göre */ r: number; name: string }

const farOf = (m: StoredMarket, price: number): number | null => (m.stop === null || m.stop === m.entry ? null : (price - m.entry) / (m.entry - m.stop));
const aim = (source: Aim['source'], price: number | undefined, name: string, m: StoredMarket): Aim | null => {
  const r = price ? farOf(m, price) : null;
  return r !== null && r > 0 ? { source, price: price!, r, name } : null;
};
/** Platformda yazan TP: emirdeki ilk hali, okunmadıysa kapanıştaki. Kapanıştaki, işlem sürerken yaklaştırılmış olabilir */
export const brokerAim = (t: Pick<Trade, 'fill'>, m: StoredMarket): Aim | null => aim('tp', t.fill?.first?.target ?? t.fill?.target, 'TP', m);
/** Planlanan hedefin R'si, fiyat kaydına bakmadan: TP ile stopun girişe uzaklığı. `first`: ikisi de emirle verilen ilk halleri. Biri yazmıyorsa ya da girişin yanlış yanındaysa null */
export function plannedAim({ fill, type }: Pick<Trade, 'fill' | 'type'>): { r: number; first: boolean } | null {
  const [stop, target] = [fill?.first?.stop ?? fill?.stop, fill?.first?.target ?? fill?.target];
  if (!fill || !stop || !target) return null;
  const sign = type === 'LONG' ? 1 : -1;
  const [risk, reward] = [(fill.entry - stop) * sign, (target - fill.entry) * sign];
  return risk > 0 && reward > 0 ? { r: reward / risk, first: !!fill.first?.stop && !!fill.first.target } : null;
}
/** Fiyattan bulunan hedef: planlanan değil, stratejiye göre beklenen */
export const referenceAim = (m: StoredMarket): Aim | null => aim('ref', m.plan?.goal?.price, m.plan?.goal ? levelName(m.plan.goal) : '', m);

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
/** İşlemin masada kalan R'si; hedefi ya da fiyatları bilinmeyen işlemde null. Stop olan işlemde ne `kept` ne `later` vardır */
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
  const ref = referenceAim(m);
  const base = { took, aim: ref, kept: null, later: null, wait: false, est: stopSource(t) !== 'platform' };
  if (took <= STOPPED_R) return base;
  const out = m.out;

  const tp = brokerAim(t, m);
  if (tp && tp.r - took > NEAR_R) {
    const bars = barsOf(m);
    const closed = bars.findIndex((b) => b.t <= out && out < b.t + M5);
    const played = closed < 0 ? null : playOut(bars, closed + 1, m.entry, m.stop, tp.price, short, weekClose(out));
    if (played) return { ...base, aim: tp, kept: played.by === 'stop' && together(bars, played.at, tp.price, short) ? { r: null, by: 'both', at: played.at } : played };
    // Saklanan mumlar TP'nin sonuna yetmiyorsa referansla kıyaslanır
  }
  const { exit, later, wait } = m.left;
  if (wait) return { ...base, wait: true };
  if (!exit) return { ...base, later: later ?? null };
  const at = exit.at ?? null;
  if (exit.by === 'stop' && at !== null && ref && together(unpackCandles(m.bars), at, ref.price, short)) return { ...base, kept: { r: null, by: 'both', at } };
  // Saklanan fark iki ondalıktır; hedef ve stop fiyatının R'si doğrudan bulunur
  return { ...base, kept: { r: exit.by === 'stop' ? -1 : exit.by === 'target' && ref ? ref.r : took + exit.r, by: exit.by, at } };
}
