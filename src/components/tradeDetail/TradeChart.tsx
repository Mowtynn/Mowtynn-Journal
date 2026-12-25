import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Minimize2 } from 'lucide-react';
import type { IChartApi, UTCTimestamp } from 'lightweight-charts';
import type { Trade } from '../../types';
import { useEscapeLayer } from '../../hooks/useEscapeLayer';
import { HOUR, MIN, nyClock, sweepCard, toBars, type Candle, type SweepCell } from '../../lib/market/levels';
import type { MarketRecord } from '../../lib/market/read';
import { unpackCandles } from '../../lib/market/series';
import { marketOf } from '../../lib/market/sources';
import { getNyParts } from '../../lib/tradingTime';
import { CHART_FONT, TradeDrawing } from './chartDrawing';

/**
 * İşlemin grafiği, kendi TradingView grafiğinin görünümünde: aynı motor (Lightweight Charts), aynı renkler, 3M indikatörünün bütün
 * seviyeleri ve Sweep kartı. Mumlar işlemle birlikte saklanır; açılması için internet gerekmez.
 */
export const CHART_GROUND = '#121212';
const UP = '#AAAAAA';
const DOWN = '#3D7EA6';
/** İndikatördeki EMA 50 ve 200 */
const EMAS = [{ length: 50, color: 'rgba(255,159,102,0.26)' }, { length: 200, color: 'rgba(210,125,235,0.26)' }];

type Minutes = 5 | 15;
/** Grafik kutusunda ne görünüyor: kendi TradingView görseli ya da fiyat grafiği (mum süresiyle) */
export type ChartView = 'shot' | Minutes;

