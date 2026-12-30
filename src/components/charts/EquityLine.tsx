import React, { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Trade } from '../../types';
import type { CurvePoint } from '../../lib/performance';
import { guideValues, monotonePath } from '../../lib/curve';
import { formatR } from '../../lib/format';
import { nyWallDate } from '../../lib/tradingTime';
import { resultTone, rText } from '../../lib/tone';
import { rOf } from '../../lib/tradeModel';
import { Direction } from '../tradeList/TradeTable';

/**
 * Kümülatif R eğrisi. Ana Panel'de sade çizgi, Performans'ta (`detailed`) kılavuz çizgileri, tarihler ve noktanın bilgisiyle.
 * İlk açılışta soldan sağa bir kez çizilir; yeni işlem eklenince yalnızca son parça uzar.
 */

const DATE = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });
const DATE_LONG = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', weekday: 'short' });
/** Nokta kartının genişliği (px) */
const CARD = 238;
/** Kart noktanın sığdığı yanında durur; dar ekranda iki yana da sığmazsa noktanın üstünü örtmeyen uçta (altta ya da üstte) */
const cardPlace = (p: { x: number; y: number }, box: { w: number; h: number }): React.CSSProperties => {
  if (p.x + 16 + CARD <= box.w && p.x <= box.w / 2) return { top: 8, left: p.x + 16 };
  if (p.x - 16 - CARD >= 0) return { top: 8, left: p.x - 16 - CARD };
  const left = Math.max(0, Math.min(p.x - CARD / 2, box.w - CARD));
  return p.y > box.h / 2 ? { top: 8, left } : { bottom: 8, left };
};
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export const EquityLine = React.memo(function EquityLine({ points, detailed = false, onOpen, className = '' }: { points: CurvePoint[]; detailed?: boolean; onOpen?: (t: Trade) => void; className?: string }) {
  const id = useId().replace(/:/g, '');
  const box = useRef<HTMLDivElement>(null);
  const curve = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [hover, setHover] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => {
      const [w, h] = [el.clientWidth, el.clientHeight];
      // Sekme gizliyken ölçü 0 gelir: son ölçü kalır, sekmeye dönünce eğri yeniden kurulmaz
      if (w && h) setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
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
    const padLeft = 1;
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

  // Çizim: ilk açılışta soldan sağa, sona işlem eklenince yalnızca yeni parça; çizgi, dolgu ve uçtaki nokta birlikte açılır.
  // İşlem silinince ya da filtre değişince eğri baştan çizilmez, yeni haliyle yumuşakça belirir
  const drawn = useRef<string[]>([]);
  const ready = !!g;
  useLayoutEffect(() => {
    const el = curve.current;
    if (!g || !el?.animate) return;
    const old = drawn.current;
    drawn.current = points.map((p) => p.trade.id);
    const same = old.every((tradeId, i) => points[i]?.trade.id === tradeId);
    if ((same && old.length === points.length) || reduced() || document.hidden) return;
    if (!same) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
      return;
    }
    const from = old.length ? g.pts[old.length].x : 0;
    el.animate([{ clipPath: `inset(0 ${size.w - from}px 0 0)` }, { clipPath: 'inset(0 0 0 0)' }], { duration: from ? 700 : 900, easing: 'cubic-bezier(0.4, 0, 0.1, 1)' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, points]);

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
          <>
            {(detailed || at) && (
              <svg width={size.w} height={size.h} className="absolute inset-0 block" aria-hidden="true">
                {g.guides.map((l) => (
                  <g key={l.v}>
                    <line x1={g.left} x2={g.right} y1={l.y} y2={l.y} stroke={l.v === 0 ? 'var(--color-zinc-600)' : 'var(--color-zinc-800)'} strokeDasharray={l.v === 0 ? '3 4' : undefined} />
                    <text x={g.right + 12} y={l.y} dy="0.33em" fill="var(--color-zinc-500)" fontSize="12" className="tabular-nums">
                      {l.v === 0 ? '0R' : formatR(l.v)}
                    </text>
                  </g>
                ))}
                {at && <line x1={at.p.x} x2={at.p.x} y1={0} y2={size.h} stroke="var(--color-zinc-600)" />}
              </svg>
            )}
            <svg ref={curve} width={size.w} height={size.h} className="absolute inset-0 block" aria-hidden="true">
              <defs>
                <linearGradient id={`f${id}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="var(--color-blue-400)" stopOpacity="0.26" />
                  <stop offset="1" stopColor="var(--color-blue-400)" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={g.fill} fill={`url(#f${id})`} />
              <path d={g.d} fill="none" stroke="var(--color-blue-400)" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" />
              {at ? (
                <circle cx={at.p.x} cy={at.p.y} r={5} fill="var(--color-blue-300)" stroke="var(--color-zinc-900)" strokeWidth={2.5} />
              ) : (
                <circle cx={last.x} cy={last.y} r={4} fill="var(--color-blue-300)" stroke="var(--color-zinc-900)" strokeWidth={2} />
              )}
            </svg>
          </>
        )}
        {at && (
          <div className="absolute z-20 pointer-events-none rounded-xl border border-zinc-700/80 bg-zinc-900 shadow-2xl px-4 py-3 text-sm" style={{ width: CARD, ...cardPlace(at.p, size) }}>
            <p className="flex items-baseline justify-between gap-3 text-label text-zinc-400">
              {DATE_LONG.format(nyWallDate(at.c.trade.createdAt))}
              <span>Toplam <span className="tabular-nums text-zinc-200">{formatR(at.c.cum)}</span></span>
            </p>
            <p className="mt-1 flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 min-w-0">
                <b className="font-semibold text-zinc-100">{at.c.trade.asset}</b>
                <Direction type={at.c.trade.type} />
              </span>
              <b className={`font-semibold tabular-nums ${resultTone(rOf(at.c.trade))}`}>{rText(rOf(at.c.trade))}</b>
            </p>
            {at.c.drawdown < 0 && (
              <p className="mt-1 flex justify-between text-label text-zinc-400">
                Zirveden <span className="tabular-nums text-rose-300">{formatR(at.c.drawdown)}</span>
              </p>
            )}
          </div>
        )}
      </div>
      {detailed && (
        <div className="relative h-6 mt-1.5 text-label text-zinc-500" aria-hidden>
          {labels.map((l, k) => (
            <span key={l.i} className={`absolute whitespace-nowrap ${k === 0 ? '' : k === labels.length - 1 ? '-translate-x-full' : '-translate-x-1/2'}`} style={{ left: k === 0 ? 0 : l.x }}>
              {l.text}
            </span>
          ))}
        </div>
      )}
    </div>
  );
});
