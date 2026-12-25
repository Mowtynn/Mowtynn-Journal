import type { IChartApi, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive, Logical, SeriesAttachedParameter, Time } from 'lightweight-charts';
import type { Trade } from '../../types';
import { levelName, priceRange, type Candle, type GapBox, type LevelGroup } from '../../lib/market/levels';
import type { MarketRecord } from '../../lib/market/read';
import { gapName } from '../../lib/market/reason';

/**
 * TradingView motorunun üstüne çizilenler, kendi grafiğindeki renklerle: Asia kutusu, girişe sebep olan FVG, pozisyon, on seviye,
 * SMT ve 5M onayında kırılan seviye. Seviyenin adı indikatördeki gibi çizginin sağ ucunun yanındadır.
 */
const LEVEL: Record<LevelGroup, string> = { AS: '#8A8A8A', CRT: '#7A8696', PD: '#8A7B55', PW: '#968259', PM: '#B39A66' };
const LAVENDER = '#9C94BE';
const ONAY = '#C9C9C9';
/** TradingView'ın yazı tipi sırası */
export const CHART_FONT = `-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif`;

export interface DrawingData {
  bars: Candle[];
  barMs: number;
  record: MarketRecord;
  type: Trade['type'];
  target?: number;
  /** Girişe sebep olan FVG */
  gap: GapBox | null;
  /** 5M onayında kırılan dip ya da tepe: oluştuğu ve kırıldığı mum */
  broke: { from: number; at: number; price: number } | null;
  /** Devamı görünürken işlemin kapandığı an: ince dikey çizgi */
  closedAt?: number;
}

type Scope = { c: CanvasRenderingContext2D; w: number; h: number; r: number };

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

  /** Görünen mumlara göre dikey ölçek: işlem ve 4H FVG hep sığar; alınmamış seviye ve Daily ya da Weekly bölgenin değilen kenarı yakınsa */
  autoscaleInfo(start: Logical, end: Logical) {
    const { bars, barMs, type, target, gap, record: { at, out, entry, exit, stop, levels } } = this.d;
    const shown = bars.slice(Math.max(0, Math.floor(start)), Math.min(bars.length, Math.ceil(end) + 1));
    if (!shown.length) return null;
    const last = shown[shown.length - 1].t + barMs;
    const until = out ?? at;
    const inView = (a: number, b: number) => a < last && b > shown[0].t;
    const extra = inView(at, until + barMs) ? [entry, exit, stop, target].filter((p): p is number => !!p) : [];
    const trading = inView(at, until + barMs);
    if (trading && gap?.tf === '4H') extra.push(gap.high, gap.low);
    const edges = trading && gap && gap.tf !== '4H' ? [type === 'SHORT' ? gap.low : gap.high] : [];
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
    const { target, gap, record: { asia, entry, exit, stop } } = this.d;
    if (asia) {
      const [a, b] = [this.x(asia.from, s.r), this.x(asia.to, s.r)];
      const [top, bottom] = this.rect(s, a, b, asia.high, asia.low, 'rgba(154,154,154,0.08)');
      s.c.strokeStyle = 'rgba(154,154,154,0.25)';
      s.c.lineWidth = Math.max(1, Math.floor(s.r));
      s.c.strokeRect(a + 0.5, top + 0.5, b - a, bottom - top);
      const mid = this.y((asia.high + asia.low) / 2, s.r);
      this.line(s, a, mid, b, mid, '#6A6A6A', 1, [5, 4]);
    }
    if (gap) {
      const [a, b] = [this.x(gap.from, s.r), this.gapEnd(s, gap)];
      const [top, bottom] = this.rect(s, a, b, gap.high, gap.low, 'rgba(140,130,190,0.1)');
      const edge = 'rgba(150,132,200,0.43)';
      for (const y of [top, bottom]) this.line(s, a, y, b, y, edge);
      this.line(s, b, top, b, bottom, edge);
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

  /** FVG kutusunun sağ kenarı: son mumdan biraz sonra, adı sığacak kadar */
  private gapEnd(s: Scope, gap: GapBox) {
    const { bars, barMs } = this.d;
    return Math.min(this.x(bars[bars.length - 1].t + barMs, s.r) + Math.round((gapRoom(gap) - 4) * s.r), s.w - 2);
  }

  /** Çizilecek seviyeler: pencere açılmadan alınmış ya da silinmiş olanın çizgisi yoktur */
  private shown() {
    const { bars, barMs, record: { levels } } = this.d;
    const end = bars[bars.length - 1].t + barMs;
    return levels.map((l) => ({ l, end: l.takenAt ?? Math.min(l.until ?? Infinity, end) })).filter((x) => x.end > bars[0].t && x.l.from < end);
  }

  private lines(s: Scope) {
    if (!this.chart || !this.series) return;
    const { type, closedAt, broke, record: { smt, entry, exit, at, stop } } = this.d;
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
    if (broke) { const [a, b] = this.brokeSpan(s, broke), y = this.y(broke.price, s.r); this.line(s, a, y, b, y, ONAY); }
  }

  /** Kırılan seviyenin çizgisi: kendi çizdiği gibi dipten kıran mumun biraz ötesine, büyük mumda bile görünecek kadar */
  private brokeSpan(s: Scope, { from, at }: NonNullable<DrawingData['broke']>): [number, number] {
    const [a, b] = [this.x(from, s.r), this.x(at, s.r)];
    return [Math.min(a, b - 12 * s.r), b + 8 * s.r];
  }

  /** Yazılar mumların üstünde: arkalarındaki ince koyu kenar, mumun üstüne gelince de okutur */
  private names(s: Scope) {
    if (!this.chart || !this.series) return;
    const { type, closedAt, gap, broke, record: { smt } } = this.d;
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
    // Kırılmadan önce fiyat seviyenin içinde kalır: yazı öteki yanda, dipte altta, tepede üstte
    if (broke) {
      const [a, b] = this.brokeSpan(s, broke);
      this.text(s, 'Onay', (a + b) / 2, this.y(broke.price, s.r) + (type === 'SHORT' ? 1 : -1) * 8 * s.r, ONAY, 'center', 600);
    }
    // Bölgenin adı, kutunun ekranda görünen kısmının ortasında; orada bir seviyenin adı duruyorsa kutunun içinde ona en yakın boş yerde
    if (gap) {
      const [top, bottom] = [Math.max(0, this.y(gap.high, s.r)), Math.min(s.h, this.y(gap.low, s.r))];
      if (bottom < 0 || top > s.h) return;
      const right = this.gapEnd(s, gap) - 5 * s.r, middle = (top + bottom) / 2 + s.r * 0.5, line = 12 * s.r;
      const near = put.filter((o) => o.x < right && o.x + 60 * s.r > right - gapRoom(gap) * s.r);
      const free = (y: number) => near.every((o) => Math.abs(o.y - y) >= line);
      let y = middle;
      for (let away = 1; !free(y) && middle + away <= bottom - line / 2; away++) y = free(middle + away) ? middle + away : middle - away;
      this.text(s, gapName(gap), right, free(y) ? y : middle, LAVENDER, 'right', 600);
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
