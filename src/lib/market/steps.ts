import type { Trade } from '../../types';
import { formatR, rnum } from '../format';
import { nyDateKey } from '../tradingTime';
import { foundAim, leftOf, plannedAim, type LeftView } from './left';
import { levelName, nyClock } from './levels';
import { farEnough, isStandard, type Later } from './model';
import { dueMarket, marketRecord, stopSource, trendOf, type StoredMarket } from './stored';

/**
 * Fiyat kaydının işlem penceresinde, haftalıkta ve çıktılarda yazan hali: modelin iki adımı (Kural Kontrolü) ve masada kalan R. Saf
 * fonksiyonlar. Bölgeye, biasa, 5M onayına ve stopun yerine bakılmaz: fiyat onları bilmez. Hüküm yalnızca girişte bilinenlerden çıkar;
 * çıkış fiyatı, sonuç ve kayıtlı R hiçbir hükmü değiştirmez.
 */

/**
 * `ok` ve `bad`: kural uygulanıyor ve ölçüldü. `open`: veri yetmiyor (önceden belirlenmiş bölgede süpürme şart değildir, referans hedef oraya
 * emir konduğunu göstermez). `none`: kural bu işlemde aranmaz. Oranlara yalnızca ilk ikisi girer
 */
export type Verdict = 'ok' | 'bad' | 'open' | 'none';
export const VERDICT_TEXT: Record<Verdict, string> = { ok: 'Uydu', bad: 'Uymadı', open: 'Belirsiz', none: 'Gerekli Değil' };
export interface Step { key: 'sweep' | 'goal'; label: string; verdict: Verdict; value: string; /** Uymadıysa ya da belirsizse neden */ why: string; /** Verisi hiç yok */ blind?: true }

const step = (key: Step['key'], verdict: Verdict, value: string, why = ''): Step => ({ key, label: key === 'sweep' ? 'Sweep' : 'Hedef', verdict, value, why });
const unclear = (key: Step['key'], why: string): Step => step(key, 'open', `Belirsiz (${why})`, why);

/** 1.97R yuvarlanınca 2.0R görünür, kuralı tutmuş sanılırdı */
const far = (r: number): string => (r < 2 && r >= 1.95 ? `${rnum(Math.floor(r * 100 + 1e-6) / 100, 2)}R` : `${rnum(r, 1)}R`);

/**
 * Bir ucu alınan aralığın karşı ucu girişte duruyor mu. Alınanların hepsi yazılır, hangisinin işlemin sebebi olduğu seçilmez. Önceki günün,
 * haftanın ya da ayın alınması SMT kanıtı değildir, yalnızca o seviyenin hareketidir
 */
function sweepStep(t: Trade, m: StoredMarket | null): Step {
  if (/^cont/i.test(trendOf(t) ?? '')) return step('sweep', 'none', VERDICT_TEXT.none);
  if (!m?.plan) return { ...unclear('sweep', 'Fiyatı Yok'), blind: true };
  const { swept } = m.plan;
  const sure = swept.filter((s) => s.open && !s.doubt);
  if (sure.length) return step('sweep', 'ok', sure.slice(0, 2).map((s) => `${levelName(s)} ${nyClock(s.at)}`).join(', '));
  const [vague] = swept.filter((s) => s.open);
  if (vague) return unclear('sweep', `${levelName(vague)} ${vague.doubt === 'edge' ? 'Sınırda' : 'Giriş Mumunda'}`);
  return unclear('sweep', swept.length ? 'Karşı Uç Alınmış' : 'Sweep Yok');
}

/**
 * Planlanan hedef en az 2R mı: yalnızca girişte emirle verilen ilk TP ve ilk stoptan. Kapanışta yazan TP yolda taşınmış olabilir, ilk emir
 * yerine geçmez: uzaklığı yazar, hüküm verilmez. TP hiç yazmıyorsa fiyattan bulunan referans ya da aday yazılır, o da plan sayılmaz
 */
