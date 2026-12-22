import { Trade } from '../types';
import { byEntryTime } from './tradeModel';
import { edgeFromR, EdgeStats, hourBucket30, hourBucket1h, tradeOfDayBucket, indexTradeOrder, prevTradeBucket, streakBeforeBucket, ddStateBucket, dayClusterKey } from './asiaAnalytics';
import { entryNyClock, getTradeNyWeekday, getSweepSide, WEEKDAY_NAMES_TR } from './tradingTime';
import { EDGE_PROOF_MIN, MIN_SAMPLE } from './sampleSize';
import { driftFromR, type EdgeDrift } from './edgeDrift';

/**
 * Kurulum karnesi: işlemleri seçilen boyutların birleşimine (ör. İşlem Tipi + Session)
 * göre "kurulum" olarak gruplar; her kurulumun R karnesini ve güven aralığına dayalı hükmünü verir.
 */

export type SetupDimension =
  | 'trend'
  | 'session'
  | 'entryHour1h'
  | 'entryHour'
  | 'asset'
  | 'type'
  | 'weekday'
  | 'tradeOfDay'
  | 'prevTrade'
  | 'streakBefore'
  | 'ddState'
  | 'sweptSide'
  | 'asiaRange';

export const SETUP_DIMENSIONS: { id: SetupDimension; label: string }[] = [
  { id: 'trend', label: 'İşlem Tipi' },
  { id: 'session', label: 'Session' },
  { id: 'entryHour1h', label: 'Giriş Saati (NY, 1 saat)' },
  { id: 'entryHour', label: 'Giriş Saati (NY, 30 dk)' },
  { id: 'asset', label: 'Parite' },
  { id: 'type', label: 'Yön' },
  { id: 'weekday', label: 'Gün' },
  { id: 'tradeOfDay', label: 'Günün İşlemi' },
  { id: 'prevTrade', label: 'Gün İçi Önceki İşlem' },
  { id: 'streakBefore', label: 'Önceki Sonuç Serisi' },
  { id: 'ddState', label: 'Hesap Durumu (Zirveye Göre)' },
  { id: 'sweptSide', label: 'Süpürülen Asia Tarafı' },
  { id: 'asiaRange', label: 'Asia Range' },
];

/**
 * Varsayılan "kurulum" tanımı: İşlem Tipi (Reversal / Continuation) · Session. Formdaki iki kurulum girdisi bunlar;
 * Kurulum Karnesi'nde boyutlar elle değiştirilebilir.
 */
export const DEFAULT_SETUP_DIMENSIONS: SetupDimension[] = ['trend', 'session'];
/** Bu sayıdan az işlemli kurulumlara hüküm verilmez */
export const SETUP_MIN_SAMPLE = MIN_SAMPLE;
export const UNSPECIFIED = 'Belirtilmemiş';

export type SetupVerdict = 'EDGE' | 'PROMISING' | 'WEAK' | 'LEAK' | 'LOW_SAMPLE';

export interface SetupRow {
  key: string;
  labels: string[];          // boyut sırasıyla değerler
  edge: EdgeStats;
  verdict: SetupVerdict;
  /** Sıralama puanı: beklenti, örneklem küçükse sıfıra doğru çekilir */
  score: number;
  lastAt: number;
  /** Son 10 işlem ↔ öncesi (en az 20 işlemli kurulumlarda) */
  drift: EdgeDrift;
}

/** Boyutun ekranda görünen adı */
export function dimensionLabel(d: SetupDimension): string {
  return SETUP_DIMENSIONS.find((x) => x.id === d)?.label || d;
}

export function dimensionValue(t: Trade, d: SetupDimension): string {
  switch (d) {
    case 'entryHour':
      return hourBucket30(entryNyClock(t)) ?? UNSPECIFIED;
    case 'entryHour1h':
      return hourBucket1h(entryNyClock(t)) ?? UNSPECIFIED;
    case 'sweptSide': {
      // Yalnızca Reversal işlemlerde: short → Asia High, long → Asia Low (Continuation'da anlamsız)
      const side = getSweepSide(t);
      return side === 'HIGH' ? 'Asia High' : side === 'LOW' ? 'Asia Low' : UNSPECIFIED;
    }
    case 'tradeOfDay':
      return tradeOfDayBucket(t) ?? UNSPECIFIED;
    case 'prevTrade':
      return prevTradeBucket(t) ?? UNSPECIFIED;
    case 'streakBefore':
      return streakBeforeBucket(t) ?? UNSPECIFIED;
    case 'ddState':
      return ddStateBucket(t) ?? UNSPECIFIED;
    case 'weekday': {
      const d = getTradeNyWeekday(t);
      return Number.isInteger(d) ? WEEKDAY_NAMES_TR[d] : UNSPECIFIED;
    }
    case 'type':
      return t.type === 'SHORT' ? 'Short' : 'Long';
    default: {
      const v = (t as unknown as Record<string, unknown>)[d];
      return typeof v === 'string' && v.trim() ? v.trim() : UNSPECIFIED;
    }
  }
}

