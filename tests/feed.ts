import { HOUR, type Candle } from '../src/lib/market/levels';
import type { LoadCandles } from '../src/lib/market/read';
import { M5 } from '../src/lib/market/series';
import { getNyParts } from '../src/lib/tradingTime';

export const DAY = 24 * HOUR;
/** New York saati (kış) → an */
export const at = (month: number, day: number, h: number, m = 0) => Date.UTC(2026, month - 1, day, h + 5, m);

/* ---------- uydurma ama tutarlı bir piyasa: her anın tek bir gerçek fiyatı var, kaynaklar ondan türer ---------- */
export const wave = (t: number) => { const h = t / HOUR; return Math.sin(h / 3.1) * 0.0011 + Math.sin(h / 17) * 0.0034 + Math.sin(h / 131) * 0.011 + Math.sin(h * 2.7) * 0.0004; };
export const euro = (t: number) => 1.08 + wave(t);
export const gold = (t: number) => 3600 * (1 + wave(t + 9 * HOUR) * 3);
export const open = (t: number) => { const p = getNyParts(t)!; return !(p.weekday === 6 || (p.weekday === 5 && p.hour >= 17) || (p.weekday === 0 && p.hour < 17)); };
export const candle = (t: number, size: number, price: (t: number) => number): Candle => {
  const n = size / M5;
  const at5 = Array.from({ length: n + 1 }, (_, i) => price(t + (i === n ? size - 1 : i * M5)));
  return { t, o: at5[0], h: Math.max(...at5), l: Math.min(...at5), c: at5[n] };
};
/** Sözleşmenin değiştiği an: önceki fiyatlar `before`, sonrakiler `after` kadar yukarıda */
const rolled = (price: (t: number) => number, when: number, before: number, after: number) => (t: number) => price(t) + (t < when ? before : after);
export const ROLL = Date.UTC(2026, 11, 11, 8, 32);
export const GOLD_ROLL = Date.UTC(2026, 10, 25, 8, 32);
const carry = (t: number) => (gold(t) * 0.04 * (Date.UTC(2026, t < GOLD_ROLL ? 11 : 13, 1) - t)) / (365 * DAY);
export const FEED: Record<string, (t: number) => number> = {
  '6E=F': rolled(euro, ROLL, 0.0002, 0.0046),
  'EURUSD=X': (t) => Math.round((euro(t) + 0.00028) * 1e4) / 1e4,
  'DX-Y.NYB': (t) => 106 - wave(t) * 90,
  '6B=F': (t) => 1.31 + wave(t) * 0.8,
  'GBPUSD=X': (t) => 1.31 + wave(t) * 0.8,
  'GC=F': (t) => gold(t) + carry(t),
  // Yeni sözleşmenin kendisi: değişimden önce de kendi fiyatındadır
  'GCG27.CMX': (t) => gold(t) * (1 + (0.04 * (Date.UTC(2027, 1, 1) - t)) / (365 * DAY)),
  'SI=F': (t) => 48 + wave(t) * 90,
  'BTC-USD': (t) => story(t),
};
/** Elle çizilmiş bir yol (an, fiyat): günlük düşüş 96.000–99.900 arasında boşluk bırakır, 9 Aralık'ta Asia High alınıp o boşluktan dönülür */
export const STORY: [number, number][] = [
  [at(1, 1, 0), 100_000], [at(12, 1, 17), 100_000], [at(12, 2, 17), 96_000], [at(12, 3, 17), 94_000], [at(12, 8, 0), 94_300], [at(12, 8, 9), 95_800], [at(12, 8, 16), 94_600], [at(12, 8, 20), 95_000], [at(12, 8, 22), 95_400], [at(12, 9, 0), 95_200],
  [at(12, 9, 2), 95_300], [at(12, 9, 2, 40), 95_900], [at(12, 9, 2, 55), 95_700], [at(12, 9, 3, 30), 96_300], [at(12, 9, 4), 95_650], [at(12, 9, 6), 95_500], [at(12, 9, 9), 94_900], [at(12, 20, 0), 94_000],
];
export const story = (t: number): number => {
  const j = Math.max(1, STORY.findIndex(([x]) => x > t));
  const [[a, p], [b, r]] = [STORY[j - 1], STORY[j]];
  return p + ((r - p) * (Math.max(a, t) - a)) / (b - a);
};
export const load: LoadCandles = async (symbol, step, from, to) => {
  const size = step === '5m' ? M5 : HOUR;
  const out: Candle[] = [];
  // Vadeli piyasa 17:00–18:00 arası kapalıdır
  for (let t = Math.ceil(from / size) * size; t < to; t += size) if (open(t) && !(symbol.endsWith('=F') && getNyParts(t)!.hour === 17)) out.push(candle(t, size, FEED[symbol]));
  return out;
};
