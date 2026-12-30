import type { IChartApi, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive, Logical, SeriesAttachedParameter, Time } from 'lightweight-charts';
import type { Trade } from '../../types';
import { levelName, priceRange, type Candle, type LevelGroup } from '../../lib/market/levels';
import type { MarketRecord } from '../../lib/market/read';

/**
 * TradingView motorunun üstüne çizilenler, kendi grafiğindeki renklerle: Asia kutusu, on seviye, SMT ve işlem. İşlem yazısız işaretlenir:
 * giriş mumunda ok, girişle stop arasında sola uzayan bant, çıkışta nokta. Yazı yalnızca seviyelerin adıdır, indikatördeki gibi çizginin sağ
 * ucunun yanında. Bölge çizilmez: FVG, order block ya da arz talep olduğunu kullanıcı kendi okur, bant yalnızca yerini gösterir.
 */
const LEVEL: Record<LevelGroup, string> = { AS: '#8A8A8A', CRT: '#7A8696', PD: '#8A7B55', PW: '#968259', PM: '#B39A66' };
const LAVENDER = '#9C94BE';
const ARROW = { LONG: '#6CC2B8', SHORT: '#D69AAA' } as const;
/** 4H ve Daily grafikte Asia ve CRT birkaç piksele sıkışıp girilen bölgeyi örter; günlük grafikte önceki gün de */
const SHOWN = { day: ['AS', 'CRT', 'PD', 'PW', 'PM'], h4: ['PD', 'PW', 'PM'], d: ['PW', 'PM'] } as const satisfies Record<string, readonly LevelGroup[]>;
export type DrawingFrame = keyof typeof SHOWN;
/** TradingView'ın yazı tipi sırası */
export const CHART_FONT = `-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif`;

export interface DrawingData {
  bars: Candle[];
  barMs: number;
  record: MarketRecord;
  type: Trade['type'];
  target?: number;
  frame: DrawingFrame;
  /** Devamı görünürken işlemin kapandığı an: ince dikey çizgi */
  closedAt?: number;
}

