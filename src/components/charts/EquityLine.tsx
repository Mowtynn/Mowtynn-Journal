import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Trade } from '../../types';
import type { CurvePoint } from '../../lib/performance';
import { guideValues, monotonePath } from '../../lib/curve';
import { formatR } from '../../lib/format';
import { nyWallDate } from '../../lib/tradingTime';
import { rTone, rText, Direction } from '../tradeList/TradeTable';

/**
 * Kümülatif R eğrisi. Ana Panel'de sade çizgi, Performans'ta (`detailed`) kılavuz çizgileri, tarihler ve noktanın bilgisiyle.
 * İlk açılışta soldan sağa bir kez çizilir; yeni işlem eklenince yalnızca son parça uzar.
 */

const DATE = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });
const DATE_LONG = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'short' });
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export const EquityLine = React.memo(function EquityLine({ points, detailed = false, onOpen, className = '' }: { points: CurvePoint[]; detailed?: boolean; onOpen?: (t: Trade) => void; className?: string }) {
  const id = useId().replace(/:/g, '');
  const box = useRef<HTMLDivElement>(null);
  const line = useRef<SVGPathElement>(null);
  const area = useRef<SVGPathElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const g = useMemo(() => {
    const { w, h } = size;
    if (!w || !h || !points.length) return null;
    const padTop = detailed ? 18 : 8;
    const padBottom = detailed ? 14 : 6;
    const padRight = detailed ? 48 : 7;
    const padLeft = detailed ? 6 : 1;
    const values = [0, ...points.map((p) => p.cum)];
    const max = Math.max(...values);
    const min = Math.min(...values);
    const range = max - min || 1;
    const x = (i: number) => padLeft + (i / (values.length - 1)) * (w - padLeft - padRight);
    const y = (v: number) => padTop + ((max - v) / range) * (h - padTop - padBottom);
    const pts = values.map((v, i) => ({ x: x(i), y: y(v) }));
    const d = monotonePath(pts);
    return { pts, d, fill: `${d}L${pts[pts.length - 1].x},${y(min)}L${pts[0].x},${y(min)}Z`, zero: y(0), guides: detailed ? guideValues(min, max).map((v) => ({ v, y: y(v) })) : [], left: padLeft, right: w - padRight };
  }, [size, points, detailed]);

  // Çizim: ilk açılışta baştan sona, sonra yalnızca eklenen parça
  const drawn = useRef(0);
  const ready = !!g;
  useEffect(() => {
    const el = line.current;
    if (!ready || !el?.animate) return;
    const n = points.length;
    const from = drawn.current;
    drawn.current = n;
    if (from === n || reduced() || document.hidden) return;
    const keep = from > 0 && n > from ? from / n : 0;
    const ms = keep ? 700 : 900;
    el.animate([{ strokeDasharray: '1 1', strokeDashoffset: 1 - keep }, { strokeDasharray: '1 1', strokeDashoffset: 0 }], { duration: ms, easing: 'cubic-bezier(0.4, 0, 0.1, 1)' });
    if (!keep) area.current?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: ms + 250, easing: 'ease-out' });
  }, [ready, points.length]);

  const nearest = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || !g || !points.length) return null;
    const f = (clientX - r.left - g.left) / (g.right - g.left);
    return Math.max(0, Math.min(points.length - 1, Math.round(f * points.length) - 1));
  };
  const labels = useMemo(() => {
    if (!detailed || !g) return [];
    const n = points.length;
    const count = Math.min(n, Math.max(2, Math.floor((g.right - g.left) / 110)));
    const idx = new Set(Array.from({ length: count }, (_, k) => Math.round((k * (n - 1)) / Math.max(1, count - 1))));
    // Aynı güne düşen etiket bir kez yazılır
    return [...idx]
      .map((i) => ({ i, x: g.pts[i + 1].x, text: DATE.format(nyWallDate(points[i].trade.createdAt)) }))
      .filter((l, k, all) => k === all.length - 1 || l.text !== all[k + 1].text);
  }, [detailed, g, points]);

  // İşaretli nokta silinmiş olabilir (telefonda dokunuş bilgisi açık kalır, işlem oradan açılıp silinir)
  const at = hover !== null && g && points[hover] ? { p: g.pts[hover + 1], c: points[hover] } : null;
  const last = g?.pts[g.pts.length - 1];

  return (
    <div className={className}>
      <div
        ref={box}
        className={`relative h-full w-full ${detailed ? 'cursor-pointer touch-pan-y' : ''}`}
        onPointerMove={detailed ? (e) => e.pointerType !== 'touch' && setHover(nearest(e.clientX)) : undefined}
        onPointerLeave={detailed ? (e) => e.pointerType !== 'touch' && setHover(null) : undefined}
        onClick={
          detailed
            ? (e) => {
                const i = nearest(e.clientX);
                if (i === null) return;
                // Dokunmatikte ilk dokunuş bilgiyi gösterir, aynı noktaya ikinci dokunuş işlemi açar
                const touch = (e.nativeEvent as PointerEvent).pointerType === 'touch';
                if (touch && hover !== i) setHover(i);
                else onOpen?.(points[i].trade);
              }
            : undefined
        }
      >
        {g && last && (
          <svg width={size.w} height={size.h} className="absolute inset-0 block" aria-hidden="true">
            <defs>
              <linearGradient id={`f${id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="var(--color-blue-400)" stopOpacity="0.26" />
                <stop offset="1" stopColor="var(--color-blue-400)" stopOpacity="0" />
              </linearGradient>
            </defs>
            {g.guides.map((l) => (
              <g key={l.v}>
                <line x1={g.left} x2={g.right} y1={l.y} y2={l.y} stroke={l.v === 0 ? 'var(--color-zinc-600)' : 'var(--color-zinc-800)'} strokeDasharray={l.v === 0 ? '3 4' : undefined} />
                <text x={g.right + 12} y={l.y} dy="0.33em" fill="var(--color-zinc-500)" fontSize="12" className="tabular-nums">
                  {l.v === 0 ? '0R' : formatR(l.v)}
                </text>
              </g>
            ))}
            <path ref={area} d={g.fill} fill={`url(#f${id})`} />
            <path ref={line} d={g.d} pathLength={1} fill="none" stroke="var(--color-blue-400)" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" />
            {at && <line x1={at.p.x} x2={at.p.x} y1={0} y2={size.h} stroke="var(--color-zinc-600)" />}
            {!at && <circle cx={last.x} cy={last.y} r={4} fill="var(--color-blue-300)" stroke="var(--color-zinc-900)" strokeWidth={2} />}
            {at && <circle cx={at.p.x} cy={at.p.y} r={5} fill="var(--color-blue-300)" stroke="var(--color-zinc-900)" strokeWidth={2.5} />}
          </svg>
        )}
        {at && (
          <div
            className="absolute top-2 z-20 w-56 pointer-events-none rounded-xl border border-zinc-700/80 bg-zinc-900 shadow-2xl px-4 py-3.5 text-sm"
            style={at.p.x > size.w / 2 ? { right: size.w - at.p.x + 16 } : { left: at.p.x + 16 }}
          >
            <p className="text-label text-zinc-400">{DATE_LONG.format(nyWallDate(at.c.trade.createdAt))}</p>
            <p className="mt-1 flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 min-w-0">
                <b className="font-semibold text-zinc-100">{at.c.trade.asset}</b>
                <Direction type={at.c.trade.type} />
              </span>
              <b className={`font-semibold tabular-nums ${rTone(at.c.trade.rr)}`}>{rText(at.c.trade.rr)}</b>
            </p>
            <p className="mt-2.5 pt-2.5 border-t border-zinc-800 flex justify-between text-zinc-400">
              Toplam <span className="tabular-nums text-zinc-200">{formatR(at.c.cum)}</span>
            </p>
            {at.c.drawdown < -1e-9 && (
              <p className="mt-1 flex justify-between text-zinc-400">
                Zirveden <span className="tabular-nums text-rose-300">{formatR(at.c.drawdown)}</span>
              </p>
            )}
          </div>
        )}
      </div>
      {detailed && (
        <div className="relative h-6 mt-1.5 text-label text-zinc-500" aria-hidden>
          {labels.map((l, k) => (
            <span key={l.i} className={`absolute whitespace-nowrap ${k === 0 ? '' : k === labels.length - 1 ? '-translate-x-full' : '-translate-x-1/2'}`} style={{ left: k === 0 ? g!.left : l.x }}>
              {l.text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
});
