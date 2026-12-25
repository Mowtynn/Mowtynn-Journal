/**
 * İşleme neden girildi? Elle seçmeden, fiyatlardan. Girişten önce 4H FVG'ye değildiyse sebep odur (büyük bölgenin içindeki 4H da 4H sayılır);
 * yoksa o harekette ilk kez değilen Daily ya da Weekly FVG; o da yoksa gap'siz seviye işlemidir ve eşine (DXY, altında gümüş) karşı SMT
 * aranır. Saf fonksiyonlar.
 */
import type { Candle, ChartLevel, GapBox, GapFrame } from './levels';

export type Side = 'LONG' | 'SHORT';

export interface Gap { side: Side; high: number; low: number; from: number; until: number }

const HOUR = 3_600_000;
/** Mumun süresi ve boşluğun en uzun ömrü (mum sayısı). Haftalık mum pazar açılışından cuma kapanışınadır */
export const FRAMES: Record<GapFrame, { ms: number; age: number }> = {
  '4H': { ms: 4 * HOUR, age: 360 },
  Daily: { ms: 24 * HOUR, age: 260 },
  Weekly: { ms: 5 * 24 * HOUR, age: 104 },
};

/**
 * Mumlardaki boşluklar (üç mum: birincinin ucu ile üçüncünün ucu arasında kalan yer). Bir mum gövdesiyle öte yanında kapanınca boşluk
 * biter; fitilin içinden geçmesi bitirmez. `min`'den dar boşluk sayılmaz: iki aracı kurumun mumları bu kadar farklıdır.
 */
export function findGaps(bars: readonly Candle[], min = 0, tf: GapFrame = '4H'): Gap[] {
  const { ms, age } = FRAMES[tf];
  const out: Gap[] = [];
  for (let i = 2; i < bars.length; i++) {
    const [a, c] = [bars[i - 2], bars[i]];
    const gap = c.l > a.h ? { side: 'LONG' as const, low: a.h, high: c.l } : c.h < a.l ? { side: 'SHORT' as const, low: c.h, high: a.l } : null;
    if (!gap || gap.high - gap.low < min) continue;
    const last = Math.min(bars.length - 1, i + age);
    let until = i + age < bars.length ? bars[i + age].t + ms : Infinity;
    for (let j = i + 1; j <= last; j++) {
      if (gap.side === 'LONG' ? bars[j].c < gap.low : bars[j].c > gap.high) { until = bars[j].t + ms; break; }
    }
    out.push({ ...gap, from: c.t + ms, until });
  }
  return out;
}

/** Bölgeye değmeyle giriş arasında geçebilecek en uzun süre */
export const TOUCH_WINDOW = 12 * HOUR;

/** Süpürülen seviye: fiyatı ve alındığı an */
export interface Swept { price: number; at: number }

/** Girişi doğuran hareket: bölge bu hareketin ucunda aranır */
export interface Approach {
  side: Side;
  /** Girişin anı ve fiyatı */
  at: number;
  entry: number;
  /** Hareketin başı: fiyatın stopun ötesinde kaldığı son mumdan sonrası. Stop bilinmiyorsa girişten 12 saat öncesi */
  leg: number;
  swept: Swept | null;
  /** İki aracı kurumun mumu bu kadar farklı olabilir: kenara bu kadar yaklaşan fiyat değmiş, bu kadar taşan aşmamış sayılır */
  slack: number;
  /** Bölgenin öte yanına bundan çok taşan fiyat onu geçmiştir, dönüş oradan değildir */
  over: number;
}

const boxed = (tf: GapFrame, g: Gap, touchedAt: number): GapBox => ({ tf, from: g.from, high: g.high, low: g.low, touchedAt });
/** İşlem yönünde, girişe kadar bozulmamış ve girişin öte yanında kalmadığı boşluk */
const holds = (g: Gap, { side, at, entry, slack }: Approach): boolean =>
  g.side === side && g.from <= at && g.until > at && (side === 'SHORT' ? entry <= g.high + slack : entry >= g.low - slack);
/** Değildikten sonra fiyat bölgeyi geçip gitti mi */
const passed = (g: Gap, { side, over }: Approach, candles: readonly Candle[], since: number): boolean =>
  candles.some((c) => c.t >= since && (side === 'SHORT' ? c.h > g.high + over : c.l < g.low - over));
/** Fiyatın bölgeye kendi yanından girdiği mum, `since`'ten sonra (short'ta aşağıdan): üstten geri düşerken içinden geçmek temas değildir */
const entered = (g: Gap, { side, slack }: Approach, candles: readonly Candle[], since: number): Candle | undefined =>
  candles.find((c, i) => c.t >= since && c.t >= g.from && (side === 'SHORT'
    ? c.h >= g.low - slack && (i === 0 || candles[i - 1].c <= g.low + slack)
    : c.l <= g.high + slack && (i === 0 || candles[i - 1].c >= g.high - slack)));

/**
 * Girişten önce değilen 4H FVG. Önce süpürmeden sonraki harekette, süpürülen seviyenin ötesine taşan bölge aranır; sonra stopun koruduğu
 * hareketin değdiği; bunlar yoksa süpürmeden ya da son 12 saatten kalan. Birden çoksa fiyatın en derin girdiği (short'ta en üstteki) seçilir.
 */
