import type { Trade } from '../types';
import { canonicalAsset } from './tradingTime';
import { dayClusterKey } from './asiaAnalytics';

/**
 * USD yönü — işlemin paritesi ve yönünden türetilir (yeni girdi yok):
 *  - XXXUSD (XXX bir döviz ya da metal: EUR, GBP, AUD, XAU, XAG …): LONG → USD short, SHORT → USD long
 *  - USDXXX (USDJPY, USDCAD, USDCHF …): LONG → USD long, SHORT → USD short
 *  - DXY / USDX / DX: LONG → USD long
 *  - Diğerleri (çapraz pariteler, endeksler, petrol, kripto): USD dışı (null)
 * Bağımsız USD kararı: aynı gün (NY günü × hesap türü, projedeki karar birimi) aynı USD yönündeki işlemler tek karar.
 * Saf fonksiyonlar.
 */

export type UsdSide = 'LONG' | 'SHORT';

const FIAT = new Set([
  'EUR', 'GBP', 'AUD', 'NZD', 'CAD', 'CHF', 'JPY', 'SEK', 'NOK', 'DKK', 'SGD', 'HKD', 'ZAR', 'MXN',
  'TRY', 'PLN', 'CNH', 'CNY', 'HUF', 'CZK', 'ILS', 'THB', 'INR', 'KRW', 'BRL',
]);
const METAL = new Set(['XAU', 'XAG', 'XPT', 'XPD']);
const ALIAS: Record<string, string> = { GOLD: 'XAUUSD', SILVER: 'XAGUSD' };
const DOLLAR_INDEX = new Set(['DXY', 'USDX', 'DX', 'DX1']);

/** Paritenin long yönü USD için ne demek: +1 USD long (USDJPY, DXY), −1 USD short (EURUSD, XAUUSD), 0 USD dışı */
const exposureCache = new Map<string, -1 | 0 | 1>();
export function usdExposureOf(asset: unknown): -1 | 0 | 1 {
  const raw = canonicalAsset(asset);
  if (!raw) return 0;
  const hit = exposureCache.get(raw);
  if (hit !== undefined) return hit;
  let v: -1 | 0 | 1 = 0;
  const c = ALIAS[raw] || raw;
  if (DOLLAR_INDEX.has(c) || /^DXY[A-Z0-9]{0,3}$/.test(c)) v = 1;
  else if (c.length >= 6 && c.length <= 10) {
    // Aracı kurum ekleri (EURUSDm, XAUUSD.pro → EURUSDM, XAUUSDPRO) parite sayılır
    const base = c.slice(0, 3);
    const quote = c.slice(3, 6);
    if (quote === 'USD' && (FIAT.has(base) || METAL.has(base))) v = -1;
    else if (base === 'USD' && FIAT.has(quote)) v = 1;
  }
  exposureCache.set(raw, v);
  return v;
}

/** İşlemin USD yönü; parite USD'li değilse ya da yön seçilmemişse null */
export function usdSide(asset: unknown, type: unknown): UsdSide | null {
  if (type !== 'LONG' && type !== 'SHORT') return null;
  const e = usdExposureOf(asset);
  if (!e) return null;
  return (e > 0) === (type === 'LONG') ? 'LONG' : 'SHORT';
}

export const usdSideOf = (t: Pick<Trade, 'asset' | 'type'>) => usdSide(t.asset, t.type);

/** Ekrandaki ad: "USD long" / "USD short" */
export const usdSideLabel = (s: UsdSide) => (s === 'LONG' ? 'USD long' : 'USD short');

export interface UsdBucket {
  n: number;
  netR: number;
  wins: number;
  losses: number;
  breakevens: number;
  /** Bağımsız USD kararı: aynı gün aynı yöndeki işlemler bir */
  decisions: number;
}

export interface UsdExposure {
  long: UsdBucket;
  short: UsdBucket;
  /** USD dışı işlemler (karar sayılmaz) */
  other: UsdBucket;
  /** USD yönlü işlem sayısı ve bunların bağımsız karar sayısı */
  usdTrades: number;
  decisions: number;
}

const rOf = (t: Trade) => (typeof t.rr === 'number' && Number.isFinite(t.rr) ? t.rr : 0);
const emptyBucket = (): UsdBucket => ({ n: 0, netR: 0, wins: 0, losses: 0, breakevens: 0, decisions: 0 });
const round = (v: number) => Math.round(v * 1e6) / 1e6;

export function computeUsdExposure(trades: Trade[]): UsdExposure {
  const long = emptyBucket();
  const short = emptyBucket();
  const other = emptyBucket();
  const seen = { LONG: new Set<string>(), SHORT: new Set<string>() };
  for (const t of trades) {
    const side = usdSideOf(t);
    const b = side === 'LONG' ? long : side === 'SHORT' ? short : other;
    b.n++;
    b.netR += rOf(t);
    if (t.status === 'WIN') b.wins++;
    else if (t.status === 'LOSS') b.losses++;
    else b.breakevens++;
    if (side) seen[side].add(dayClusterKey(t));
  }
  long.decisions = seen.LONG.size;
  short.decisions = seen.SHORT.size;
  [long, short, other].forEach((b) => (b.netR = round(b.netR)));
  return { long, short, other, usdTrades: long.n + short.n, decisions: long.decisions + short.decisions };
}
