import type { Trade } from '../../types';
import { rnum } from '../format';
import { nyDateKey } from '../tradingTime';
import { levelName, nyClock } from './levels';
import type { Early } from './model';
import { gapNames } from './reason';
import { dueMarket, marketRecord, reasonOf } from './stored';

/**
 * Fiyat kaydının işlem penceresinde, haftalıkta ve çıktılarda yazan hali: modelin üç adımı (Kural Kontrolü) ve masada kalan R. Saf
 * fonksiyonlar; kayıt yoksa null döner.
 */

/** Giriş sebebinin yazısı: değilen bölgelerin hepsi ya da SMT'nin eşi. Elle düzeltildiyse seçilen */
export function reasonText(t: Trade): string {
  const r = marketRecord(t);
  if (t.reason || !r?.reason) return reasonOf(t) ?? '';
  return r.gaps.length ? gapNames(r.gaps) : `SMT Sweep${r.smt ? `, ${r.smt.against}` : ''}`;
}

export interface Step { key: 'sweep' | 'reason' | 'turn'; label: string; ok: boolean; value: string }

/**
 * Modelin adımları, giriş anındaki haliyle: süpürülen seviye (karşı ucu duruyor olmalı), giriş sebebi (FVG ya da SMT) ve ucu yapan
 * hareketin son dibini / tepesini aşan 5M gövde kapanışı. Continuation işleminde süpürme aranmaz, varsa yazılır.
 */
export function stepsOf(t: Trade): Step[] | null {
  const r = marketRecord(t);
  if (!r?.plan) return null;
  const { swept, goal, turn } = r.plan;
  const reason = reasonText(t);
  const after = r.left?.entry?.at;
  const sweep: Step = { key: 'sweep', label: 'Sweep', ok: !!swept && !!goal, value: !swept ? 'Yok' : goal ? `${levelName(swept)} ${nyClock(swept.at)}` : `${levelName(swept)}, Karşı Uç Alınmış` };
  return [
    ...(sweep.ok || !/^cont/i.test(t.trend ?? '') ? [sweep] : []),
    { key: 'reason', label: 'Giriş Sebebi', ok: !!reason, value: reason || 'Yok' },
    { key: 'turn', label: '5M Onay', ok: turn !== null, value: turn !== null ? nyClock(turn) : after ? `${nyClock(after)}, Girişten Sonra` : 'Yok' },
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
export interface LeftRow { key: LeftKey; label: string; /** Masada kalan; eksiyse böylesi kazandırdı */ r: number; amount: string; text: string }

/** Bundan küçük fark yazıya dökülmez (R) */
const EVEN = 0.05;

/** Masada kalan R: erken kapama ve erken ya da geç giriş. Onayda girilip hedefe tutulan işlemde boş liste */
export function leftRows(t: Trade): LeftRow[] | null {
  const r = marketRecord(t);
  if (!r?.left) return null;
  const { exit, entry, late } = r.left;
  const amount = (x: Early, saved: string) => (Math.abs(x.r) < EVEN ? 'Fark Yok' : `${rnum(Math.abs(x.r), 1)}R ${x.r > 0 ? 'Masada' : saved}`);
  const rows: LeftRow[] = [];
  if (exit) {
    const after = exit.at && r.out ? `Kapattıktan ${lasted(exit.at - r.out)} sonra` : 'Kapattıktan sonra';
    rows.push({ key: 'exit', label: LEFT_LABELS.exit, r: exit.r, amount: amount(exit, 'Korudun'), text: exit.by === 'target' ? `${after} hedefe gitti.` : exit.by === 'stop' ? `${after} stopa döndü.` : `${after} bir gün içinde ne hedefe ne stopa gitti.` });
  }
  if (entry) {
    const came = entry.at ? `Onay girişten ${lasted(entry.at - r.at)} sonra geldi` : '';
    const text = {
      target: `${came}, o giriş hedefe gitti.`,
      stop: `${came}, o giriş de stop oldu.`,
      time: `${came}, o giriş ne hedefe ne stopa gitti.`,
      small: `${came}, hedefe 2R kalmamıştı.`,
      none: 'Onay gelmedi, beklesen işlem açılmazdı.',
    }[entry.by];
    rows.push({ key: 'entry', label: LEFT_LABELS.entry, r: entry.r, amount: amount(entry, 'Kazandırdı'), text });
  }
  if (late) {
    const passed = `Onaydan ${lasted(r.at - late.at!)} sonra girdin`;
    const text = {
      target: `${passed}, onayda girsen hedefe giderdi.`,
      stop: `${passed}, onayda girsen stop olurdun.`,
      time: `${passed}, onayda girsen ne hedefe ne stopa giderdi.`,
      small: `${passed}, onayda hedefe 2R yoktu.`,
      none: '',
    }[late.by];
    rows.push({ key: 'late', label: LEFT_LABELS.late, r: late.r, amount: amount(late, 'Kazandırdı'), text });
  }
  return rows;
}

/** Miktarın rengi: masada kaldıysa sarı, böylesi kazandırdıysa yeşil */
export const leftTone = (x: Pick<LeftRow, 'r'>): string => (Math.abs(x.r) < EVEN ? 'text-zinc-400' : x.r > 0 ? 'text-amber-300' : 'text-emerald-300');
