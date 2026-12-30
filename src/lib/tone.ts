import { formatR, roundTo } from './format';
import { statusOfR } from './tradeModel';

/** Tek işlemin sonucu: "+2R", "BE"; bozuk kayıtta "—" */
export const rText = (r: number | null): string => (r === null ? '—' : r === 0 ? 'BE' : formatR(r));

/** Sonucun rengi: artı yeşil, eksi mercan. Ekranda yazan (yuvarlanmış) sayıya göredir: "0R" hiçbir yerde renkli görünmez */
export const rTone = (r: number | null, neutral = 'text-zinc-300'): string => {
  if (r === null) return 'text-zinc-500';
  const shown = roundTo(r);
  return shown > 0 ? 'text-emerald-400' : shown < 0 ? 'text-rose-400' : neutral;
};
/** Tek işlemin sonucu: breakeven sayılan küçük R (tradeModel · statusOfR) renksizdir */
export const resultTone = (r: number | null, neutral?: string): string => rTone(r !== null && statusOfR(r) === 'BREAKEVEN' ? 0 : r, neutral);
