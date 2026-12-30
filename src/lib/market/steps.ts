import type { Trade } from '../../types';
import { rnum } from '../format';
import { nyDateKey } from '../tradingTime';
import { levelName, nyClock } from './levels';
import { MIN_GOAL_R, type Early, type Later } from './model';
import { dueMarket, marketRecord, trendOf, type StoredMarket } from './stored';

/**
 * Fiyat kaydının işlem penceresinde, haftalıkta ve çıktılarda yazan hali: modelin iki adımı (Kural Kontrolü) ve masada kalan R. Saf
 * fonksiyonlar; kayıt yoksa null döner. Bölgeye, 5M onayına ve stopun yerine bakılmaz: onları kullanıcı grafikte kendi okur.
 */

export interface Step { key: 'sweep' | 'goal'; label: string; ok: boolean; value: string; /** Uymadıysa neden (haftalıkta) */ miss: string }

/** Yazıda 2.0R görünen hedef 2R sayılır */
const ENOUGH = MIN_GOAL_R - 0.05;

/**
 * İşlemin hedefi, girişten uzaklığıyla (R): karşı uç. O 2R'den yakınsa platformda yazan TP ya da işlemin kapandığı yer daha uzaksa odur:
 * PDL gibi başka bir seviye hedeflenmiştir. TP işlem sürerken yaklaştırılmış olabilir, tek başına uymadı saydırmaz. Stop ya da hedef
 * bilinmiyorsa null
 */
function goalOfTrade(t: Trade, r: StoredMarket): { r: number; name: string } | null {
  if (r.stop === null || r.stop === r.entry) return null;
  const far = (p: number) => (p - r.entry) / (r.entry - r.stop!);
  const goal = r.plan?.goal;
  const seen = [t.fill?.target, tookOf(r) >= ENOUGH ? r.exit : null].filter((p): p is number => !!p).map(far);
  const own = seen.length ? { r: Math.max(...seen), name: '' } : null;
  const end = goal ? { r: far(goal.price), name: levelName(goal) } : null;
  if (!own || !end) return end ?? (own && own.r > 0 ? own : null);
  return end.r >= ENOUGH || end.r >= own.r ? end : own;
}

/**
 * Modelin adımları, giriş anındaki haliyle: süpürülen seviye (karşı ucu duruyor olmalı) ve en az 2R uzakta hedef. Continuation işleminde
 * ve tipi bilinmeyende süpürme aranmaz, varsa yazılır. Hedefi ölçülemeyen işlemde o satır yoktur.
 */
export function stepsOf(t: Trade): Step[] | null {
  const r = marketRecord(t);
  if (!r?.plan) return null;
  const { swept, goal } = r.plan;
  const sweep: Step = { key: 'sweep', label: 'Sweep', ok: !!swept && !!goal, value: !swept ? 'Yok' : goal ? `${levelName(swept)} ${nyClock(swept.at)}` : `${levelName(swept)}, Karşı Uç Alınmış`, miss: swept ? 'Karşı Uç Alınmış' : 'Sweep Yok' };
  const type = trendOf(t);
  const aim = goalOfTrade(t, r);
  return [
    ...(sweep.ok || (type && !/^cont/i.test(type)) ? [sweep] : []),
    ...(aim ? [{ key: 'goal' as const, label: 'Hedef', ok: aim.r >= ENOUGH, value: `${aim.name ? `${aim.name}, ` : ''}${rnum(aim.r, 1)}R`, miss: 'Hedef 2R Altında' }] : []),
  ];
}

/** Adımlar bu günden beri geçerli: daha eski işlemde görünür, plana uygunluğu kendiliğinden işaretlemez */
const RULES_SINCE = '2026-12-24';
const underRules = (t: Trade): boolean => nyDateKey(t.createdAt) >= RULES_SINCE;

