import type { Trade } from '../types';
import { getTradeAccountKind } from '../constants/constants';
import { roundTo } from './format';

/** Aynı hesap türündeki diğer işlemlerin ortalama R'si (işlem detayındaki kıyas) */
export interface Expectancy {
  avgR: number;
  n: number;
}
/** Kıyas için en az bu kadar başka işlem gerekir */
const EXPECTANCY_MIN_N = 3;

/** Bu işlem hariç ortalama R; yeterli işlem yoksa null. Demo işlem yalnızca demolarla, prop yalnızca prop'larla kıyaslanır */
export function expectancyWithout(trade: Trade, all: readonly Trade[]): Expectancy | null {
  const kind = getTradeAccountKind(trade);
  let sum = 0;
  let n = 0;
  for (const t of all) {
    if (t.id === trade.id || getTradeAccountKind(t) !== kind || typeof t.rr !== 'number' || !Number.isFinite(t.rr)) continue;
    sum += t.rr;
    n++;
  }
  return n < EXPECTANCY_MIN_N ? null : { avgR: roundTo(sum / n), n };
}
