import type { Trade } from '../../types';
import type { GapBox } from './levels';
import { PRICES_KEPT, queryKey, queryOf, RECORD_VERSION } from './query';
import type { MarketQuery, MarketRecord } from './read';

/** İşlemde saklanan piyasa kaydı: okunması, ne zaman yenileneceği ve işlem tipi */

/** `key`: hangi soruya cevap verdiği (parite, yön, giriş, sonuç); işlem düzenlenince kayıt yeniden hesaplanır */
export type StoredMarket = MarketRecord & { key: string };

export const packMarket = (q: MarketQuery, record: MarketRecord): string => JSON.stringify({ key: queryKey(q), ...record });

const cache = new Map<string, StoredMarket | null>();
/** İlk kayıtta tek bölge (4H) vardı; adımlar ve masada kalan R yoktu */
type FirstRecord = Omit<StoredMarket, 'gaps' | 'plan' | 'left'> & { gap: Omit<GapBox, 'tf'> | null };
const upgraded = ({ gap, ...r }: FirstRecord): StoredMarket => ({ ...r, gaps: gap ? [{ ...gap, tf: '4H' }] : [], plan: null, left: null });
/** Masada kalan R'nin gerçek sonuca göre ölçüldüğü ilk sürüm. Fiyatı artık alınamayan daha eski kayıtta gösterilmez */
const TRUE_LEFT = 7;

/** İşlemin kaydı; yoksa ya da bozuksa null. Aynı metin bir kez çözülür */
export function marketRecord(t: Pick<Trade, 'market'>): StoredMarket | null {
  if (!t.market) return null;
  const known = cache.get(t.market);
  if (known !== undefined) return known;
  let r: StoredMarket | null = null;
  try {
    const v = JSON.parse(t.market) as StoredMarket | FirstRecord;
    if (v?.v >= 1 && v.v <= RECORD_VERSION && typeof v.bars?.data === 'string' && Array.isArray(v.levels) && Number.isFinite(v.entry)) r = !('gaps' in v) ? upgraded(v) : v.v < TRUE_LEFT ? { ...v, left: null } : v;
  } catch {
    /* bozuk kayıt: yok sayılır, yeniden hesaplanır */
  }
  if (cache.size > 800) cache.clear();
  cache.set(t.market, r);
  return r;
}

/** Fiyatı hesaplanabilen; kaydı olmayan, eski sürümle yazılmış, düzenlenmiş ya da devamı yaşanmış işlem */
export function dueMarket(t: Trade, now: number): MarketQuery | null {
  if (!(now - t.createdAt < PRICES_KEPT + 2 * 86_400_000)) return null;
  const q = queryOf(t);
  if (!q || q.at > now || now - q.at > PRICES_KEPT) return null;
  const r = marketRecord(t);
  return !r || r.v < RECORD_VERSION || r.key !== queryKey(q) || (r.next > 0 && now >= r.next) ? q : null;
}

/** İşlemin fiyatlarından çıkan sonucu: ilk stopa göre, maliyetsiz R. Kayıtlı net R ile karıştırılmaz. Stopu ya da çıkışı bilinmiyorsa null */
export const tookOf = (r: Pick<MarketRecord, 'entry' | 'exit' | 'stop'>): number | null => (r.stop === null || r.exit === null || r.stop === r.entry ? null : (r.exit - r.entry) / (r.entry - r.stop));

/** İşlem Tipi: elle seçildiyse o, yoksa fiyattan bulunan. Bilinmiyorsa null */
export const trendOf = (t: Pick<Trade, 'trend' | 'market'>): string | null => t.trend || marketRecord(t)?.kind || null;