function goalStep(t: Trade, m: StoredMarket | null): Step {
  const plan = plannedAim(t);
  if (plan) {
    const { stop, target } = plan.first;
    if (stop && target) return farEnough(plan.r) ? step('goal', 'ok', `İlk TP ${far(plan.r)}`) : step('goal', 'bad', `İlk TP ${far(plan.r)}`, 'İlk TP 2R Altında');
    const why = target ? 'İlk Stop Yazmıyor' : 'İlk TP Yazmıyor';
    return step('goal', 'open', `${why}, ${target ? 'İlk TP' : 'Kapanışta'} ${far(plan.r)}`, why);
  }
  const goal = m?.plan?.goal;
  if (!m || !goal) return { ...unclear('goal', 'Hedef Bilinmiyor'), blind: true };
  // Stop tahminse uzaklık da tahmindir: seviyenin adı yazar, 2R şartı sınanmaz
  const found = stopSource(t) === 'platform' ? foundAim(m) : null;
  return step('goal', 'open', `Referans${(found ? found.lack : !isStandard(goal)) ? ' Adayı' : ''} ${levelName(goal)}${found ? `, ${far(found.r)}` : ''}`, 'TP Yazmıyor');
}

/** Modelin iki adımı, giriş anındaki haliyle; ne fiyatı ne planı bilinen işlemde null */
export function stepsOf(t: Trade): Step[] | null {
  const m = marketRecord(t);
  const steps = [sweepStep(t, m), goalStep(t, m)];
  return steps.every((s) => s.blind || s.verdict === 'none') ? null : steps;
}

/** "1 Uyumlu · 1 Belirsiz": ölçülemeyen adım uymuş gibi sayılmaz, aranmayan adım hiç sayılmaz */
export function stepsSummary(steps: readonly Step[]): string {
  const count = (v: Verdict) => steps.filter((s) => s.verdict === v).length;
  return ([['ok', 'Uyumlu'], ['bad', 'İhlal'], ['open', 'Belirsiz']] as const).flatMap(([v, name]) => (count(v) ? [`${count(v)} ${name}`] : [])).join(' · ');
}

/** Adımlar bu günden beri geçerli: daha eski işlemde görünür, plana uygunluğu kendiliğinden işaretlemez */
const RULES_SINCE = '2026-12-24';
const underRules = (t: Trade): boolean => nyDateKey(t.createdAt) >= RULES_SINCE;

/** Plana uygun muydu: elle işaretlendiyse o. Yoksa bir adım uymadıysa hayır, aranan adımların hepsi uyduysa evet. Eksik bilgiden cevap üretilmez: undefined */
export function planOf(t: Trade): boolean | undefined {
  if (t.onPlan !== undefined || !underRules(t)) return t.onPlan;
  const verdicts = (stepsOf(t) ?? []).map((s) => s.verdict);
  return verdicts.includes('bad') ? false : verdicts.includes('ok') && !verdicts.includes('open') ? true : undefined;
}

/** Haftalıkta sorulacak işlem: işaretlenmemiş, fiyatından da hiçbir şey okunamayan. Fiyatı birazdan gelecek olan ve belirsiz kalan sorulmaz */
export const asksPlan = (t: Trade, now: number): boolean => t.onPlan === undefined && !(underRules(t) && (!!dueMarket(t, now) || !!stepsOf(t)?.some((s) => !s.blind)));
/** Ana Panel yalnızca kuralların geçerli olduğu günlerin işlemini sorar; öncekiler Haftalık'tan işaretlenebilir */
export const asksOnPanel = (t: Trade, now: number): boolean => underRules(t) && asksPlan(t, now);

/** Belirsiz kalan adımların nedeni: "Sweep Yok", "TP Yazmıyor". Elle işaretlenmiş, uymamış ve kurallardan eski işlemde boş */
export const openSteps = (t: Trade): string[] => (planOf(t) === undefined && underRules(t) ? (stepsOf(t) ?? []).filter((s) => s.verdict === 'open' && !s.blind).map((s) => s.why) : []);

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
