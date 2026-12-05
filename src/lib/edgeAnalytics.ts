import type { Trade } from '../types';
import { byEntryTime } from './tradeModel';
import { dayClusterKey } from './asiaAnalytics';
import { nyDateKey } from './tradingTime';

/**
 * Edge'i izleme analizleri (saf fonksiyonlar, yalnızca mevcut girdiler: tarih, sonuç, R):
 *  - Günün işlem sırası: günün 1. işlemi, stop/BE sonrası 2. işlem, kazanç sonrası 2. işlem, 3. ve sonrası
 *  - Kayan beklenti: son N işlemin işlem başına R'si (zaman içinde)
 *  - Dönem karşılaştırması: iki tarih aralığının temel istatistikleri
 * Gün: NY günü × hesap türü (projedeki karar birimi); sıra: giriş zamanı.
 */

const rOf = (t: Trade) => (typeof t.rr === 'number' && Number.isFinite(t.rr) ? t.rr : 0);
const round = (v: number) => Math.round(v * 1e6) / 1e6;
const valid = (trades: Trade[]) => trades.filter((t) => Number.isFinite(t.createdAt));

export interface GroupStats {
  n: number;
  netR: number;
  wins: number;
  losses: number;
  breakevens: number;
  /** Kazanma oranı (kazanç / tüm işlemler), 0–100 */
  wr: number;
  /** İşlem başına R */
  avgR: number;
  /** Ortalama kazanç ve ortalama kayıp (R; kayıp negatif) */
  avgWin: number;
  avgLoss: number;
  trades: Trade[];
}

export function groupStats(list: Trade[]): GroupStats {
  let netR = 0, wins = 0, losses = 0, breakevens = 0, winR = 0, lossR = 0;
  for (const t of list) {
    const r = rOf(t);
    netR += r;
    if (t.status === 'WIN') { wins++; winR += r; }
    else if (t.status === 'LOSS') { losses++; lossR += r; }
    else breakevens++;
  }
  const n = list.length;
  return {
    n,
    netR: round(netR),
    wins,
    losses,
    breakevens,
    wr: n ? (wins / n) * 100 : 0,
    avgR: n ? round(netR / n) : 0,
    avgWin: wins ? round(winR / wins) : 0,
    avgLoss: losses ? round(lossR / losses) : 0,
    trades: list,
  };
}

/** Günlere ayırır; her gün giriş sırasıyla */
function tradingDays(trades: Trade[]): Trade[][] {
  const days = new Map<string, Trade[]>();
  for (const t of [...valid(trades)].sort(byEntryTime)) {
    const k = dayClusterKey(t);
    const d = days.get(k);
    if (d) d.push(t);
    else days.set(k, [t]);
  }
  return [...days.values()];
}

export interface DayOrder {
  /** Günün ilk işlemleri */
  first: GroupStats;
  /** İlk işlem stop ya da BE olduktan sonra alınan 2. işlemler */
  afterStop: GroupStats;
  /** İlk işlem kazandıktan sonra alınan 2. işlemler */
  afterWin: GroupStats;
  /** Günün 3. ve sonraki işlemleri */
  later: GroupStats;
  days: number;
  /** Birden çok işlem açılan gün sayısı */
  multiDays: number;
}

export function computeDayOrder(trades: Trade[]): DayOrder {
  const first: Trade[] = [], afterStop: Trade[] = [], afterWin: Trade[] = [], later: Trade[] = [];
  const days = tradingDays(trades);
  let multiDays = 0;
  for (const d of days) {
    first.push(d[0]);
    if (d.length < 2) continue;
    multiDays++;
    (d[0].status === 'WIN' ? afterWin : afterStop).push(d[1]);
    later.push(...d.slice(2));
  }
  return {
    first: groupStats(first),
    afterStop: groupStats(afterStop),
    afterWin: groupStats(afterWin),
    later: groupStats(later),
    days: days.length,
    multiDays,
  };
}

export interface RollingPoint {
  /** İşlem sırası (1'den) */
  index: number;
  /** Son `window` işlemin (az işlemde o ana kadarkilerin) işlem başına R'si */
  value: number;
  /** Pencere dolmadan önceki noktalar (o ana kadarki ortalama) */
  partial: boolean;
  createdAt: number;
  trade: Trade;
}

export function rollingExpectancy(trades: Trade[], window = 20): { points: RollingPoint[]; overall: number } {
  const list = [...valid(trades)].sort(byEntryTime);
  const points: RollingPoint[] = [];
  let sum = 0;
  list.forEach((t, i) => {
    sum += rOf(t);
    if (i >= window) sum -= rOf(list[i - window]);
    const size = Math.min(i + 1, window);
    points.push({ index: i + 1, value: round(sum / size), partial: i + 1 < window, createdAt: t.createdAt, trade: t });
  });
  const total = list.reduce((s, t) => s + rOf(t), 0);
  return { points, overall: list.length ? round(total / list.length) : 0 };
}

export interface PeriodStats extends GroupStats {
  /** İşlem açılan gün sayısı */
  days: number;
}

/** "YYYY-MM-DD" aralığı (iki uç dahil, NY günü); uçlardan biri boşsa o yönde sınır yok */
export function periodStats(trades: Trade[], from: string, to: string): PeriodStats {
  const lo = from && to && from > to ? to : from;
  const hi = from && to && from > to ? from : to;
  const list = [...valid(trades)]
    .filter((t) => {
      const k = nyDateKey(t.createdAt);
      return (!lo || k >= lo) && (!hi || k <= hi);
    })
    .sort(byEntryTime);
  return { ...groupStats(list), days: new Set(list.map(dayClusterKey)).size };
}
