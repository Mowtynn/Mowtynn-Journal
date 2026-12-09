import type { Trade } from '../types';
import { tradeConfirmations } from './tradeModel';

/**
 * Zorunlu alan ayarı: tam kayıtta (Hızlı Kayıt hariç) boş bırakılamayacak alanlar.
 * Parite, yön, sonuç / R ve hesap her zaman zorunludur; burada analizleri besleyen ek alanlar seçilir.
 * Session zorunlu değildir: POI Sweep saatinden otomatik gelir (formda değiştirilebilir).
 */
export const REQUIRABLE_FIELDS = [
  { id: 'asiaRange', label: 'Asia Range', missing: (t: Partial<Trade>) => !t.asiaRange },
  { id: 'sweepTime', label: 'POI Sweep Time', missing: (t: Partial<Trade>) => !t.sweepTime },
  { id: 'poiTimeframe', label: 'POI Timeframe', missing: (t: Partial<Trade>) => !t.poiTimeframe },
  { id: 'trend', label: 'İşlem Tipi', missing: (t: Partial<Trade>) => !t.trend },
  { id: 'premiumDiscount', label: 'Confirmations', missing: (t: Partial<Trade>) => tradeConfirmations(t).length === 0 },
] as const;

export type RequirableField = (typeof REQUIRABLE_FIELDS)[number]['id'];

/** Varsayılan: POI Sweep saati, POI zaman dilimi ve işlem tipi (Asia Range isteğe bağlı) */
export const DEFAULT_REQUIRED_FIELDS: RequirableField[] = [
  'sweepTime', 'poiTimeframe', 'trend',
];
/** Eski varsayılan (Aralık 2026 öncesi): bu liste kayıtlıysa bir kez yeni varsayılana geçilir */
const LEGACY_DEFAULT: RequirableField[] = ['asiaRange', 'sweepTime'];
const MIGRATED_KEY = 'tj_required_fields_v2';

const KEY = 'tj_required_fields';

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Kayıtlı liste eski varsayılansa yeni varsayılan döner (bir kez; sonra kullanıcının seçimi aynen korunur) */
function migrateLegacy(list: RequirableField[]): RequirableField[] {
  try {
    if (localStorage.getItem(MIGRATED_KEY)) return list;
    localStorage.setItem(MIGRATED_KEY, '1');
  } catch {
    return list;
  }
  if (!sameSet(list, LEGACY_DEFAULT)) return list;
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
      if (Array.isArray(v)) return migrateLegacy(v.filter((x): x is RequirableField => ids.includes(x)));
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
  let clean = list.filter((x): x is RequirableField => typeof x === 'string' && ids.includes(x));
  // Buluttaki kayıt hâlâ eski varsayılansa bu cihazda bir kez yeni varsayılana geçilir (geçiş bulutu da günceller)
  try {
    if (!localStorage.getItem(MIGRATED_KEY + '_cloud') && sameSet(clean, LEGACY_DEFAULT)) {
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
