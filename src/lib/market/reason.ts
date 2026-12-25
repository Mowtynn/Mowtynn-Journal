/**
 * İşleme neden girildi? Elle seçmeden, fiyatlardan: girişten önce 4H, Daily ya da Weekly FVG'ye değildiyse bölge odur; değilmediyse gap'siz
 * seviye işlemidir ve eşine (DXY, altında gümüş) karşı SMT aranır. Strateji gereği gap'siz seviyeye yalnızca SMT ile girilir. Saf fonksiyonlar.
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
const TOUCH_WINDOW = 12 * HOUR;

/** Süpürülen seviye: fiyatı ve alındığı an */
export interface Swept { price: number; at: number }
const box = (tf: GapFrame, g: Gap, touchedAt: number): GapBox => ({ tf, from: g.from, high: g.high, low: g.low, touchedAt });

/**
 * Girişten önce fiyatın değdiği, işlem yönündeki 4H FVG. Süpürülen seviye varsa bölge onun ötesine taşmalı ve temas süpürmeden sonra
 * olmalı; böylesi yoksa son 12 saatte değilen bölge alınır (trend yönündeki geri çekilme). Girişe kadar bozulmuş boşluk sayılmaz. Birden
 * çoksa fiyatın en derin girdiği (short'ta en üstteki) seçilir.
 */
export function touchedGap(gaps: readonly Gap[], side: Side, swept: Swept | null, candles: readonly Candle[], enteredAt: number): GapBox | null {
  const short = side === 'SHORT';
  const near = candles.filter((c) => c.t <= enteredAt && c.t >= enteredAt - 2 * TOUCH_WINDOW);
  const deepest = (since: number, beyond: number | null): GapBox | null => {
    let best: GapBox | null = null;
    for (const g of gaps) {
      if (g.side !== side || g.until <= enteredAt || (beyond !== null && (short ? g.high <= beyond : g.low >= beyond))) continue;
      const hit = near.find((c) => c.t >= since && c.t >= g.from && (short ? c.h >= g.low : c.l <= g.high));
      if (hit && (!best || (short ? g.low > best.low : g.high < best.high))) best = box('4H', g, hit.t);
    }
    return best;
  };
  return (swept && deepest(swept.at, swept.price)) ?? deepest(enteredAt - TOUCH_WINDOW, null);
}

/** Daily ve Weekly FVG'ye bakılan yer: dönüşün ucu, girişin fiyatı ve temasın en erken olabileceği an */
export interface Reach { tip: number; entry: number; at: number; since: number }

/**
 * Dönüşün ucunun ulaştığı Daily ya da Weekly FVG. Bu bölgeler geniştir, fiyat içinde günlerce kalabilir: temas, fiyatın bölgeye dışarıdan
 * en son girdiği andır ve `since`'ten eski olamaz. Giriş bölgenin öte yanındaysa bölge tutmamıştır. Birden çoksa uca en yakını seçilir.
 */
export function zoneAt(tf: GapFrame, gaps: readonly Gap[], side: Side, swept: Swept | null, candles: readonly Candle[], { tip, entry, at, since }: Reach): GapBox | null {
  const short = side === 'SHORT';
  let best: GapBox | null = null;
  for (const g of gaps) {
    if (g.side !== side || g.from > at || g.until <= at) continue;
    if (short ? tip < g.low || entry > g.high : tip > g.high || entry < g.low) continue;
    if (swept && (short ? g.high <= swept.price : g.low >= swept.price)) continue;
    if (best && (short ? g.low <= best.low : g.high >= best.high)) continue;
    const inside = (c: Candle) => (short ? c.h >= g.low : c.l <= g.high);
    for (let i = candles.length - 1; i > 0 && candles[i].t >= since; i--) {
      if (candles[i].t > at || candles[i].t < g.from || !inside(candles[i]) || inside(candles[i - 1])) continue;
      best = box(tf, g, candles[i].t);
      break;
    }
  }
  return best;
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

/** Giriş sebebi. FVG'nin en küçüğü bölgenin en keskin yeridir, sebep odur; hiçbirine değilmediyse SMT */
export const REASONS = ['4H FVG', 'Daily FVG', 'Weekly FVG', 'SMT Sweep'] as const;
export type Reason = (typeof REASONS)[number];
export const entryReason = (gaps: readonly GapBox[], smt: unknown): Reason | null => (gaps.length ? `${gaps[0].tf} FVG` : smt ? 'SMT Sweep' : null);

/** Değilen bölgelerin adı: "4H FVG", "4H ve Daily FVG", "4H, Daily ve Weekly FVG" */
export const gapNames = (gaps: readonly Pick<GapBox, 'tf'>[]): string => {
  const names = gaps.map((g) => g.tf);
  return names.length ? `${names.length > 1 ? `${names.slice(0, -1).join(', ')} ve ` : ''}${names[names.length - 1]} FVG` : '';
};
