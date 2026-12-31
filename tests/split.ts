import type { Trade, TradeFill } from '../src/types';
import { roundR, statusOfR } from '../src/lib/tradeModel';
import { nyInputToTs, toNyInput, trInput } from '../src/lib/tradingTime';

/** Platformdan aktarılmış giriş: risk dolar, sonuç R ile verilir; lot ve net tutar onlardan çıkar. Fiyatlar uydurmadır */
export interface Entry {
  id?: string;
  /** "MM-DDTHH:mm:ss", UTC, 2027 */
  open: string;
  close: string;
  risk?: number;
  r: number;
  entry?: number;
  stop?: number;
  target?: number;
  account?: string;
  /** Komisyon ve swap toplamı ($, eksi) */
  costs?: number;
  trade?: Partial<Trade>;
  fill?: Partial<TradeFill>;
}
let count = 0;
const utc = (s: string) => Date.parse(`2027-${s}Z`);
export function entryOf({ id = `g${++count}`, open, close, risk = 40, r, entry = 1.2, stop = 1.198, target, account = 'hesap', costs = 0, trade = {}, fill = {} }: Entry): Trade {
  const at = utc(open);
  const lots = risk / (Math.abs(entry - stop) * 100_000);
  const net = Math.round((r * risk + costs) * 100) / 100;
  const rr = roundR(net / risk);
  return {
    id, asset: 'EURUSD', type: stop < entry ? 'LONG' : 'SHORT', rr, status: statusOfR(rr), notes: '', screenshot: null, prop: true,
    createdAt: nyInputToTs(trInput(at))!, entryNy: toNyInput(at).slice(11), session: 'LON', ...trade,
    fill: { entry, exit: entry + r * (entry - stop), stop, ...(target ? { target } : {}), openedAt: at, closedAt: utc(close), lots, net, ...(account ? { account } : {}), ...fill },
  };
}
