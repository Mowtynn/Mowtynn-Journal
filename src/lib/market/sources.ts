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
  /**
   * Spotu olmayan vadeli: yıllık taşıma maliyeti ve sözleşmelerin bittiği günler. Fark bitişe yaklaştıkça sıfıra iner. `root` ve
   * `exchange` tek tek sözleşmelerin adıdır (GCG27.CMX). `over`: aracı kurumlar nakit fiyatın ortalama bu kadar (oran) üstünde yazar
   */
  carry?: { rate: number; months: readonly number[]; day: 'first' | 'thirdFriday'; root: string; exchange: string; over?: number };
  /**
   * Vadelinin nakit endeksi. Taşıma maliyeti sabit değildir, faizle iki yılda %3.3–4.4 arasında gezdi: her günün kapanışında bundan ölçülür
   * (series · measuredCarry). Endeks alınamazsa `carry.rate` kullanılır
   */
  cash?: string;
  pip: number;
  /**
   * Aracı kurumun fiyatı, kaynağın mumundan en çok bu kadar taşar (oran). Gerçek işlemlerle ölçüldü: dövizde 0.4 pip, altında 2.5 dolar,
   * gümüşte 7 sent; açılan spread için pay bırakıldı
   */
  stray: number;
  /** Aynı mumun iki kaynaktaki ucu ve kapanışı olağan halde bu kadar ayrılır (oran): dövizde yarım pip, altında ~40 sent */
  blur: number;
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
const forex = { pip: 1e-4, stray: 1.5e-4, blur: 4.5e-5, tick: 1e-5, digits: 5, opensAt: 17 } as const;
/** Kaynağın aracı kurumdan sapması ölçülmemiş pariteler */
const loose = { ...forex, stray: 3e-4 } as const;
const index = { pip: 1, stray: 1e-3, blur: 1.2e-4, tick: 0.25, digits: 1, opensAt: 18 } as const;
const quarterly = (root: string, exchange = 'CME') => ({ rate: 0.035, months: [2, 5, 8, 11], day: 'thirdFriday', root, exchange }) as const;

export const MARKETS: Record<string, MarketSource> = {
  EURUSD: { ...forex, series: '6E=F', spot: 'EURUSD=X', bias: -0.00028, mates: [DXY, { asset: 'GBPUSD' }] },
  GBPUSD: { ...forex, series: '6B=F', spot: 'GBPUSD=X', mates: [DXY, { asset: 'EURUSD' }] },
  AUDUSD: { ...loose, series: '6A=F', spot: 'AUDUSD=X', mates: [DXY] },
  NZDUSD: { ...loose, series: '6N=F', spot: 'NZDUSD=X', mates: [DXY] },
  USDJPY: { ...forex, series: 'JPY=X', pip: 0.01, tick: 1e-3, digits: 3, mates: DOLLAR },
  USDCHF: { ...loose, series: 'CHF=X', mates: DOLLAR },
  USDCAD: { ...loose, series: 'CAD=X', mates: DOLLAR },
  XAUUSD: { series: 'GC=F', carry: { rate: 0.04, months: [1, 3, 5, 7, 11], day: 'first', root: 'GC', exchange: 'CMX' }, pip: 0.1, stray: 1e-3, blur: 1e-4, tick: 0.1, digits: 2, opensAt: 18, mates: [{ asset: 'XAGUSD' }] },
  XAGUSD: { series: 'SI=F', carry: { rate: 0.04, months: [2, 4, 6, 8, 11], day: 'first', root: 'SI', exchange: 'CMX' }, pip: 0.01, stray: 2.5e-3, blur: 3e-4, tick: 0.005, digits: 3, opensAt: 18, mates: [{ asset: 'XAUUSD' }] },
  NAS100: { ...index, series: 'NQ=F', carry: { ...quarterly('NQ'), rate: 0.041, over: 4e-4 }, cash: '^NDX', mates: [{ asset: 'SPX500' }] },
  SPX500: { ...index, series: 'ES=F', carry: quarterly('ES'), mates: [{ asset: 'NAS100' }] },
  US30: { ...index, series: 'YM=F', carry: quarterly('YM', 'CBT'), tick: 1, mates: [{ asset: 'SPX500' }] },
  BTCUSD: { series: 'BTC-USD', pip: 1, stray: 2e-3, blur: 3e-4, tick: 0.5, digits: 1, opensAt: 17 },
  DXY: { series: 'DX-Y.NYB', pip: 0.01, stray: 5e-4, blur: 5e-5, tick: 0.001, digits: 3, opensAt: 18 },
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
