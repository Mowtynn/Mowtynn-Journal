import { emaAt } from './ema';
import { daily, dayOf, dayStart, fourHour } from './history';
import { HOUR, type Candle } from './levels';
import { packCandles, type PackedCandles } from './series';

/**
 * İşlemin 4H ve Daily grafiği: girişten önceki son bir ay ve altı ay, sonrasında birkaç gün. 1 saatlik mumlardan toplanır, işlemle birlikte
 * saklanır; kaynak 1 saatlikleri iki yıl sonra siler.
 */
export interface Frame extends PackedCandles {
  /** İlk mumda EMA 50 ve 200 */
  ema: [number, number];
}
export interface Frames { h4: Frame; d: Frame }

/** Girişten önceki ve sonraki mum sayısı */
const SPAN = { h4: [108, 14], d: [112, 8] } as const;

export function framesOf(bars: readonly Candle[], opensAt: 17 | 18, at: number, tick: number, px: (p: number) => number): Frames | null {
  const cut = (list: readonly Candle[], [before, after]: readonly [number, number], step: number): Frame | null => {
    const entered = list.filter((b) => b.t <= at).length - 1;
    if (entered < 0) return null;
    const first = Math.max(0, entered - before);
    return { ...packCandles(list.slice(first, entered + after + 1), tick, step), ema: [px(emaAt(list, 50, first)), px(emaAt(list, 200, first))] };
  };
  // Günün ilk mumu tatilde geç gelse de günlük mum hep aynı saatte başlar
  const days = daily(bars).map((b) => ({ ...b, t: dayStart(dayOf(b.t)) + (opensAt - 17) * HOUR }));
  const h4 = cut(fourHour(bars, opensAt), SPAN.h4, 4 * HOUR);
  const d = cut(days, SPAN.d, 24 * HOUR);
  return h4 && d ? { h4, d } : null;
}
