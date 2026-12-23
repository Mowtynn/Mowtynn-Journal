import { formatR } from '../../lib/format';
import type { Expectancy } from '../../lib/tradeInsight';

/**
 * İşlem detayı · sonuç kartı (R ve hesabın ortalama beklentisiyle kıyası).
 */

const fmt = (v: number, d = 2) => v.toLocaleString('en-US', { maximumFractionDigits: d });
const tone = (v: number) => (v > 0 ? 'text-emerald-400' : v < 0 ? 'text-rose-400' : 'text-zinc-300');


/* ---------------- Sonuç ---------------- */
const RESULT_WORD = (r: number) => (r > 0 ? 'Kazanç' : r < 0 ? 'Kayıp' : 'Başabaş');
const signedR = (v: number) => (Math.abs(v) < 0.005 ? '0R' : `${v > 0 ? '+' : '−'}${fmt(Math.abs(v))}R`);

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
  const fill = r > 0 ? 'bg-emerald-400/80' : r < 0 ? 'bg-rose-400/80' : 'bg-blue-300/80';
  const dot = r > 0 ? 'bg-emerald-300' : r < 0 ? 'bg-rose-300' : 'bg-blue-200';
  const a = avg === null ? null : pos(avg);
  return (
    <div className="mt-5" aria-hidden>
      <div className="relative h-1.5 rounded-full bg-zinc-800">
        {ticks.map((v) => (
          <span key={v} className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-px ${v === 0 ? 'h-3.5 bg-zinc-500' : 'h-2 bg-zinc-700'}`} style={{ left: `${pos(v)}%` }} />
        ))}
        <span className={`absolute inset-y-0 rounded-full ${fill}`} style={{ left: `${Math.min(z, p)}%`, width: `${Math.abs(p - z)}%` }} />
        {a !== null && <span className="absolute -top-2.5 -translate-x-1/2 w-0 h-0 border-x-[4px] border-x-transparent border-t-[5px] border-t-blue-300" style={{ left: `${a}%` }} />}
        <span className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full border-[3px] border-zinc-900 ${dot}`} style={{ left: `${p}%` }} />
      </div>
      <div className="relative h-4 mt-2.5">
        {labels.map((v) => (
          <span
            key={v}
            className={`absolute top-0 text-label leading-none tabular-nums ${v === 0 ? 'text-zinc-300' : 'text-zinc-500'} ${v === lo ? '' : v === hi ? '-translate-x-full' : '-translate-x-1/2'}`}
            style={{ left: `${pos(v)}%` }}
          >
            {v === 0 ? '0' : `${v > 0 ? '+' : '−'}${Math.abs(v)}R`}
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
export function ResultPanel({ realizedR, expectancy = null, dense = 0 }: { realizedR: number; expectancy?: Expectancy | null; dense?: number }) {
  const avg = expectancy ? expectancy.avgR : null;
  const diff = avg === null ? 0 : Math.round((realizedR - avg) * 100) / 100;
  return (
    <section className="max-lg:order-1! max-lg:pt-5">
      <div className="flex items-baseline justify-between gap-4">
        <p className="flex items-baseline gap-3">
          <span className={`${dense ? 'text-3xl' : 'text-4xl'} font-semibold tabular-nums ${tone(realizedR)}`}>{formatR(realizedR)}</span>
          <span className="text-sm text-zinc-400">{RESULT_WORD(realizedR)}</span>
        </p>
        {avg !== null && dense < 3 && (
          <span className="text-label text-zinc-500 text-right" title={`Diğer ${expectancy!.n} işlemin ortalaması ${signedR(avg)}`}>
            {Math.abs(diff) < 0.005 ? 'ortalamada' : <>ortalamanın <span className="tabular-nums text-zinc-300">{fmt(Math.abs(diff))}R</span> {diff > 0 ? 'üstünde' : 'altında'}</>}
          </span>
        )}
      </div>
      {dense < 2 && <RRuler r={realizedR} avg={avg} />}
    </section>
  );
}
