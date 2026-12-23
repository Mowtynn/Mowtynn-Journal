/**
 * Uygulama kayıtlarının cihaz (localStorage) ve bulut (Firestore) biçimi: anahtarlar, güvenli okuma,
 * buluta yazmadan önce temizleme ve yedekten gelen ayarların doğrulanması. Saf fonksiyonlar; React'e
 * ve Firebase'e bağlı değildir (testlerde doğrudan sınanır).
 */
import type { DefinitionTitles, Payout } from '../types';
import { sanitizeDefinitionTitles } from '../constants/constants';
import { payoutsFromLegacyAccounts, sanitizePayouts } from './payouts';
import { toCurrentFields, type RequirableField } from './requiredFields';
import { splitSharedLevels } from './strategyLists';

/** Cihazdaki kayıt anahtarları (işlem / not / haftalık değerlendirme) */
export const TRADES_KEY = 'trading_journal_db';
export const NOTES_KEY = 'trading_journal_notes';
export const JOURNALS_KEY = 'trading_journal_journals';
export const RECORD_KEYS = [TRADES_KEY, NOTES_KEY, JOURNALS_KEY] as const;

/** Cihazdaki işlem/not/değerlendirme verisinin hangi hesaba ait olduğu (hesaplar arası karışmayı önler) */
export const DATA_OWNER_KEY = 'tj_data_owner';

/** Tanım listeleri: ayar belgesindeki alan ↔ cihazdaki anahtar */
export const DEFINITION_LIST_KEYS = {
  sessions: 'trading_sessions_list',
  assets: 'trading_assets_list',
  trendTypes: 'trading_trend_types_list',
  poiTimeframes: 'trading_poi_timeframes_list',
  premiumDiscounts: 'trading_premium_discounts_list',
  levels: 'trading_levels_list',
  // Target, Seviye'den ayrı liste (Aralık 2026); önceden iki alan Seviye listesini paylaşıyordu
  targets: 'trading_targets_list',
} as const;
export type DefinitionListName = keyof typeof DEFINITION_LIST_KEYS;
export const DEFINITION_LIST_NAMES = Object.keys(DEFINITION_LIST_KEYS) as DefinitionListName[];
export const DEFINITION_TITLES_KEY = 'trading_definition_titles';

/** Bulutta eksikse ilk senkronda cihazdan tamamlanan ayar listeleri (zorunlu alanlar dahil) */
export const SETTINGS_LIST_KEYS: [string, string][] = [
  ...DEFINITION_LIST_NAMES.map((name): [string, string] => [name, DEFINITION_LIST_KEYS[name]]),
  ['requiredFields', 'tj_required_fields'],
];

/** localStorage'daki dizi kaydını güvenle okur: yoksa ya da bozuksa null. Her anahtar ayrı; biri bozuksa diğerleri etkilenmez. */
export const readStoredArray = (key: string): unknown[] | null => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
};

export const onlyStrings = (v: readonly unknown[]): string[] => v.filter((x): x is string => typeof x === 'string');

/** Firestore tanımsız alanı ve NaN'ı kabul etmez: iç içe nesneler ve dizilerdeki nesneler dahil temizlenir */
export const cleanForFirestore = <T extends Record<string, any>>(obj: T): T => {
  const result: any = {};
  for (const key in obj) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
    const val = obj[key];
    if (val === undefined || typeof val === 'function') continue;
    if (typeof val === 'number' && isNaN(val)) continue;
    if (Array.isArray(val)) {
      result[key] = val
        .filter((v) => v !== undefined && !(typeof v === 'number' && isNaN(v)))
        .map((v) => (v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v) ? cleanForFirestore(v) : v));
    } else if (val && typeof val === 'object' && !((val as any) instanceof Date)) {
      result[key] = cleanForFirestore(val);
    } else {
      result[key] = val;
    }
  }
  return result;
};

export interface ImportedSettings {
  sessions?: string[];
  assets?: string[];
  trendTypes?: string[];
  premiumDiscounts?: string[];
  poiTimeframes?: string[];
  levels?: string[];
  targets?: string[];
  definitionTitles?: DefinitionTitles;
  requiredFields?: RequirableField[];
  payouts?: Payout[];
}

/** Yedekteki ayarları yalnızca bilinen alanlarla ve doğrulanmış biçimde alır (bozuk/yabancı alanlar buluta yazılmaz) */
export const sanitizeImportedSettings = (raw: unknown): ImportedSettings | null => {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw as Record<string, unknown>;
  const strList = (v: unknown): string[] | undefined => {
    if (!Array.isArray(v)) return undefined;
    const out: string[] = [];
    v.forEach((x) => {
      if (typeof x !== 'string') return;
      const t = x.trim();
      if (t && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t);
    });
    return out;
  };
  const out: ImportedSettings = {};
  DEFINITION_LIST_NAMES.forEach((k) => {
    const v = strList(src[k]);
    if (v) out[k] = v;
  });
  // Eski yedek: Seviye ve Target tek listeyi paylaşıyordu; yüklenirken iki listeye ayrılır (Seviye'ye Asia H/L dönmez)
  if (out.levels && !out.targets) Object.assign(out, splitSharedLevels(out.levels));
  if (src.definitionTitles && typeof src.definitionTitles === 'object') {
    out.definitionTitles = sanitizeDefinitionTitles(src.definitionTitles as Partial<DefinitionTitles>);
  }
  if (Array.isArray(src.requiredFields)) out.requiredFields = toCurrentFields(onlyStrings(src.requiredFields));
  // Payout'lar; eski yedeklerde yalnızca prop hesapları varsa içlerindeki payout'lar taşınır
  if (Array.isArray(src.payouts)) out.payouts = sanitizePayouts(src.payouts);
  else if (Array.isArray(src.propAccounts)) {
    const legacy = payoutsFromLegacyAccounts(src.propAccounts);
    if (legacy.length) out.payouts = legacy;
  }
  return Object.keys(out).length > 0 ? out : null;
};
