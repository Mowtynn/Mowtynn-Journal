import type { Trade } from '../../types';
import { formatR, rnum } from '../format';
import { nyDateKey } from '../tradingTime';
import { brokerAim, leftOf, referenceAim, type LeftView } from './left';
import { levelName, nyClock } from './levels';
import { farEnough, type Later } from './model';
import { dueMarket, marketRecord, stopSource, tookOf, trendOf, type StoredMarket } from './stored';

/**
 * Fiyat kaydının işlem penceresinde, haftalıkta ve çıktılarda yazan hali: modelin iki adımı (Kural Kontrolü) ve masada kalan R. Saf
 * fonksiyonlar; kayıt yoksa null döner. Bölgeye, biasa, 5M onayına ve stopun yerine bakılmaz: fiyat onları bilmez.
 */

/**
 * `ok`: ölçüldü, uyuyor (`true`) ya da fiyattan değerlendirilemedi (`null`). Fiyat "uymadı" diyemez: önceden belirlenmiş bölgede süpürme
 * şart değildir, karşı uç 2R vermeyince sonraki likidite hedeflenebilir, TP işlem sürerken yaklaştırılmış olabilir. "Uymadı" yalnızca elle
 */
export interface Step { key: 'sweep' | 'goal'; label: string; ok: true | null; value: string; /** Değerlendirilemediyse neden */ miss: string; /** Verisi hiç yok */ blind?: true }

const unknown = (key: Step['key'], label: string, seen: string, miss: string): Step => ({ key, label, ok: null, value: `Değerlendirilemedi (${seen})`, miss });
const passed = (key: Step['key'], label: string, value: string): Step => ({ key, label, ok: true, value, miss: '' });

/**
 * En az 2R'lik hedef: platformdaki TP, o yoksa referans hedef, o da yakınsa 2R'nin ötesinde kapanmış olması. Stop platformda yazmıyorsa
 * uzaklıklar tahmindir, o zaman yalnızca yazdığın sonuç ölçüdür
 */
function goalStep(t: Trade, m: StoredMarket): Step {
  const [tp, ref, took] = [brokerAim(t, m), referenceAim(m), tookOf(m)];
  const yes = (value: string) => passed('goal', 'Hedef', value);
  if (m.stop !== null && stopSource(t) !== 'platform') return farEnough(t.rr) ? yes(`Kayıtlı Sonuç ${rnum(t.rr, 1)}R`) : unknown('goal', 'Hedef', 'Stop Tahmini', 'Stop Platformda Yok');
  if (tp && farEnough(tp.r)) return yes(`TP ${rnum(tp.r, 1)}R`);
  if (!tp && ref && farEnough(ref.r)) return yes(`Referans ${ref.name}, ${rnum(ref.r, 1)}R`);
  if (took !== null && farEnough(took)) return yes(`Çıkış ${rnum(took, 1)}R`);
  const no = (seen: string, miss: string) => unknown('goal', 'Hedef', seen, miss);
  if (tp) return no(`TP ${rnum(tp.r, 1)}R`, 'TP 2R Altında');
  if (ref) return no(`Referans ${rnum(ref.r, 1)}R`, 'Referans Hedef 2R Altında');
  return { ...(m.stop === null ? no('Stop Yok', 'Stop Bilinmiyor') : no('Hedef Yok', 'Hedef Bilinmiyor')), blind: true };
}

/** Modelin adımları, giriş anındaki haliyle. Continuation işleminde ve tipi bilinmeyende süpürme aranmaz, varsa yazılır */
export function stepsOf(t: Trade): Step[] | null {
  const m = marketRecord(t);
  if (!m?.plan) return null;
  const { swept, goal } = m.plan;
  const type = trendOf(t);
  // Eski kayıtta referans yalnızca karşı uçtan seçilirdi: hedef varsa karşı uç duruyordu
  const sweep = swept && (swept.open ?? !!goal) ? passed('sweep', 'Sweep', `${levelName(swept)} ${nyClock(swept.at)}`)
    : !type || /^cont/i.test(type) ? null
    : swept ? unknown('sweep', 'Sweep', `${levelName(swept)}, Karşı Uç Alınmış`, 'Karşı Uç Alınmış') : unknown('sweep', 'Sweep', 'Yok', 'Sweep Yok');
  return [...(sweep ? [sweep] : []), goalStep(t, m)];
}

/** Adımlar bu günden beri geçerli: daha eski işlemde görünür, plana uygunluğu kendiliğinden işaretlemez */
const RULES_SINCE = '2026-12-24';
const underRules = (t: Trade): boolean => nyDateKey(t.createdAt) >= RULES_SINCE;

/** Plana uygun muydu: elle işaretlendiyse o, yoksa adımların hepsi ölçülüp uyduysa evet. Eksik bilgiden cevap üretilmez: undefined */
export function planOf(t: Trade): boolean | undefined {
  if (t.onPlan !== undefined || !underRules(t)) return t.onPlan;
  const steps = stepsOf(t);
  return steps?.length && steps.every((s) => s.ok) ? true : undefined;
}

