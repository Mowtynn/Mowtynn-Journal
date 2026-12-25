import type { IChartApi, UTCTimestamp } from 'lightweight-charts';
import type { Trade } from '../../types';
import { HOUR, MIN, nyClock, toBars, type Candle } from '../../lib/market/levels';
import type { MarketRecord } from '../../lib/market/read';
import { gapOf } from '../../lib/market/reason';
import { unpackCandles } from '../../lib/market/series';
import { digitsOf } from '../../lib/market/sources';
import { getNyParts } from '../../lib/tradingTime';
import { CHART_FONT, TradeDrawing, type DrawingData } from './chartDrawing';

/**
 * İşlemin grafiğini bir kutuya çizer: kendi TradingView grafiğinin motoru (Lightweight Charts), renkleri ve 3M indikatörünün seviyeleri.
 * İşlem penceresi, listedeki önizleme ve indirilen görsel aynı çizimi kullanır.
 */
export const CHART_GROUND = '#121212';
export const UP = '#AAAAAA';
export const DOWN = '#3D7EA6';
/** İndikatördeki EMA 50 ve 200 */
const EMAS = [{ length: 50, color: 'rgba(255,159,102,0.26)' }, { length: 200, color: 'rgba(210,125,235,0.26)' }];

export type Minutes = 5 | 15;

export interface ChartSpec {
  record: MarketRecord;
  asset: string;
  type: Trade['type'];
  target?: number;
  /** Giriş sebebi: bölgelerden yalnızca o çizilir */
  reason?: string | null;
  /** 5M onayı elle "Yok" yapıldıysa false: kırılan seviye çizilmez */
  confirmed?: boolean;
  minutes: Minutes;
  /** İşlemden sonrası da görünsün: saklanan bütün mumlar */
  after?: boolean;
  /** Tam ekranda parmak grafiği dikey de kaydırır; pencerede dikey kaydırma sayfanındır */
  full?: boolean;
}

/** Açılışta görünen ilk an: Asia'nın biraz öncesi */
const firstSeen = ({ at, asia }: MarketRecord): number => (asia && asia.from < at ? asia.from - 45 * MIN : at - 5 * HOUR);
/** İlk görünümün bittiği an: çıkıştan üç saat, erken kapananda hedefe ya da stopa varıştan bir saat sonra */
const lastSeen = ({ at, out, left }: MarketRecord): number => Math.max((out ?? at + 6 * HOUR) + 3 * HOUR, (left?.exit?.at ?? 0) + HOUR);
/** Saklanan son mum */
const lastKept = ({ bars }: MarketRecord): number => (bars.data ? unpackCandles(bars).at(-1)!.t : bars.t);
/** İlk görünümden sonrası da saklanmış mı (en az iki saat) */
export const hasAfter = (record: MarketRecord): boolean => lastKept(record) > lastSeen(record) + 2 * HOUR;
/** Bilgisayarda 5M; yirmi dört saatten uzun görünüm 15M ile sığar */
export const naturalMinutes = (record: MarketRecord, after = false): Minutes =>
  after || Math.min(lastKept(record), lastSeen(record)) - firstSeen(record) > 24 * HOUR ? 15 : 5;

/** Eksen New York saatini yazsın: motor saati UTC sayar, an New York saati kadar kaydırılır */
const toNy = (ts: number): UTCTimestamp => (Date.parse(`${getNyParts(ts)!.date}T${nyClock(ts)}:00Z`) / 1000) as UTCTimestamp;

/** 5M onayında kırılan dip ya da tepe: oluştuğu mumdan kırıldığı muma */
const brokeOf = ({ plan }: MarketRecord, confirmed: boolean): DrawingData['broke'] => (confirmed && plan?.turn && plan.broke ? { ...plan.broke, at: plan.turn - 5 * MIN } : null);

export interface DrawnChart { chart: IChartApi; bars: Candle[] }

