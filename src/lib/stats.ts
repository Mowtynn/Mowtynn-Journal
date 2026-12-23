import type { Trade } from '../types';
import { recentSince } from './tradingTime';

/** Bugün dahil son `days` günün işlemleri (Türkiye takvimi): toplam R ve adet */
export function recentR(trades: readonly Trade[], days: number, now: number = Date.now()): { r: number; n: number } {
  const since = recentSince(days, now);
  let r = 0;
  let n = 0;
  for (const t of trades) {
    if (!(t.createdAt >= since)) continue;
    r += typeof t.rr === 'number' && Number.isFinite(t.rr) ? t.rr : 0;
    n++;
  }
  return { r: Math.round(r * 1e6) / 1e6 || 0, n }; // "|| 0": eksi sıfır olmasın
}

/**
 * Başabaş kazanma oranı (%): ortalama kazanç / kayıpla beklentinin sıfır olduğu kazanma oranı, BE işlemleri de
 * paydada olduğu için tüm işlemlere ölçeklenir: Ort. Kayıp ÷ (Ort. Kazanç + Ort. Kayıp) × (kazanç + kayıp) ÷ tüm işlemler.
 * Kazanç ya da kayıp yoksa null. Ana Panel, Performans, Excel ve PDF raporu aynı fonksiyonu kullanır.
 */
export function breakevenWinRate(wins: number, losses: number, total: number, avgWinR: number, avgLossR: number): number | null {
  const loss = Math.abs(avgLossR);
  if (!(wins > 0 && losses > 0 && total > 0) || !(avgWinR + loss > 0)) return null;
  return (loss / (avgWinR + loss)) * ((wins + losses) / total) * 100;
}

/** İşlem listesinden başabaş kazanma oranı (durum bazlı ortalamalarla) */
export function breakevenWinRateOf(list: readonly Trade[]): number | null {
  let w = 0;
  let l = 0;
  let wR = 0;
  let lR = 0;
  for (const t of list) {
    const r = typeof t.rr === 'number' && Number.isFinite(t.rr) ? t.rr : 0;
    if (t.status === 'WIN') {
      w++;
      wR += r;
    } else if (t.status === 'LOSS') {
      l++;
      lR += Math.abs(r);
    }
  }
  return breakevenWinRate(w, l, list.length, w ? wR / w : 0, l ? lR / l : 0);
}