export function verdictFor(e: EdgeStats, minSample = SETUP_MIN_SAMPLE): SetupVerdict {
  if (e.n < minSample) return 'LOW_SAMPLE';
  if (e.expLo > 0) return e.n >= EDGE_PROOF_MIN ? 'EDGE' : 'PROMISING';
  if (e.expHi < 0) return 'LEAK';
  return e.expectancy > 0 ? 'PROMISING' : 'WEAK';
}

/**
 * Bulgunun güveni (tek kaynak): olumlu bulgu ancak %95 aralığın alt sınırı sıfırın üstünde VE en az
 * EDGE_PROOF_MIN işlemle "kesin" sayılır; olumsuz bulgu (sızıntı) aralığın üst sınırı sıfırın altındaysa
 * örneklem büyüklüğünü beklemeden kesindir. Geri kalan her şey "erken sinyal"dir.
 */
type SignalStrength = 'CONFIRMED' | 'EARLY';
export function signalStrength(e: Pick<EdgeStats, 'n' | 'expLo' | 'expHi' | 'expectancy'>): SignalStrength {
  if (e.expectancy > 0) return e.n >= EDGE_PROOF_MIN && e.expLo > 0 ? 'CONFIRMED' : 'EARLY';
  if (e.expectancy < 0) return e.n > 1 && e.expHi < 0 ? 'CONFIRMED' : 'EARLY';
  return 'EARLY';
}

interface ScorecardOptions {
  minSample?: number;
  /** Tüm boyutları "Belirtilmemiş" olan grubu dahil et (varsayılan: hayır) */
  includeUnspecified?: boolean;
}

interface ScorecardResult {
  rows: SetupRow[];          // puana göre azalan
  total: number;             // gruplanan işlem sayısı
  unspecifiedCount: number;  // hiçbir boyutu girilmemiş işlem sayısı
}

/** Değeri işlemlerin sırasından türetilen boyutlar (indexTradeOrder gerekir) */
export const ORDER_DIMS = new Set<SetupDimension>(['tradeOfDay', 'prevTrade', 'streakBefore', 'ddState']);

export function buildSetupScorecard(trades: Trade[], dims: SetupDimension[], options: ScorecardOptions = {}): ScorecardResult {
  const minSample = options.minSample ?? SETUP_MIN_SAMPLE;
  const useDims = dims.length ? dims : DEFAULT_SETUP_DIMENSIONS;
  const groups = new Map<string, { labels: string[]; rs: number[]; st: Trade['status'][]; days: string[]; lastAt: number }>();
  let unspecifiedCount = 0;
  let total = 0;

  // R sırası için kronolojik
  const sorted = [...trades].sort(byEntryTime);
  if (useDims.some((d) => ORDER_DIMS.has(d))) indexTradeOrder(sorted);
  for (const t of sorted) {
    if (typeof t.rr !== 'number' || !Number.isFinite(t.rr)) continue;
    const labels = useDims.map((d) => dimensionValue(t, d));
    const allUnspecified = labels.every((l) => l === UNSPECIFIED);
    if (allUnspecified) {
      unspecifiedCount++;
      if (!options.includeUnspecified) continue;
    }
    total++;
    const key = labels.join(' | ');
    const g = groups.get(key) || { labels, rs: [], st: [], days: [], lastAt: 0 };
    g.rs.push(t.rr);
    g.st.push(t.status);
    g.days.push(dayClusterKey(t));
    g.lastAt = Math.max(g.lastAt, t.createdAt);
    groups.set(key, g);
  }

  const rows: SetupRow[] = [...groups.entries()].map(([key, g]) => {
    const edge = edgeFromR(g.rs, g.st, g.days);
    const score = (edge.expectancy * edge.n) / (edge.n + minSample);
    return { key, labels: g.labels, edge, verdict: verdictFor(edge, minSample), score, lastAt: g.lastAt, drift: driftFromR(g.rs, g.st, 10, 20) };
  });
  rows.sort((a, b) => b.score - a.score || b.edge.n - a.edge.n || a.key.localeCompare(b.key, 'tr'));
  return { rows, total, unspecifiedCount };
}
