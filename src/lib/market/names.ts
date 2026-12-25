import { canonicalAsset } from '../tradingTime';

/**
 * Aracı kurumların aynı araca verdiği adlar: "US100", "USTEC.cash" ve "OANDA:NAS100USD" tek araçtır, NAS100. Ad kök ve ek olarak tanınır;
 * ekran görüntüsünde karışan harf ve rakamlar (O ile 0, I ile 1, S ile 5) fark etmez.
 */
const KNOWN: Record<string, readonly string[]> = {
  EURUSD: [], GBPUSD: [], AUDUSD: [], NZDUSD: [], USDJPY: [], USDCHF: [], USDCAD: [],
  XAUUSD: ['XAU', 'GOLD'],
  XAGUSD: ['XAG', 'SILVER'],
  NAS100: ['US100', 'USA100', 'USTEC', 'USTEC100', 'USTECH', 'USTECH100', 'USATEC', 'USATECH', 'USATECH100', 'TECH100', 'NAS', 'NASDAQ', 'NASDAQ100', 'NSDQ', 'NSDQ100', 'NDAQ100', 'USNDAQ100', 'NDX', 'NDX100', 'UT100'],
  SPX500: ['US500', 'USA500', 'SP500', 'SPX', 'USSPX500', 'USSP500', 'SNP500'],
  US30: ['USA30', 'DJ30', 'DJI', 'DJIA', 'DJI30', 'WS30', 'DOW', 'DOW30', 'DOWJONES', 'DOWJONES30', 'WALLSTREET', 'WALLSTREET30'],
  BTCUSD: ['BTC', 'BTCUSDT', 'BITCOIN', 'XBTUSD'],
  DXY: ['USDX', 'USDINDEX', 'USDOLLAR', 'USDOLLARINDEX', 'DOLLARINDEX'],
};
/** Vadeli kökleri ("NQ1!", "MNQH2027"); kısa olduklarından yalnızca vade koduyla ya da tek başına */
const FUTURES: Record<string, string> = { NQ: 'NAS100', ES: 'SPX500', YM: 'US30', GC: 'XAUUSD', SI: 'XAGUSD', DX: 'DXY' };
const FUTURE = /^M?(NQ|ES|YM|GC|SI|DX)(?:[12]|[FGHJKMNQUVXZ](?:\d|2\d|20\d\d))?$/;
const SUFFIX = /^(?:USDT?|CASH|SPOT|PRO|RAW|ECN|STD|STP|VIP|MINI|MICRO|CFD|ROLL|INDEX|IDX|FT|SB|PRIME|ZERO|[A-Z]|[FGHJKMNQUVXZ](?:\d|2\d|20\d\d))$/;

const fold = (s: string) => s.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2');
const BOOK = new Map(Object.entries(KNOWN).flatMap(([name, others]) => [name, ...others].map((x) => [fold(x), name] as const)));

/** Aracın genel adı ("US100.cash" → "NAS100"); tanınmıyorsa null */
export function instrumentName(asset: unknown): string | null {
  const raw = canonicalAsset(typeof asset === 'string' ? asset.split(':').pop() : asset);
  const future = FUTURE.exec(raw);
  if (future) return FUTURES[future[1]];
  const key = fold(raw);
  for (let n = raw.length; n > 2; n--) {
    const name = BOOK.get(key.slice(0, n));
    // Uzun ad her eki alır ("EURUSD.pro"); kısa ad yalnızca bilinen ekleri: "XAUEUR" altının dolar paritesi değildir
    if (name && (n === raw.length || SUFFIX.test(raw.slice(n)) || (n > 5 && raw.length - n < 9))) return name;
  }
  return null;
}

/** Karşılaştırma anahtarı: aynı aracın bütün adları aynıdır */
export const instrumentKey = (asset: unknown): string => instrumentName(asset) ?? canonicalAsset(asset);

/** Journal'a yazılacak ad: aynı araç tanımlı pariteler arasında hangi adla duruyorsa o; yoksa genel adı. Tanınmayan ad olduğu gibi kalır */
export function pairName(asset: string, names: readonly string[]): string {
  const raw = canonicalAsset(asset);
  if (names.some((n) => canonicalAsset(n) === raw)) return raw;
  const name = instrumentName(asset);
  if (!name) return raw;
  return canonicalAsset(names.find((n) => instrumentName(n) === name)) || name;
}