type Scope = { c: CanvasRenderingContext2D; w: number; h: number; r: number };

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
    this.views = [view('bottom', (s) => this.boxes(s)), view('normal', (s) => this.lines(s)), view('top', (s) => { this.names(s); this.marks(s); })];
  }

  attached({ chart, series }: SeriesAttachedParameter<Time>) {
    this.chart = chart as IChartApi;
    this.series = series as ISeriesApi<'Candlestick'>;
  }

  detached() { this.chart = null; this.series = null; }

  paneViews() { return this.views; }

  /** Görünen mumlara göre dikey ölçek: işlem hep sığar, alınmamış seviye yakınsa */
  autoscaleInfo(start: Logical, end: Logical) {
    const { bars, barMs, target, record: { at, out, entry, exit, stop } } = this.d;
    const shown = bars.slice(Math.max(0, Math.floor(start)), Math.min(bars.length, Math.ceil(end) + 1));
    if (!shown.length) return null;
    const last = shown[shown.length - 1].t + barMs;
    const until = out ?? at;
    const inView = (a: number, b: number) => a < last && b > shown[0].t;
    const extra = inView(at, until + barMs) ? [entry, exit, stop, target].filter((p): p is number => !!p) : [];
    const { lo, hi } = priceRange(shown, extra, this.levels().filter((l) => l.from < last && l.takenAt === null).map((l) => l.price));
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
    const { target, frame, record: { asia, entry, exit, stop } } = this.d;
    const day = frame === 'day';
    if (asia && day) {
      const [a, b] = [this.x(asia.from, s.r), this.x(asia.to, s.r)];
      const [top, bottom] = this.rect(s, a, b, asia.high, asia.low, 'rgba(154,154,154,0.08)');
      s.c.strokeStyle = 'rgba(154,154,154,0.25)';
      s.c.lineWidth = Math.max(1, Math.floor(s.r));
      s.c.strokeRect(a + 0.5, top + 0.5, b - a, bottom - top);
      const mid = this.y((asia.high + asia.low) / 2, s.r);
      this.line(s, a, mid, b, mid, '#6A6A6A', 1, [5, 4]);
    }
    const [x1, x2] = this.span(s);
    // Girilen bölge: girişle stop arası, sola doğru uzar; eski mumlarda nereye denk geldiği görünür
    const edge = this.zoneEdge();
    if (edge !== null) {
      const [a, b] = this.band(s, entry, edge);
      const right = day ? x1 : s.w;
      s.c.fillStyle = `rgba(214,214,228,${day ? 0.05 : 0.09})`;
      s.c.fillRect(0, a, right, b - a);
      for (const y of [a, b]) this.line(s, 0, y, right, y, 'rgba(214,214,228,0.2)');
    }
    if (!day) {
      // Birkaç mumluk işlemin yeri: giriş mumundan çıkışa soluk şerit
      const pad = Math.max(0, Math.round((10 * s.r - (x2 - x1)) / 2));
      s.c.fillStyle = 'rgba(214,214,228,0.08)';
      s.c.fillRect(x1 - pad, 0, x2 - x1 + pad * 2, s.h);
      return;
    }
    // Pozisyon: TradingView'daki gibi iki bölge, gerçekleşen kısım bir ton koyu
    if (target) this.rect(s, x1, x2, entry, target, 'rgba(79,163,155,0.12)');
    if (stop) this.rect(s, x1, x2, entry, stop, 'rgba(192,139,150,0.12)');
    if (exit && (stop || target)) this.rect(s, x1, x2, entry, exit, this.won() ? `rgba(79,163,155,${target ? 0.07 : 0.14})` : 'rgba(192,139,150,0.07)');
  }

  private won() { const { type, record: { entry, exit } } = this.d; return type === 'LONG' ? exit! > entry : exit! < entry; }

  /** İşlemin sol ve sağ kenarı: 5M'de girişten çıkışa, büyük mumlarda bu mumların kenarlarından. Çıkışı bilinmeyende yalnızca giriş mumu */
  private span(s: Scope): [number, number] {
    const { frame, record: { at, out } } = this.d;
    const x1 = this.x(at, s.r), end = this.x(out ?? at, s.r);
    if (frame === 'day') return [x1, Math.max(end, x1 + Math.round(12 * s.r))];
    const half = Math.round((this.chart!.timeScale().options().barSpacing * s.r) / 2);
    return [x1 - half, Math.max(end, x1) + half];
  }

  /** Bölgenin öteki kenarı: stop, bilinmiyorsa dönüşün ucu */
  private zoneEdge(): number | null {
    const { stop, tip } = this.d.record;
    return stop ?? tip ?? null;
  }

  /** İki fiyatın arası; büyük mumlarda bir iki piksele inmesin */
  private band(s: Scope, p1: number, p2: number): [number, number] {
    const [a, b] = [this.y(p1, s.r), this.y(p2, s.r)].sort((m, n) => m - n);
    const grow = Math.max(0, Math.ceil((6 * s.r - (b - a)) / 2));
    return [a - grow, b + grow];
  }

  private levels() { return this.d.record.levels.filter((l) => (SHOWN[this.d.frame] as readonly LevelGroup[]).includes(l.group)); }

  /** Çizilecek seviyeler: pencere açılmadan alınmış ya da silinmiş olanın çizgisi yoktur */
  private shown() {
    const { bars, barMs } = this.d;
    const end = bars[bars.length - 1].t + barMs;
    return this.levels().map((l) => ({ l, end: l.takenAt ?? Math.min(l.until ?? Infinity, end) })).filter((x) => x.end > bars[0].t && x.l.from < end);
  }

  private lines(s: Scope) {
    if (!this.chart || !this.series) return;
    const { closedAt, frame, target, record: { smt, entry, exit, stop } } = this.d;
    if (closedAt) { const x = this.x(closedAt, s.r); this.line(s, x, 0, x, s.h, 'rgba(170,170,170,0.3)', 1, [3, 4]); }
    for (const { l, end } of this.shown()) {
      const y = this.y(l.price, s.r);
      this.line(s, this.x(l.from, s.r), y, this.x(end, s.r), y, LEVEL[l.group], l.group === 'PM' ? 2 : 1);
    }
    if (smt && frame === 'day') this.line(s, this.x(smt.from, s.r), this.y(smt.fromPrice, s.r), this.x(smt.to, s.r), this.y(smt.toPrice, s.r), LAVENDER);
    const [x1, x2] = this.span(s);
    const y = this.y(entry, s.r);
    if (frame !== 'day') {
      if (target) { const g = this.y(target, s.r); this.line(s, x1, g, s.w, g, 'rgba(79,163,155,0.7)', 1, [5, 4]); }
    } else if (exit && (stop || target)) {
      this.line(s, x1, y, x2, y, '#AAAAAA');
      this.line(s, x1, y, x2, this.y(exit, s.r), 'rgba(190,190,190,0.6)', 1, [4, 4]);
    }
  }

  /** Girişin oku ve çıkışın noktası en üstte durur, seviye adları örtmez */
  private marks(s: Scope) {
    if (!this.chart || !this.series) return;
    const { frame, record: { exit, out } } = this.d;
    if (exit && out) this.dot(s, frame === 'day' ? this.span(s)[1] : this.x(out, s.r), this.y(exit, s.r));
    this.arrow(s);
  }

  /** Çıkış: mumun rengine karışmayan küçük nokta */
  private dot(s: Scope, x: number, y: number) {
    s.c.beginPath();
    s.c.arc(x, y, 3.5 * s.r, 0, Math.PI * 2);
    s.c.fillStyle = '#EDEDF0';
    s.c.fill();
    s.c.lineWidth = 1.5 * s.r;
    s.c.strokeStyle = '#121212';
    s.c.stroke();
  }

  /** Giriş mumunda işlem yönünde ok: long'da mumun altından yukarı, short'ta üstünden aşağı */
  private arrow(s: Scope) {
    const { type, bars, record: { at } } = this.d;
    const b = bars[Math.max(0, Math.floor(this.index(at)))];
    if (!b) return;
    const down = type === 'SHORT' ? -1 : 1, u = s.r;
    const x = this.x(at, s.r), tip = this.y(down > 0 ? b.l : b.h, s.r) + down * 5 * u;
    s.c.beginPath();
    s.c.moveTo(x, tip);
    for (const [dx, dy] of [[6, 7], [2, 7], [2, 15], [-2, 15], [-2, 7], [-6, 7]]) s.c.lineTo(x + dx * u, tip + down * dy * u);
    s.c.closePath();
    s.c.lineJoin = 'round';
    s.c.lineWidth = 2.5 * u;
    s.c.strokeStyle = 'rgba(18,18,18,0.85)';
    s.c.stroke();
    s.c.fillStyle = ARROW[type];
    s.c.fill();
  }

  /** Seviyelerin adları, mumların üstünde: arkalarındaki ince koyu kenar, mumun üstüne gelince de okutur */
  private names(s: Scope) {
    if (!this.chart || !this.series) return;
    const put: { x: number; y: number }[] = [];
    // Asia'yı kutusu anlatır, indikatörde de yazısı yoktur. Oluşur oluşmaz alınan seviyenin çizgisi yazısından kısadır, adı yazılmaz
    const list = this.shown().filter(({ l }) => l.group !== 'AS').map(({ l, end }) => ({ text: levelName(l), a: this.x(l.from, s.r), x: this.x(end, s.r), y: this.y(l.price, s.r), color: LEVEL[l.group] }))
      .filter((n) => n.x - n.a >= 14 * s.r && n.x < s.w).sort((m, n) => m.y - n.y);
    for (const n of list) {
      // Aynı uçta, birkaç pip arayla duran seviyelerin (PDL ile PWL) yazıları alt alta dizilir
      let y = n.y;
      for (const o of put) if (Math.abs(o.x - n.x) < 48 * s.r && y - o.y < 12 * s.r) y = o.y + 12 * s.r;
      put.push({ x: n.x, y });
      this.text(s, n.text, n.x + 9 * s.r, y, n.color);
    }
  }

  private text(s: Scope, text: string, x: number, y: number, color: string) {
    s.c.font = `400 ${Math.round(10 * s.r)}px ${CHART_FONT}`;
    s.c.textAlign = 'left';
    s.c.textBaseline = 'middle';
    s.c.lineJoin = 'round';
    s.c.lineWidth = 3 * s.r;
    s.c.strokeStyle = 'rgba(18,18,18,0.8)';
    s.c.strokeText(text, x, y);
    s.c.fillStyle = color;
    s.c.fillText(text, x, y);
  }
}
