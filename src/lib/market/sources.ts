import { instrumentName } from './names';

/**
 * Paritenin fiyat kaynağı. Mumlar vadeliden gelir: spot kaynağın fiyatı 1 pip'lik basamaklarla yürür ve mumların arasında boşluk
 * bırakır, vadelininki kesintisizdir. Vadeli spota göre biraz yukarıdadır; aradaki fark `series.ts`'te düşülür.
 */
export interface MarketSource {
  /** Mumların kaynağı */
  series: string;
  /** Vadelinin farkının bulunduğu spot kaynak */
  spot?: string;
  /** Spot kaynağın aracı kurum fiyatından sapması (fiyata eklenir) */
  bias?: number;
  /** Spotu olmayan vadeli: yıllık taşıma maliyeti ve sözleşmelerin bittiği günler. Fark bitişe yaklaştıkça sıfıra iner */
  carry?: { rate: number; months: readonly number[]; day: 'first' | 'thirdFriday' };
  pip: number;
  /** Mumların saklandığı en küçük adım */
  tick: number;
  digits: number;
  /** 4H mumların başladığı saat (New York) */
  opensAt: 17 | 18;
  /** SMT'nin bakıldığı eşler, sırayla; `inverse`: ters gider (DXY) */
  mates?: readonly Mate[];
}
export interface Mate { asset: string; inverse?: boolean }

const DXY: Mate = { asset: 'DXY', inverse: true };
/** Doların önde olduğu pariteler DXY ile aynı yöne gider */
const DOLLAR: readonly Mate[] = [{ asset: 'DXY' }];
const forex = { pip: 1e-4, tick: 1e-5, digits: 5, opensAt: 17 } as const;
const index = { pip: 1, tick: 0.25, digits: 1, opensAt: 18, carry: { rate: 0.035, months: [2, 5, 8, 11], day: 'thirdFriday' } } as const;

export const MARKETS: Record<string, MarketSource> = {
  EURUSD: { ...forex, series: '6E=F', spot: 'EURUSD=X', bias: -0.00028, mates: [DXY, { asset: 'GBPUSD' }] },
  GBPUSD: { ...forex, series: '6B=F', spot: 'GBPUSD=X', mates: [DXY, { asset: 'EURUSD' }] },
  AUDUSD: { ...forex, series: '6A=F', spot: 'AUDUSD=X', mates: [DXY] },
  NZDUSD: { ...forex, series: '6N=F', spot: 'NZDUSD=X', mates: [DXY] },
  USDJPY: { ...forex, series: 'JPY=X', pip: 0.01, tick: 1e-3, digits: 3, mates: DOLLAR },
  USDCHF: { ...forex, series: 'CHF=X', mates: DOLLAR },
  USDCAD: { ...forex, series: 'CAD=X', mates: DOLLAR },
  XAUUSD: { series: 'GC=F', carry: { rate: 0.04, months: [1, 3, 5, 7, 11], day: 'first' }, pip: 0.1, tick: 0.1, digits: 2, opensAt: 18, mates: [{ asset: 'XAGUSD' }] },
  XAGUSD: { series: 'SI=F', carry: { rate: 0.04, months: [2, 4, 6, 8, 11], day: 'first' }, pip: 0.01, tick: 0.005, digits: 3, opensAt: 18, mates: [{ asset: 'XAUUSD' }] },
  NAS100: { ...index, series: 'NQ=F', mates: [{ asset: 'SPX500' }] },
  SPX500: { ...index, series: 'ES=F', mates: [{ asset: 'NAS100' }] },
  US30: { ...index, series: 'YM=F', tick: 1, mates: [{ asset: 'SPX500' }] },
  BTCUSD: { series: 'BTC-USD', pip: 1, tick: 0.5, digits: 1, opensAt: 17 },
  DXY: { series: 'DX-Y.NYB', pip: 0.01, tick: 0.001, digits: 3, opensAt: 18 },
};

/** Paritenin fiyat dosyası; aracı kurumun verdiği adla da bulunur ("US100.cash"). Kaynağı yoksa null */
export function marketOf(asset: unknown): { name: string; source: MarketSource } | null {
  const name = instrumentName(asset);
  return name && MARKETS[name] ? { name, source: MARKETS[name] } : null;
}

/** Paritenin fiyatı kaç basamakla yazılır */
export const digitsOf = (asset: unknown): number => marketOf(asset)?.source.digits ?? 5;
/** Fiyat, paritenin yazıldığı basamakla: 1.20500, 4120.50 */
export const priceText = (asset: unknown, v: number): string => v.toFixed(digitsOf(asset));
