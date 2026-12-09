/**
 * Model güncellemesi (Aralık 2026): POI Timeframe ve Confirmations listeleri stratejiye göre yenilenir.
 * - POI Timeframe: eski varsayılanlar (15M · 1H · 4H · Daily) yerine 1H · 1H (4H İçinde) · 4H · Daily · Weekly · Gap Yok
 * - Confirmations: eski varsayılanlar (Premium · Discount · Equilibrium / OTE) yerine SMT · cTrend · LRLR · 2. Giriş
 * Kullanıcının kendi eklediği değerler korunur (yeni varsayılanların arkasına eklenir). Göç cihazda bir kez,
 * buluttaki liste için de bir kez yapılır; sonrasında yapılan bilinçli değişikliklere dokunulmaz.
 * Eski işlemlerdeki değerler silinmez (formda düzenlerken seçili olarak görünür).
 */
import { DEFAULT_POI_TIMEFRAMES, DEFAULT_PREMIUM_DISCOUNTS, LEGACY_POI_TIMEFRAMES, LEGACY_PREMIUM_DISCOUNTS } from '../constants/constants';

export const STRATEGY_LISTS_FLAG = 'tj_strategy_lists_v1';
export const STRATEGY_LISTS_CLOUD_FLAG = 'tj_strategy_lists_v1_cloud';

const PLAN: Record<string, { next: readonly string[]; legacy: readonly string[] }> = {
  poiTimeframes: { next: DEFAULT_POI_TIMEFRAMES, legacy: LEGACY_POI_TIMEFRAMES },
  premiumDiscounts: { next: DEFAULT_PREMIUM_DISCOUNTS, legacy: LEGACY_PREMIUM_DISCOUNTS },
};
export const STRATEGY_LIST_NAMES = Object.keys(PLAN);

const key = (s: string) => s.trim().toLocaleLowerCase('tr');

/** Göç edilmiş liste; değişiklik yoksa (ya da liste göç kapsamında değilse) null */
export function migrateStrategyList(name: string, list: readonly string[]): string[] | null {
  const plan = PLAN[name];
  if (!plan) return null;
  const legacy = new Set(plan.legacy.map(key));
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (v: string) => {
    const k = key(v);
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push(v.trim());
  };
  plan.next.forEach(push);
  list.forEach((v) => {
    if (typeof v === 'string' && !legacy.has(key(v))) push(v);
  });
  const same = out.length === list.length && out.every((v, i) => v === list[i]);
  return same ? null : out;
}

/** Bayrak bir kez: ilk çağrı true döner ve bayrağı yazar (depolama kapalıysa göç yapılmaz) */
export function takeFlag(flag: string): boolean {
  try {
    if (localStorage.getItem(flag)) return false;
    localStorage.setItem(flag, '1');
    return true;
  } catch {
    return false;
  }
}