export function touchedGap(gaps: readonly Gap[], a: Approach, candles: readonly Candle[]): GapBox | null {
  const { swept, leg, at } = a;
  const short = a.side === 'SHORT';
  const near = candles.filter((c) => c.t <= at && c.t >= at - 2 * TOUCH_WINDOW);
  const deepest = (since: number, beyond: number | null): GapBox | null => {
    let best: GapBox | null = null;
    for (const g of gaps) {
      if (!holds(g, a) || (beyond !== null && (short ? g.high <= beyond : g.low >= beyond))) continue;
      const hit = entered(g, a, near, since);
      if (hit && !passed(g, a, near, hit.t) && (!best || (short ? g.low > best.low : g.high < best.high))) best = boxed('4H', g, hit.t);
    }
    return best;
  };
  const window = at - TOUCH_WINDOW;
  return (swept && deepest(Math.max(swept.at, leg), swept.price)) ?? deepest(Math.max(leg, window), null) ?? (swept && deepest(swept.at, swept.price)) ?? deepest(window, null);
}

/**
 * Girişe sebep olan Daily ya da Weekly FVG. Bu bölgeler geniştir, fiyat içinde günlerce gezer; içinde olmak sebep değildir. Bölge ancak
 * fiyat ona son 12 saatte dışarıdan girdiyse, hareketin ucu o güne kadar hiç gidilmemiş derinliğe vardıysa ve oradan dönüldüyse sebeptir.
 */
export function freshGap(tf: GapFrame, gaps: readonly Gap[], a: Approach, candles: readonly Candle[]): GapBox | null {
  const short = a.side === 'SHORT';
  const window = a.at - TOUCH_WINDOW;
  const since = Math.max(a.leg, window);
  const recent = candles.filter((c) => c.t >= window - TOUCH_WINDOW && c.t <= a.at);
  const move = recent.filter((c) => c.t >= since);
  if (!move.length) return null;
  const tip = short ? Math.max(...move.map((c) => c.h)) : Math.min(...move.map((c) => c.l));
  let best: GapBox | null = null;
  for (const g of gaps) {
    if (!holds(g, a) || (short ? tip < g.low - a.slack : tip > g.high + a.slack) || (best && (short ? g.low <= best.low : g.high >= best.high))) continue;
    if (candles.some((c) => c.t >= g.from && c.t < since && (short ? c.h >= tip : c.l <= tip))) continue;
    const hit = entered(g, a, recent, window);
    if (hit && !passed(g, a, move, hit.t)) best = boxed(tf, g, hit.t);
  }
  return best;
}

/** Hareketin ucunun içinde durduğu bölge, sebep olup olmadığına bakılmadan: giriş sebebi elle değiştirilirse grafikte bu çizilir */
export function zoneAt(tf: GapFrame, gaps: readonly Gap[], a: Approach, tip: number, touchedAt: number): GapBox | null {
  const short = a.side === 'SHORT';
  const found = gaps.filter((g) => holds(g, a) && g.from <= touchedAt && (short ? tip >= g.low - a.slack : tip <= g.high + a.slack)).sort((m, n) => (short ? n.low - m.low : m.high - n.high))[0];
  return found ? boxed(tf, found, touchedAt) : null;
}

/** Eşinin aynı seviyesi: DXY euronun tersi gittiğinden karşı ucuna bakılır (`inverse`) */
const mirror = (l: ChartLevel, inverse: boolean): ChartLevel['side'] => (inverse ? (l.side === 'high' ? 'low' : 'high') : l.side);

/** Bu kadar geç alınan eş seviyesi de alınmış sayılır: iki parite aynı dakikada gitmez */
const LAG = 15 * 60_000;

/** İşlem yönünde süpürülmüş, eşinin alamadığı en son seviye; yoksa null */
export function smtLevel(own: readonly ChartLevel[], other: readonly ChartLevel[], inverse: boolean, side: Side, enteredAt: number): ChartLevel | null {
  const swept = own.filter((l) => l.side === (side === 'SHORT' ? 'high' : 'low') && l.takenAt !== null && l.takenAt <= enteredAt);
  const missed = swept.filter((l) => {
    const m = other.find((x) => x.group === l.group && x.side === mirror(l, inverse));
    return m && (m.takenAt === null || m.takenAt > Math.min(enteredAt, l.takenAt! + LAG));
  });
  return missed.sort((a, b) => b.takenAt! - a.takenAt!)[0] ?? null;
}

/** Giriş sebebi tektir: girişten önce değilen FVG, değilmediyse SMT */
export const REASONS = ['4H FVG', 'Daily FVG', 'Weekly FVG', 'SMT Sweep'] as const;
export type Reason = (typeof REASONS)[number];
/** Bulunan sebep elle "yok" yapıldıysa işlemde bu saklanır */
export const NO_REASON = 'Yok';
export const gapName = (g: Pick<GapBox, 'tf'>): Reason => `${g.tf} FVG`;
export const entryReason = (gap: GapBox | null, smt: unknown): Reason | null => (gap ? gapName(gap) : smt ? 'SMT Sweep' : null);
/** Giriş sebebi olan bölge: grafikte yalnızca o çizilir. Sebep SMT ise ya da bilinmiyorsa null */
export const gapOf = (gaps: readonly GapBox[], reason: string | null | undefined): GapBox | null => gaps.find((g) => gapName(g) === reason) ?? null;
