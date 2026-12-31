/**
 * İşlem listesinin istatistiği: işlem başı R ve güven aralığı, kazanma oranı, kazanç / kayıp, en derin düşüş. Ana Panel,
 * Performans, Excel özeti ve PDF raporu aynı hesabı kullanır.
 */
import { Trade } from '../types';
import { getTradeAccountKind } from '../constants/constants';
import { inCloseOrder } from './closeOrder';
import { recoveryOf } from './recovery';
import { rOf, statusOfR } from './tradeModel';
import { nyDateKey } from './tradingTime';

const T_CRIT_95 = [
  Infinity, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131,
  2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
];
const T_CRIT_80 = [
  Infinity, 3.078, 1.886, 1.638, 1.533, 1.476, 1.44, 1.415, 1.397, 1.383, 1.372, 1.363, 1.356, 1.35, 1.345, 1.341,
  1.337, 1.333, 1.33, 1.328, 1.325, 1.323, 1.321, 1.319, 1.318, 1.316, 1.315, 1.314, 1.313, 1.311, 1.31,
];
/** Student-t (iki yönlü) kritik değeri: 30 serbestlik derecesine kadar tablo, üstünde Cornish–Fisher açılımı (hata < 0.001) */
const tCrit = (table: readonly number[], z: number) => (df: number): number => {
  if (df <= 0) return Infinity;
  if (df <= 30) return table[df];
  const z3 = z * z * z;
  const z5 = z3 * z * z;
  return z + (z3 + z) / (4 * df) + (5 * z5 + 16 * z3 + 3 * z) / (96 * df * df);
};
/** Eskiden 31–60 arası sabit 2.0, 60 üstü 1.96 kullanılıyordu: aralıklar olduğundan dar çıkıyordu (ör. 40 işlemde 2.023, 100 işlemde 1.984) */
export const tCrit95 = tCrit(T_CRIT_95, 1.959964);
export const tCrit80 = tCrit(T_CRIT_80, 1.281552);

const round = (v: number, digits = 2): number => {
  if (!Number.isFinite(v)) return 0;
  const m = Math.pow(10, digits);
  // Eksi sıfır dönmez
  return Math.round(v * m) / m || 0;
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
  /**
   * Gerçek ortalamanın %95 güven aralığı (Student-t, örneğin kendi standart sapmasıyla; varsayılan bir sapma eklenmez). Birim işlemdir; en az
   * CLUSTER_MIN_DAYS ayrı gün varsa aynı günün işlemleri birlikte değişir sayılır. Örnekte hem kazanç hem kayıp yoksa null: tek yönlü
   * sonuçlardan yayılım bilinemez, aralık ya tek noktaya çöker ya da uydurma olur
   */
  expLo: number | null;
  expHi: number | null;
  /** Toplam kazanç ÷ toplam kayıp; kayıp yoksa null */
  profitFactor: number | null;
  avgWin: number;
  avgLoss: number;
  maxDrawdownR: number;
  /** En derin düşüş gün sonu değerlerinden: aynı gün kapanan işlemlerin sırası bilinmiyor (lib/recovery) */
  dailyDrawdown?: true;
}

const EMPTY_EDGE: EdgeStats = { n: 0, wins: 0, losses: 0, breakevens: 0, winRate: 0, netR: 0, expectancy: 0, expLo: null, expHi: null, profitFactor: null, avgWin: 0, avgLoss: 0, maxDrawdownR: 0 };

/**
 * Gün kümesi düzeltmesinin devreye girdiği en az farklı gün sayısı. Kümeli varyans az kümede güvenilmez
 * (birkaç günlük veri aralığı rastgele daraltıp genişletir); bu sayının altında işlemler bağımsız sayılır.
 */
export const CLUSTER_MIN_DAYS = 10;

/**
 * Ortalamanın standart hatası ve serbestlik derecesi. `clusters` (isteğe bağlı): her işlemin gün anahtarı (dayClusterKey). Aynı gün aynı
 * fikirle açılan işlemler (ör. EURUSD ve XAUUSD) birlikte kazanır / kaybeder; bağımsız sayılırsa örneklem olduğundan büyük görünür ve güven
 * aralığı fazla dar çıkar. Verilirse hata gün kümelerine göre (CR1) hesaplanır ve bağımsız hesaptan küçükse bağımsız hesap kullanılır
 * (düzeltme aralığı yalnızca genişletir). Her gün tek işlemse sonuç aynıdır.
 */
export function meanError(rs: readonly number[], clusters?: readonly string[]): { mean: number; se: number; df: number } {
  const n = rs.length;
  const mean = n ? rs.reduce((s, r) => s + r, 0) / n : 0;
  if (n < 2) return { mean, se: 0, df: 0 };
  const alone = { mean, se: Math.sqrt(rs.reduce((s, r) => s + (r - mean) * (r - mean), 0) / (n - 1)) / Math.sqrt(n), df: n - 1 };
  if (clusters?.length !== n) return alone;
  const sums = new Map<string, number>();
  rs.forEach((r, i) => sums.set(clusters[i], (sums.get(clusters[i]) || 0) + (r - mean)));
  const G = sums.size;
  if (G < CLUSTER_MIN_DAYS || G >= n) return alone;
  let ss = 0;
  sums.forEach((v) => (ss += v * v));
  const se = Math.sqrt((ss / (n * n)) * (G / (G - 1)));
  return se > alone.se ? { mean, se, df: G - 1 } : alone;
}

/** İşlem listesinin istatistiği. `clusters`: gün anahtarları, güven aralığı onlarla genişler (`meanError`) */
export function edgeFromR(rs: number[], clusters?: string[]): EdgeStats {
  const n = rs.length;
  if (n === 0) return { ...EMPTY_EDGE };

  const of = (status: Trade['status']) => rs.filter((r) => statusOfR(r) === status);
  const [winners, losers] = [of('WIN'), of('LOSS')];
  const [wins, losses] = [winners.length, losers.length];

  const netR = rs.reduce((s, r) => s + r, 0);
  const { mean, se, df } = meanError(rs, clusters);
  // Yalnızca kayıplar (ör. altı −1R) ya da yalnızca kazançlar: aralık yok
  const spread = wins > 0 && losses > 0 ? tCrit95(df) * se : null;

  const posR = rs.filter((r) => r > 0).reduce((s, r) => s + r, 0);
  const negR = Math.abs(rs.filter((r) => r < 0).reduce((s, r) => s + r, 0));
  const average = (list: readonly number[]) => (list.length ? round(list.reduce((s, r) => s + r, 0) / list.length, KEEP) : 0);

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
    breakevens: n - wins - losses,
    winRate: round((wins / n) * 100, KEEP),
    netR: round(netR, KEEP),
    expectancy: round(mean, KEEP),
    expLo: spread === null ? null : round(mean - spread, KEEP),
    expHi: spread === null ? null : round(mean + spread, KEEP),
    profitFactor: lossSum > 0 ? round(round(posR, 9) / lossSum, KEEP) : null,
    avgWin: average(winners),
    avgLoss: average(losers),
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

/** İşlem listesinin istatistiği, gün kümesi düzeltmesiyle. Liste hangi sırayla gelirse gelsin en derin düşüş kapanış sırasıyla hesaplanır */
export function edgeOfTrades(trades: readonly Trade[]): EdgeStats {
  if (!trades.length) return { ...EMPTY_EDGE };
  const { deepest, daily } = recoveryOf(inCloseOrder(trades));
  return { ...edgeFromR(trades.map(rOf), trades.map(dayClusterKey)), maxDrawdownR: deepest, ...(daily ? { dailyDrawdown: true as const } : {}) };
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
