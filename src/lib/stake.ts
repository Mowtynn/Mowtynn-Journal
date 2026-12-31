import type { Trade } from '../types';
import { riskStop } from './market/query';
import { grossPerLot, pointValue } from './shotMoney';
import { rOf, roundR, statusOfR } from './tradeModel';

/**
 * Kayıttaki girişin başlangıç riski ve net sonucu, aynı birimde: paritenin lot karşılığı biliniyorsa dolar, bilinmiyorsa (endeks) lot × fiyat.
 * Saf fonksiyonlar.
 */
export interface Stake { risk: number; gain: number }
type Paid = Pick<Trade, 'fill' | 'type' | 'asset'>;

/** `stop` ile ölçülen risk. `net`: hesaba geçen tutardan, giderleri içerir; `move`: yalnızca fiyat farkından (R). Stop ya da lot bilinmiyorsa null */
function measured({ fill: f, type, asset }: Paid, stop: number | undefined): { risk: number; net: number | null; move: number } | null {
  const sign = type === 'LONG' ? 1 : -1;
  const far = f && stop ? (f.entry - stop) * sign : 0;
  if (!f?.lots || !(far > 0)) return null;
  const perLot = grossPerLot(asset, f.entry, stop!);
  const risk = f.lots * (perLot ?? far);
  return { risk, net: perLot === null || f.net === undefined ? null : f.net / risk, move: ((f.exit - f.entry) * sign) / far };
}

/** Kayıttaki tutardan, o da yoksa fiyattan bulunan sonuç (R) */
export function paidR(t: Paid, stop: number | undefined): number | null {
  const x = measured(t, stop);
  if (!x) return null;
  const { entry, exit, lots, net } = t.fill!;
  const point = x.net === null && net !== undefined ? pointValue(t.asset, (exit - entry) * (t.type === 'LONG' ? 1 : -1), lots!, net) : null;
  return roundR(x.net ?? (point ? net! / (point * x.risk) : x.move));
}

/**
 * Bölünmüş riskin hesabına giren risk ve sonuç. Tutar kayıtlı R'yi veriyorsa kuruşuyla girer. Vermiyorsa kayıtlı R geçerlidir: elle düzeltilmiş R
 * başka bir başlangıç riski demektir (stop sonradan taşınmıştır), risk tutardan ve ondan bulunur
 */
export function stakeOf(t: Trade): Stake | null {
  const x = measured(t, riskStop(t.fill));
  if (!x) return null;
  const r = rOf(t);
  const net = x.net === null ? null : x.net * x.risk;
  if (net !== null && roundR(x.net!) === r) return { risk: x.risk, gain: net };
  const typed = net !== null && roundR(x.move) !== r && statusOfR(r) !== 'BREAKEVEN' && net * r > 0;
  return typed ? { risk: net / r, gain: net } : { risk: x.risk, gain: r * x.risk };
}