/** Plana uygun muydu: elle işaretlendiyse o, yoksa adımların hepsi. Bilinmiyorsa undefined */
export function planOf(t: Trade): boolean | undefined {
  const steps = t.onPlan === undefined && underRules(t) ? stepsOf(t) : null;
  return t.onPlan ?? (steps?.length ? steps.every((s) => s.ok) : undefined);
}

/** Haftalıkta sorulacak işlem: işaretlenmemiş, fiyatlarından da cevaplanamıyor (fiyatı birazdan gelecek olan sorulmaz) */
export const asksPlan = (t: Trade, now: number): boolean => planOf(t) === undefined && !(underRules(t) && dueMarket(t, now));
/** Ana Panel yalnızca kuralların geçerli olduğu günlerin işlemini sorar; öncekiler Haftalık'tan işaretlenebilir */
export const asksOnPanel = (t: Trade, now: number): boolean => underRules(t) && asksPlan(t, now);

/** Uymayan adımlar: "Sweep Yok", "Hedef 2R Altında". Elle işaretlenen işlemde sebep bilinmez, boş */
export const missedSteps = (t: Trade): string[] => (t.onPlan === undefined && planOf(t) === false ? stepsOf(t)!.filter((s) => !s.ok).map((s) => s.miss) : []);

const HOUR = 3_600_000;
const lasted = (ms: number): string => (ms < 90 * 60_000 ? `${Math.max(1, Math.round(ms / 60_000))} dakika` : ms <= 36 * HOUR ? `${Math.round(ms / HOUR)} saat` : `${Math.round(ms / (24 * HOUR))} gün`);

/** Masada kalan R'nin satırı: erken kapandıysa hedefe kadar tutulsaydı, hedefte kapandıysa sonrası */
export interface LeftRow { key: 'exit' | 'later'; label: string; /** Gerçek sonuçtan farkı: artıysa masada kaldı, eksiyse korudu. Sonrasında null */ r: number | null; amount: string; text: string }

/** Bundan küçük fark yazıya dökülmez (R) */
const EVEN = 0.05;
/** En uzak yer çıkıştan bu kadar ileride değilse fiyat daha ileri gitmemiştir (R) */
const FURTHER = 0.3;

const exitRow = (exit: Early, out: number | null): LeftRow => {
  const after = exit.at && out ? `Kapattıktan ${lasted(exit.at - out)} sonra` : 'Kapattıktan sonra';
  return {
    key: 'exit',
    label: 'Erken Kapama',
    r: exit.r,
    amount: Math.abs(exit.r) < EVEN ? 'Fark Yok' : `${rnum(Math.abs(exit.r), 1)}R ${exit.r > 0 ? 'Masada' : 'Korudun'}`,
    text: exit.by === 'target' ? `${after} hedefe gitti.` : exit.by === 'stop' ? `${after} stopa döndü.` : `${after} hafta kapanana kadar ne hedefe ne stopa gitti.`,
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

/** Masada kalan R, işlemin gerçek sonucuna göre. Stop olan işlemde ve sonu yaşanmamışta boş liste; ölçülemeyende null */
export function leftRows(t: Trade): LeftRow[] | null {
  const r = marketRecord(t);
  if (!r?.left) return null;
  const { exit, later } = r.left;
  return exit ? [exitRow(exit, r.out)] : later && r.out ? [laterRow(later, tookOf(r), r.out)] : [];
}

/** İşlemin fiyatlarından çıkan sonucu (R); stopu ya da çıkışı bilinmiyorsa 0 */
export const tookOf = (r: Pick<StoredMarket, 'entry' | 'exit' | 'stop'>): number => (r.stop === null || r.exit === null || r.stop === r.entry ? 0 : (r.exit - r.entry) / (r.entry - r.stop));

/** Miktarın rengi: masada kaldıysa sarı, koruduysa yeşil */
export const leftTone = (x: Pick<LeftRow, 'r'>): string => (x.r === null ? 'text-zinc-100' : Math.abs(x.r) < EVEN ? 'text-zinc-400' : x.r > 0 ? 'text-amber-300' : 'text-emerald-300');