/** Grafik kutusunun üst satırı: görünüm düğmeleri solda, eylemler sağda. Görselde de fiyat grafiğinde de aynı yerdedir */
export function ChartBar({ view, onView, shot, note, children }: { view: ChartView; onView: (v: ChartView) => void; shot?: boolean; note?: string; children?: React.ReactNode }) {
  const views: [ChartView, string][] = [...(shot ? [['shot', 'Görsel'] as [ChartView, string]] : []), [5, '5M'], [15, '15M']];
  return (
    <div className="flex items-center gap-0.5 h-10 pl-2 pr-0.5 shrink-0 border-b border-[#262626]" style={{ background: CHART_GROUND }}>
      {views.map(([v, label]) => (
        <button key={v} type="button" aria-pressed={view === v} onClick={() => onView(v)} className={`h-8 px-2.5 rounded-md text-sm font-medium transition-ui cursor-pointer ${view === v ? 'bg-zinc-700/60 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}>{label}</button>
      ))}
      {note && <span className="ml-3 text-label text-zinc-500 truncate">{note}</span>}
      <span className="ml-auto flex items-center">{children}</span>
    </div>
  );
}
export const BAR_BUTTON = 'grid place-items-center w-10 h-10 text-zinc-500 hover:text-zinc-200 transition-ui cursor-pointer';

/** Eksen New York saatini yazsın: motor saati UTC sayar, an New York saati kadar kaydırılır */
const toNy = (ts: number): UTCTimestamp => (Date.parse(`${getNyParts(ts)!.date}T${nyClock(ts)}:00Z`) / 1000) as UTCTimestamp;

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
  /** Üst satırsız: indirilen görselde */
  bare?: boolean;
  /** Çizim bitince (indirilen görsel için) */
  onReady?: () => void;
}

export const TradeChart = React.memo(function TradeChart({ record, asset, type, target, minutes: picked = null, onView, shot, bare = false, onReady }: TradeChartProps) {
  const host = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLSpanElement>(null);
  const readyRef = useRef(onReady);
  useEffect(() => { readyRef.current = onReady; });
  const market = marketOf(asset);
  const { digits, pip } = market?.source ?? { digits: 5, pip: 1e-4 };
  const { at, asia } = record;
  const out = record.out ?? at + 3 * HOUR;

  const candles = useMemo(() => unpackCandles(record.bars), [record]);
  /** Açılışta görünen ilk an: Asia'nın biraz öncesi */
  const start = asia && asia.from < at ? asia.from - 45 * MIN : at - 5 * HOUR;
  // Telefonda gün 15M ile sığar; bilgisayarda uzun süren işlemde de öyle
  const minutes: Minutes = picked ?? (!bare && window.innerWidth < 640 ? 15 : out - start > 20 * HOUR ? 15 : 5);
  const [full, setFull] = useState(false);
  useEscapeLayer(full, () => setFull(false));

  const bars = useMemo(() => toBars(candles, minutes), [candles, minutes]);
  const emas = useMemo(() => EMAS.map(({ length }, k) => {
    const step = 2 / (length + 1);
    let v = record.ema[k];
    const line = candles.map((c, i) => ({ t: c.t, v: i ? (v += step * (c.c - v)) : v }));
    return minutes === 5 ? line : line.filter((_, i) => i === line.length - 1 || Math.floor(line[i + 1].t / (minutes * MIN)) !== Math.floor(line[i].t / (minutes * MIN)));
  }), [candles, record, minutes]);

  useEffect(() => {
    let gone = false;
    let chart: IChartApi | null = null;
    void import('lightweight-charts').then((lw) => {
      const el = host.current;
      if (gone || !el || !bars.length) return;
      const narrow = el.clientWidth < 620;
      const axis = narrow ? 58 : 66;
      const priceFormat = { type: 'price' as const, precision: digits, minMove: 10 ** -digits };
      chart = lw.createChart(el, {
        autoSize: true,
        layout: { background: { type: lw.ColorType.Solid, color: CHART_GROUND }, textColor: '#9C9C9C', fontSize: narrow ? 11 : 12, fontFamily: CHART_FONT },
        grid: { vertLines: { visible: false }, horzLines: { visible: false } },
        crosshair: { mode: lw.CrosshairMode.Normal, vertLine: { color: '#5A5A5A', labelBackgroundColor: '#2B2B2B' }, horzLine: { color: '#5A5A5A', labelBackgroundColor: '#2B2B2B' } },
        rightPriceScale: { borderColor: '#262626', minimumWidth: axis, scaleMargins: { top: narrow ? 0.09 : 0.08, bottom: 0.06 } },
        timeScale: { borderColor: '#262626', timeVisible: true, secondsVisible: false, minBarSpacing: 1 },
        localization: { locale: 'tr-TR' },
        // Dikey kaydırma sayfanındır; grafik yatay kayar, iki parmakla yakınlaşır
        handleScroll: { vertTouchDrag: full },
      });
      emas.forEach((line, k) => {
        const s = chart!.addSeries(lw.LineSeries, { color: EMAS[k].color, lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null, priceFormat });
        s.setData(line.map((p) => ({ time: toNy(Math.floor(p.t / (minutes * MIN)) * minutes * MIN), value: p.v })));
      });
      const series = chart.addSeries(lw.CandlestickSeries, {
        upColor: UP, downColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, borderVisible: false,
        lastValueVisible: false, priceLineVisible: false, priceFormat,
      });
      series.setData(bars.map((b) => ({ time: toNy(b.t), open: b.o, high: b.h, low: b.l, close: b.c })));
      series.attachPrimitive(new TradeDrawing({ bars, barMs: minutes * MIN, record, type, target }));
      const tag = (price: number | null | undefined, color: string, text: string) => price && series.createPriceLine({ price, color, lineVisible: false, axisLabelVisible: true, axisLabelColor: color, axisLabelTextColor: text, title: '' });
      tag(target, '#2A7270', '#F8FAFA');
      tag(record.stop, '#8A4F6A', '#F8F5F6');
      tag(record.entry, '#AAAAAA', '#131313');

      // Sağda, kendi grafiğindeki gibi boşluk kalır: seviye adları ve (genişse) Sweep kartı orada durur
      const space = narrow ? 56 : el.clientWidth < 900 ? 218 : 262;
      const scale = chart.timeScale();
      const index = (ts: number) => { const i = bars.findIndex((b) => b.t + minutes * MIN > ts); return i < 0 ? bars.length - 1 : i; };
      const usable = el.clientWidth - axis - space;
      const [a, z] = [index(start), bars.length - 1];
      const spacing = Math.min(narrow ? 5 : 6, Math.max(2.6, usable / Math.max(20, z - a + 1)));
      scale.applyOptions({ rightOffset: Math.round(space / spacing) });
      scale.setVisibleLogicalRange({ from: z - usable / spacing + 0.5, to: z + space / spacing + 0.5 });

      // Sol üstteki değerler imlecin gösterdiği mumundur; imleç yokken geniş ekranda son mumun, dar ekranda boş
      const write = (b: Candle | undefined) => {
        if (!legendRef.current) return;
        legendRef.current.style.color = b && b.c < b.o ? DOWN : UP;
        legendRef.current.textContent = b ? (['o', 'h', 'l', 'c'] as const).map((k) => `${k.toUpperCase()}${b[k].toFixed(digits)}`).join('  ') : '';
      };
      const idle = narrow ? undefined : bars[bars.length - 1];
      write(idle);
      chart.subscribeCrosshairMove((p) => write(bars[p.logical ?? -1] ?? idle));
      requestAnimationFrame(() => requestAnimationFrame(() => { if (!gone) readyRef.current?.(); }));
    });
    return () => { gone = true; chart?.remove(); };
  }, [bars, emas, minutes, full, record, type, target, digits, start, out]);

  const rows = sweepCard(record.levels, at, record.entry, pip);
  const body = (
    <div data-no-drag className={`@container flex flex-col ${full ? 'fixed inset-0 z-[3000] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]' : 'absolute inset-0'}`} style={{ background: CHART_GROUND }}>
      {!bare && (
        <ChartBar view={minutes} onView={(v) => { if (v === 'shot') setFull(false); onView?.(v); }} shot={shot && !full} note={record.est ? 'Fiyatlar Tahmini' : undefined}>
          <button type="button" onClick={() => setFull(!full)} aria-label={full ? 'Tam Ekranı Kapat' : 'Tam Ekran'} className={BAR_BUTTON}>{full ? <Minimize2 size={17} /> : <Maximize2 size={16} />}</button>
        </ChartBar>
      )}
      <div className="relative flex-1 min-h-0" style={{ fontFamily: CHART_FONT }}>
        <div ref={host} className="absolute inset-0" />
        <p className="absolute top-1.5 left-1.5 z-[3] flex flex-wrap items-baseline gap-x-3 px-1 py-0.5 rounded pointer-events-none text-xs tabular-nums" style={{ color: '#9C9C9C', background: 'rgba(18,18,18,0.72)' }}>
          <span>{market?.name ?? asset} · {minutes}</span>
          <span ref={legendRef} className="whitespace-pre @max-[620px]:text-[10px]" />
        </p>
        <SweepCard rows={rows} />
      </div>
      <SweepStrip rows={rows} />
    </div>
  );
  // Tam ekran, pencerenin dışında çizilir: pencerenin kendi kutusuyla sınırlı kalmaz
  return full ? createPortal(body, document.body) : body;
});

const TONE: Record<SweepCell['tone'], string> = { taken: '#E1E1E1', near: '#4F8F8A', far: '#7C7C7C' };
type Rows = ReturnType<typeof sweepCard>;
const HEAD = { background: '#1E1E1E', color: '#7C7C7C' };
const NAME = { background: '#282828', color: '#9C9C9C' };
const value = (c: SweepCell | null) => ({ background: '#282828', color: c ? TONE[c.tone] : undefined });

/** İndikatördeki Sweep kartı, giriş anındaki haliyle: geniş ekranda aynı yerde, sağ üstte */
function SweepCard({ rows }: { rows: Rows }) {
  const box = 'grid place-items-center h-[19px] px-1.5 @min-[900px]:h-6 @min-[900px]:px-2';
  return (
    <div role="img" aria-label="Girişte Sweep Kartı" className="hidden @min-[620px]:grid absolute top-7 right-20 z-[3] pointer-events-none grid-cols-[auto_1fr_1fr] gap-px tabular-nums whitespace-nowrap text-[10px] @min-[900px]:text-xs" style={{ background: CHART_GROUND }}>
      {['', 'High', 'Low'].map((t) => <span key={t} className="grid place-items-center h-4 @min-[900px]:h-5 px-1.5 text-[9px] @min-[900px]:text-[10px]" style={HEAD}>{t}</span>)}
      {rows.flatMap((r) => [
        <span key={r.group} className={box} style={NAME}>{r.group}</span>,
        <span key={`${r.group}h`} className={box} style={value(r.high)}>{r.high?.text}</span>,
        <span key={`${r.group}l`} className={box} style={value(r.low)}>{r.low?.text}</span>,
      ])}
    </div>
  );
}

/** Telefonda aynı kart grafiğin altında, yan yana: mumların üstünü kapatmaz */
function SweepStrip({ rows }: { rows: Rows }) {
  return (
    <div role="img" aria-label="Girişte Sweep Kartı" className="@min-[620px]:hidden shrink-0 grid grid-cols-[2.1rem_repeat(5,minmax(0,1fr))] gap-px border-t border-[#262626] tabular-nums whitespace-nowrap text-[11px] [&>span]:grid [&>span]:place-items-center [&>span]:h-6" style={{ background: CHART_GROUND, fontFamily: CHART_FONT }}>
      <span style={HEAD} />
      {rows.map((r) => <span key={r.group} style={{ ...HEAD, color: '#9C9C9C' }}>{r.group}</span>)}
      <span style={HEAD}>High</span>
      {rows.map((r) => <span key={r.group} style={value(r.high)}>{r.high?.text}</span>)}
      <span style={HEAD}>Low</span>
      {rows.map((r) => <span key={r.group} style={value(r.low)}>{r.low?.text}</span>)}
    </div>
  );
}
