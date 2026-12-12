import { Trade } from '../types';
import { byEntryTime, tradeConfirmations } from './tradeModel';
import { edgeFromR, EdgeStats, sweepHourBucket, sweepHour1hBucket, tradeOfDayBucket, indexTradeOrder, prevTradeBucket, streakBeforeBucket, ddStateBucket, dayClusterKey } from './asiaAnalytics';
import { getTradeNyWeekday, getSweepSide, isReversalTrend, WEEKDAY_NAMES_TR } from './tradingTime';
import { EDGE_PROOF_MIN, MIN_SAMPLE } from './sampleSize';
import { driftFromR, type EdgeDrift } from './edgeDrift';

/**
 * Kurulum karnesi: işlemleri seçilen boyutların birleşimine (ör. Asia Range + İşlem Tipi + Session)
 * göre "kurulum" olarak gruplar; her kurulumun R karnesini ve güven aralığına dayalı hükmünü verir.
 */

/** Tek bir confirmation'ın varlığı (ör. "conf:SMT Divergence" → Var / Yok); Edge Özeti işlemlerdeki etiketlerden üretir */
export type ConfDimension = `conf:${string}`;

export type SetupDimension =
  | 'asiaRange'
  | 'sweptSide'
  | 'sweepHour'
  | 'sweepHour1h'
  | 'poiZone'
  | 'level'
  | 'target'
  | 'tradeOfDay'
  | 'prevTrade'
  | 'streakBefore'
  | 'ddState'
  | 'session'
  | 'premiumDiscount'
  | 'confCount'
  | 'trend'
  | 'weekday'
  | 'type'
  | 'asset'
  | ConfDimension;

export const SETUP_DIMENSIONS: { id: SetupDimension; label: string }[] = [
  { id: 'asiaRange', label: 'Asia Range' },
  { id: 'sweptSide', label: 'Süpürülen Asia Tarafı' },
  { id: 'sweepHour1h', label: 'POI Sweep Saati (NY, 1 saat)' },
  { id: 'sweepHour', label: 'POI Sweep Saati (NY, 30 dk)' },
  { id: 'level', label: 'Seviye' },
  { id: 'target', label: 'Target' },
  { id: 'poiZone', label: 'POI Bölgesi' },
  { id: 'tradeOfDay', label: 'Günün İşlemi' },
  { id: 'prevTrade', label: 'Gün İçi Önceki İşlem' },
  { id: 'streakBefore', label: 'Önceki Sonuç Serisi' },
  { id: 'ddState', label: 'Hesap Durumu (Zirveye Göre)' },
  { id: 'session', label: 'Session' },
  { id: 'premiumDiscount', label: 'Confirmations' },
  { id: 'confCount', label: 'Confirmation Sayısı' },
  { id: 'trend', label: 'İşlem Tipi' },
  { id: 'weekday', label: 'Gün' },
  { id: 'type', label: 'Yön' },
  { id: 'asset', label: 'Parite' },
];

/**
 * Varsayılan "kurulum" tanımı: Seviye (Asia'nın ötesindeki referans) · POI Bölgesi (4H+ gap / 1H / SMT Sweep).
 * Model Asia süpürmesi + HTF gap ya da seviyede Tynn üzerine kurulu; kurulumu bu ikisi tanımlar. Kurulum Karnesi'nde
 * boyutlar yine elle değiştirilebilir.
 */
export const DEFAULT_SETUP_DIMENSIONS: SetupDimension[] = ['level', 'poiZone'];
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

export const confDimension = (tag: string): ConfDimension => `conf:${tag.trim()}`;
export const isConfDimension = (d: string): d is ConfDimension => d.startsWith('conf:');
/** Boyutun ekranda görünen adı (tek confirmation boyutları dahil) */
export function dimensionLabel(d: SetupDimension): string {
  if (isConfDimension(d)) return `Confirmation: ${d.slice(5)}`;
  return SETUP_DIMENSIONS.find((x) => x.id === d)?.label || d;
}

const joinList = (xs?: string[]) => {
  const v = (xs || []).map((x) => x.trim()).filter(Boolean);
  return v.length ? [...new Set(v)].sort((a, b) => a.localeCompare(b, 'tr')).join(' + ') : UNSPECIFIED;
};

