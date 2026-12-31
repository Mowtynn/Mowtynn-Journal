import type { Trade } from '../types';
import { dayOnly, sureEdges, type Closing } from './closeOrder';
import { edgeFromR, type EdgeStats } from './edgeStats';
import { cleanR } from './tradeModel';

/**
 * Son 20 İşlem: işlem başına kaç R kalıyor ve bu, daha öncekilere göre nasıl değişti? Kapanış sırasıyla kayan 20 işlemlik ortalama; kıyası
 * o sırada bilinen, pencereye girmeyen bütün eski işlemlerdir, iki grup hiç örtüşmez. Yalnızca kayıtlı R kullanılır, fiyat gerekmez. Saf
 * fonksiyonlar.
 */
export const WINDOW = 20;

export interface RecentPoint {
  /** Bu işlem kapandığında kaç işlem vardı */
  n: number;
  trade: Trade;
  day: string;
  /** Son 20'nin ortalaması; pencerenin ucundaki işlemlerin sırası bilinmiyorsa null */
  last: number | null;
  /** Ondan önceki `n - 20` işlemin ortalaması; 40. işleme kadar ve sırası bilinmiyorsa null */
  past: number | null;
}
export interface Recent {
  /** Sonucu geçerli işlemler; `dayOnly` kadarının kapanış saati bilinmez, yalnızca günü */
  n: number;
  dayOnly: number;
  /** 20. işlemden başlayarak her kapanış */
  points: RecentPoint[];
  last: EdgeStats | null;
  past: EdgeStats | null;
  /** Son 20'nin işlem başı R'si eksi öncekilerinki */
  diff: number | null;
  /** İşlem var ama son 20'nin sınırındaki sıra bilinmiyor: ortalama iki türlü de çıkabilirdi */
  unclear: boolean;
}

export function recentWindow(list: readonly Closing[]): Recent {
  const n = list.length;
  const sure = sureEdges(list);
  const sums = new Float64Array(n + 1);
  const points: RecentPoint[] = [];
  for (let i = 1; i <= n; i++) {
    sums[i] = sums[i - 1] + list[i - 1].r;
    const from = i - WINDOW;
    if (from < 0) continue;
    const { trade, day } = list[i - 1];
    points.push({ n: i, trade, day, last: sure[i] && sure[from] ? cleanR((sums[i] - sums[from]) / WINDOW) : null, past: from >= WINDOW && sure[from] ? cleanR(sums[from] / from) : null });
  }
  const cut = n - WINDOW;
  const known = cut >= 0 && sure[cut];
  const group = (items: readonly Closing[]) => edgeFromR(items.map((c) => c.r));
  const last = known ? group(list.slice(cut)) : null;
  const past = known && cut >= WINDOW ? group(list.slice(0, cut)) : null;
  // Eğrinin son noktası ile yazılan ortalama aynı sayıdır
  if (last) points[points.length - 1].last = last.expectancy;
  if (past) points[points.length - 1].past = past.expectancy;
  return { n, dayOnly: list.filter(dayOnly).length, points, last, past, diff: last && past ? cleanR(last.expectancy - past.expectancy) : null, unclear: cut >= 0 && !known };
}