export function drawChart(lw: typeof import('lightweight-charts'), el: HTMLElement, { record: stored, asset, type, target, reason = stored.reason, confirmed = true, minutes, after = false, full = false }: ChartSpec): DrawnChart | null {
  const until = after ? Infinity : lastSeen(stored);
  const candles = unpackCandles(stored.bars).filter((b) => b.t <= until);
  const bars = toBars(candles, minutes);
  if (!bars.length) return null;
  // Görünümden sonra alınan seviye, görünümün sonuna kadar duruyordur
  const seen = candles[candles.length - 1].t + 5 * MIN;
  const record = { ...stored, levels: stored.levels.map((l) => (l.takenAt !== null && l.takenAt >= seen ? { ...l, takenAt: null } : l)) };
  const barMs = minutes * MIN;
  const digits = digitsOf(asset);
  const width = el.clientWidth;
  const narrow = width < 620;
  const axis = width < 480 ? 54 : narrow ? 58 : 66;
  const priceFormat = { type: 'price' as const, precision: digits, minMove: 10 ** -digits };
  const chart = lw.createChart(el, {
    autoSize: true,
    layout: { background: { type: lw.ColorType.Solid, color: CHART_GROUND }, textColor: '#9C9C9C', fontSize: width < 480 ? 10 : narrow ? 11 : 12, fontFamily: CHART_FONT },
    grid: { vertLines: { visible: false }, horzLines: { visible: false } },
    crosshair: { mode: lw.CrosshairMode.Normal, vertLine: { color: '#5A5A5A', labelBackgroundColor: '#2B2B2B' }, horzLine: { color: '#5A5A5A', labelBackgroundColor: '#2B2B2B' } },
    rightPriceScale: { borderColor: '#262626', minimumWidth: axis, scaleMargins: { top: narrow ? 0.09 : 0.08, bottom: 0.06 } },
    timeScale: { borderColor: '#262626', timeVisible: true, secondsVisible: false, minBarSpacing: 1 },
    localization: { locale: 'tr-TR' },
    // Dikey kaydırma sayfanındır; grafik yatay kayar, iki parmakla yakınlaşır
    handleScroll: { vertTouchDrag: full },
  });

  EMAS.forEach(({ length, color }, k) => {
    const step = 2 / (length + 1);
    let v = record.ema[k];
    const line = candles.map((c, i) => ({ t: c.t, v: i ? (v += step * (c.c - v)) : v }));
    const s = chart.addSeries(lw.LineSeries, { color, lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null, priceFormat });
    // Büyük mumda ortalamanın mum kapanışındaki değeri kalır
    s.setData(line.filter((p, i) => i === line.length - 1 || Math.floor(line[i + 1].t / barMs) !== Math.floor(p.t / barMs)).map((p) => ({ time: toNy(Math.floor(p.t / barMs) * barMs), value: p.v })));
  });

  const series = chart.addSeries(lw.CandlestickSeries, { upColor: UP, downColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, borderVisible: false, lastValueVisible: false, priceLineVisible: false, priceFormat });
  series.setData(bars.map((b) => ({ time: toNy(b.t), open: b.o, high: b.h, low: b.l, close: b.c })));
  series.attachPrimitive(new TradeDrawing({ bars, barMs, record, type, target, gap: gapOf(stored.gaps, reason), broke: brokeOf(stored, confirmed), ...(after && record.out ? { closedAt: record.out } : {}) }));
  const tag = (price: number | null | undefined, color: string, text: string) => price && series.createPriceLine({ price, color, lineVisible: false, axisLabelVisible: true, axisLabelColor: color, axisLabelTextColor: text, title: '' });
  tag(target, '#2A7270', '#F8FAFA');
  tag(record.stop, '#8A4F6A', '#F8F5F6');
  tag(record.entry, '#AAAAAA', '#131313');

  // Sağda, kendi grafiğindeki gibi boşluk kalır: seviyelerin ve bölgelerin adları orada durur
  const space = width < 480 ? 62 : narrow ? 64 : 92;
  const usable = width - axis - space;
  // Devamında soldan işlemin biraz öncesi görünür
  const start = Math.max(0, bars.findIndex((b) => b.t + barMs > (after ? record.at - 3 * HOUR : firstSeen(record))));
  const last = bars.length - 1;
  const usual = Math.min(narrow ? 5 : 7, Math.max(2.2, usable / Math.max(20, last - start + 1)));
  // Saklanan bütün mumlar bile ekranı doldurmuyorsa (kısa işlem, 15M) genişlerler, solda boşluk kalmaz
  const spacing = Math.max(usual, Math.min(12, usable / bars.length));
  const scale = chart.timeScale();
  scale.applyOptions({ rightOffset: Math.round(space / spacing) });
  // İşlem sağa yaslanır; devamı ekrana sığmıyorsa giriş solda kalır, gerisi kaydırılır
  const right = after ? Math.min(last, start + usable / spacing) : last;
  scale.setVisibleLogicalRange({ from: right - usable / spacing + 0.5, to: right + space / spacing + 0.5 });
  return { chart, bars };
}
