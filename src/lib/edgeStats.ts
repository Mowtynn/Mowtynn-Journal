/**
 * İşlem listesinin istatistiği: işlem başı R ve güven aralığı, kazanma oranı, kazanç / kayıp, en derin düşüş. Ana Panel,
 * Performans, Excel özeti ve PDF raporu aynı hesabı kullanır.
 */
import { Trade } from '../types';
import { getTradeAccountKind } from '../constants/constants';
import { EDGE_PROOF_MIN } from './sampleSize';
import { byEntryTime, rOf } from './tradeModel';
import { nyDateKey } from './tradingTime';

const T_CRIT_95 = [
  Infinity, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131,
  2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
];
/**
 * Student-t %95 (iki yönlü) kritik değeri. 30 serbestlik derecesine kadar tablo, üstünde Cornish–Fisher açılımı
 * (hata < 0.001). Eskiden 31–60 arası sabit 2.0, 60 üstü 1.96 kullanılıyordu: aralıklar olduğundan dar çıkıyordu
 * (ör. 40 işlemde t = 2.023, 100 işlemde 1.984).
 */
export const tCrit95 = (df: number): number => {
  if (df <= 0) return Infinity;
  if (df <= 30) return T_CRIT_95[df];
  const z = 1.959964;
  const z3 = z * z * z;
  const z5 = z3 * z * z;
  return z + (z3 + z) / (4 * df) + (5 * z5 + 16 * z3 + 3 * z) / (96 * df * df);
};

const round = (v: number, digits = 2): number => {
  if (!Number.isFinite(v)) return 0;
  const m = Math.pow(10, digits);
  return Math.round(v * m) / m;
};

/**
 * EdgeStats değerleri 6 basamakla saklanır (yalnızca kayan nokta gürültüsü temizlenir); ekranlar kendi basamağına tek
 * seferde yuvarlar. Eskiden değerler 1–3 basamağa yuvarlanıp ekranda daha az basamakla gösteriliyordu: çifte yuvarlama
 * (örn. 11/31 = %35.48 → 35.5 → "%36", 0.6249R → 0.625 → "0.63R") bazı değerleri bir birim yukarı gösteriyordu.
 */
const KEEP = 6;

export interface EdgeStats {
  n: number;
  wins: number;
  losses: number;
  breakevens: number;
  /** Kazanç ÷ tüm işlemler (%); breakeven paydada */
  winRate: number;
  netR: number;
  /** İşlem başına ortalama R */
  expectancy: number;
  /** Gerçek ortalamanın %95 güven aralığı */
  expLo: number;
  expHi: number;
  /** Toplam kazanç ÷ toplam kayıp; kayıp yoksa null */
  profitFactor: number | null;
  avgWin: number;
  avgLoss: number;
  maxDrawdownR: number;
}

const EMPTY_EDGE: EdgeStats = { n: 0, wins: 0, losses: 0, breakevens: 0, winRate: 0, netR: 0, expectancy: 0, expLo: 0, expHi: 0, profitFactor: null, avgWin: 0, avgLoss: 0, maxDrawdownR: 0 };

/**
 * Gün kümesi düzeltmesinin devreye girdiği en az farklı gün sayısı. Kümeli varyans az kümede güvenilmez
 * (birkaç günlük veri aralığı rastgele daraltıp genişletir); bu sayının altında işlemler bağımsız sayılır.
 */
export const CLUSTER_MIN_DAYS = 10;

/**
 * `clusters` (isteğe bağlı): her işlemin gün anahtarı (dayClusterKey). Aynı gün aynı fikirle açılan işlemler
 * (ör. EURUSD ve DXY) birlikte kazanır / kaybeder; bağımsız sayılırsa örneklem olduğundan büyük görünür ve güven
 * aralığı fazla dar çıkar. Verilirse beklentinin standart hatası gün kümelerine göre (CR1) hesaplanır ve bağımsız
 * hesaptan küçükse bağımsız hesap kullanılır (düzeltme aralığı yalnızca genişletir). Her gün tek işlemse sonuç aynıdır.
 */
