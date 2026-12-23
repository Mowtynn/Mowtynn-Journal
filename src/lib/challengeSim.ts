import type { Trade } from '../types';
import { byEntryTime, rOf } from './tradeModel';
import { dayClusterKey } from './edgeStats';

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
  runs: number;
  /** Oranlar 0–1 */
  pass: number;
  failMax: number;
  failDaily: number;
  timeout: number;
  /** İki aşamalıysa 1. aşamayı geçme oranı */
  phase1: number;
  /** Geçen denemelerde gün / işlem sayısı (medyan ve çeyrekler) */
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

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const quantile = (sorted: number[], q: number) => {
  if (!sorted.length) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
  return sorted[i];
};

export function simulateChallenge(days: number[][], plan: SimPlan, runs = 4000, seed = 20261206): SimResult | null {
  const usable = days.filter((d) => d.length > 0);
  const trades = usable.reduce((s, d) => s + d.length, 0);
  if (!usable.length || !(plan.riskPct > 0) || !(plan.target1 > 0) || !(plan.maxDd > 0)) return null;
  const base = seed ^ (trades * 2654435761);
  const targets = plan.target2 && plan.target2 > 0 ? [plan.target1, plan.target2] : [plan.target1];
  const daily = plan.dailyDd && plan.dailyDd > 0 ? plan.dailyDd : null;
  const maxDays = Math.max(1, Math.floor(plan.maxDays));
  let pass = 0, failMax = 0, failDaily = 0, timeout = 0, phase1 = 0;
  const passDays: number[] = [];
  const passTrades: number[] = [];
  const deepest: number[] = [];

  for (let run = 0; run < runs; run++) {
    // Her denemenin kendi gün dizisi var: yan yana duran riskler aynı günleri yaşar, aradaki fark yalnızca riskten gelir
    const rand = mulberry32(base + Math.imul(run, 0x9e3779b9));
    let phase = 0, equity = 0, peak = 0, dayN = 0, tradeN = 0, worst = 0;
    let outcome: 'pass' | 'max' | 'daily' | 'time' = 'time';
    dayLoop: while (dayN < maxDays) {
      const day = usable[Math.floor(rand() * usable.length)];
      dayN++;
      const dayStart = equity;
      for (const r of day) {
        equity += r * plan.riskPct;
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
    deepest.push(worst);
    if (outcome === 'pass') { pass++; passDays.push(dayN); passTrades.push(tradeN); }
    else if (outcome === 'max') failMax++;
    else if (outcome === 'daily') failDaily++;
    else timeout++;
  }
  passDays.sort((a, b) => a - b);
  passTrades.sort((a, b) => a - b);
  deepest.sort((a, b) => a - b);
  const totalR = usable.reduce((s, d) => s + d.reduce((x, y) => x + y, 0), 0);
  return {
    runs,
    pass: pass / runs,
    failMax: failMax / runs,
    failDaily: failDaily / runs,
    timeout: timeout / runs,
    phase1: phase1 / runs,
    medianDays: quantile(passDays, 0.5),
    p25Days: quantile(passDays, 0.25),
    p75Days: quantile(passDays, 0.75),
    medianTrades: quantile(passTrades, 0.5),
    ddP95: Math.round((quantile(deepest, 0.95) ?? 0) * 100) / 100,
    basis: { trades, days: usable.length, avgR: trades ? totalR / trades : 0, tradesPerDay: trades / usable.length },
  };
}
