import { useMemo, useState } from 'react';
import { useBoxSize } from '../../hooks/useBoxSize';
import { guideValues, monotonePath } from '../../lib/curve';
import { formatR } from '../../lib/format';
import { WINDOW, type RecentPoint } from '../../lib/recentWindow';
import { rTone } from '../../lib/tone';

/**
 * Son 20 işlemin kayan ortalaması (dolu çizgi) ve ondan önceki işlemlerin ortalaması (ince, kesikli). Birimi işlem başı R'dir, Toplam R eğrisiyle
 * aynı ölçeğe konmaz. Sırası bilinmeyen noktada çizgi kopar, değer uydurulmaz.
 */
const PAD = { top: 12, bottom: 10, left: 6, right: 48 };
const DATE = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const CARD = 190;

export function RollingLine({ points, className = '' }: { points: readonly RecentPoint[]; className?: string }) {
  const { box, size } = useBoxSize<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const g = useMemo(() => {
    const { w, h } = size;
    const values = points.flatMap((p) => [p.last, p.past]).filter((v): v is number => v !== null);
    if (!w || !h || !values.length) return null;
    const [min, max] = [Math.min(0, ...values), Math.max(0, ...values)];
    const range = max - min || 1;
    const x = (i: number) => (points.length < 2 ? (w - PAD.right) / 2 : PAD.left + (i / (points.length - 1)) * (w - PAD.left - PAD.right));
    const y = (v: number) => PAD.top + ((max - v) / range) * (h - PAD.top - PAD.bottom);
    /** Kopuk yerlerden bölünmüş çizgi; tek kalan nokta daire olur */
    const line = (key: 'last' | 'past') => {
      const runs: { x: number; y: number }[][] = [[]];
      points.forEach((p, i) => { const v = p[key]; if (v === null) runs.push([]); else runs[runs.length - 1].push({ x: x(i), y: y(v) }); });
      return { d: runs.map(monotonePath).join(''), dots: runs.filter((r) => r.length === 1).flat() };
    };
    return { x, y, last: line('last'), past: line('past'), guides: guideValues(min, max) };
  }, [size, points]);
  const nearest = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || points.length < 2) return points.length ? 0 : null;
    return Math.max(0, Math.min(points.length - 1, Math.round(((clientX - r.left - PAD.left) / (size.w - PAD.left - PAD.right)) * (points.length - 1))));
  };
  const seen = at !== null && g ? points[at] : undefined;
  const end = points[points.length - 1];
  return (
    <div className={className}>
      <div
        ref={box}
        className="relative h-[150px] sm:h-[170px] touch-pan-y"
        onPointerMove={(e) => e.pointerType !== 'touch' && setAt(nearest(e.clientX))}
        onPointerLeave={(e) => e.pointerType !== 'touch' && setAt(null)}
        onClick={(e) => { const i = nearest(e.clientX); setAt((old) => (old === i ? null : i)); }}
      >
        {g && (
          <svg width={size.w} height={size.h} className="absolute inset-0 block" aria-hidden="true">
            {g.guides.map((v) => (
              <g key={v}>
                <line x1={PAD.left} x2={size.w - PAD.right} y1={g.y(v)} y2={g.y(v)} stroke={v === 0 ? 'var(--color-zinc-600)' : 'var(--color-zinc-800)'} strokeDasharray={v === 0 ? '3 4' : undefined} />
                <text x={size.w - PAD.right + 12} y={g.y(v)} dy="0.33em" fill="var(--color-zinc-500)" fontSize="12" className="tabular-nums">{v === 0 ? '0R' : formatR(v)}</text>
              </g>
            ))}
            {seen && <line x1={g.x(at!)} x2={g.x(at!)} y1={0} y2={size.h} stroke="var(--color-zinc-600)" />}
            <path d={g.past.d} fill="none" stroke="var(--color-zinc-400)" strokeWidth={1.5} strokeDasharray="6 5" strokeLinecap="round" />
            <path d={g.last.d} fill="none" stroke="var(--color-blue-400)" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" />
            {g.past.dots.map((p) => <circle key={p.x} cx={p.x} cy={p.y} r={2.5} fill="var(--color-zinc-400)" />)}
            {g.last.dots.map((p) => <circle key={p.x} cx={p.x} cy={p.y} r={3} fill="var(--color-blue-300)" />)}
            {(seen ?? end).last !== null && <circle cx={g.x(seen ? at! : points.length - 1)} cy={g.y((seen ?? end).last!)} r={4} fill="var(--color-blue-300)" stroke="var(--color-zinc-900)" strokeWidth={2} />}
          </svg>
        )}
        {seen && g && (
          <div className="absolute z-20 top-1 pointer-events-none rounded-xl border border-zinc-700/80 bg-zinc-900 shadow-2xl px-3.5 py-2.5 text-label text-zinc-400 tabular-nums" style={{ width: CARD, left: g.x(at!) > size.w / 2 ? Math.max(0, g.x(at!) - CARD - 12) : g.x(at!) + 12 }}>
            <p className="flex justify-between gap-3 text-zinc-200"><span>{seen.n}. İşlem</span><span>{DATE.format(Date.parse(`${seen.day}T12:00:00Z`))}</span></p>
            <p className="mt-1 flex justify-between gap-3">Son {WINDOW} <b className={`font-semibold ${seen.last === null ? '' : rTone(seen.last)}`}>{seen.last === null ? 'Sıra Belirsiz' : formatR(seen.last)}</b></p>
            {seen.n >= 2 * WINDOW && <p className="flex justify-between gap-3">Önceki {seen.n - WINDOW} <b className="font-semibold text-zinc-300">{seen.past === null ? 'Sıra Belirsiz' : formatR(seen.past)}</b></p>}
          </div>
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-label text-zinc-500 tabular-nums">
        <span>{points[0].n}{points.length > 1 ? ` – ${end.n}` : ''}. İşlem</span>
        <span className="ml-auto flex items-center gap-1.5"><i aria-hidden className="w-4 h-0.5 rounded-full bg-blue-400" /> Son {WINDOW}</span>
        {points.some((p) => p.past !== null) && <span className="flex items-center gap-1.5"><i aria-hidden className="w-4 border-t-[1.5px] border-dashed border-zinc-400" /> Öncekiler</span>}
      </div>
    </div>
  );
}