export function edgeFromR(rs: number[], statuses?: Array<Trade['status']>, clusters?: string[]): EdgeStats {
  const n = rs.length;
  if (n === 0) return { ...EMPTY_EDGE };

  let wins = 0;
  let losses = 0;
  let breakevens = 0;
  rs.forEach((r, i) => {
    const st = statuses ? statuses[i] : r > 0 ? 'WIN' : r < 0 ? 'LOSS' : 'BREAKEVEN';
    if (st === 'WIN') wins++;
    else if (st === 'LOSS') losses++;
    else breakevens++;
  });

  const netR = rs.reduce((s, r) => s + r, 0);
  const mean = netR / n;
  const variance = n > 1 ? rs.reduce((s, r) => s + (r - mean) * (r - mean), 0) / (n - 1) : 0;
  const sd = Math.sqrt(variance);
  // Küçük örneklemde (EDGE_PROOF_MIN altı) sonuçlar neredeyse aynıysa (ör. −1, −1, −1, −1, −0.95R) örnek sapma ~0 çıkar
  // ve güven aralığı tek noktaya çöker: birkaç ardışık kayıp "kesin sızıntı" sayılırdı. Aralık için sapma en az 1R
  // alınır (stop'a sadık bir R sisteminde gerçekçi alt sınır); 30+ işlemde gerçek sapma kullanılır. Gösterilen sd değişmez.
  const sdCi = n > 1 && n < EDGE_PROOF_MIN ? Math.max(sd, 1) : sd;
  let se = n > 1 ? sdCi / Math.sqrt(n) : 0;
  let df = n - 1;
  if (clusters && clusters.length === n && n > 1) {
    const sums = new Map<string, number>();
    rs.forEach((r, i) => sums.set(clusters[i], (sums.get(clusters[i]) || 0) + (r - mean)));
    const G = sums.size;
    if (G >= CLUSTER_MIN_DAYS && G < n) {
      let ss = 0;
      sums.forEach((v) => (ss += v * v));
      const seCl = Math.sqrt((ss / (n * n)) * (G / (G - 1)));
      if (seCl > se) {
        se = seCl;
        df = G - 1;
      }
    }
  }
  const tc = tCrit95(df);
  const expLo = n > 1 && Number.isFinite(tc) ? mean - tc * se : mean;
  const expHi = n > 1 && Number.isFinite(tc) ? mean + tc * se : mean;

  const posR = rs.filter((r) => r > 0).reduce((s, r) => s + r, 0);
  const negR = Math.abs(rs.filter((r) => r < 0).reduce((s, r) => s + r, 0));
  const winners = rs.filter((r) => r > 0);
  const losers = rs.filter((r) => r < 0);

  let equity = 0;
  let peak = 0;
  let maxDD = 0;
  rs.forEach((r) => {
    equity += r;
    if (equity > peak) peak = equity;
    if (peak - equity > maxDD) maxDD = peak - equity;
  });

  // Toplamlar toplanma sırasına göre son basamakta oynayabilir (0.1 + 0.2 gibi): bölmeden önce temizlenir ki aynı işlemler
  // hangi sırayla gelirse gelsin oran aynı çıksın (6.375 → hep 6.38)
  const lossSum = round(negR, 9);
  return {
    n,
    wins,
    losses,
    breakevens,
    winRate: round((wins / n) * 100, KEEP),
    netR: round(netR, KEEP),
    expectancy: round(mean, KEEP),
    expLo: round(expLo, KEEP),
    expHi: round(expHi, KEEP),
    profitFactor: lossSum > 0 ? round(round(posR, 9) / lossSum, KEEP) : null,
    avgWin: winners.length ? round(posR / winners.length, KEEP) : 0,
    avgLoss: losers.length ? round(-negR / losers.length, KEEP) : 0,
    maxDrawdownR: round(maxDD, KEEP),
  };
}

/** Bağımsız karar birimi: işlem günü × hesap türü (aynı gün Prop ve Demo işlemleri ayrı kararlar) */
const dayKeyCache = new WeakMap<Trade, string>();
export function dayClusterKey(t: Trade): string {
  let k = dayKeyCache.get(t);
  if (k === undefined) {
    k = Number.isFinite(t.createdAt) ? `${nyDateKey(t.createdAt)}|${getTradeAccountKind(t)}` : `id:${t.id}`;
    dayKeyCache.set(t, k);
  }
  return k;
}

/** İşlem listesinin istatistiği, gün kümesi düzeltmesiyle. Liste hangi sırayla gelirse gelsin en derin düşüş giriş sırasıyla hesaplanır */
export function edgeOfTrades(trades: readonly Trade[]): EdgeStats {
  const list = [...trades].sort(byEntryTime);
  return edgeFromR(list.map(rOf), list.map((t) => t.status), list.map(dayClusterKey));
}

/** En iyi işlemlerin onda biri çıkınca işlem başı R: sonuç birkaç büyük işleme mi dayanıyor. Çıkacak bir işlem bile yoksa (10'dan az) null */
export function withoutBest(trades: readonly Trade[]): { dropped: number; avg: number } | null {
  if (trades.length < 10) return null;
  const dropped = Math.ceil(trades.length / 10);
  const rest = trades.map(rOf).sort((a, b) => b - a).slice(dropped);
  return { dropped, avg: round(rest.reduce((s, r) => s + r, 0) / rest.length, KEEP) };
}

/** Giriş saati "HH:mm" 1 saatlik dönemlere: 02:15 → "02:00–03:00"; geçersizse null (az veride 30 dk dilimler çok dağılır) */
export function hourBucket1h(v?: string | null): string | null {
  const m = typeof v === 'string' ? v.match(/^(\d{2}):(\d{2})$/) : null;
  if (!m) return null;
  const h = Number(m[1]);
  if (!(h >= 0 && h < 24)) return null;
  return `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00`;
}

/** Dönemleri işlem günü akışına göre sıralar (gün 17:00 NY'de döner): Asia akşamı → London → NY */
export function hourBucketOrder(key: string): number {
  const m = key.match(/^(\d{2}):(\d{2})/);
  if (!m) return 9999;
  return (Number(m[1]) * 60 + Number(m[2]) - 17 * 60 + 1440) % 1440;
}
