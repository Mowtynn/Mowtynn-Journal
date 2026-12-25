/**
 * İşleme neden girildi? Elle seçmeden, fiyatlardan: girişten önce 4H FVG'ye değildiyse "4H FVG", değilmediyse gap'siz seviye
 * işlemidir ve eşine (DXY, altında gümüş) karşı SMT aranır. Strateji gereği gap'siz seviyeye yalnızca SMT ile girilir. Saf fonksiyonlar.
 */
import type { Candle, ChartLevel, GapBox } from './levels';

export type Side = 'LONG' | 'SHORT';

export interface Gap { side: Side; high: number; low: number; from: number; until: number }

/** Boşluğun en uzun ömrü: 360 adet 4H mumu */
const MAX_AGE = 360;

/**
 * 4H mumlardaki boşluklar (üç mum: birincinin ucu ile üçüncünün ucu arasında kalan yer). Bir mum gövdesiyle öte yanında kapanınca
 * boşluk biter; fitilin içinden geçmesi bitirmez. `min`'den dar boşluk sayılmaz: iki aracı kurumun mumları bu kadar farklıdır.
 */
export function findGaps(bars: readonly Candle[], min = 0, barMs = 4 * 3_600_000): Gap[] {
  const out: Gap[] = [];
  for (let i = 2; i < bars.length; i++) {
    const [a, c] = [bars[i - 2], bars[i]];
    const gap = c.l > a.h ? { side: 'LONG' as const, low: a.h, high: c.l } : c.h < a.l ? { side: 'SHORT' as const, low: c.h, high: a.l } : null;
    if (!gap || gap.high - gap.low < min) continue;
    const last = Math.min(bars.length - 1, i + MAX_AGE);
    let until = i + MAX_AGE < bars.length ? bars[i + MAX_AGE].t + barMs : Infinity;
    for (let j = i + 1; j <= last; j++) {
      if (gap.side === 'LONG' ? bars[j].c < gap.low : bars[j].c > gap.high) { until = bars[j].t + barMs; break; }
    }
    out.push({ ...gap, from: c.t + barMs, until });
  }
  return out;
}

/** Bölgeye değmeyle giriş arasında geçebilecek en uzun süre */
const TOUCH_WINDOW = 12 * 3_600_000;

/**
 * Girişten önce fiyatın değdiği, işlem yönündeki 4H FVG. Süpürülen seviye varsa bölge onun ötesine taşmalı ve temas süpürmeden sonra
 * olmalı; böylesi yoksa son 12 saatte değilen bölge alınır (trend yönündeki geri çekilme). Girişe kadar bozulmuş boşluk sayılmaz. Birden
 * çoksa fiyatın en derin girdiği (short'ta en üstteki) seçilir.
 */
export function touchedGap(gaps: readonly Gap[], side: Side, swept: { price: number; at: number } | null, candles: readonly Candle[], enteredAt: number): GapBox | null {
  const short = side === 'SHORT';
  const near = candles.filter((c) => c.t <= enteredAt && c.t >= enteredAt - 2 * TOUCH_WINDOW);
  const deepest = (since: number, beyond: number | null): GapBox | null => {
    let best: GapBox | null = null;
    for (const g of gaps) {
      if (g.side !== side || g.until <= enteredAt || (beyond !== null && (short ? g.high <= beyond : g.low >= beyond))) continue;
      const hit = near.find((c) => c.t >= since && c.t >= g.from && (short ? c.h >= g.low : c.l <= g.high));
      if (hit && (!best || (short ? g.low > best.low : g.high < best.high))) best = { from: g.from, high: g.high, low: g.low, touchedAt: hit.t };
    }
    return best;
  };
  return (swept && deepest(swept.at, swept.price)) ?? deepest(enteredAt - TOUCH_WINDOW, null);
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

export interface EntryReason {
  kind: '4H FVG' | 'SMT Sweep' | null;
  gap: GapBox | null;
  smt: ChartLevel | null;
}

/** Önce FVG'ye bakılır; değilmediyse SMT. İkisi birden varsa bölge FVG'dir, SMT ek onay olarak kalır */
export function entryReason(gap: GapBox | null, smt: ChartLevel | null): EntryReason {
  return { kind: gap ? '4H FVG' : smt ? 'SMT Sweep' : null, gap, smt };
}