/** Haftalıkta sorulacak işlem: işaretlenmemiş, fiyatından da hiçbir şey okunamayan. Fiyatı birazdan gelecek olan ve değerlendirilemeyen sorulmaz */
export const asksPlan = (t: Trade, now: number): boolean => t.onPlan === undefined && !(underRules(t) && (!!dueMarket(t, now) || !!stepsOf(t)?.some((s) => !s.blind)));
/** Ana Panel yalnızca kuralların geçerli olduğu günlerin işlemini sorar; öncekiler Haftalık'tan işaretlenebilir */
export const asksOnPanel = (t: Trade, now: number): boolean => underRules(t) && asksPlan(t, now);

/** Değerlendirilemeyen adımlar: "Sweep Yok", "Referans Hedef 2R Altında". Elle işaretlenmiş ve kurallardan eski işlemde boş */
export const openSteps = (t: Trade): string[] => (t.onPlan === undefined && underRules(t) ? (stepsOf(t) ?? []).filter((s) => !s.ok && !s.blind).map((s) => s.miss) : []);

const HOUR = 3_600_000;
const lasted = (ms: number): string => (ms < 90 * 60_000 ? `${Math.max(1, Math.round(ms / 60_000))} dakika` : ms <= 36 * HOUR ? `${Math.round(ms / HOUR)} saat` : `${Math.round(ms / (24 * HOUR))} gün`);

/** Masada kalan R'nin satırı: erken kapandıysa hedefe kadar tutulsaydı, hedefte kapandıysa sonrası */
export interface LeftRow { key: 'exit' | 'later'; label: string; /** Gerçek çıkıştan farkı: artıysa masada kaldı, eksiyse korudu. Sonrasında ve belirsizde null */ r: number | null; amount: string; text: string }

/** Bundan küçük fark yazıya dökülmez (R) */
const EVEN = 0.05;
/** En uzak yer çıkıştan bu kadar ileride değilse fiyat daha ileri gitmemiştir (R) */
const FURTHER = 0.3;

const exitRow = ({ took, aim, kept }: LeftView, out: number): LeftRow => {
  const row = { key: 'exit' as const, label: aim?.source === 'tp' ? "TP'ye Göre" : 'Referans Hedefe Göre' };
  if (kept!.r === null) return { ...row, r: null, amount: 'Belirsiz', text: 'Hedef ve stop aynı mumda görüldü, hangisinin önce geldiği bilinmiyor.' };
  const { r, by, at } = kept!;
  const diff = r - took;
  const after = at ? `Kapattıktan ${lasted(at - out)} sonra` : 'Kapattıktan sonra';
  const what = by === 'target' ? `${after} hedefe gitti` : by === 'stop' ? `${after} stopa döndü` : `${after} hafta kapanana kadar ne hedefe ne stopa gitti`;
  return {
    ...row,
    r: diff,
    amount: Math.abs(diff) < EVEN ? 'Fark Yok' : `${rnum(Math.abs(diff), 1)}R ${diff > 0 ? 'Masada' : 'Korudun'}`,
    text: `${what}. Fiyattan ${formatR(took, 1)} yerine ${formatR(r, 1)} olurdu.`,
  };
};

/** Yalnızca en uzak yer yazılsa her işlemde masada para kalmış görünürdü: sonu da yazar */
const laterRow = (x: Later, took: number, out: number): LeftRow => {
  const further = x.best - took >= FURTHER;
  const end = x.open ? 'haftası henüz kapanmadı' : x.end === null ? `${further ? 'sonra ' : ''}stopa döndü` : `haftayı ${rnum(x.end, 1)}R'de bitirdi`;
  return {
    key: 'later',
    label: 'Sonrası',
    r: null,
    amount: further ? `En Çok ${rnum(x.best, 1)}R` : 'İleri Gitmedi',
    text: further ? `Kapattıktan ${lasted(x.at - out)} sonra ${rnum(x.best, 1)}R'ye kadar gitti, ${end}.` : `Kapattıktan sonra daha ileri gitmedi, ${end}.`,
  };
};

/** Masada kalan R, fiyattan çıkan gerçek sonuca göre. Stop olan işlemde ve sonu yaşanmamışta boş liste; ölçülemeyende null */
export function leftRows(t: Trade): LeftRow[] | null {
  const v = leftOf(t);
  const out = marketRecord(t)?.out;
  return !v || !out ? null : v.kept ? [exitRow(v, out)] : v.later ? [laterRow(v.later, v.took, out)] : [];
}

/** Miktarın rengi: masada kaldıysa sarı, koruduysa yeşil */
export const leftTone = (x: Pick<LeftRow, 'r'>): string => (x.r === null ? 'text-zinc-100' : Math.abs(x.r) < EVEN ? 'text-zinc-400' : x.r > 0 ? 'text-amber-300' : 'text-emerald-300');
