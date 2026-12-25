import type { Trade } from '../../types';
import { rnum } from '../format';
import { nyDateKey } from '../tradingTime';
import { levelName, nyClock } from './levels';
import type { Early } from './model';
import type { MarketRecord } from './read';
import { confirmedOf, dueMarket, marketRecord, reasonOf } from './stored';

/**
 * Fiyat kaydının işlem penceresinde, haftalıkta ve çıktılarda yazan hali: modelin üç adımı (Kural Kontrolü) ve masada kalan R. Saf
 * fonksiyonlar; kayıt yoksa null döner.
 */

/** Giriş sebebinin yazısı: "4H FVG" ya da eşiyle "SMT Sweep, DXY" */
export function reasonText(t: Trade): string {
  const reason = reasonOf(t) ?? '';
  const smt = reason === 'SMT Sweep' ? marketRecord(t)?.smt : null;
  return smt ? `${reason}, ${smt.against}` : reason;
}

export interface Step { key: 'sweep' | 'reason' | 'turn'; label: string; ok: boolean; value: string }

/**
 * Modelin adımları, giriş anındaki haliyle: süpürülen seviye (karşı ucu duruyor olmalı), giriş sebebi (FVG ya da SMT) ve dönüşün son dibini
 * ya da tepesini aşan 5M gövde kapanışı. Sebep ve onay elle düzeltilebilir. Continuation işleminde süpürme aranmaz, varsa yazılır.
 */
export function stepsOf(t: Trade): Step[] | null {
  const r = marketRecord(t);
  if (!r?.plan) return null;
  const { swept, goal, turn } = r.plan;
  const reason = reasonText(t);
  const ok = confirmedOf(t)!;
  const after = t.confirmed === undefined ? r.left?.entry?.at : undefined;
  const sweep: Step = { key: 'sweep', label: 'Sweep', ok: !!swept && !!goal, value: !swept ? 'Yok' : goal ? `${levelName(swept)} ${nyClock(swept.at)}` : `${levelName(swept)}, Karşı Uç Alınmış` };
  return [
    ...(sweep.ok || !/^cont/i.test(t.trend ?? '') ? [sweep] : []),
    { key: 'reason', label: 'Giriş Sebebi', ok: !!reason, value: reason || 'Yok' },
    { key: 'turn', label: '5M Onay', ok, value: ok ? (turn === null ? 'Var' : `Var, ${nyClock(turn)}`) : after ? `${nyClock(after)}, Girişten Sonra` : 'Yok' },
  ];
}

/** Adımların bugünkü hali bu günden beri geçerli: daha eski işlemde görünür, plana uygunluğu kendiliğinden işaretlemez */
const RULES_SINCE = '2026-12-24';
const underRules = (t: Trade): boolean => nyDateKey(t.createdAt) >= RULES_SINCE;

/** Plana uygun muydu: elle işaretlendiyse o, yoksa adımların hepsi. Bilinmiyorsa undefined */
export const planOf = (t: Trade): boolean | undefined => t.onPlan ?? (underRules(t) ? stepsOf(t)?.every((s) => s.ok) : undefined);

/** Haftalıkta sorulacak işlem: işaretlenmemiş, fiyatlarından da cevaplanamıyor (fiyatı birazdan gelecek olan sorulmaz) */
export const asksPlan = (t: Trade, now: number): boolean => planOf(t) === undefined && !(underRules(t) && dueMarket(t, now));
/** Ana Panel yalnızca kuralların geçerli olduğu günlerin işlemini sorar; öncekiler Haftalık'tan işaretlenebilir */
export const asksOnPanel = (t: Trade, now: number): boolean => underRules(t) && asksPlan(t, now);

/** Eksik adımların adı: "5M Onay", "Sweep". Elle işaretlenen işlemde sebep bilinmez, boş */
export const missedSteps = (t: Trade): string[] => (t.onPlan === undefined && planOf(t) === false ? stepsOf(t)!.filter((s) => !s.ok).map((s) => s.label) : []);

const HOUR = 3_600_000;
const lasted = (ms: number): string => (ms < 90 * 60_000 ? `${Math.max(1, Math.round(ms / 60_000))} dakika` : `${Math.round(ms / HOUR)} saat`);

