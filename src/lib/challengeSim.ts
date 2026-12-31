import type { Trade } from '../types';
import { roundTo } from './format';
import { byEntryTime, rOf, statusOfR } from './tradeModel';
import { dayClusterKey, meanError, tCrit80 } from './edgeStats';
import { nyDateKey } from './tradingTime';

/**
 * Challenge simülatörü: kendi işlem geçmişinden (R) rastgele gün dizileri üretip bir prop planını binlerce kez dener.
 * Günler bütün halinde örneklenir (günde kaç işlem açtığın ve o günkü sıralama korunur), böylece günlük kayıp
 * sınırı da gerçekçi sınanır. Risk her işlemde başlangıç bakiyesinin sabit yüzdesidir (R × risk%).
 * Saf fonksiyon; aynı veri ve plan aynı sonucu verir (sabit tohumlu rastgele sayı).
 */

export interface SimPlan {
  /** İşlem başına risk (% başlangıç bakiyesi) */
  riskPct: number;
  /** 1. aşama kâr hedefi (%) */
  target1: number;
  /** 2. aşama kâr hedefi (%); yoksa tek aşamalı */
  target2: number | null;
  /** Azami toplam düşüş (%) */
  maxDd: number;
  /** Günlük kayıp sınırı (% , gün başı bakiyesine göre); yoksa sınır yok */
  dailyDd: number | null;
  /** Takipli düşüş: sınır en yüksek bakiyeyle birlikte yükselir (başlangıç bakiyesinde durur) */
  trailing: boolean;
  /** Bir denemenin en çok kaç işlem günü süreceği (dolarsa "süre doldu") */
  maxDays: number;
}

export interface SimResult {
  /** Bütün oranların paydası: denemelerin hepsi */
  runs: number;
  /** Denemeler, sonucuna göre; dördünün toplamı `runs`'tır */
  pass: number;
  failMax: number;
  failDaily: number;
  /** Süresi içinde ne geçti ne kaldı */
  timeout: number;
  /** İki aşamalıysa 1. aşamayı geçenler */
  phase1: number;
  /** Yalnızca geçen denemelerde gün / işlem sayısı (medyan ve çeyrekler) */
  medianDays: number | null;
  p25Days: number | null;
  p75Days: number | null;
  medianTrades: number | null;
  /** Bütün denemelerde görülen en derin düşüşün %95'lik değeri (% , zirveden) */
  ddP95: number;
  basis: { trades: number; days: number; avgR: number; tradesPerDay: number };
}

/** İşlem günleri: her gün, giriş sırasıyla R listesi */
export function daysFromTrades(trades: Trade[]): number[][] {
  const map = new Map<string, number[]>();
  for (const t of trades.filter((x) => Number.isFinite(x.createdAt)).sort(byEntryTime)) {
    const k = dayClusterKey(t);
    const d = map.get(k);
    if (d) d.push(rOf(t));
    else map.set(k, [rOf(t)]);
  }
  return [...map.values()];
}

/** Sıralı dizide q oranındaki değer */
const quantile = (sorted: ArrayLike<number>, q: number): number | null =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))] : null;

/** Ağırlıklı gün seçimi bu kadar eşit parçalı bir tablodan yapılır */
const SLOTS = 16_384;
/** Günlerin ağırlığı oranında doldurulmuş tablo: rastgele bir parça, günü ağırlığı kadar sık verir */
function slotsOf(odds: readonly number[]): Int32Array {
  const total = odds.reduce((s, w) => s + w, 0);
  const slots = new Int32Array(SLOTS);
  let day = 0, upto = odds[0];
  for (let k = 0; k < SLOTS; k++) {
    while (day < odds.length - 1 && ((k + 0.5) / SLOTS) * total > upto) upto += odds[++day];
    slots[k] = day;
  }
  return slots;
}