/**
 * Zaman dilimi değerlerinin küçükten büyüğe sırası (15M < 1H < 4H < Daily < Weekly); tanınmayan değerler sona.
 * Eski işlemlerdeki POI Timeframe değerleri bu sırayla POI bölgesine çevrilir.
 */
export function timeframeOrder(v: string): number {
  const s = v.trim().toLowerCase();
  // SMT Sweep (gap'siz, SMT ile alınan seviye işlemi; eski adı No Gap / Gap Yok) zaman dilimlerinden sonra
  if (/^1\s*h\s*\(\s*(4\s*h|infvg)/.test(s)) return 240; // eski "1H(inFVG)": 4H gap içindeki 1H → 4H
  if (/^(gap\s*yok|no\s*gap|smt\s*sweep)$/.test(s)) return Number.MAX_SAFE_INTEGER - 1;
  const m = /^(\d+)\s*(m|min|dk|h|s|saat|d|g|w|mo|ay)?$/.exec(s);
  if (m) {
    const n = Number(m[1]);
    const unit = m[2] || 'm';
    const mult = unit === 'h' || unit === 's' || unit === 'saat' ? 60 : unit === 'd' || unit === 'g' ? 1440 : unit === 'w' ? 10080 : unit === 'mo' || unit === 'ay' ? 43200 : 1;
    return n * mult;
  }
  if (/^(d|daily|günlük|1d)$/.test(s)) return 1440;
  if (/^(w|weekly|haftalık)$/.test(s)) return 10080;
  if (/^(m|monthly|aylık)$/.test(s)) return 43200;
  return Number.MAX_SAFE_INTEGER;
}

/**
 * POI bölgeleri: 4H ve üstü gap "4H+", tek başına 1H gap (Asia içindeki continuation FVG'si) "1H",
 * gap'siz (SMT ile alınan) seviye işlemi "SMT Sweep".
 */
export const POI_ZONES = ['4H+', '1H', 'SMT Sweep'] as const;
/** Eski işlemlerdeki POI Timeframe değerinin bölgesi (4H gap içindeki 1H dahil 4H ve üstü "4H+") */
export function poiZone(tf?: string): string {
  const v = (tf || '').trim();
  if (!v) return UNSPECIFIED;
  const o = timeframeOrder(v);
  if (o === Number.MAX_SAFE_INTEGER - 1) return 'SMT Sweep';
  if (o === Number.MAX_SAFE_INTEGER) return v; // tanınmayan özel değer olduğu gibi
  return o >= 240 ? '4H+' : '1H';
}

/**
 * Gap'siz (SMT ile alınan) seviye işlemi: Asia high/low'un kendisindeyse Seviye "SMT Sweep"; PDH/PWH/PMH/CRT'deyse
 * Seviye o seviye ve Confirmations'ta "SMT Sweep" etiketi. İkisi de SMT'yi içerir (SMT ayrıca işaretlenmez).
 */
export const SMT_SWEEP_TAG = 'SMT Sweep';
const isSmtSweep = (x: string) => x.trim().toLocaleLowerCase('tr') === 'smt sweep';
export const hasSmtSweepTag = (t: Pick<Trade, 'confirmationTags' | 'premiumDiscount'>): boolean => tradeConfirmations(t).some(isSmtSweep);
/** Seviye'si SMT Sweep mi (Asia high/low'da gap'siz SMT işlemi) */
export const isSmtSweepLevel = (t: Pick<Trade, 'level'>): boolean => typeof t.level === 'string' && isSmtSweep(t.level);

/**
 * İşlemin POI bölgesi (tek tanım: analiz, filtre, liste, dışa aktarım). POI Timeframe Aralık 2026'da formdan kalktı:
 * 1. Seviye ya da Confirmations'ta SMT Sweep → "SMT Sweep" (gap'siz seviye işlemi)
 * 2. Eski işlemde kayıtlı POI Timeframe → onun bölgesi
 * 3. İşlem Tipi: Continuation (Asia içindeki 1H FVG) → "1H", Reversal (4H gap) → "4H+"
 */
export function tradePoiZone(t: Pick<Trade, 'confirmationTags' | 'premiumDiscount' | 'poiTimeframe' | 'trend' | 'level'>): string {
  if (isSmtSweepLevel(t) || hasSmtSweepTag(t)) return 'SMT Sweep';
  if (typeof t.poiTimeframe === 'string' && t.poiTimeframe.trim()) return poiZone(t.poiTimeframe);
  if (isReversalTrend(t.trend)) return '4H+';
  if (/cont|devam/.test((t.trend || '').toLocaleLowerCase('tr'))) return '1H';
  return UNSPECIFIED;
}
/** Listelerde Seviye'nin altında gösterilen POI etiketi (bölge belirlenemiyorsa boş) */
export const tradePoiLabel = (t: Parameters<typeof tradePoiZone>[0]): string => {
  const z = tradePoiZone(t);
  return z === UNSPECIFIED ? '' : z;
};

/**
 * Düzenleme formu (ve "son kurulumu kopyala"): eski işlemde POI Timeframe "SMT Sweep" ise kayıtta eski alan kalkar,
 * yerini SMT Sweep alır: Seviye zaten SMT Sweep değilse Confirmations'ta SMT Sweep seçili gelir (seçim kaldırılırsa
 * bölge İşlem Tipi'nden gelir). Diğer eski değerler (4H, Daily, 1H …) formda görünmez, kayıtta olduğu gibi korunur.
 */
export function formSetupFromTrade(
  t: Pick<Trade, 'confirmationTags' | 'premiumDiscount' | 'poiTimeframe' | 'level'> | null | undefined,
): { confirmations: string[]; keptPoiTimeframe?: string } {
  if (!t) return { confirmations: [] };
  const confirmations = tradeConfirmations(t);
  const stored = typeof t.poiTimeframe === 'string' ? t.poiTimeframe.trim() : '';
  if (stored && poiZone(stored) === 'SMT Sweep') {
    return { confirmations: hasSmtSweepTag(t) || isSmtSweepLevel(t) ? confirmations : [...confirmations, SMT_SWEEP_TAG] };
  }
  return { confirmations, keptPoiTimeframe: stored || undefined };
}
/** SMT Sweep etiketi mi (büyük-küçük harf duyarsız) */
export const isSmtSweepTag = (x: string): boolean => isSmtSweep(x);

export function dimensionValue(t: Trade, d: SetupDimension): string {
  switch (d) {
    case 'premiumDiscount':
      return joinList(tradeConfirmations(t));
    case 'sweepHour':
      return sweepHourBucket(t.sweepTime) ?? UNSPECIFIED;
    case 'sweepHour1h':
      return sweepHour1hBucket(t.sweepTime) ?? UNSPECIFIED;
    case 'confCount': {
      // Confirmation girilmemiş işlem (ör. hızlı kayıt) bilinmiyor sayılır, "0" değil.
      // SMT Sweep confirmation olarak SMT sayılır (ikisi birlikte işaretlense de tek)
      const n = new Set(tradeConfirmations(t).map((x) => (isSmtSweep(x) ? 'smt' : x.trim().toLocaleLowerCase('tr')))).size;
      return n === 0 ? UNSPECIFIED : n >= 3 ? '3+ confirmation' : `${n} confirmation`;
    }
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
    case 'poiZone':
      return tradePoiZone(t);
    default: {
      if (isConfDimension(d)) {
        const want = d.slice(5).trim().toLocaleLowerCase('tr');
        // SMT Sweep (gap'siz seviye işlemi) SMT ile alınır: SMT etiketi ayrıca işaretlenmese de var sayılır
        if (want === 'smt' && tradePoiZone(t) === 'SMT Sweep') return 'Var';
        // Confirmation hiç girilmemişse bilinmiyor; girilmişse bu etiket var mı
        const tags = tradeConfirmations(t);
        if (!tags.length) return UNSPECIFIED;
        return tags.some((x) => x.trim().toLocaleLowerCase('tr') === want) ? 'Var' : 'Yok';
      }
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
