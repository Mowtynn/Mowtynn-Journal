/**
 * Kurulum alanlarının doluluğu: analizlerin dayandığı form girdileri (formdaki sırayla).
 * Veri eksiği panosu (Asia Edge Lab) ve Ana Panel'deki boş alan hatırlatması aynı listeyi kullanır.
 */
import type { DefinitionTitles, Trade } from '../types';
import { cleanDefinitionTitleString } from '../constants/constants';
import { tradeConfirmations } from './tradeModel';

export interface SetupField {
  field: string;
  /** Varsayılan başlık */
  label: string;
  /** Tanımlamalar'da değiştirilebilen başlığın anahtarı */
  titleKey: keyof DefinitionTitles;
  filled: (t: Trade) => boolean;
}

export const SETUP_FIELDS: readonly SetupField[] = [
  { field: 'asiaRange', label: 'Asia Range', titleKey: 'asiaRange', filled: (t) => !!t.asiaRange },
  { field: 'trend', label: 'İşlem Tipi', titleKey: 'trendTypes', filled: (t) => !!t.trend },
  { field: 'sweepTime', label: 'POI Sweep Time', titleKey: 'sweepTime', filled: (t) => !!t.sweepTime },
  { field: 'session', label: 'Session', titleKey: 'sessions', filled: (t) => !!t.session },
  { field: 'poiTimeframe', label: 'POI Timeframe', titleKey: 'poiTimeframes', filled: (t) => !!t.poiTimeframe },
  { field: 'premiumDiscount', label: 'Confirmations', titleKey: 'premiumDiscounts', filled: (t) => tradeConfirmations(t).length > 0 },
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

export function summarizeIncomplete(trades: readonly Trade[]): IncompleteSummary {
  const counts = new Array<number>(SETUP_FIELDS.length).fill(0);
  const list: Trade[] = [];
  for (const t of trades) {
    let missing = false;
    SETUP_FIELDS.forEach((f, i) => {
      if (!f.filled(t)) {
        counts[i]++;
        missing = true;
      }
    });
    if (missing) list.push(t);
  }
  // Eşit zamanlı işlemlerde kimlik sırası: liste saklanma sırasına bağlı kalmaz
  list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0) || a.id.localeCompare(b.id));
  const byField = SETUP_FIELDS.map((field, i) => ({ field, count: counts[i] })).filter((x) => x.count > 0);
  return { trades: list, byField };
}
