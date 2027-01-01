import type { Trade, TradeFill } from '../../types';
import { nyDateKey, nyInputToTs, shiftDay, trInput } from '../tradingTime';
import type { MarketQuery } from './read';
import { marketOf } from './sources';

/** İşlem ↔ fiyat sorusu: hangi işlem sorulur, ne zaman yeniden sorulur, sunucuya gelen istek geçerli mi. Saf fonksiyonlar. */

const DAY = 86_400_000;
/**
 * Fiyat kaydının sürümü: eskisiyle yazılmış kayıt, fiyatı hâlâ alınabiliyorsa yeniden hesaplanır. 4: mumlar iki işlem günü sonrasına uzadı,
 * geç giriş. 5: altın, gümüş ve endekslerde sözleşme değişiminin anı kesin (yeni sözleşmenin kendi mumlarından).
 * 6: süpürme de bölge de yoksa erken ve geç giriş ölçülmez. 7: 5M onayı uçtan sonraki son küçük dibin kırılımı; masada kalan R gerçek
 * sonuca göre ve hedefe ya da stopa kadar. 8: 4H ve Daily mumlar, işlem tipi, hedefte kapanan işlemin sonrası; onay aranmaz. 9: referans
 * hedef her işlemde aynı sırayla, yalnızca girişte duran seviyelerden. 10: süpürülen seviyelerin hepsi, tam 2R şartı; referans hedef
 * sonuçtan bulunan stopa bakmaz. 11: girişten sonrası yalnızca geçerli referansa (Asia ya da CRT ucu, en az 2R) göre ölçülür; yalnızca adayı
 * olan işlemde kapanıştan sonrası yazar. 12: NAS100'ün vadeli farkı nakit endeksten ölçülür
 */
export const RECORD_VERSION = 12;
/** Kaydı bundan eski olan işlem yeniden hesaplanır: 12. sürüm yalnızca NAS100'ün fiyatını değiştirdi, ötekilerin kaydı geçerlidir */
export const leastVersion = (asset: string): number => (asset === 'NAS100' ? 12 : 11);
/**
 * İşlemin fiyatı, girişinin üstünden 59 gün geçene kadar alınır ve yenilenir. Kaynak 5M mumlarını 60 gün tutar; son gün, grafiğin girişten önceki
 * saatleri içindir. İkisi de takvim günü değil 24 saattir: 59. günün işleminin fiyatı giriş saatine kadar alınır, ondan sonra alınmaz
 */
export const PRICES_KEPT = 59 * DAY;
/** İşlem geçmişinden bir istekte sınanan en çok satır: on beş dolu görüntü */
export const MAX_CHECKS = 240;

/** İşlemin gerçek giriş anı: Türkiye günündeki New York saati (o gün iki New York gününe yayılır). Saat yoksa null */
export function entryInstant(t: Pick<Trade, 'createdAt' | 'entryNy' | 'fill'>): number | null {
  if (t.fill?.openedAt) return t.fill.openedAt;
  if (!t.entryNy) return null;
  const day = nyDateKey(t.createdAt);
  for (const d of [day, shiftDay(day, -1)]) {
    const ts = nyInputToTs(`${d}T${t.entryNy}`);
    if (ts !== null && trInput(ts).slice(0, 10) === day) return ts;
  }
  return null;
}

/** Fiyatı alınabilecek kadar yeni ama giriş saati yazılmamış işlem: grafiği çizilemez */
export const lacksPrices = (t: Trade, now: number): boolean => !t.entryNy && !t.fill && now - t.createdAt < PRICES_KEPT && t.createdAt < now && !!marketOf(t.asset);

/**
 * Riskin ölçüldüğü stop: emirle verilen ilk stop. Emri okunmadıysa ya da emirde stop yoksa platformun yazdığı, kapanıştaki stoptur.
 * İkisi de biliniyorsa kapanıştaki hiçbir hesapta ve ekranda ilkinin yerine geçmez: R, fiyat ölçüleri, işlem penceresi, dışa aktarım
 */
export const riskStop = (f: Pick<TradeFill, 'stop' | 'first'> | undefined): number | undefined => f?.first?.stop ?? f?.stop;

/** İşlemin sorusu; paritesinin kaynağı ya da giriş saati yoksa null */
export function queryOf(t: Pick<Trade, 'asset' | 'type' | 'createdAt' | 'entryNy' | 'fill' | 'rr'>): MarketQuery | null {
  const at = entryInstant(t);
  const market = marketOf(t.asset);
  if (at === null || !market) return null;
  const f = t.fill;
  const stop = riskStop(f);
  return { asset: market.name, side: t.type, at, r: t.rr, ...(f ? { out: f.closedAt, entry: f.entry, exit: f.exit, ...(stop === undefined ? {} : { stop }) } : {}) };
}

/** Sorunun kendisi: işlem düzenlenirse değişir, kayıt yeniden hesaplanır */
export const queryKey = (q: MarketQuery): string => [q.asset, q.side, q.at, q.out, q.entry, q.exit, q.stop, q.r].join('|');

const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const optional = (v: unknown, lo: number, hi: number): v is number | undefined => v === undefined || v === null || num(v, lo, hi);

/** Sunucuya gelen istek; biçimi bozuksa ya da fiyatı artık alınamayacak kadar eskiyse null */
export function readMarketQuery(body: unknown, now: number): MarketQuery | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (typeof b.asset !== 'string' || b.asset.length > 20 || (b.side !== 'LONG' && b.side !== 'SHORT')) return null;
  if (!num(b.at, now - PRICES_KEPT - DAY, now) || !num(b.r, -100, 100)) return null;
  if (!optional(b.out, b.at, now + DAY) || ![b.entry, b.exit, b.stop].every((v) => optional(v, 1e-6, 1e7))) return null;
  const pick = (k: 'out' | 'entry' | 'exit' | 'stop') => (typeof b[k] === 'number' ? { [k]: b[k] as number } : {});
  return { asset: b.asset, side: b.side, at: b.at, r: b.r, ...pick('out'), ...pick('entry'), ...pick('exit'), ...pick('stop') };
}
