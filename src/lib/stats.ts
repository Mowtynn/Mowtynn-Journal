import type { Trade } from '../types';
import { cleanR, rOf, statusOfR } from './tradeModel';
import { recentSince } from './tradingTime';

/** Bugün dahil son `days` günün işlemleri (Türkiye takvimi): toplam R ve adet */
export function recentR(trades: readonly Trade[], days: number, now: number = Date.now()): { r: number; n: number } {
  const since = recentSince(days, now);
  let r = 0;
  let n = 0;
  for (const t of trades) {
    if (!(t.createdAt >= since)) continue;
    r += rOf(t);
    n++;
  }
  return { r: cleanR(r), n };
}

/**
 * Breakeven kazanma oranı (%): aynı ortalama kazanç, ortalama kayıp ve breakeven işlemlerle toplamın sıfır olacağı kazanma oranı. Breakeven
 * işlemler paydadadır, küçük R'leri de sayılır: p × Kazanç − (q − p) × Kayıp + b = 0 (q: kazanç ve kayıpların payı, b: breakeven R ÷ tüm
 * işlemler). Kazanç ya da kayıp yoksa null. Ana Panel, Performans, Excel ve PDF raporu aynı fonksiyonu kullanır.
 */
export function breakevenWinRateOf(list: readonly Trade[]): number | null {
  const rs = list.map(rOf);
  const of = (status: Trade['status']) => rs.filter((r) => statusOfR(r) === status);
  const sum = (v: readonly number[]) => v.reduce((s, r) => s + r, 0);
  const [won, lost, even] = [of('WIN'), of('LOSS'), of('BREAKEVEN')];
  if (!won.length || !lost.length) return null;
  const [win, loss] = [sum(won) / won.length, -sum(lost) / lost.length];
  const need = (((won.length + lost.length) * loss - sum(even)) / ((win + loss) * list.length)) * 100;
  return Math.min(100, Math.max(0, need));
}
