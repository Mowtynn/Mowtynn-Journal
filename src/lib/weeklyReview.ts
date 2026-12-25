import type { JournalEntry, Trade, WeeklyAnswers } from '../types';
import { MONTH_SHORT } from './calendarMonth';
import { asksOnPanel, planOf } from './market/steps';
import { byEntryTime, netROf } from './tradeModel';
import { nyDateKey, shiftDay, trToday } from './tradingTime';

/**
 * Haftalık bölümün hesapları (arayüzden bağımsız). Hafta, Türkiye takvimiyle Pazartesi–Pazar'dır.
 *
 * Tek soru: haftanın işlemleri planına uygun muydu? Cevap fiyattan bulunur (Kural Kontrolü); elle verilen cevap önce gelir ve işlemin
 * kendisinde durur (`onPlan`). Sonuç, günler ve geçmiş her açılışta işlemlerden hesaplanır. Eski yazılı değerlendirmeler (journals, kimliği weekly-<pazartesi>)
 * silinmez, Geçmiş Haftalar'da okunur.
 */

const WEEKLY_TAG = 'haftalik';

/** Eski yazılı haftanın kapsamı. Kimlik weekly-<pazartesi>[--<kapsam>] biçimindedir; Prop kapsamı eksizdir (boş döner) */
export const weeklyEntryScope = (e: Pick<JournalEntry, 'id'>) => {
  const i = e.id.indexOf('--');
  return e.id.startsWith('weekly-') && i > 0 ? e.id.slice(i + 2) : '';
};

export const isWeeklyEntry = (e: Pick<JournalEntry, 'id' | 'tags'>) =>
  e.id.startsWith('weekly-') || (Array.isArray(e.tags) && e.tags.includes(WEEKLY_TAG));

const isAnswered = (a?: WeeklyAnswers | null) => !!a && !!(a.good.trim() || a.avoid.trim() || a.focus.trim());
/** Yazılmış eski hafta: cevap ya da odağa uyum işareti olan */
export const isWritten = (e: JournalEntry) => isAnswered(e.weekly) || !!e.focusKept;

/* ---------- Takvim ---------- */

/** Günün haftadaki sırası: 0 = Pazartesi … 6 = Pazar */
export const weekdayIndex = (dateKey: string) => {
  const [y, m, d] = dateKey.split('-').map(Number);
  return (new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay() + 6) % 7;
};

/** Verilen günün haftasının Pazartesi'si */
export const weekStartOf = (dateKey: string) => shiftDay(dateKey, -weekdayIndex(dateKey));

/** İçinde bulunulan haftanın Pazartesi'si */
export const currentWeekStart = (now = Date.now()) => weekStartOf(trToday(now));

/** Haftanın 7 günü (Pzt…Paz) */
const weekDays = (weekStart: string) => Array.from({ length: 7 }, (_, i) => shiftDay(weekStart, i));

/** "20–26 Eki 2026" / "27 Eki – 2 Kas 2026" */
export function weekLabel(weekStart: string): string {
  const end = shiftDay(weekStart, 6);
  const [y1, m1, d1] = weekStart.split('-').map(Number);
  const [y2, m2, d2] = end.split('-').map(Number);
  if (m1 === m2 && y1 === y2) return `${d1}–${d2} ${MONTH_SHORT[m2 - 1]} ${y2}`;
  return `${d1} ${MONTH_SHORT[m1 - 1]} – ${d2} ${MONTH_SHORT[m2 - 1]} ${y2}`;
}

/* ---------- Haftanın sonucu ---------- */

const inWeekOf = (trades: readonly Trade[], weekStart: string) => {
  const end = shiftDay(weekStart, 6);
  return trades.filter((t) => {
    const k = nyDateKey(t.createdAt);
    return k >= weekStart && k <= end;
  });
};

export interface WeekTotals {
  n: number;
  netR: number;
  wins: number;
  losses: number;
  breakevens: number;
  /** Kazanma oranı (%): kazanç / tüm işlemler (projedeki tanımla aynı) */
  winRate: number;
  expectancy: number;
}

const totals = (list: readonly Trade[]): WeekTotals => {
  const n = list.length;
  const netR = netROf(list);
  const wins = list.filter((t) => t.status === 'WIN').length;
  const losses = list.filter((t) => t.status === 'LOSS').length;
  return { n, netR, wins, losses, breakevens: n - wins - losses, winRate: n ? (wins / n) * 100 : 0, expectancy: n ? netR / n : 0 };
};

export interface WeekDay {
  key: string;
  /** 0 = Pazartesi … 6 = Pazar */
  index: number;
  n: number;
  netR: number;
}

