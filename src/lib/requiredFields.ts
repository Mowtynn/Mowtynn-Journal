import type { Trade } from '../types';
import { hasSmtSweep, tradeConfirmations } from './tradeModel';

/**
 * Zorunlu alan ayarı: tam kayıtta (Hızlı Kayıt hariç) boş bırakılamayacak alanlar.
 * Parite, yön, sonuç / R ve hesap her zaman zorunludur; burada analizleri besleyen ek alanlar seçilir.
 * Session zorunlu değildir: POI Sweep saatinden otomatik gelir (formda değiştirilebilir).
 */
export const REQUIRABLE_FIELDS = [
  { id: 'trend', label: 'İşlem Tipi', missing: (t: Partial<Trade>) => !t.trend },
  // Gap'siz SMT işleminde (Confirmations'ta SMT Sweep) Seviye boş kalabilir: Asia high/low'un kendisinde dönüş
  { id: 'level', label: 'Seviye', missing: (t: Partial<Trade>) => !t.level && !hasSmtSweep(t) },
  { id: 'sweepTime', label: 'POI Sweep Time', missing: (t: Partial<Trade>) => !t.sweepTime },
  { id: 'target', label: 'Target', missing: (t: Partial<Trade>) => !t.target },
  { id: 'premiumDiscount', label: 'Confirmations', missing: (t: Partial<Trade>) => tradeConfirmations(t).length === 0 },
] as const;

export type RequirableField = (typeof REQUIRABLE_FIELDS)[number]['id'];

/**
 * Varsayılan: İşlem Tipi, Seviye ve POI Sweep saati (edge analizinin dayandığı alanlar; POI bölgesi İşlem Tipi ve
 * SMT Sweep etiketinden türetilir). Target ve Confirmations isteğe bağlı. POI Timeframe formdan kalktı: kayıtlı
 * listelerdeki kimliği okunurken düşer.
 */
export const DEFAULT_REQUIRED_FIELDS: RequirableField[] = [
  'trend', 'level', 'sweepTime',
];
/** Eski varsayılanlar: bunlardan biri kayıtlıysa bir kez yeni varsayılana geçilir (kullanıcının özel seçimi korunur) */
const LEGACY_DEFAULTS: string[][] = [
  ['asiaRange', 'sweepTime'],
  ['sweepTime', 'poiTimeframe', 'trend'],
];
const MIGRATED_KEY = 'tj_required_fields_v3';

const KEY = 'tj_required_fields';

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
const isLegacy = (list: readonly string[]) => LEGACY_DEFAULTS.some((d) => sameSet(list, d));

/** Kayıtlı liste eski varsayılansa yeni varsayılan döner (bir kez; sonra kullanıcının seçimi aynen korunur) */
function migrateLegacy(list: string[]): string[] {
  try {
    if (localStorage.getItem(MIGRATED_KEY)) return list;
    localStorage.setItem(MIGRATED_KEY, '1');
  } catch {
    return list;
  }
  if (!isLegacy(list)) return list;
  const next = [...DEFAULT_REQUIRED_FIELDS];
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    // Buluta da yazılsın (ayar kancası bu olayı dinler)
    window.setTimeout(() => window.dispatchEvent(new Event(REQUIRED_FIELDS_EVENT)), 0);
  } catch {
    /* yok say */
  }
  return next;
}
export const REQUIRED_FIELDS_EVENT = 'tj_required_fields_updated';

export function loadRequiredFields(): RequirableField[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const ids = REQUIRABLE_FIELDS.map((f) => f.id as string);
      const v = JSON.parse(raw);
      // Eski varsayılan kontrolü ham listede (kaldırılan alan kimlikleri dahil), sonra yalnızca geçerli kimlikler
      if (Array.isArray(v)) return migrateLegacy(v.filter((x): x is string => typeof x === 'string')).filter((x): x is RequirableField => ids.includes(x));
    }
  } catch {
    /* depolama yoksa varsayılan */
  }
  return DEFAULT_REQUIRED_FIELDS;
}

export function saveRequiredFields(list: RequirableField[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    window.dispatchEvent(new Event(REQUIRED_FIELDS_EVENT));
  } catch {
    /* yok say */
  }
}

/** Tam kayıtta eksik kalan zorunlu alanların adları */
export function missingRequired(t: Partial<Trade>, required: RequirableField[] = loadRequiredFields()): string[] {
  return REQUIRABLE_FIELDS.filter((f) => required.includes(f.id) && f.missing(t)).map((f) => f.label);
}

/** Buluttan gelen ayar: geçerli kimlikler cihaza yazılır (değişiklik olayı tetiklenmez) */
export function applyRequiredFieldsFromCloud(list: unknown[]): void {
  const ids = REQUIRABLE_FIELDS.map((f) => f.id as string);
  const strs = list.filter((x): x is string => typeof x === 'string');
  let clean = strs.filter((x): x is RequirableField => ids.includes(x));
  // Buluttaki kayıt hâlâ eski varsayılansa bu cihazda bir kez yeni varsayılana geçilir (geçiş bulutu da günceller)
  try {
    if (!localStorage.getItem(MIGRATED_KEY + '_cloud') && isLegacy(strs)) {
      localStorage.setItem(MIGRATED_KEY + '_cloud', '1');
      clean = [...DEFAULT_REQUIRED_FIELDS];
      window.setTimeout(() => window.dispatchEvent(new Event(REQUIRED_FIELDS_EVENT)), 0);
    } else {
      localStorage.setItem(MIGRATED_KEY + '_cloud', '1');
    }
  } catch {
    /* yok say */
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(clean));
  } catch {
    /* yok say */
  }
}
