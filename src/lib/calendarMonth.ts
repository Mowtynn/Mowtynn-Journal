import type { Trade } from '../types';
import { netROf } from './tradeModel';
import { nyDateKey } from './tradingTime';

/** Takvimin bir ayı: haftalar, günler ve toplamlar. Ekrandaki takvim ile indirilen görsel aynı hesabı kullanır. Saf fonksiyon. */

export const MONTH_NAMES = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
export const MONTH_SHORT = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
/** Pazartesi'den başlar */
export const DAY_NAMES = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
export const DAY_FULL_NAMES = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];

export interface CalendarDay {
  day: number;
  /** YYYY-MM-DD */
  key: string;
  trades: Trade[];
  netR: number;
}

export interface CalendarWeek {
  /** Pazartesi–Pazar; ay dışındaki günler null */
  days: (CalendarDay | null)[];
  /** Haftanın bu aya düşen günleri: "7–11 Aralık" */
  label: string;
  trades: Trade[];
  netR: number;
}

export interface CalendarMonth {
  /** YYYY-MM */
  key: string;
  year: number;
  /** 0 = Ocak */
  month: number;
  title: string;
  weeks: CalendarWeek[];
  netR: number;
  tradingDays: number;
  /** Gün sütunu sayısı: hafta sonu işlemi yoksa 5 (forex haftası), varsa 7 */
  columns: 5 | 7;
  /** Ayın mutlak değerce en büyük günü (en az 1): günlerin zemin koyuluğu buna göre */
  peak: number;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function calendarMonth(trades: readonly Trade[], year: number, month: number): CalendarMonth {
  const monthKey = `${year}-${pad(month + 1)}`;
  const byDay = new Map<string, Trade[]>();
  for (const t of trades) {
    const key = nyDateKey(t.createdAt);
    if (key.slice(0, 7) !== monthKey) continue;
    const list = byDay.get(key);
    if (list) list.push(t);
    else byDay.set(key, [t]);
  }
  const total = new Date(year, month + 1, 0).getDate();
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const cells: (CalendarDay | null)[] = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= total; day++) {
    const key = `${monthKey}-${pad(day)}`;
    const list = byDay.get(key) ?? [];
    cells.push({ day, key, trades: list, netR: netROf(list) });
  }
  while (cells.length % 7) cells.push(null);

  const weeks: CalendarWeek[] = [];
  for (let i = 0; i < cells.length; i += 7) {
    const days = cells.slice(i, i + 7);
    const inMonth = days.filter((d): d is CalendarDay => d !== null);
    const list = inMonth.flatMap((d) => d.trades);
    const [from, to] = [inMonth[0].day, inMonth[inMonth.length - 1].day];
    weeks.push({ days, label: `${from === to ? from : `${from}–${to}`} ${MONTH_NAMES[month]}`, trades: list, netR: netROf(list) });
  }
  const traded = [...byDay.values()];
  const columns = weeks.some((w) => w.days.slice(5).some((d) => d?.trades.length)) ? 7 : 5;
  return {
    key: monthKey,
    year,
    month,
    title: `${MONTH_NAMES[month]} ${year}`,
    // Hafta sonu sütunları yokken yalnızca Cumartesi / Pazar'ı bu aya düşen hafta boş bir satır olurdu (ör. 1 Ağustos 2026 Cumartesi)
    weeks: weeks.filter((w) => w.days.slice(0, columns).some((d) => d !== null)),
    netR: netROf(traded.flat()),
    tradingDays: traded.length,
    columns,
    peak: Math.max(1, ...traded.map((list) => Math.abs(netROf(list)))),
  };
}

export interface WeekdayRow {
  /** 0 = Pazartesi … 6 = Pazar */
  index: number;
  /** İşlem yapılan gün sayısı; işlemsiz gün sayılmaz */
  days: number;
  netR: number;
  /** İşlem yapılan gün başına */
  avgR: number;
}
/** Haftanın yedi günü: o günlerde kaç gün işlem yapıldı, toplam ve gün başına R */
export function weekdayRows(trades: readonly Trade[]): WeekdayRow[] {
  const byDay = new Map<string, Trade[]>();
  for (const t of trades) {
    const key = nyDateKey(t.createdAt);
    const list = byDay.get(key);
    if (list) list.push(t);
    else byDay.set(key, [t]);
  }
  return DAY_NAMES.map((_, index) => {
    const days = [...byDay].filter(([key]) => (new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7 === index);
    const netR = netROf(days.flatMap(([, list]) => list));
    return { index, days: days.length, netR, avgR: days.length ? netR / days.length : 0 };
  });
}

/** Günün zemini: rengi sonucun işaretinden, koyuluğu ayın en büyük gününe göre */
export function dayTint(netR: number, peak: number): string {
  if (!netR) return 'rgb(45 49 59 / 0.55)';
  const alpha = Math.round((0.09 + 0.17 * Math.min(1, Math.abs(netR) / peak)) * 100) / 100;
  return netR > 0 ? `rgb(69 186 142 / ${alpha})` : `rgb(226 128 128 / ${alpha})`;
}
