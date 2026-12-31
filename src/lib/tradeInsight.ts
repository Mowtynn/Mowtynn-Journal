import type { Trade } from '../types';
import { getTradeAccountKind } from '../constants/constants';
import { roundTo } from './format';
import { rOrNull } from './tradeModel';

/** Aynı hesap türündeki diğer işlemlerin ortalama R'si (işlem detayındaki kıyas) */
export interface Expectancy {
  avgR: number;
  n: number;
}
/** Kıyas için en az bu kadar başka işlem gerekir */
const EXPECTANCY_MIN_N = 3;

/** Bu işlem hariç ortalama R (işlemler lib/ideas'tan); yeterli işlem yoksa null. Demo işlem yalnızca demolarla, prop yalnızca prop'larla kıyaslanır */
export function expectancyWithout(trade: Trade, all: readonly Trade[]): Expectancy | null {
  const kind = getTradeAccountKind(trade);
  let sum = 0;
  let n = 0;
  for (const t of all) {
    const r = rOrNull(t);
    if (t.id === trade.id || getTradeAccountKind(t) !== kind || r === null) continue;
    sum += r;
    n++;
  }
  return n < EXPECTANCY_MIN_N ? null : { avgR: roundTo(sum / n), n };
}
