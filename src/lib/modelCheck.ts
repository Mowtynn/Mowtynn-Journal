/**
 * Model Kontrolü: 100 işlemde verilecek strateji kararlarının verisi, soru başına tek tablo.
 * Kural koymaz; yalnızca kullanıcının girdilerini gruplar (işlem tipi, giriş saati, session, parite).
 * Hüküm, kurulum karnesindeki aynı kuraldan gelir (beklentinin %95 güven aralığı).
 */
import type { Trade } from '../types';
import { edgeFromR, hourBucketOrder, type EdgeStats } from './asiaAnalytics';
import { dimensionValue, verdictFor, UNSPECIFIED, type SetupDimension, type SetupVerdict } from './setupScorecard';
import { byEntryTime } from './tradeModel';
import { nyHourInTr } from './tradingTime';

/** Kararların verileceği işlem sayısı */
export const MODEL_CHECK_TARGET = 100;

export interface ModelRow {
  label: string;
  /** Değerin yanında küçük bilgi (giriş saatinde Türkiye karşılığı) */
  hint?: string;
  edge: EdgeStats;
  verdict: SetupVerdict;
  trades: Trade[];
}

export interface ModelQuestion {
  id: 'trend' | 'hour' | 'session' | 'asset';
  title: string;
  question: string;
  rows: ModelRow[];
  /** Bu soru için alanı boş işlem sayısı */
  unspecified: number;
}

/** `rank`: satırların bilinen sırası (küçük önce); verilmezse işlem sayısına göre */
function group(trades: Trade[], dim: SetupDimension, rank: (label: string) => number = () => 0): { rows: ModelRow[]; unspecified: number } {
  const map = new Map<string, Trade[]>();
  let unspecified = 0;
  trades.forEach((t) => {
    const v = dimensionValue(t, dim);
    if (v === UNSPECIFIED) {
      unspecified++;
      return;
    }
    const list = map.get(v);
    if (list) list.push(t);
    else map.set(v, [t]);
  });
  const rows = [...map.entries()]
    .map(([label, list]) => {
      const edge = edgeFromR(list.map((t) => Number(t.rr) || 0), list.map((t) => t.status));
      return { label, edge, verdict: verdictFor(edge), trades: list };
    })
    .sort((a, b) => rank(a.label) - rank(b.label) || b.edge.n - a.edge.n || a.label.localeCompare(b.label, 'tr'));
  return { rows, unspecified };
}

const TREND_ORDER = ['continuation', 'reversal'];
const trendRank = (label: string) => {
  const i = TREND_ORDER.indexOf(label.toLocaleLowerCase('en'));
  return i < 0 ? TREND_ORDER.length : i;
};

/** İşlemler (kapanmış; R girilmiş) için karar soruları */
export function buildModelCheck(input: readonly Trade[], now: number = Date.now()): ModelQuestion[] {
  const trades = input.filter((t) => Number.isFinite(Number(t.rr))).slice().sort(byEntryTime);
  const hour = group(trades, 'entryHour1h', hourBucketOrder);
  return [
    { id: 'trend', title: 'İşlem tipi', question: 'Continuation mı, reversal mı?', ...group(trades, 'trend', trendRank) },
    // Saatler NY (CRT ve session'lar yıl boyu aynı NY saatinde); yanında bugünkü Türkiye karşılığı
    {
      id: 'hour',
      title: 'Giriş saati',
      question: 'Hangi saatte girdiğin işlemler kazandırıyor? (New York saati)',
      unspecified: hour.unspecified,
      rows: hour.rows.map((r) => ({ ...r, hint: nyHourInTr(r.label, now) })),
    },
    { id: 'session', title: 'Session', question: 'Hangi session kalmalı?', ...group(trades, 'session') },
    { id: 'asset', title: 'Parite', question: 'Hangi parite kalmalı?', ...group(trades, 'asset') },
  ];
}