/** `odds`: günlerin ne sıklıkta seçileceği (`tilted`); verilmezse hepsi eşit */
export function simulateChallenge(days: number[][], plan: SimPlan, runs = 4000, seed = 20261206, odds?: readonly number[]): SimResult | null {
  const usable = days.filter((d) => d.length > 0);
  const n = usable.length;
  const trades = usable.reduce((s, d) => s + d.length, 0);
  if (!n || !(plan.riskPct > 0) || !(plan.target1 > 0) || !(plan.maxDd > 0)) return null;
  const base = seed ^ (trades * 2654435761);
  const targets = plan.target2 && plan.target2 > 0 ? [plan.target1, plan.target2] : [plan.target1];
  const daily = plan.dailyDd && plan.dailyDd > 0 ? plan.dailyDd : null;
  const maxDays = Math.max(1, Math.floor(plan.maxDays));
  // Milyonlarca adım: günler tek düz dizide durur (i. günün işlemleri from[i] … from[i + 1]), döngü yalnızca sayı okur
  const from = new Int32Array(n + 1);
  const gain = new Float64Array(trades);
  usable.forEach((d, i) => {
    d.forEach((r, k) => (gain[from[i] + k] = r * plan.riskPct));
    from[i + 1] = from[i] + d.length;
  });
  let pass = 0, failMax = 0, failDaily = 0, timeout = 0, phase1 = 0;
  const passDays: number[] = [];
  const passTrades: number[] = [];
  const deepest = new Float64Array(runs);
  const slots = odds?.length === n ? slotsOf(odds) : null;

  for (let run = 0; run < runs; run++) {
    // Her denemenin kendi gün dizisi var: yan yana duran riskler aynı günleri yaşar, aradaki fark yalnızca riskten gelir
    let state = (base + Math.imul(run, 0x9e3779b9)) | 0;
    let phase = 0, equity = 0, peak = 0, dayN = 0, tradeN = 0, worst = 0;
    let outcome: 'pass' | 'max' | 'daily' | 'time' = 'time';
    dayLoop: while (dayN < maxDays) {
      // Rastgele gün (mulberry32)
      state = (state + 0x6d2b79f5) | 0;
      let x = Math.imul(state ^ (state >>> 15), state | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      const u = ((x ^ (x >>> 14)) >>> 0) / 4294967296;
      const day = slots ? slots[Math.floor(u * SLOTS)] : Math.floor(u * n);
      dayN++;
      const dayStart = equity;
      for (let i = from[day], end = from[day + 1]; i < end; i++) {
        equity += gain[i];
        tradeN++;
        if (equity > peak) peak = equity;
        if (peak - equity > worst) worst = peak - equity;
        if (daily !== null && equity <= dayStart - daily + 1e-9) { outcome = 'daily'; break dayLoop; }
        const floor = plan.trailing ? Math.min(peak - plan.maxDd, 0) : -plan.maxDd;
        if (equity <= floor + 1e-9) { outcome = 'max'; break dayLoop; }
        if (equity >= targets[phase] - 1e-9) {
          phase++;
          if (phase >= targets.length) { outcome = 'pass'; break dayLoop; }
          // Yeni aşama yeni hesapta başlar; o gün başka işlem açılmaz
          equity = 0;
          peak = 0;
          continue dayLoop;
        }
      }
    }
    if (phase >= 1) phase1++;
    deepest[run] = worst;
    if (outcome === 'pass') { pass++; passDays.push(dayN); passTrades.push(tradeN); }
    else if (outcome === 'max') failMax++;
    else if (outcome === 'daily') failDaily++;
    else timeout++;
  }
  // Tipli dizi sayıları karşılaştırma fonksiyonu olmadan sıralar
  const daysSorted = Float64Array.from(passDays).sort();
  const totalR = usable.reduce((s, d) => s + d.reduce((x, y) => x + y, 0), 0);
  return {
    runs,
    pass,
    failMax,
    failDaily,
    timeout,
    phase1,
    medianDays: quantile(daysSorted, 0.5),
    p25Days: quantile(daysSorted, 0.25),
    p75Days: quantile(daysSorted, 0.75),
    medianTrades: quantile(Float64Array.from(passTrades).sort(), 0.5),
    ddP95: roundTo(quantile(deepest.sort(), 0.95) ?? 0),
    basis: { trades, days: n, avgR: trades ? totalR / trades : 0, tradesPerDay: trades / n },
  };
}

/**
 * Günlerin hangi sıklıkta seçilmesi gerektiği: işlem başı ortalama `mean` olana kadar iyi (ya da kötü) günler sıklaşır, sonuçların kendisi
 * değişmez. Bu ortalamaya hiçbir sıklıkla varılamıyorsa ona en yakın gün tekrarlanır
 */
export function tilted(days: readonly (readonly number[])[], mean: number): number[] {
  const off = days.map((d) => d.reduce((s, r) => s + r - mean, 0));
  const [low, top] = [Math.min(...off), Math.max(...off)];
  if (top <= 0 || low >= 0) return off.map((v) => (v === (top <= 0 ? top : low) ? 1 : 0));
  const scale = Math.max(top, -low);
  const odds = (k: number) => off.map((v) => Math.exp((k * v) / scale));
  let [a, b] = [-60, 60];
  for (let i = 0; i < 60; i++) {
    const k = (a + b) / 2;
    if (odds(k).reduce((s, w, j) => s + w * off[j], 0) < 0) a = k;
    else b = k;
  }
  return odds((a + b) / 2);
}

/**
 * Geçen denemelerin payı kayıtların kendisi kadar kesindir: az işlemde ortalama şansla çok oynar. Kayıtlardan işlem başı ortalamanın %80 güven
 * aralığı bulunur (gün kümeli standart hata, t dağılımı: `mean`), plan ortalama o iki uçtayken yeniden oynanır; `lo` ve `hi` geçen deneme
 * sayılarıdır. Kişinin gelecekteki geçme olasılığı değildir. Uçlarda günlerin yanında işlemler tek tek de seçilir: kayıpla biten günü henüz
 * olmayan kayıt da kötü gidebilir. Hem kazanç hem kayıp yoksa yayılım bilinmez: null
 */
export interface PassRange { lo: number; hi: number; mean: [low: number, high: number] }
export function passRange(days: number[][], plan: SimPlan, runs = 4000): PassRange | null {
  const usable = days.filter((d) => d.length > 0);
  const rs = usable.flat();
  const middle = simulateChallenge(usable, plan, runs);
  const has = (status: Trade['status']) => rs.some((r) => statusOfR(r) === status);
  if (!middle || !has('WIN') || !has('LOSS')) return null;
  const { mean, se, df } = meanError(rs, usable.flatMap((d, i) => d.map(() => String(i))));
  const half = tCrit80(df) * se;
  const pool = [...usable, ...rs.map((r) => [r])];
  const ends: PassRange['mean'] = [mean - half, mean + half];
  const [lo, hi] = ends.map((m) => simulateChallenge(pool, plan, runs, undefined, tilted(pool, m))!.pass);
  return { lo: Math.min(lo, middle.pass), hi: Math.max(hi, middle.pass), mean: ends };
}

/** Haftada kaç işlem günü: ilk kayıttan son kayda; bir haftadan kısaysa bir hafta sayılır */
export function daysPerWeek(trades: readonly Trade[]): number | null {
  const list = trades.filter((t) => Number.isFinite(t.createdAt));
  if (!list.length) return null;
  const dates = list.map((t) => Date.parse(nyDateKey(t.createdAt)) / 86_400_000);
  return new Set(list.map(dayClusterKey)).size / Math.max(1, (Math.max(...dates) - Math.min(...dates) + 1) / 7);
}
