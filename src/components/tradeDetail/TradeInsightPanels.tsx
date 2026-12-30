import { formatR, rnum, roundTo } from '../../lib/format';
import { statusOfR } from '../../lib/tradeModel';
import { resultTone } from '../../lib/tone';
import type { Expectancy } from '../../lib/tradeInsight';

/**
 * İşlem detayı · sonuç kartı (R ve hesabın ortalama beklentisiyle kıyası).
 */

const WORD = { WIN: 'Kazanç', LOSS: 'Kayıp', BREAKEVEN: 'Breakeven' } as const;
const FILL = { WIN: 'bg-emerald-400/80', LOSS: 'bg-rose-400/80', BREAKEVEN: 'bg-blue-300/80' } as const;
const DOT = { WIN: 'bg-emerald-300', LOSS: 'bg-rose-300', BREAKEVEN: 'bg-blue-200' } as const;

/**
 * R cetveli: sonucun, hesabın ortalama R beklentisine göre yeri.
 * Ölçek sıfırı, sonucu ve ortalamayı kapsar (en az −1R … +1R); sıfırdan sonuca dolgu, sonuçta bir işaret,
 * ortalamada mavi bir işaret. Ortalama yoksa (az işlem) yalnızca sonuç ve sıfır gösterilir.
 */
function RRuler({ r, avg }: { r: number; avg: number | null }) {
  const vals = avg === null ? [r, 0] : [r, avg, 0];
  const lo = Math.min(-1, Math.floor(Math.min(...vals)));
  const hi = Math.max(avg === null ? 3 : 1, Math.ceil(Math.max(...vals)));
  const span = hi - lo;
  const pos = (v: number) => ((v - lo) / span) * 100;
  const z = pos(0);
  const p = pos(r);
  const step = span <= 8 ? 1 : Math.ceil(span / 6);
  const ticks: number[] = [];
  for (let v = lo; v <= hi; v++) if (v === 0 || v === lo || v === hi || v % step === 0) ticks.push(v);
  // Etiketler: uçlar ve sıfır her zaman; aradakiler uçlara çok yakınsa yazılmaz (ör. "+8R +9R" üst üste binmesin)
  const labels = ticks.filter((v) => v === lo || v === hi || v === 0 || (hi - v >= step * 0.75 && v - lo >= step * 0.75 && Math.abs(v) >= step * 0.75));
  const a = avg === null ? null : pos(avg);
  return (
    <div className="mt-5" aria-hidden>
      <div className="relative h-1.5 rounded-full bg-zinc-800">
        {ticks.map((v) => (
          <span key={v} className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-px ${v === 0 ? 'h-3.5 bg-zinc-500' : 'h-2 bg-zinc-700'}`} style={{ left: `${pos(v)}%` }} />
        ))}
        <span className={`absolute inset-y-0 rounded-full ${FILL[statusOfR(r)]}`} style={{ left: `${Math.min(z, p)}%`, width: `${Math.abs(p - z)}%` }} />
        {a !== null && <span className="absolute -top-2.5 -translate-x-1/2 w-0 h-0 border-x-[4px] border-x-transparent border-t-[5px] border-t-blue-300" style={{ left: `${a}%` }} />}
        <span className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-[3px] border-zinc-900 ${DOT[statusOfR(r)]}`} style={{ left: `${p}%` }} />
      </div>
      <div className="relative h-4 mt-2.5">
        {labels.map((v) => (
          <span
            key={v}
            className={`absolute top-0 text-label leading-none ${v === 0 ? 'text-zinc-300' : 'text-zinc-500'} ${v === lo ? '' : v === hi ? '-translate-x-full' : '-translate-x-1/2'}`}
            style={{ left: `${pos(v)}%` }}
          >
            {v === 0 ? '0' : formatR(v)}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Sonuç: R büyük ve önde, altında R cetveli ve hesabın ortalamasıyla kıyası.
 * dense: sol sütun sıkışınca cetvel (2), sonra kıyas satırı da (3) gizlenir.
 */
export function ResultPanel({ realizedR, expectancy = null, dense = 0, className }: { realizedR: number; expectancy?: Expectancy | null; dense?: number; className?: string }) {
  const avg = expectancy ? expectancy.avgR : null;
  const diff = avg === null ? 0 : roundTo(realizedR - avg);
  return (
    <section className={className}>
      <div className="flex items-baseline justify-between gap-4">
        <p className="flex items-baseline gap-3">
          <span className={`${dense ? 'text-3xl' : 'text-4xl'} font-semibold ${resultTone(realizedR)}`}>{formatR(realizedR)}</span>
          <span className="text-sm text-zinc-400">{WORD[statusOfR(realizedR)]}</span>
        </p>
        {avg !== null && dense < 3 && (
          <span className="text-label text-zinc-500 text-right">
            {Math.abs(diff) < 0.005 ? 'Ortalamada' : <>Ortalamanın <span className="text-zinc-300">{rnum(Math.abs(diff))}R</span> {diff > 0 ? 'Üstünde' : 'Altında'}</>}
          </span>
        )}
      </div>
      {dense < 2 && <RRuler r={realizedR} avg={avg} />}
    </section>
  );
}
