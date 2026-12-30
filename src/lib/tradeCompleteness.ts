/**
 * Kurulum alanlarının doluluğu: analizlerin dayandığı form girdileri (formdaki sırayla). Ana Panel'deki boş alan hatırlatması
 * bunlardan yalnızca zorunlu olanlara bakar.
 */
import type { DefinitionTitles, Trade } from '../types';
import { cleanDefinitionTitleString } from '../constants/constants';
import { trendOf } from './market/stored';
import { asksEntryClock } from './tradeModel';

export interface SetupField {
  field: string;
  /** Varsayılan başlık */
  label: string;
  /** Tanımlamalar'da değiştirilebilen başlığın anahtarı */
  titleKey: keyof DefinitionTitles;
  filled: (t: Trade) => boolean;
  /** Alan bu işlemde soruldu mu (yoksa tüm işlemlerde sorulur): sorulmadıysa boş olması eksik sayılmaz */
  asked?: (t: Trade) => boolean;
}

export const SETUP_FIELDS: readonly SetupField[] = [
  { field: 'trend', label: 'İşlem Tipi', titleKey: 'trendTypes', filled: (t) => !!trendOf(t) },
  { field: 'entryClock', label: 'Giriş Saati', titleKey: 'entryClock', filled: (t) => !!t.entryNy, asked: asksEntryClock },
  { field: 'session', label: 'Session', titleKey: 'sessions', filled: (t) => !!t.session },
];

/** Alanın ekranda görünen başlığı: kullanıcının verdiği başlık, yoksa varsayılan */
export const setupFieldTitle = (f: Pick<SetupField, 'label' | 'titleKey'>, titles?: DefinitionTitles): string =>
  cleanDefinitionTitleString(titles?.[f.titleKey]) || f.label;

export interface IncompleteSummary {
  /** En az bir kurulum alanı boş işlemler, en yeni önce */
  trades: Trade[];
  /** Alan başına boş işlem sayısı (form sırasıyla, yalnızca boşu olan alanlar) */
  byField: Array<{ field: SetupField; count: number }>;
}

/**
 * Boş alan özeti. `fields` verilirse yalnızca onlara bakılır (Ana Panel hatırlatması zorunlu alanları verir:
 * isteğe bağlı alan boş kaldı diye işlem "eksik" sayılmaz).
 */
export function summarizeIncomplete(trades: readonly Trade[], fields: readonly SetupField[] = SETUP_FIELDS): IncompleteSummary {
  const counts = new Array<number>(fields.length).fill(0);
  const list: Trade[] = [];
  for (const t of trades) {
    let missing = false;
    fields.forEach((f, i) => {
      if (!f.filled(t) && (f.asked?.(t) ?? true)) {
        counts[i]++;
        missing = true;
      }
    });
    if (missing) list.push(t);
  }
  // Eşit zamanlı işlemlerde kimlik sırası: liste saklanma sırasına bağlı kalmaz
  list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0) || a.id.localeCompare(b.id));
  const byField = fields.map((field, i) => ({ field, count: counts[i] })).filter((x) => x.count > 0);
  return { trades: list, byField };
}
