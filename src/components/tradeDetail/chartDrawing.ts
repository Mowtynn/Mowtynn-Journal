import type { IChartApi, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive, Logical, SeriesAttachedParameter, Time } from 'lightweight-charts';
import type { Trade } from '../../types';
import { levelName, priceRange, type Candle, type GapBox, type LevelGroup } from '../../lib/market/levels';
import type { MarketRecord } from '../../lib/market/read';

/**
 * TradingView motorunun üstüne çizilenler, kendi grafiğindeki renklerle: Asia kutusu, girişten önce değilen FVG'ler, pozisyon, on seviye,
 * SMT. Seviyenin adı indikatördeki gibi çizginin sağ ucunun yanındadır.
 */
const LEVEL: Record<LevelGroup, string> = { AS: '#8A8A8A', CRT: '#7A8696', PD: '#8A7B55', PW: '#968259', PM: '#B39A66' };
const LAVENDER = '#9C94BE';
/** TradingView'ın yazı tipi sırası */
export const CHART_FONT = `-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif`;

export interface DrawingData {
  bars: Candle[];
  barMs: number;
  record: MarketRecord;
  type: Trade['type'];
  target?: number;
  /** Devamı görünürken işlemin kapandığı an: ince dikey çizgi */
  closedAt?: number;
}

type Scope = { c: CanvasRenderingContext2D; w: number; h: number; r: number };

const gapName = (g: GapBox) => `${g.tf} FVG`;
/** Bölgenin adına ayrılan genişlik (px) */
const gapRoom = (g: GapBox) => (g.tf === '4H' ? 50 : g.tf === 'Daily' ? 60 : 70);

