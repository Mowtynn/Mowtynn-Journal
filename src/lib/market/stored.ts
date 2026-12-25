import type { Trade } from '../../types';
import { tradeConfirmations } from '../tradeModel';
import { PRICES_KEPT, queryKey, queryOf } from './query';
import type { MarketQuery, MarketRecord } from './read';

/** İşlemde saklanan piyasa kaydı: okunması, ne zaman yenileneceği ve giriş sebebi */

/** `key`: hangi soruya cevap verdiği (parite, yön, giriş, sonuç); işlem düzenlenince kayıt yeniden hesaplanır */
export type StoredMarket = MarketRecord & { key: string };

export const packMarket = (q: MarketQuery, record: MarketRecord): string => JSON.stringify({ key: queryKey(q), ...record });

const cache = new Map<string, StoredMarket | null>();
/** İşlemin kaydı; yoksa ya da bozuksa null. Aynı metin bir kez çözülür */
export function marketRecord(t: Pick<Trade, 'market'>): StoredMarket | null {
  if (!t.market) return null;
  const known = cache.get(t.market);
  if (known !== undefined) return known;
  let r: StoredMarket | null = null;
  try {
    const v = JSON.parse(t.market) as StoredMarket;
    if (v?.v === 1 && typeof v.bars?.data === 'string' && Array.isArray(v.levels) && Number.isFinite(v.entry)) r = v;
  } catch {
    /* bozuk kayıt: yok sayılır, yeniden hesaplanır */
  }
  if (cache.size > 800) cache.clear();
  cache.set(t.market, r);
  return r;
}

/** Fiyatı hesaplanabilen, kaydı olmayan / eskimiş / devamı yaşanmış işlem */
export function dueMarket(t: Trade, now: number): MarketQuery | null {
  if (!(now - t.createdAt < PRICES_KEPT + 2 * 86_400_000)) return null;
  const q = queryOf(t);
  if (!q || q.at > now || now - q.at > PRICES_KEPT) return null;
  const r = marketRecord(t);
  return !r || r.key !== queryKey(q) || (r.next > 0 && now >= r.next) ? q : null;
}

/** Giriş sebebi: girişten önce 4H FVG'ye değildiyse o, gap'siz seviyeye SMT ile girildiyse SMT Sweep */
export const REASONS = ['4H FVG', 'SMT Sweep'] as const;

/**
 * İşlemin giriş sebebi: elle düzeltildiyse o, yoksa fiyattan bulunan. Fiyatı artık alınamayan eski işlemde bir zamanlar formda
 * işaretlenen Seviye ve Confirmations okunur. Bilinmiyorsa null.
 */
export function reasonOf(t: Trade): string | null {
  if (t.reason) return t.reason;
  const r = marketRecord(t);
  if (r?.reason) return r.reason;
  if (tradeConfirmations(t).includes('SMT Sweep')) return 'SMT Sweep';
  return t.level === 'FVG' && !/^(5|15|30)M|1H/i.test(t.poiTimeframe ?? '') ? '4H FVG' : null;
}
