import type { Trade } from '../types';
import { riskStop } from './market/query';
import { grossPerLot, LEAST_MOVE, pointValue, riskOf } from './shotMoney';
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

/** Giderler sonucu en çok bu kadar (R) oynatır: fark daha büyükse lot ya da tutar yanlış okunmuştur, sonuç yalnızca fiyattandır */
const MOST_COSTS = 0.5;
/**
 * Kaydın kendi bilgilerinden çıkan sonuç (R), aktarımdakiyle aynı kuralla (shotMoney · resultR): ilk stop biliniyorsa ondan, lot ve tutar
 * varsa giderleriyle. Başlangıç riski bilinmiyorsa null
 */
export function recordedR({ fill: f, type, asset }: Paid): number | null {
  const x = f ? riskOf({ type, ...f }) : null;
  if (!f || !x) return null;
  const { stop, risk, move } = x;
  if (!f.lots || f.net === undefined) return roundR(move / risk);
  const perLot = grossPerLot(asset, f.entry, stop);
  const point = perLot === null && Math.abs(move) >= LEAST_MOVE * risk ? pointValue(asset, move, f.lots, f.net) : null;
  const money = perLot !== null ? perLot * f.lots : point ? point * f.lots * risk : null;
  return roundR(money && Math.abs(f.net / money - move / risk) <= MOST_COSTS ? f.net / money : move / risk);
}

/** Başlangıç riski bilinmiyor, girişine yakın kapandığı için uygulama 0R önermişti ve değiştirilmedi: sonuç tahmindir */
export const isGuess = (t: Trade): boolean => t.fill?.auto === t.rr && recordedR(t) === null;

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
