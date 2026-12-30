import type { Candle } from './levels';

/** Kapanışların üstel ortalaması; sonuç, istenen sıradaki değerdir */
export function emaAt(bars: readonly Candle[], length: number, index: number): number {
  const k = 2 / (length + 1);
  let v = bars[0].c;
  for (let i = 1; i <= index; i++) v += k * (bars[i].c - v);
  return v;
}
