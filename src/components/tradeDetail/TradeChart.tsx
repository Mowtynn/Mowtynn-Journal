import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Minimize2 } from 'lucide-react';
import type { IChartApi } from 'lightweight-charts';
import type { Trade } from '../../types';
import { useEscapeLayer } from '../../hooks/useEscapeLayer';
import type { Candle } from '../../lib/market/levels';
import type { MarketRecord } from '../../lib/market/read';
import { digitsOf, marketOf } from '../../lib/market/sources';
import { CHART_FONT } from './chartDrawing';
import { CHART_GROUND, DOWN, drawChart, MINUTE_NAMES, minutesOf, naturalMinutes, UP, type Minutes } from './chartEngine';

/** Grafik kutusunda ne görünüyor: kendi TradingView görseli ya da fiyat grafiği (mum süresiyle) */
export type ChartView = 'shot' | Minutes;

/** Grafik kutusunun üst satırı: görünüm düğmeleri solda, eylemler sağda. Görselde de fiyat grafiğinde de aynı yerdedir */
export function ChartBar({ view, onView, record, shot, after = false, onAfter, note, children }: {
  view: ChartView;
  onView: (v: ChartView) => void;
  record: MarketRecord;
  shot?: boolean;
  after?: boolean;
  /** İşlemden sonrası da saklanmışsa: göster, gizle */
  onAfter?: (v: boolean) => void;
  note?: string;
  children?: React.ReactNode;
}) {
  const views: [ChartView, string][] = [...(shot ? [['shot', 'Görsel'] as [ChartView, string]] : []), ...minutesOf(record).map((m): [ChartView, string] => [m, MINUTE_NAMES[m]])];
  const button = (on: boolean, label: string, go: () => void) => (
    <button key={label} type="button" aria-pressed={on} onClick={go} className={`h-8 px-2.5 rounded-md text-sm font-medium transition-ui cursor-pointer ${on ? 'bg-zinc-700/60 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}>{label}</button>
  );
  return (
    <div className="flex items-center gap-0.5 h-10 pl-2 pr-0.5 shrink-0 border-b border-[#262626]" style={{ background: CHART_GROUND }}>
      {views.map(([v, label]) => button(view === v, label, () => onView(v)))}
      {onAfter && <><span className="mx-1.5 h-4 w-px bg-[#2E2E2E]" />{button(after, 'Devamı', () => onAfter(!after))}</>}
      {note && <span className="ml-3 text-label text-zinc-500 truncate">{note}</span>}
      <span className="ml-auto flex items-center">{children}</span>
    </div>
  );
}
export const BAR_BUTTON = 'grid place-items-center w-10 h-10 text-zinc-500 hover:text-zinc-200 transition-ui cursor-pointer';

interface TradeChartProps {
  record: MarketRecord;
  asset: string;
  type: Trade['type'];
  target?: number;
  /** Mum süresi; seçilmediyse işlemin süresine ve ekrana göre */
  minutes?: Minutes | null;
  onView?: (v: ChartView) => void;
  /** İşlemin kendi görseli de var */
  shot?: boolean;
  /** İşlemden sonraki iki gün de görünsün */
  after?: boolean;
  onAfter?: (v: boolean) => void;
  /** Üst satırsız: indirilen görselde */
  bare?: boolean;
  /** Çizim bitince (indirilen görsel için) */
  onReady?: () => void;
}

/**
 * İşlemin grafiği: mumlar, 3M indikatörünün seviyeleri ve işlemin yazısız işaretleri. Mumlar işlemle birlikte saklanır; açılması için internet
 * gerekmez.
 */
export const TradeChart = React.memo(function TradeChart({ record, asset, type, target, minutes: picked = null, onView, shot, after = false, onAfter, bare = false, onReady }: TradeChartProps) {
  const host = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLSpanElement>(null);
  const readyRef = useRef(onReady);
  useEffect(() => { readyRef.current = onReady; });
  const digits = digitsOf(asset);
  // Telefonda gün 15M ile sığar. Gezerken 4H'si saklanmamış eski işleme gelinirse o da kendi mumuna döner
  const minutes: Minutes = useMemo(() => (picked && minutesOf(record).includes(picked) ? picked : null) ?? (!bare && window.innerWidth < 640 ? 15 : naturalMinutes(record, after)), [picked, bare, record, after]);
  const [full, setFull] = useState(false);
  useEscapeLayer(full, () => setFull(false));

  useEffect(() => {
    let gone = false;
    let chart: IChartApi | null = null;
    void import('lightweight-charts').then((lw) => {
      const el = host.current;
      if (gone || !el) return;
      const drawn = drawChart(lw, el, { record, asset, type, target, minutes, after, full });
      if (!drawn) return;
      chart = drawn.chart;
      const { bars } = drawn;
      // Sol üstteki değerler imlecin gösterdiği mumundur; imleç yokken geniş ekranda son mumun, dar ekranda boş
      const write = (b: Candle | undefined) => {
        if (!legendRef.current) return;
        legendRef.current.style.color = b && b.c < b.o ? DOWN : UP;
        legendRef.current.textContent = b ? (['o', 'h', 'l', 'c'] as const).map((k) => `${k.toUpperCase()}${b[k].toFixed(digits)}`).join('  ') : '';
      };
      const idle = el.clientWidth < 620 ? undefined : bars[bars.length - 1];
      write(idle);
      chart.subscribeCrosshairMove((p) => write(bars[p.logical ?? -1] ?? idle));
      requestAnimationFrame(() => requestAnimationFrame(() => { if (!gone) readyRef.current?.(); }));
    });
    return () => { gone = true; chart?.remove(); };
  }, [record, asset, type, target, minutes, after, full, digits]);

  const body = (
    <div data-no-drag className={`flex flex-col ${full ? 'fixed inset-0 z-[3000] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]' : 'absolute inset-0'}`} style={{ background: CHART_GROUND }}>
      {!bare && (
        <ChartBar record={record} view={minutes} onView={(v) => { if (v === 'shot') setFull(false); onView?.(v); }} shot={shot && !full} after={after} onAfter={minutes < 240 ? onAfter : undefined} note={record.est ? 'Fiyatlar Tahmini' : undefined}>
          <button type="button" onClick={() => setFull(!full)} aria-label={full ? 'Tam Ekranı Kapat' : 'Tam Ekran'} className={BAR_BUTTON}>{full ? <Minimize2 size={17} /> : <Maximize2 size={16} />}</button>
        </ChartBar>
      )}
      <div className="@container relative flex-1 min-h-0" style={{ fontFamily: CHART_FONT }}>
        <div ref={host} className="absolute inset-0" />
        <p className="absolute top-1.5 left-1.5 z-[3] flex flex-wrap items-baseline gap-x-3 px-1 py-0.5 rounded pointer-events-none text-xs tabular-nums" style={{ color: '#9C9C9C', background: 'rgba(18,18,18,0.72)' }}>
          <span>{marketOf(asset)?.name ?? asset} · {MINUTE_NAMES[minutes].replace('M', '')}</span>
          <span ref={legendRef} className="whitespace-pre @max-[620px]:text-[10px]" />
        </p>
      </div>
    </div>
  );
  // Tam ekran, pencerenin dışında çizilir: pencerenin kendi kutusuyla sınırlı kalmaz
  return full ? createPortal(body, document.body) : body;
});
