import type { Trade } from '../types';
import { riskStop } from './market/query';
import { grossPerLot, isIndex, paidR, riskOf, riskPerLot } from './shotMoney';
import { rOf, roundR, statusOfR } from './tradeModel';

/**
 * Kayıttaki girişin başlangıç riski ve net sonucu, aynı birimde: paritenin lot karşılığı biliniyorsa dolar, bilinmiyorsa (endeks) lot × fiyat.
 * Saf fonksiyonlar.
 */
export interface Stake { risk: number; gain: number }
type Paid = Pick<Trade, 'fill' | 'type' | 'asset'>;

/**
 * `stop` ile ölçülen risk. `net`: hesaba geçen tutardan, giderleri içerir (endekste puanın karşılığı brüt tutardan biliniyorsa); `move`: yalnızca
 * fiyat farkından (R). Stop ya da lot bilinmiyorsa null
 */
function measured({ fill: f, type, asset }: Paid, stop: number | undefined): { risk: number; net: number | null; move: number } | null {
  const sign = type === 'LONG' ? 1 : -1;
  const far = f && stop ? (f.entry - stop) * sign : 0;
  if (!f?.lots || !(far > 0)) return null;
  const perLot = grossPerLot(asset, f.entry, stop!);
  const worth = perLot ?? riskPerLot({ symbol: asset, type, ...f }, stop!);
  return { risk: f.lots * (perLot ?? far), net: worth === null || f.net === undefined ? null : f.net / (worth * f.lots), move: ((f.exit - f.entry) * sign) / far };
}
/** Brüt tutarı saklanmamış kayıtta giderler bilinmez: sonuç ancak fiyat da net tutar da aynı R'yi söylüyorsa kesindir */
export function agreed(t: Paid): boolean {
  const f = t.fill;
  const x = f && f.gross === undefined && f.net !== undefined ? measured({ ...t, fill: { ...f, gross: f.net } }, riskStop(f)) : null;
  return !x || (x.net === null ? !isIndex(t.asset) : roundR(x.net) === roundR(x.move));
}

/** Kaydın kendi bilgilerinden çıkan sonuç (R, shotMoney · paidR); başlangıç riski bilinmiyorsa ya da tutarı fiyatıyla çelişiyorsa null */
export function recordedR({ fill, type, asset }: Paid): number | null {
  const r = fill ? paidR({ symbol: asset, type, ...fill }) : null;
  return r === null ? null : roundR(r);
}
/** Başlangıç riski biliniyor mu: ilk stop, o okunmadıysa girişin gerisindeki kapanış stopu */
export const riskKnown = ({ fill, type }: Pick<Paid, 'fill' | 'type'>): boolean => !!fill && riskOf({ type, ...fill }) !== null;

/** Başlangıç riski bilinmiyor, girişine yakın kapandığı için uygulama 0R önermişti ve değiştirilmedi: sonuç tahmindir */
export const isGuess = (t: Trade): boolean => t.fill?.auto === t.rr && !riskKnown(t);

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
