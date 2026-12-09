/**
 * Model güncellemeleri (Aralık 2026), tanım listelerine cihazda ve bulutta birer kez uygulanır:
 * 1. POI Timeframe ve Confirmations stratejiye göre yenilendi: eski varsayılanlar (15M · Premium · Discount ·
 *    Equilibrium / OTE) çıkar, yeni varsayılanlar eklenir.
 * 2. Girdiler İngilizce ve CRT mumları tek "CRT": 1H (4H İçinde) / 1H(inFVG) POI Timeframe'den kalkar (bu işlemler 4H),
 *    Gap Yok / No Gap → SMT Sweep, 2. Giriş → 2nd Entry, CRT 01:00 / CRT 05:00 → CRT (VALUE_RENAMES).
 * Kullanıcının kendi eklediği değerler korunur. Eski işlemlerdeki değerler okunurken yeni ada çevrilir (tradeModel).
 */
import {
  DEFAULT_POI_TIMEFRAMES,
  DEFAULT_PREMIUM_DISCOUNTS,
  LEGACY_POI_TIMEFRAMES,
  LEGACY_PREMIUM_DISCOUNTS,
  VALUE_RENAMES,
} from '../constants/constants';

/** 1. adım (yeni varsayılanlar) ve 2. adım (yeniden adlandırma) bayrakları */
export const STRATEGY_LISTS_FLAG = 'tj_strategy_lists_v1';
export const STRATEGY_LISTS_CLOUD_FLAG = 'tj_strategy_lists_v1_cloud';
// v3: No Gap → SMT Sweep; v4: Seviye listesine FVG (yeniden adlandırma idempotent; önceki sürümü almış cihaz/bulut bir kez daha geçer)
export const LIST_RENAMES_FLAG = 'tj_strategy_lists_v4';
export const LIST_RENAMES_CLOUD_FLAG = 'tj_strategy_lists_v4_cloud';

const PLAN: Record<string, { next: readonly string[]; legacy: readonly string[] }> = {
  poiTimeframes: { next: DEFAULT_POI_TIMEFRAMES, legacy: LEGACY_POI_TIMEFRAMES },
  premiumDiscounts: { next: DEFAULT_PREMIUM_DISCOUNTS, legacy: LEGACY_PREMIUM_DISCOUNTS },
};
// v4: Seviye / Target listesine FVG (kullanıcı sonra silerse geri gelmez: bayrak bir kez)
const ENSURE: Record<string, readonly string[]> = { levels: ['FVG'] };
const RENAMES: Record<string, Record<string, string>> = {
  poiTimeframes: VALUE_RENAMES.poiTimeframe,
  premiumDiscounts: VALUE_RENAMES.confirmation,
  levels: VALUE_RENAMES.level,
};
/** Göçün dokunduğu tanım listeleri */
export const STRATEGY_LIST_NAMES = [...new Set([...Object.keys(PLAN), ...Object.keys(RENAMES)])];

const key = (s: string) => s.trim().toLocaleLowerCase('tr');

/**
 * Göç edilmiş liste; değişiklik yoksa (ya da liste göç kapsamında değilse) null.
 * `withDefaults`: 1. adım da uygulanır (o cihaz / bulut belgesi için daha önce uygulanmadıysa).
 */
export function migrateStrategyList(name: string, list: readonly string[], withDefaults = true, withRenames = true): string[] | null {
  const plan = withDefaults ? PLAN[name] : undefined;
  const renames = withRenames ? RENAMES[name] || {} : {};
  if (!plan && !RENAMES[name]) return null;
  const legacy = new Set((plan?.legacy || []).map(key));
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    const v = renames[key(raw)] ?? raw.trim();
    const k = key(v);
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push(v);
  };
  plan?.next.forEach(push);
  list.forEach((v) => {
    if (typeof v === 'string' && !legacy.has(key(v))) push(v);
  });
  if (withRenames) (ENSURE[name] || []).forEach(push);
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

/** Bu cihazda / bulutta yapılacak göç: null = yapılacak bir şey yok; aksi halde 1. adımın da uygulanıp uygulanmayacağı */
export function pendingListMigration(cloud: boolean): { withDefaults: boolean; withRenames: boolean } | null {
  const v1 = takeFlag(cloud ? STRATEGY_LISTS_CLOUD_FLAG : STRATEGY_LISTS_FLAG);
  const v2 = takeFlag(cloud ? LIST_RENAMES_CLOUD_FLAG : LIST_RENAMES_FLAG);
  return v1 || v2 ? { withDefaults: v1, withRenames: v2 } : null;
}