export class TradeDrawing implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<'Candlestick'> | null = null;
  private readonly views: IPrimitivePaneView[];

  constructor(private readonly d: DrawingData) {
    const view = (z: 'bottom' | 'normal' | 'top', paint: (s: Scope) => void): IPrimitivePaneView => ({
      zOrder: () => z,
      renderer: () => ({
        draw: (target) => target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio }) => {
          context.save();
          paint({ c: context, w: bitmapSize.width, h: bitmapSize.height, r: horizontalPixelRatio });
          context.restore();
        }),
      }),
    });
    this.views = [view('bottom', (s) => this.boxes(s)), view('normal', (s) => this.lines(s)), view('top', (s) => this.names(s))];
  }

  attached({ chart, series }: SeriesAttachedParameter<Time>) {
    this.chart = chart as IChartApi;
    this.series = series as ISeriesApi<'Candlestick'>;
  }

  detached() { this.chart = null; this.series = null; }

  paneViews() { return this.views; }

  /** Görünen mumlara göre dikey ölçek: işlem ve 4H FVG hep sığar; alınmamış seviye ve geniş bölgenin değilen kenarı yakınsa */
  autoscaleInfo(start: Logical, end: Logical) {
    const { bars, barMs, type, target, record: { at, out, entry, exit, stop, gaps, levels } } = this.d;
    const shown = bars.slice(Math.max(0, Math.floor(start)), Math.min(bars.length, Math.ceil(end) + 1));
    if (!shown.length) return null;
    const last = shown[shown.length - 1].t + barMs;
    const until = out ?? at;
    const inView = (a: number, b: number) => a < last && b > shown[0].t;
    const extra = inView(at, until + barMs) ? [entry, exit, stop, target].filter((p): p is number => !!p) : [];
    const trading = inView(at, until + barMs);
    if (trading) for (const g of gaps) if (g.tf === '4H') extra.push(g.high, g.low);
    const edges = trading ? gaps.filter((g) => g.tf !== '4H').map((g) => (type === 'SHORT' ? g.low : g.high)) : [];
    const { lo, hi } = priceRange(shown, extra, [...levels.filter((l) => l.from < last && l.takenAt === null).map((l) => l.price), ...edges]);
    return { priceRange: { minValue: lo, maxValue: hi } };
  }

  /** An → mumun sırası; son mumdan sonrası da ölçülür */
  private index(ts: number): number {
    const { bars, barMs } = this.d;
    if (ts <= bars[0].t) return -1000;
    let lo = 0, hi = bars.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (bars[m].t <= ts) lo = m; else hi = m - 1; }
    return ts >= bars[lo].t + barMs && lo === bars.length - 1 ? lo + (ts - bars[lo].t) / barMs : lo;
  }

  private x(ts: number, r: number): number {
    // Motor yalnızca tam sırayı koordinata çevirir: son mumdan sonrası mum aralığıyla uzatılır
    const i = this.index(ts), whole = Math.floor(i);
    const scale = this.chart!.timeScale();
    const v = scale.logicalToCoordinate(whole as Logical);
    return Math.round(((v ?? -1e4) + (i - whole) * scale.options().barSpacing) * r);
  }

  private y(p: number, r: number): number { return Math.round((this.series!.priceToCoordinate(p) ?? -1e4) * r); }

  private rect(s: Scope, x1: number, x2: number, p1: number, p2: number, fill: string) {
    const [a, b] = [this.y(p1, s.r), this.y(p2, s.r)].sort((m, n) => m - n);
    s.c.fillStyle = fill;
    s.c.fillRect(x1, a, x2 - x1, Math.max(1, b - a));
    return [a, b];
  }

  private line(s: Scope, x1: number, y1: number, x2: number, y2: number, color: string, width = 1, dash: number[] = []) {
    // Kalınlık TradingView'daki gibi aşağı yuvarlanır: 1.5 yoğunluklu ekranda ince çizgi tek piksel kalır
    const lw = Math.max(1, Math.floor(width * s.r));
    // Tek sayı kalınlıkta çizgi pikselin ortasından geçer, bulanıklaşmaz
    const o = lw % 2 ? 0.5 : 0;
    s.c.beginPath();
    s.c.strokeStyle = color;
    s.c.lineWidth = lw;
    s.c.setLineDash(dash.map((n) => n * s.r));
    s.c.moveTo(x1, y1 + (y1 === y2 ? o : 0));
    s.c.lineTo(x2, y2 + (y1 === y2 ? o : 0));
    s.c.stroke();
    s.c.setLineDash([]);
  }

  /** Mumların altındaki kutular */
  private boxes(s: Scope) {
    if (!this.chart || !this.series) return;
    const { target, record: { asia, gaps, entry, exit, stop } } = this.d;
    if (asia) {
      const [a, b] = [this.x(asia.from, s.r), this.x(asia.to, s.r)];
      const [top, bottom] = this.rect(s, a, b, asia.high, asia.low, 'rgba(154,154,154,0.08)');
      s.c.strokeStyle = 'rgba(154,154,154,0.25)';
      s.c.lineWidth = Math.max(1, Math.floor(s.r));
      s.c.strokeRect(a + 0.5, top + 0.5, b - a, bottom - top);
      const mid = this.y((asia.high + asia.low) / 2, s.r);
      this.line(s, a, mid, b, mid, '#6A6A6A', 1, [5, 4]);
    }
    // Büyükten küçüğe: 4H bölge, içinde durduğu Daily'nin üstünde kalır. Yalnızca giriş sebebi olanın orta çizgisi vardır
    for (const [k, gap] of [...gaps.entries()].reverse()) {
      const [a, b] = [this.x(gap.from, s.r), this.gapEnd(s)];
      const [top, bottom] = this.rect(s, a, b, gap.high, gap.low, `rgba(140,130,190,${k ? 0.06 : 0.1})`);
      const edge = `rgba(150,132,200,${k ? 0.32 : 0.43})`;
      for (const y of [top, bottom]) this.line(s, a, y, b, y, edge);
      this.line(s, b, top, b, bottom, edge);
      if (k) continue;
      // Orta çizgi yazıdan önce biter, içinden geçmez
      const mid = Math.round((top + bottom) / 2);
      this.line(s, a, mid, b - Math.round(gapRoom(gap) * s.r), mid, 'rgba(156,148,190,0.5)', 1, [6, 5]);
    }
    // Pozisyon: TradingView'daki gibi iki bölge, gerçekleşen kısım bir ton koyu
    const [x1, x2] = this.span(s);
    if (target) this.rect(s, x1, x2, entry, target, 'rgba(79,163,155,0.12)');
    if (stop) this.rect(s, x1, x2, entry, stop, 'rgba(192,139,150,0.12)');
    if (exit && (stop || target)) this.rect(s, x1, x2, entry, exit, this.won() ? `rgba(79,163,155,${target ? 0.07 : 0.14})` : 'rgba(192,139,150,0.07)');
  }

  private won() { const { type, record: { entry, exit } } = this.d; return type === 'LONG' ? exit! > entry : exit! < entry; }

  /** Pozisyonun sol ve sağ kenarı; çıkışı bilinmeyen işlemde yalnızca giriş mumu */
  private span(s: Scope): [number, number] {
    const { at, out } = this.d.record;
    const x1 = this.x(at, s.r);
    return [x1, Math.max(this.x(out ?? at, s.r), x1 + Math.round(12 * s.r))];
  }

  /** FVG kutularının sağ kenarı: son mumdan biraz sonra, en uzun yazı sığacak kadar */
  private gapEnd(s: Scope) {
    const { bars, barMs, record: { gaps } } = this.d;
    return Math.min(this.x(bars[bars.length - 1].t + barMs, s.r) + Math.round((Math.max(...gaps.map(gapRoom)) - 4) * s.r), s.w - 2);
  }

  /** Çizilecek seviyeler: pencere açılmadan alınmış ya da silinmiş olanın çizgisi yoktur */
  private shown() {
    const { bars, barMs, record: { levels } } = this.d;
    const end = bars[bars.length - 1].t + barMs;
    return levels.map((l) => ({ l, end: l.takenAt ?? Math.min(l.until ?? Infinity, end) })).filter((x) => x.end > bars[0].t && x.l.from < end);
  }

  private lines(s: Scope) {
    if (!this.chart || !this.series) return;
    const { type, closedAt, record: { smt, entry, exit, at, stop } } = this.d;
    if (closedAt) { const x = this.x(closedAt, s.r); this.line(s, x, 0, x, s.h, 'rgba(170,170,170,0.3)', 1, [3, 4]); }
    for (const { l, end } of this.shown()) {
      const y = this.y(l.price, s.r);
      this.line(s, this.x(l.from, s.r), y, this.x(end, s.r), y, LEVEL[l.group], l.group === 'PM' ? 2 : 1);
    }
    const [x1, x2] = this.span(s);
    const y = this.y(entry, s.r);
    if (exit && (stop || this.d.target)) {
      this.line(s, x1, y, x2, y, '#AAAAAA');
      this.line(s, x1, y, x2, this.y(exit, s.r), 'rgba(190,190,190,0.6)', 1, [4, 4]);
    } else {
      // Fiyatları bilinmeyen işlem: giriş mumunda TradingView'daki gibi küçük ok
      const b = this.d.bars[Math.floor(this.index(at))];
      const long = type === 'LONG', k = 5 * s.r;
      const tip = this.y(long ? b.l : b.h, s.r) + (long ? 1 : -1) * 6 * s.r;
      s.c.fillStyle = long ? '#4F8F8A' : '#A06A7C';
      s.c.beginPath();
      s.c.moveTo(x1, tip);
      s.c.lineTo(x1 - k, tip + (long ? 1 : -1) * 8 * s.r);
      s.c.lineTo(x1 + k, tip + (long ? 1 : -1) * 8 * s.r);
      s.c.fill();
    }
    if (smt) this.line(s, this.x(smt.from, s.r), this.y(smt.fromPrice, s.r), this.x(smt.to, s.r), this.y(smt.toPrice, s.r), LAVENDER);
  }

  /** Yazılar mumların üstünde: arkalarındaki ince koyu kenar, mumun üstüne gelince de okutur */
  private names(s: Scope) {
    if (!this.chart || !this.series) return;
    const { closedAt, record: { gaps, smt } } = this.d;
    // Üstteki değer satırının altında
    if (closedAt) this.text(s, 'Çıkış', this.x(closedAt, s.r) + 6 * s.r, 40 * s.r, '#9C9C9C', 'left');
    const put: { x: number; y: number }[] = [];
    // Asia'yı kutusu anlatır, indikatörde de yazısı yoktur. Oluşur oluşmaz alınan seviyenin çizgisi yazısından kısadır, adı yazılmaz
    const list = this.shown().filter(({ l }) => l.group !== 'AS').map(({ l, end }) => ({ text: levelName(l), a: this.x(l.from, s.r), x: this.x(end, s.r), y: this.y(l.price, s.r), color: LEVEL[l.group] }))
      .filter((n) => n.x - n.a >= 14 * s.r && n.x < s.w).sort((m, n) => m.y - n.y);
    for (const n of list) {
      // Aynı uçta, birkaç pip arayla duran seviyelerin (PDL ile PWL) yazıları alt alta dizilir
      let y = n.y;
      for (const o of put) if (Math.abs(o.x - n.x) < 48 * s.r && y - o.y < 12 * s.r) y = o.y + 12 * s.r;
      put.push({ x: n.x, y });
      this.text(s, n.text, n.x + 9 * s.r, y, n.color, 'left');
    }
    if (smt) {
      const [a, b] = [this.x(smt.from, s.r), this.x(smt.to, s.r)], [p, q] = [this.y(smt.fromPrice, s.r), this.y(smt.toPrice, s.r)];
      // Yazı çizginin dış yanında: tepeleri birleştiren çizginin üstünde, dipleri birleştirenin altında
      const long = Math.hypot(b - a, q - p) || 1, away = (9 + (Math.abs(q - p) / long) * 9) * s.r;
      const out = smt.toPrice >= smt.fromPrice ? -1 : 1;
      this.text(s, `SMT ${smt.against}`, (a + b) / 2 - (Math.abs(q - p) / long) * away, (p + q) / 2 + out * ((b - a) / long) * away, LAVENDER, 'center', 600);
    }
    // Bölgenin adı, kutunun ekranda görünen kısmının ortasında; iç içe bölgelerin adları üst üste binmez
    const rows: number[] = [];
    for (const g of gaps) {
      const [top, bottom] = [Math.max(0, this.y(g.high, s.r)), Math.min(s.h, this.y(g.low, s.r))];
      if (bottom < 0 || top > s.h) continue;
      const step = 13 * s.r;
      let y = (top + bottom) / 2 + s.r * 0.5;
      // Yazı önce aşağı, orada bölge bitiyorsa yukarı kayar
      for (const [dir, stop] of [[1, bottom], [-1, top]] as const) {
        let at = y;
        while (rows.some((r) => Math.abs(r - at) < step)) at += dir;
        if ((stop - at) * dir < 7 * s.r && dir > 0) continue;
        y = at;
        break;
      }
      rows.push(y);
      this.text(s, gapName(g), this.gapEnd(s) - 5 * s.r, y, LAVENDER, 'right', 600);
    }
  }

  private text(s: Scope, text: string, x: number, y: number, color: string, align: CanvasTextAlign, weight = 400) {
    s.c.font = `${weight} ${Math.round(10 * s.r)}px ${CHART_FONT}`;
    s.c.textAlign = align;
    s.c.textBaseline = 'middle';
    s.c.lineJoin = 'round';
    s.c.lineWidth = 3 * s.r;
    s.c.strokeStyle = 'rgba(18,18,18,0.8)';
    s.c.strokeText(text, x, y);
    s.c.fillStyle = color;
    s.c.fillText(text, x, y);
  }
}
