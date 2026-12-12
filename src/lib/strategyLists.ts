/**
 * Model güncellemeleri (Aralık 2026), tanım listelerine cihazda ve bulutta birer kez uygulanır:
 * 1. POI Timeframe ve Confirmations stratejiye göre yenilendi: eski varsayılanlar (15M · Premium · Discount ·
 *    Equilibrium / OTE) çıkar, yeni varsayılanlar eklenir.
 * 2. Girdiler İngilizce ve CRT mumları tek "CRT": 1H (4H İçinde) / 1H(inFVG) POI Timeframe'den kalkar (bu işlemler 4H),
 *    Gap Yok / No Gap → SMT Sweep, 2. Giriş → 2nd Entry, CRT 01:00 / CRT 05:00 → CRT (VALUE_RENAMES).
 * 3. POI Timeframe formdan kalktı (bölge türetilir): gap'siz seviye işlemi artık Confirmations'taki "SMT Sweep" etiketi;
 *    FVG IN FVG Confirmations listesinden çıkar (eski işlemlerdeki etiketler kalır).
 * 4. Seviye ile Target ayrı listeler (splitSharedLevels): Seviye'den Asia H/L çıkar; Target listesi ortak listeden doğar.
 *    Bayraksız, durum tabanlı: kayıtta (cihaz / bulut belgesi) Target listesi yoksa uygulanır.
 * 5. SMT Sweep Seviye listesinden çıkar (v7): gap'siz işlemi yalnızca Confirmations'taki SMT Sweep etiketi işaretler.
 * Kullanıcının kendi eklediği değerler korunur. Eski işlemlerdeki değerler okunurken yeni ada çevrilir (tradeModel).
 */
import {
  DEFAULT_POI_TIMEFRAMES,
  DEFAULT_PREMIUM_DISCOUNTS,
  LEGACY_POI_TIMEFRAMES,
  LEGACY_PREMIUM_DISCOUNTS,
  VALUE_RENAMES,
  renameValue,
} from '../constants/constants';

/** 1. adım (yeni varsayılanlar) ve 2. adım (yeniden adlandırma) bayrakları */
export const STRATEGY_LISTS_FLAG = 'tj_strategy_lists_v1';
export const STRATEGY_LISTS_CLOUD_FLAG = 'tj_strategy_lists_v1_cloud';
// v3: No Gap → SMT Sweep; v4: Seviye listesine FVG (yeniden adlandırma idempotent; önceki sürümü almış cihaz/bulut bir kez daha geçer)
export const LIST_RENAMES_FLAG = 'tj_strategy_lists_v4';
export const LIST_RENAMES_CLOUD_FLAG = 'tj_strategy_lists_v4_cloud';
/** 3. adım bayrağı (v5): Confirmations'a SMT Sweep, FVG IN FVG çıkar */
export const SMT_SWEEP_LIST_FLAG = 'tj_strategy_lists_v5';
export const SMT_SWEEP_LIST_CLOUD_FLAG = 'tj_strategy_lists_v5_cloud';
/** 5. adım bayrağı (v7): Seviye listesinden SMT Sweep çıkar */
export const LEVEL_CLEANUP_FLAG = 'tj_strategy_lists_v7';
export const LEVEL_CLEANUP_CLOUD_FLAG = 'tj_strategy_lists_v7_cloud';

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
// v5: eklenecek / çıkacak etiketler (kullanıcı sonra değiştirirse bu cihazda geri alınmaz: bayrak bir kez)
const TAG_UPDATES: Record<string, { add: readonly string[]; remove: readonly string[] }> = {
  premiumDiscounts: { add: ['SMT Sweep'], remove: ['FVG IN FVG'] },
};
// v7: Seviye listesinden çıkacaklar (gap'siz işlem Confirmations'taki SMT Sweep ile; kullanıcı sonra eklerse dokunulmaz)
const LEVEL_CLEANUP: Record<string, readonly string[]> = { levels: ['SMT Sweep'] };
/** Göçün dokunduğu tanım listeleri */
export const STRATEGY_LIST_NAMES = [
  ...new Set([...Object.keys(PLAN), ...Object.keys(RENAMES), ...Object.keys(TAG_UPDATES), ...Object.keys(LEVEL_CLEANUP)]),
];