export interface WeekReview {
  weekStart: string;
  label: string;
  /** Giriş sırasıyla */
  trades: Trade[];
  totals: WeekTotals;
  previous: WeekTotals;
  days: WeekDay[];
}

/** Haftanın özeti: toplamlar, önceki hafta ve günler */
export function computeWeekReview(allTrades: readonly Trade[], weekStart: string): WeekReview {
  const trades = inWeekOf(allTrades, weekStart).sort(byEntryTime);
  return {
    weekStart,
    label: weekLabel(weekStart),
    trades,
    totals: totals(trades),
    previous: totals(inWeekOf(allTrades, shiftDay(weekStart, -7))),
    days: weekDays(weekStart).map((key, index) => {
      const list = trades.filter((t) => nyDateKey(t.createdAt) === key);
      return { key, index, n: list.length, netR: netROf(list) };
    }),
  };
}

/* ---------- Plana uygunluk ---------- */

export interface PlanGroup {
  n: number;
  netR: number;
  /** İşlem başına ortalama R */
  avgR: number;
}
export interface PlanStats {
  on: PlanGroup;
  off: PlanGroup;
  /** Cevabı bilinmeyen işlem sayısı */
  open: number;
}

/** Plana uyan ve uymayan işlemlerin sonucu; cevabı bilinmeyenler hiçbirine girmez */
export function planStats(trades: readonly Trade[]): PlanStats {
  const group = (v: boolean): PlanGroup => {
    const list = trades.filter((t) => planOf(t) === v);
    const netR = netROf(list);
    return { n: list.length, netR, avgR: list.length ? netR / list.length : 0 };
  };
  const on = group(true);
  const off = group(false);
  return { on, off, open: trades.length - on.n - off.n };
}

export interface PlanQuestion {
  weekStart: string;
  /** Soru bu haftayı mı soruyor (hafta sonu), geçen haftayı mı */
  current: boolean;
  /** Haftada kaç işlem var (cevabı bilinenler dahil) */
  total: number;
  /** Fiyattan cevaplanamayan, işaretlenmemiş işlemler; giriş sırasıyla */
  open: Trade[];
}

/**
 * Sorulacak hafta: Cumartesi ve Pazar biten hafta, hafta içi bir önceki hafta. Yalnızca fiyatı bulunamayan (giriş saati yazılmamış,
 * paritesi tanınmayan) işlem sorulur; çoğu hafta soru yoktur.
 */
export function planQuestion(trades: readonly Trade[], now = Date.now()): PlanQuestion | null {
  const today = trToday(now);
  const current = weekdayIndex(today) >= 5;
  const weekStart = current ? weekStartOf(today) : shiftDay(weekStartOf(today), -7);
  const list = inWeekOf(trades, weekStart);
  const open = list.filter((t) => asksOnPanel(t, now)).sort(byEntryTime);
  return open.length ? { weekStart, current, total: list.length, open } : null;
}

/* ---------- Geçmiş haftalar ---------- */

export interface WeekRow {
  weekStart: string;
  totals: WeekTotals;
  plan: PlanStats;
  /** Eski yazılı değerlendirme (varsa) */
  entry?: JournalEntry;
  /** O haftanın odağı: bir önceki haftanın eski kaydında yazılan */
  focus: string;
}

/** İşlem alınmış ya da yazılmış bütün haftalar, en yeni önce. `entries`: aynı kapsamın eski kayıtları */
export function weekRows(trades: readonly Trade[], entries: readonly JournalEntry[] = []): WeekRow[] {
  const byWeek = new Map<string, Trade[]>();
  for (const t of trades) {
    if (!Number.isFinite(t.createdAt)) continue;
    const k = weekStartOf(nyDateKey(t.createdAt));
    const list = byWeek.get(k);
    if (list) list.push(t);
    else byWeek.set(k, [t]);
  }
  const written = new Map(entries.filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date || '')).map((e) => [e.date, e]));
  const keys = new Set([...byWeek.keys(), ...[...written].filter(([, e]) => isWritten(e)).map(([d]) => d)]);
  return [...keys]
    .sort((a, b) => (a < b ? 1 : -1))
    .map((weekStart) => {
      const list = byWeek.get(weekStart) ?? [];
      const entry = written.get(weekStart);
      return {
        weekStart,
        totals: totals(list),
        plan: planStats(list),
        entry: entry && isWritten(entry) ? entry : undefined,
        focus: entry?.focusKept ? written.get(shiftDay(weekStart, -7))?.weekly?.focus?.trim() || '' : '',
      };
    });
}
