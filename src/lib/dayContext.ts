import type { Trade } from '../types';
import { byEntryTime } from './tradeModel';
import { dayClusterKey } from './asiaAnalytics';
import { usdSideOf, type UsdSide } from './usdExposure';

/**
 * Gün bağlamı: aynı gün açılan işlemler (NY günü × hesap türü — projedeki karar birimi).
 * İşlem listesinde aynı günün satırları birbirine bağlanır; işlem detayında o günün diğer işlemleri gösterilir.
 * Saf fonksiyonlar.
 */

export interface DaySummary {
  n: number;
  netR: number;
  /** USD yönleri: long / short / USD dışı işlem sayısı */
  usdLong: number;
  usdShort: number;
  usdOther: number;
  /** Günün bütün işlemleri aynı USD yönündeyse o yön, değilse null */
  usdAll: UsdSide | null;
}

const rOf = (t: Trade) => (typeof t.rr === 'number' && Number.isFinite(t.rr) ? t.rr : 0);
const round = (v: number) => Math.round(v * 1e6) / 1e6;

function summarize(list: Trade[]): DaySummary {
  let usdLong = 0;
  let usdShort = 0;
  let usdOther = 0;
  let netR = 0;
  for (const t of list) {
    netR += rOf(t);
    const s = usdSideOf(t);
    if (s === 'LONG') usdLong++;
    else if (s === 'SHORT') usdShort++;
    else usdOther++;
  }
  const n = list.length;
  const usdAll: UsdSide | null = n > 0 && usdLong === n ? 'LONG' : n > 0 && usdShort === n ? 'SHORT' : null;
  return { n, netR: round(netR), usdLong, usdShort, usdOther, usdAll };
}

/** Gün anahtarı → günün özeti (yalnızca geçerli tarihli işlemler; tarihsiz işlem kendi başına bir gündür) */
export function summarizeDays(trades: Trade[]): Map<string, DaySummary> {
  const groups = new Map<string, Trade[]>();
  for (const t of trades) {
    const k = dayClusterKey(t);
    const g = groups.get(k);
    if (g) g.push(t);
    else groups.set(k, [t]);
  }
  const out = new Map<string, DaySummary>();
  groups.forEach((list, k) => out.set(k, summarize(list)));
  return out;
}

export interface DayContext extends DaySummary {
  /** Aynı günün diğer işlemleri (giriş sırasıyla) */
  others: Trade[];
}

/** İşlemin günü: aynı günde başka işlem yoksa null */
export function dayContextOf(trade: Trade, all: Trade[] | null | undefined): DayContext | null {
  if (!all || !Number.isFinite(trade.createdAt)) return null;
  const key = dayClusterKey(trade);
  // Gösterilen işlemin kendisi her zaman ekrandaki haliyle sayılır (listedeki kopyası eski olabilir)
  const others = all.filter((t) => t.id !== trade.id && Number.isFinite(t.createdAt) && dayClusterKey(t) === key).sort(byEntryTime);
  if (!others.length) return null;
  return { ...summarize([trade, ...others]), others };
}