// Türkçe küçük harfte "I" → "ı" olur: "FVG IN FVG" ile "FVG in FVG" aynı sayılsın diye ı → i
const key = (s: string) => s.trim().toLocaleLowerCase('tr').replace(/ı/g, 'i');

/**
 * Göç edilmiş liste; değişiklik yoksa (ya da liste göç kapsamında değilse) null.
 * `withDefaults` / `withRenames` / `withTagUpdates` / `withLevelCleanup`: 1., 2., 3. ve 5. adım (o cihaz / bulut belgesi
 * için daha önce uygulanmadıysa).
 */
export function migrateStrategyList(
  name: string,
  list: readonly string[],
  withDefaults = true,
  withRenames = true,
  withTagUpdates = true,
  withLevelCleanup = true,
): string[] | null {
  const plan = withDefaults ? PLAN[name] : undefined;
  const renames = withRenames ? RENAMES[name] || {} : {};
  const tags = withTagUpdates ? TAG_UPDATES[name] : undefined;
  const cleanup = withLevelCleanup ? LEVEL_CLEANUP[name] : undefined;
  if (!plan && !RENAMES[name] && !tags && !cleanup) return null;
  const legacy = new Set([...(plan?.legacy || []), ...(tags?.remove || []), ...(cleanup || [])].map(key));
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
  tags?.add.forEach(push);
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

/** Bu cihazda / bulutta yapılacak göç: null = yapılacak bir şey yok; aksi halde hangi adımların uygulanacağı */
export function pendingListMigration(
  cloud: boolean,
): { withDefaults: boolean; withRenames: boolean; withTagUpdates: boolean; withLevelCleanup: boolean } | null {
  const v1 = takeFlag(cloud ? STRATEGY_LISTS_CLOUD_FLAG : STRATEGY_LISTS_FLAG);
  const v2 = takeFlag(cloud ? LIST_RENAMES_CLOUD_FLAG : LIST_RENAMES_FLAG);
  const v5 = takeFlag(cloud ? SMT_SWEEP_LIST_CLOUD_FLAG : SMT_SWEEP_LIST_FLAG);
  const v7 = takeFlag(cloud ? LEVEL_CLEANUP_CLOUD_FLAG : LEVEL_CLEANUP_FLAG);
  return v1 || v2 || v5 || v7 ? { withDefaults: v1, withRenames: v2, withTagUpdates: v5, withLevelCleanup: v7 } : null;
}

/* ---------------- 4. adım: Seviye / Target ayrımı ---------------- */

const ASIA = 'Asia H/L';
const SMT_SWEEP = 'SMT Sweep';
const LRLR = 'LRLR';

/** Ortak listedeki değerler eski adlardan arındırılmış ve tekrarsız (CRT 01:00 → CRT) */
function cleanShared(shared: readonly unknown[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  shared.forEach((raw) => {
    if (typeof raw !== 'string') return;
    const v = renameValue('level', raw.trim());
    const k = key(v);
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push(v);
  });
  return out;
}

/**
 * Seviye ve Target eskiden tek listeyi paylaşıyordu. Ayrılırken:
 * - Seviye: Asia H/L çıkar (seviye değil, reversal'ın ön koşulu); SMT Sweep de çıkar (gap'siz işlem Confirmations'ta).
 * - Target: ortak liste olduğu gibi (Asia H/L ilk hedef; yoksa başa eklenir), SMT Sweep çıkar, LRLR eklenir (FVG'den önce).
 * Kullanıcının sırası ve kendi eklediği değerler korunur.
 */
export function splitSharedLevels(shared: readonly unknown[]): { levels: string[]; targets: string[] } {
  const base = cleanShared(shared);
  const levels = base.filter((v) => key(v) !== key(ASIA) && key(v) !== key(SMT_SWEEP));
  const targets = base.filter((v) => key(v) !== key(SMT_SWEEP));
  if (!targets.some((v) => key(v) === key(ASIA))) targets.unshift(ASIA);
  if (!targets.some((v) => key(v) === key(LRLR))) {
    const fvg = targets.findIndex((v) => key(v) === 'fvg');
    if (fvg >= 0) targets.splice(fvg, 0, LRLR);
    else targets.push(LRLR);
  }
  return { levels, targets };
}

