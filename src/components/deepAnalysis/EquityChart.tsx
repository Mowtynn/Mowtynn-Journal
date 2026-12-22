import React, { useState, useMemo, useRef, useEffect } from "react";
import { formatR } from "../../lib/format";
import type { Trade } from "../../types";

/** Eğrinin bir noktası (işlem, gün, hafta ya da ay): o ana kadarki kümülatif R ve noktaya düşen işlemler */
export interface EquityChartPoint {
  label: string;
  fullTitle: string;
  cumulativePnl: number;
  drawdown: number;
  trades: Trade[];
}

const W = 600;
const H = 180;
const PAD_X = 10;
const PAD_Y = 16;
/** Bir noktanın kapsadığı dönem (süzgece göre): bilgi kutusunda o dönemin R'si */
const PERIOD: Record<string, string> = { trade: 'Bu işlem', daily: 'O gün', weekly: 'O hafta', monthly: 'O ay' };
const rTone = (v: number) => (v > 1e-9 ? 'text-emerald-400' : v < -1e-9 ? 'text-rose-400' : 'text-zinc-300');

export const MemoizedEquityChart = React.memo(function MemoizedEquityChart({ 
  chartEquityCurve, 
  equityFilter, 
  setSelectedEquityPoint 
}: { 
  chartEquityCurve: EquityChartPoint[];
  equityFilter: string;
  setSelectedEquityPoint: (val: { title: string; trades: Trade[] } | null) => void;
}) {
    const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

    // Eksen etiketleri: şeridin genişliğine sığacak kadar, döneme eşit yayılmış nokta (ilk ve son dahil).
    // Sabit 15 etiket şeride sığmıyor, baştaki tarihler görünmüyor ve biri yarım kesiliyordu.
    const stripRef = useRef<HTMLDivElement>(null);
    const [stripWidth, setStripWidth] = useState(0);
    useEffect(() => {
      const el = stripRef.current;
      if (!el) return;
      const measure = () => setStripWidth(Math.round(el.getBoundingClientRect().width));
      measure();
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }, []);
    const axisLabels = useMemo(() => {
      const list = chartEquityCurve || [];
      const total = list.length;
      if (total === 0) return [] as { item: EquityChartPoint; index: number }[];
      const longest = list.reduce((m: number, d: EquityChartPoint) => Math.max(m, String(d?.label ?? '').length), 1);
      const perLabel = longest * 6.8 + 16 + 2 + 10; // 12px yazı + yatay iç boşluk + kenarlık + aralık
      const fit = stripWidth > 0 ? Math.floor((stripWidth + 10) / perLabel) : 6;
      const count = Math.max(1, Math.min(15, fit, total));
      if (count >= total) return list.map((item: EquityChartPoint, index: number) => ({ item, index }));
      if (count === 1) return [{ item: list[total - 1], index: total - 1 }];
      const out: { item: EquityChartPoint; index: number }[] = [];
      for (let k = 0; k < count; k++) {
        const index = Math.round((k * (total - 1)) / (count - 1));
        if (!out.length || out[out.length - 1].index !== index) out.push({ item: list[index], index });
      }
      return out;
    }, [chartEquityCurve, stripWidth]);

  

    const chartData = useMemo(() => {
      const list = chartEquityCurve || [];
      const cum = list.map((d) => d.cumulativePnl ?? 0);
      const maxVal = Math.max(0, ...cum);
      const minVal = Math.min(0, ...cum);
      const range = maxVal - minVal || 1;
      const n = Math.max(1, cum.length);
      const x = (i: number) => PAD_X + (i / n) * (W - 2 * PAD_X);
      const y = (v: number) => H - PAD_Y - ((v - minVal) / range) * (H - 2 * PAD_Y);
      const str = (p: { x: number; y: number }[]) => p.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ');

      // İlk nokta 0R başlangıcı; sonrakiler dönemlerin kümülatif R'si
      const pts = [{ x: x(0), y: y(0) }, ...cum.map((v, i) => ({ x: x(i + 1), y: y(v) }))];
      // Kesikli çizgi: kümülatif R'nin 10 noktalık hareketli ortalaması (eğrinin genel yönü)
      const sma = [
        pts[0],
        ...cum.map((_, i) => {
          const from = Math.max(0, i - 9);
          const win = cum.slice(from, i + 1);
          return { x: x(i + 1), y: y(win.reduce((s, v) => s + v, 0) / win.length) };
        }),
      ];
      // Zirveden düşüş: eğri ile o ana kadarki zirve arasındaki alan
      const peak = [pts[0], ...list.map((d, i) => ({ x: x(i + 1), y: y((d.cumulativePnl ?? 0) - (d.drawdown ?? 0)) }))];
      const zero = y(0);
      return {
        pts,
        zero,
        line: str(pts),
        sma: str(sma),
        area: `M ${pts[0].x},${zero} L ${str(pts)} L ${pts[pts.length - 1].x},${zero} Z`,
        underwater: `M ${str(peak)} L ${str([...pts].reverse())} Z`,
      };
    }, [chartEquityCurve]);

    const { pts } = chartData;
    const hoveredPt = hoveredIndex !== null ? pts[hoveredIndex + 1] : null;
    const hoveredItem = hoveredIndex !== null ? chartEquityCurve[hoveredIndex] : null;

    // İmlece en yakın nokta: nokta başına ayrı hedef yerine tek alan (dar aralıkta da kolay seçilir, çizim hafif kalır)
    const boxRef = useRef<HTMLDivElement>(null);
    const nearest = (clientX: number): number | null => {
      const r = boxRef.current?.getBoundingClientRect();
      if (!r || !chartEquityCurve.length) return null;
      const f = (((clientX - r.left) / r.width) * W - PAD_X) / (W - 2 * PAD_X);
      return Math.max(0, Math.min(chartEquityCurve.length - 1, Math.round(f * chartEquityCurve.length) - 1));
    };
    const openPoint = (item?: EquityChartPoint) => {
      if (item?.trades?.length) setSelectedEquityPoint({ title: item.fullTitle || item.label || 'İşlem Geçmişi', trades: item.trades });
    };

    return (
      <div className="flex-1 flex flex-col gap-1.5 relative">
        {/* Masaüstünde eğri, yandaki risk kartlarının boyunu doldurur; telefonda sabit yükseklik */}
        <div
          ref={boxRef}
          className="relative bg-zinc-950/50 border border-zinc-800/80 rounded-2xl h-[200px] sm:h-[220px] lg:h-auto lg:flex-1 lg:min-h-[150px] cursor-pointer touch-pan-y"
          onPointerMove={(e) => setHoveredIndex(nearest(e.clientX))}
          onPointerLeave={() => setHoveredIndex(null)}
          onClick={(e) => {
            const i = nearest(e.clientX);
            if (i !== null) openPoint(chartEquityCurve[i]);
          }}
        >
          <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 w-full h-full" preserveAspectRatio="none" aria-hidden="true">
            <line x1="0" y1={chartData.zero} x2={W} y2={chartData.zero} className="stroke-zinc-700" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
            <path d={chartData.area} className="fill-blue-500/10" />
            <path d={chartData.underwater} className="fill-rose-500/15" />
            <polyline fill="none" className="stroke-zinc-500" strokeWidth="1.25" points={chartData.sma} strokeLinejoin="round" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
            <polyline fill="none" className="stroke-blue-400" strokeWidth="2" points={chartData.line} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            {hoveredPt && <line x1={hoveredPt.x} x2={hoveredPt.x} y1="0" y2={H} className="stroke-zinc-600" vectorEffect="non-scaling-stroke" />}
          </svg>
          {/* Noktalar yalnızca azsa çizilir (onlarca halka eğriyi örtüyordu); imlecin altındaki nokta her zaman görünür */}
          {pts.slice(1).map((p, i) =>
            hoveredIndex === i || pts.length <= 21 ? (
              <span
                key={i}
                aria-hidden
                className={`absolute rounded-full pointer-events-none -translate-x-1/2 -translate-y-1/2 ${hoveredIndex === i ? 'w-3 h-3 bg-blue-300 ring-2 ring-zinc-950' : 'w-1.5 h-1.5 bg-blue-400'}`}
                style={{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%` }}
              />
            ) : null,
          )}

          {hoveredPt && hoveredItem && hoveredIndex !== null && (() => {
            const rows: [string, React.ReactNode][] = [];
            const cum = hoveredItem.cumulativePnl;
            const diff = cum - (hoveredIndex > 0 ? chartEquityCurve[hoveredIndex - 1].cumulativePnl : 0);
            const dd = hoveredItem.drawdown ?? 0;
            const list = hoveredItem.trades || [];
            rows.push(['Kümülatif', <b key="c" className={rTone(cum)}>{formatR(cum)}</b>]);
            rows.push([PERIOD[equityFilter] ?? 'Değişim', <b key="d" className={rTone(diff)}>{formatR(diff)}</b>]);
            if (Math.abs(dd) > 1e-9) rows.push(['Zirveden', <b key="z" className="text-rose-400">{formatR(dd)}</b>]);
            if (list.length > 1) {
              const wins = list.filter((t) => t.status === 'WIN').length;
              const losses = list.filter((t) => t.status === 'LOSS').length;
              const bes = list.length - wins - losses;
              rows.push(['İşlem', <span key="i" className="text-zinc-200">{list.length} · {wins}W {losses}L{bes > 0 ? ` ${bes}BE` : ''}</span>]);
            } else if (list.length === 1) {
              rows.push(['İşlem', <span key="i" className="text-zinc-200">{list[0].asset} <span className={list[0].type === 'LONG' ? 'text-emerald-400' : 'text-rose-400'}>{list[0].type === 'LONG' ? 'Long' : 'Short'}</span></span>]);
            }
            const fx = hoveredPt.x / W;
            // Kutu imlecin karşı yanında durur: noktayı ve eğriyi örtmez
            const side = fx > 0.5 ? { right: `calc(${(1 - fx) * 100}% + 14px)` } : { left: `calc(${fx * 100}% + 14px)` };
            return (
              <div className="absolute top-2.5 z-20 min-w-[168px] pointer-events-none bg-zinc-900 border border-zinc-700/80 rounded-xl shadow-2xl px-3 py-2.5 text-label" style={side}>
                <p className="text-xs font-semibold text-zinc-100 whitespace-nowrap mb-1.5">{hoveredItem.fullTitle || hoveredItem.label}</p>
                <dl className="m-0 flex flex-col gap-1">
                  {rows.map(([k, v]) => (
                    <div key={k} className="flex items-baseline justify-between gap-5">
                      <dt className="text-zinc-400">{k}</dt>
                      <dd className="m-0 tabular-nums whitespace-nowrap">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            );
          })()}
        </div>

        <div className="flex justify-between items-center gap-3 text-xs text-zinc-400 font-sans px-1">
          <span className="shrink-0 whitespace-nowrap text-label text-zinc-500">Başlangıç 0R</span>
          {/* Sağdan sola dizilir: ölçüm tutmazsa en eski etiket alt satıra düşer ve gizlenir, hiçbir etiket yarım kesilmez */}
          <div ref={stripRef} className="flex-1 min-w-0 h-[22px] overflow-hidden flex flex-row-reverse flex-wrap gap-x-2.5 gap-y-2">
            {[...axisLabels].reverse().map(({ item, index }) => (
              <span
                key={index}
                onClick={() => openPoint(item)}
                className="shrink-0 whitespace-nowrap text-label text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/80 px-2 py-0.5 rounded-lg cursor-pointer transition-colors"
              >
                {item.label}
              </span>
            ))}
          </div>
        </div>
      </div>
    );
});
