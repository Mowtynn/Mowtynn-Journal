import type { Trade } from '../../types';
import { weekClose } from './history';
import type { Candle, GapBox } from './levels';
import type { SweptLevel } from './model';
import { PRICES_KEPT, queryKey, queryOf, RECORD_VERSION } from './query';
import type { MarketQuery, MarketRecord } from './read';
import { flat, unpackCandles } from './series';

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
/** Onuncu sürümden önce yalnızca ilk süpürülen seviye yazılırdı; dokuzuncudan önce karşı ucun durumu da (hedef yalnızca ondan seçilirdi) */
type OldSwept = (Omit<SweptLevel, 'open'> & { open?: boolean }) | null;
const listed = (r: StoredMarket): StoredMarket => {
  const old = r.plan?.swept as unknown as OldSwept | SweptLevel[] | undefined;
  return !r.plan || Array.isArray(old) ? r : { ...r, plan: { ...r.plan, swept: old ? [{ ...old, open: old.open ?? !!r.plan.goal }] : [] } };
};

/** İşlemin kaydı; yoksa ya da bozuksa null. Aynı metin bir kez çözülür */
export function marketRecord(t: Pick<Trade, 'market'>): StoredMarket | null {
  if (!t.market) return null;
  const known = cache.get(t.market);
  if (known !== undefined) return known;
  let r: StoredMarket | null = null;
  try {
    const v = JSON.parse(t.market) as StoredMarket | FirstRecord;
    if (v?.v >= 1 && v.v <= RECORD_VERSION && typeof v.bars?.data === 'string' && Array.isArray(v.levels) && Number.isFinite(v.entry)) r = listed(!('gaps' in v) ? upgraded(v) : v.v < TRUE_LEFT ? { ...v, left: null } : v);
  } catch {
    /* bozuk kayıt: yok sayılır, yeniden hesaplanır */
  }
  if (cache.size > 800) cache.clear();
  cache.set(t.market, r);
  return r;
}

/** İşlemin saklanan mumları. Haftasının sonuna kadar izlenmişse ve piyasa cuma 16:00'dan önce kapandıysa (tatil) kapanışa düz bir mum eklenir */
export function barsOf(m: StoredMarket): Candle[] {
  const bars = unpackCandles(m.bars);
  const last = bars[bars.length - 1];
  const close = weekClose(m.at);
  return last && m.run?.end != null && last.t < close ? [...bars, flat(last, close)] : bars;
}

/** Fiyatı hesaplanabilen; kaydı olmayan, eski sürümle yazılmış, düzenlenmiş ya da devamı yaşanmış işlem */
export function dueMarket(t: Trade, now: number): MarketQuery | null {
  if (!(now - t.createdAt < PRICES_KEPT + 2 * 86_400_000)) return null;
  const q = queryOf(t);
  if (!q || q.at > now || now - q.at > PRICES_KEPT) return null;
  const r = marketRecord(t);
  return !r || r.v < RECORD_VERSION || r.key !== queryKey(q) || (r.next > 0 && now >= r.next) ? q : null;
}

/**
 * Kayıttaki stopun kaynağı. `platform`: aktarılan işlemde yazıyor ve kayıt onunla hesaplanmış (emri de okunduysa ilk stop; okunmadıysa
 * platformun yazdığı son stop, yolda taşındıysa ilk hali bilinmez). `result`: yazmıyor, kayıtlı sonuçtan geriye hesaplanmış (çıkış kaç R ise
 * stop o kadar yakın, lib/market/read · knownStop). `price`: fiyatı hiç yazmayan işlemde fiyatın yaptığı uçtan tahmin edilmiş. Bulunamadıysa null.
 */
export type StopSource = 'platform' | 'result' | 'price';
/** Kayıttaki fiyatlar yuvarlanmıştır; stop bu kadar payla (uzaklığının oranı) aynı sayılır */
const SAME_STOP = 0.02;
export function stopSource(t: Pick<Trade, 'fill' | 'type' | 'market'>): StopSource | null {
  const m = marketRecord(t);
  if (!m || m.stop === null) return null;
  const f = t.fill;
  if (!f || m.est) return 'price';
  const written = [f.first?.stop, f.stop].some((stop) => {
    const risk = stop ? (f.entry - stop) * (t.type === 'LONG' ? 1 : -1) : 0;
    return risk > 0 && Math.abs(m.stop! - stop!) <= SAME_STOP * risk;
  });
  return written ? 'platform' : 'result';
}

/** İşlemin fiyatlarından çıkan sonucu: kayıttaki stopa göre R. Kayıtlı R ile karıştırılmaz. Stopu ya da çıkışı bilinmiyorsa null */
export const tookOf = (r: Pick<MarketRecord, 'entry' | 'exit' | 'stop'>): number | null => (r.stop === null || r.exit === null || r.stop === r.entry ? null : (r.exit - r.entry) / (r.entry - r.stop));

/**
 * Ölçülebilen fiyat sonucu: yalnızca stopu platformda yazan işlemde. Geriye hesaplanmış ya da tahmin edilmiş stopla bulunan R, kayıtlı sonucun
 * kendisidir ya da tahmindir; R toplayan ve karşılaştıran hiçbir ölçüye girmez.
 */
export const measuredR = (t: Pick<Trade, 'fill' | 'type' | 'market'>): number | null => {
  const m = marketRecord(t);
  return m && stopSource(t) === 'platform' ? tookOf(m) : null;
};

/** İşlem Tipi: elle seçildiyse o, yoksa fiyattan bulunan. Bilinmiyorsa null */
export const trendOf = (t: Pick<Trade, 'trend' | 'market'>): string | null => t.trend || marketRecord(t)?.kind || null;