/** Masada kalan R'nin satırları; bir işlem ya erken ya geç girilmiştir */
export type LeftKey = 'exit' | 'entry' | 'late';
export const LEFT_LABELS: Record<LeftKey, string> = { exit: 'Erken Kapama', entry: 'Erken Giriş', late: 'Geç Giriş' };
/** Miktarın yanındaki söz: kaybettirdiyse, kazandırdıysa */
export const LEFT_WORDS: Record<LeftKey, readonly [string, string]> = { exit: ['Masada', 'Korudun'], entry: ['Kaybettirdi', 'Kazandırdı'], late: ['Kaybettirdi', 'Kazandırdı'] };
export interface LeftRow { key: LeftKey; label: string; /** Gerçek sonuçtan farkı: artıysa kaybettirdi, eksiyse kazandırdı */ r: number; amount: string; text: string }

/** Bundan küçük fark yazıya dökülmez (R) */
const EVEN = 0.05;

/** İşlemin geçerli satırları: girişten önce onay varsa yalnızca geç, yoksa yalnızca erken girilmiş olabilir */
export function earlyOf(t: Trade): Partial<Record<LeftKey, Early>> | null {
  const r = marketRecord(t);
  if (!r?.left) return null;
  const { exit, entry, late } = r.left;
  const ok = confirmedOf(t);
  return { ...(exit ? { exit } : {}), ...(!ok && entry ? { entry } : {}), ...(ok && late ? { late } : {}) };
}

/** Masada kalan R: erken kapama ve erken ya da geç giriş, işlemin gerçek sonucuna göre. Onayda girilip hedefe tutulan işlemde boş liste */
export function leftRows(t: Trade): LeftRow[] | null {
  const r = marketRecord(t);
  const early = earlyOf(t);
  if (!r || !early) return null;
  const row = (key: LeftKey, x: Early, text: string): LeftRow => ({ key, label: LEFT_LABELS[key], r: x.r, amount: Math.abs(x.r) < EVEN ? 'Fark Yok' : `${rnum(Math.abs(x.r), 1)}R ${LEFT_WORDS[key][x.r > 0 ? 0 : 1]}`, text });
  const rows: LeftRow[] = [];
  const { exit, entry, late } = early;
  if (exit) {
    const after = exit.at && r.out ? `Kapattıktan ${lasted(exit.at - r.out)} sonra` : 'Kapattıktan sonra';
    rows.push(row('exit', exit, exit.by === 'target' ? `${after} hedefe gitti.` : exit.by === 'stop' ? `${after} stopa döndü.` : `${after} hafta kapanana kadar ne hedefe ne stopa gitti.`));
  }
  // Onayda girilseydi: başlangıcı girişe göre, sonu ortak
  const instead = (start: string, x: Early): string => ({
    target: `${start}, orada girsen hedefe giderdi.`,
    stop: `${start}, orada girsen stop olurdun.`,
    time: `${start}, orada girsen ne hedefe ne stopa giderdi.`,
    own: `${start}, orada girip aynı yerde kapatsan ${rnum(tookOf(r) + x.r, 1)}R olurdu.`,
    small: `${start}, orada hedefe 2R yoktu.`,
    none: 'Onay gelmedi, beklesen işlem açılmazdı.',
  }[x.by]);
  if (entry) rows.push(row('entry', entry, instead(`Onay girişten ${lasted((entry.at ?? r.at) - r.at)} sonra geldi`, entry)));
  if (late) rows.push(row('late', late, instead(`Onay girişten ${lasted(r.at - (late.at ?? r.at))} önce geldi`, late)));
  return rows;
}

/** İşlemin fiyatlarından çıkan sonucu (R); stopu ya da çıkışı bilinmiyorsa 0 */
export const tookOf = (r: Pick<MarketRecord, 'entry' | 'exit' | 'stop'>): number => (r.stop === null || r.exit === null || r.stop === r.entry ? 0 : (r.exit - r.entry) / (r.entry - r.stop));

/** Miktarın rengi: kaybettirdiyse sarı, böylesi kazandırdıysa yeşil */
export const leftTone = (x: Pick<LeftRow, 'r'>): string => (Math.abs(x.r) < EVEN ? 'text-zinc-400' : x.r > 0 ? 'text-amber-300' : 'text-emerald-300');
