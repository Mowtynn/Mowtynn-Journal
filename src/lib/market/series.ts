import { HOUR, MIN, type Candle } from './levels';
import type { MarketSource } from './sources';

export const M5 = 5 * MIN;

const median = (list: readonly number[]): number => {
  if (!list.length) return NaN;
  const s = [...list].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/* ---------- karışan fiyatlar ----------
   Vadelinin akışı birkaç dakika koparsa kaynak, dönen ilk mumu o anki fiyatla değil önceki günün uzlaşma fiyatıyla açar: altında 60 dolar,
   euroda 60 pip uzakta tek bir fitil. Grafikte dev bir iğne, seviyede yanlış uç, işlemde değmemiş bir stop demektir. */
/** Fitil iki komşu mumun da ötesine, çevredeki mumların ortanca boyunun bu kadar katı taşmışsa fiyat karışmıştır. 5M'de yalnızca kopukluktan
 *  dönen muma bakılır, ani hareketin fitili gerçektir; saatlikte kopukluk görünmez, sınır haber fitilinin (en çok ~5 kat) üstündedir */
const STRAY = { after: 1.5, hour: 7 };

export function withoutStrays(bars: readonly Candle[], barMs: number): Candle[] {
  return bars.map((b, i) => {
    const [p, n] = [bars[i - 1], bars[i + 1]];
    // Kapanış ve hafta sonu kopukluk değildir: orada boşlukla açılmak olağandır
    if (!p || !n || (barMs < HOUR && (b.t - p.t <= barMs || b.t - p.t >= HOUR))) return b;
    const floor = Math.min(p.l, n.l, Math.max(b.o, b.c));
    const ceil = Math.max(p.h, n.h, Math.min(b.o, b.c));
    if (Math.max(floor - b.l, b.h - ceil) < 5e-4 * b.c) return b;
    const far = (barMs < HOUR ? STRAY.after : STRAY.hour) * median(bars.slice(Math.max(0, i - 24), i + 25).map((x) => x.h - x.l));
    const [low, high] = [floor - b.l > far, b.h - ceil > far];
    if (!low && !high) return b;
    const o = (low && b.o < floor - far) || (high && b.o > ceil + far) ? p.c : b.o;
    return { t: b.t, o, h: high ? Math.max(o, b.c, ceil) : Math.max(o, b.h), l: low ? Math.min(o, b.c, floor) : Math.min(o, b.l), c: b.c };
  });
}

/* ---------- vadeliden spota ----------
   Kaynağın sürekli vadelisinde sözleşme bir mumun ortasında değişir ve fiyat bir anda atlar (euroda ~44 pip, altında ~25 dolar). O mumun
   açılışı eski, kapanışı yeni sözleşmenindir. */
const add = (b: Candle, d: number): Candle => ({ t: b.t, o: b.o + d, h: b.h + d, l: b.l + d, c: b.c + d });

/** Zaman sıralı düğümler arasında doğrusal, uçların dışında düz */
const between = (knots: readonly { t: number; d: number }[]) => (t: number): number => {
  const j = knots.findIndex((k) => k.t >= t);
  if (j === 0) return knots[0].d;
  if (j < 0) return knots[knots.length - 1].d;
  const [a, b] = [knots[j - 1], knots[j]];
  return a.d + ((b.d - a.d) * (t - a.t)) / (b.t - a.t);
};

/** Vadelinin spota farkı 12 saatlik dilimlerin ortancasıdır, aradaki anlar doğrusal. Spotun basamakları ortancada kaybolur */
function smoothGap(pairs: readonly { t: number; d: number }[]): (t: number) => number {
  const size = 12 * HOUR;
  const cells = new Map<number, number[]>();
  for (const { t, d } of pairs) {
    const k = Math.floor(t / size);
    (cells.get(k) ?? cells.set(k, []).get(k)!).push(d);
  }
  const full = [...cells].filter(([, v]) => v.length >= 6);
  return between((full.length ? full : [...cells]).map(([k, v]) => ({ t: (k + 0.5) * size, d: median(v) })).sort((a, b) => a.t - b.t));
}

/** Sözleşme değişimi sayılan en küçük atlama: fiyatın binde biri (euroda ~11 pip) */
const ROLL = 0.001;

/** Döviz: vadeli mumlar spotun yanına indirilir; eksik saat (17:00–18:00) ve sözleşmenin değiştiği mum spottan alınır */
export function alignToSpot(bars: readonly Candle[], spot: readonly Candle[], bias = 0): Candle[] {
  const at = new Map(spot.map((b) => [b.t, b]));
  const both = bars.filter((b) => at.has(b.t));
  if (!both.length) return [...bars];
  const gap = both.map((b) => at.get(b.t)!.c - b.c);
  // Fark kalıcı olarak değiştiyse (12 mumun ortancası) sözleşme değişmiştir
  const cuts = [0];
  for (let i = 1; i < both.length; i++) {
    const min = ROLL * both[i].c;
    if (Math.abs(gap[i] - gap[i - 1]) > min / 2 && Math.abs(median(gap.slice(i, i + 12)) - median(gap.slice(Math.max(0, i - 12), i))) > min) cuts.push(i);
  }
  // Son parça önce: mum, kendisinden önce başlamış en son parçanındır
  const parts = cuts.map((from, k) => ({ since: k ? both[from].t : -Infinity, gap: smoothGap(both.slice(from, cuts[k + 1] ?? both.length).map((b, j) => ({ t: b.t, d: gap[from + j] }))) })).reverse();
  const mixed = new Set(cuts.slice(1).map((i) => both[i].t));
  const have = new Set(bars.map((b) => b.t));
  const out = bars.filter((b) => !mixed.has(b.t)).map((b) => add(b, parts.find((p) => p.since <= b.t)!.gap(b.t) + bias));
  for (const b of spot) if (mixed.has(b.t) || !have.has(b.t)) out.push(add(b, bias));
  return out.sort((a, b) => a.t - b.t);
}

const DAY = 24 * HOUR;
type Carry = NonNullable<MarketSource['carry']>;

/** Sözleşmelerin bittiği günler, `from`'un ayından `to`'nun ötesine */
function expiries({ months, day }: Carry, from: number, to: number): number[] {
  const out: number[] = [];
  const d = new Date(from);
  for (let k = 0; ; k++) {
    const first = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, 1);
    if (!months.includes(new Date(first).getUTCMonth())) continue;
    const end = day === 'first' ? first : first + (((12 - new Date(first).getUTCDay()) % 7) + 14) * DAY;
    out.push(end);
    if (end > to + 20 * DAY && out.length > 1) return out;
  }
}

/** Kaynak yeni sözleşmeye, eskisinin bitişinden önceki bu süre içinde geçer */
const ROLL_DAYS = 12 * DAY;
/** Ay harfleri: G şubat, Z aralık */
const MONTH_CODES = 'FGHJKMNQUVXZ';
/** Sözleşmenin kaynaktaki adı, bittiği aydan: "GCG27.CMX" */
const contractOf = ({ root, exchange }: Carry, end: number): string => {
  const d = new Date(end);
  return `${root}${MONTH_CODES[d.getUTCMonth()]}${String(d.getUTCFullYear() % 100).padStart(2, '0')}.${exchange}`;
};

/** Sürekli serinin geçtiği sözleşmelerin kendi mumları, adlarıyla */
export type Contracts = ReadonlyMap<string, readonly Candle[]>;
/** Aralığa değen sözleşme değişimleri: yenisinin adı ve mumlarının gerektiği günler. Süresi dolan sözleşme kaynakta bulunmaz */
export function rollsIn({ carry }: MarketSource, from: number, to: number, now: number): { symbol: string; from: number; to: number }[] {
  if (!carry) return [];
  const ends = expiries(carry, from, to);
  return ends.slice(0, -1).flatMap((end, k) =>
    end > from && end - ROLL_DAYS < to && ends[k + 1] > now ? [{ symbol: contractOf(carry, ends[k + 1]), from: Math.max(from, end - ROLL_DAYS), to: Math.min(to, end + DAY) }] : []);
}

/** `t`: yeni sözleşmenin ilk mumu; `mixed`: o mum eski sözleşmeyle açılmış */
interface Roll { t: number; mixed: boolean }
/** İki sözleşmenin fiyatı en az bu kadar ayrıdır (oran); aynı sözleşmenin iki yazılışı arasındaki fark binde biri geçmez */
const APART = 0.0025;
/** Değişim, yeni sözleşmenin kendi mumlarından: sürekli serinin kapanışı ondan son kez ayrıldıktan sonra aynıdır */
function seenRoll(bars: readonly Candle[], next: readonly Candle[] | undefined, end: number): Roll | null {
  const at = new Map(next?.map((b) => [b.t, b.c]));
  const both = bars.filter((b) => at.has(b.t) && b.t > end - ROLL_DAYS);
  if (!both.length) return null;
  let k = both.length;
  while (k > 0 && Math.abs(at.get(both[k - 1].t)! / both[k - 1].c - 1) <= APART) k--;
  // Hepsi aynıysa değişim bu mumlardan önce olmuştur, hiçbiri değilse henüz olmamıştır
  return k === both.length ? { t: Infinity, mixed: false } : { t: both[k].t, mixed: k > 0 };
}

/** Yıllık taşıma maliyeti, o an için (oran) */
export type CarryAt = (t: number) => number;
/** Yıllık orandan, bitişe kalan sürenin payı */
const untilEnd = (rate: number, end: number, t: number): number => (rate * Math.max(0, end - t)) / (365 * DAY);

/**
 * Sürekli serinin sözleşmeleri: bittikleri günler ve değişim anları. Değişimin anını yeni sözleşmenin kendi mumları söyler; onlar yoksa (iki
 * yıllık geçmiş) gövdesi beklenen atlamaya en yakın mum alınır
 */
function timeline(bars: readonly Candle[], barMs: number, carry: Carry, contracts?: Contracts): { ends: number[]; rolls: Roll[] } {
  const ends = expiries(carry, bars[0].t - 40 * DAY, bars[bars.length - 1].t);
  const likely = (end: number, next: number): Roll => {
    const want = untilEnd(carry.rate, next, end);
    const near = bars.filter((b) => b.t > end - ROLL_DAYS && b.t < end && (barMs >= HOUR || b.t % (30 * MIN) === 0))
      .map((b) => ({ t: b.t, off: Math.abs((b.c - b.o) / b.o / want - 1) })).filter((x) => x.off < 0.5).sort((a, b) => a.off - b.off)[0];
    return { t: near?.t ?? end - 5 * DAY, mixed: !!near };
  };
  return { ends, rolls: ends.slice(0, -1).map((end, k) => seenRoll(bars, contracts?.get(contractOf(carry, ends[k + 1])), end) ?? likely(end, ends[k + 1])) };
}
/** Mumun sözleşmesinin sırası; değişimin mumu hâlâ eskisinindir */
const contractAt = (rolls: readonly Roll[], b: Candle, barMs: number): number => {
  const k = rolls.findIndex((r) => b.t < r.t + (r.mixed ? barMs : 0));
  return k < 0 ? rolls.length : k;
};

/** Bitişe bundan az kala kapanıştaki birkaç puan yıllık orana çevrilince büyür: ölçülmez, komşu günlerden alınır */
const LEAST_LEFT = 12 * DAY;
/** Bir günün oranı, bu kadar yakınındaki kapanışların ortancasıdır: tek bir kapanış ~10 puan oynar */
const NEAR_CLOSES = 6 * DAY;
/** Bu kadar kapanış yoksa ölçüm yapılmaz */
const LEAST_CLOSES = 3;
/** Yıllık oran sabitten bu kadar uzaksa ölçü değil, kaynağın hatasıdır */
const ODD_RATE = 0.04;

/**
 * Taşıma maliyeti nakit endeksten: endeksin her gün son fiyatı (16:00, yarım günde 13:00) ile vadelinin aynı andaki kapanışı karşılaştırılır.
 * `hours` vadelinin, `cash` endeksin 1 saatlik mumları. Yeterli gün yoksa undefined: sabit oran kullanılır
 */
export function measuredCarry(carry: Carry, hours: readonly Candle[], cash: readonly Candle[], contracts?: Contracts): CarryAt | undefined {
  if (!hours.length) return undefined;
  const own = withoutStrays(hours, HOUR);
  const { ends, rolls } = timeline(own, HOUR, carry, contracts);
  const closes = new Map(own.map((b) => [b.t + HOUR, b]));
  const seen = cash.flatMap((c, i) => {
    // Endeksin mumları buçukta başlar, günün sonuncusu yarım saattir. Sıranın sonundaki henüz bitmemiş olabilir
    const next = cash[i + 1];
    if (!next || next.t - c.t <= HOUR) return [];
    const at = c.t + HOUR / 2;
    const b = closes.get(at);
    if (!b) return [];
    const k = contractAt(rolls, b, HOUR);
    // Değişimin mumu iki sözleşmenin karışımıdır
    if (ends[k] - at < LEAST_LEFT || rolls[k]?.t === b.t) return [];
    const rate = (1 - c.c / b.c) / untilEnd(1, ends[k], at);
    return Math.abs(rate - carry.rate) < ODD_RATE ? [{ t: at, rate }] : [];
  });
  if (seen.length < LEAST_CLOSES) return undefined;
  const knots = seen.map(({ t }) => ({ t, d: median(seen.filter((x) => Math.abs(x.t - t) <= NEAR_CLOSES).map((x) => x.rate)) }));
  return between(knots);
}

/** Spotu olmayan vadeli (altın, gümüş, endeksler): sözleşmenin bitişine kalan günün taşıma maliyeti düşülür */
export function alignByCarry(bars: readonly Candle[], barMs: number, carry: Carry, contracts?: Contracts, rateAt: CarryAt = () => carry.rate): Candle[] {
  if (!bars.length) return [];
  const { ends, rolls } = timeline(bars, barMs, carry, contracts);
  /** Vadeliden aracı kurumun fiyatına çarpan */
  const factor = (end: number, t: number) => (1 - untilEnd(rateAt(t), end, t)) * (1 + (carry.over ?? 0));
  return bars.map((b) => {
    const k = contractAt(rolls, b, barMs);
    const f = factor(ends[k], b.t);
    if (k < rolls.length && rolls[k].mixed && rolls[k].t === b.t) {
      const [o, c] = [b.o * f, b.c * factor(ends[k + 1], b.t)];
      return { t: b.t, o, h: Math.max(o, c), l: Math.min(o, c), c };
    }
    return { t: b.t, o: b.o * f, h: b.h * f, l: b.l * f, c: b.c * f };
  });
}

/** Kaynağın mumları, aracı kurumun fiyatına oturtulmuş. `rateAt`: ölçülmüş taşıma maliyeti (`measuredCarry`) */
export function fitted({ carry, bias }: MarketSource, own: readonly Candle[], spot: readonly Candle[] | null, barMs: number, contracts?: Contracts, rateAt?: CarryAt): Candle[] {
  const clean = withoutStrays(own, barMs);
  return spot ? alignToSpot(clean, spot, bias) : carry ? alignByCarry(clean, barMs, carry, contracts, rateAt) : clean;
}

/** İşlemin bilinen fiyatı: o an fiyat mumun içindeydi */
export interface KnownPrice { t: number; price: number }

/**
 * Aracı kurumun fiyatından kalan küçük sapma: işlemin giriş ve çıkış fiyatı kendi mumunun içine düşecek kadar. Zaten düşüyorsa 0;
 * `limit`'ten büyük çıkarsa saat ya da fiyat yanlıştır, dokunulmaz.
 */
export function fillShift(bars: readonly Candle[], known: readonly KnownPrice[], limit: number): number {
  const ranges = known.flatMap((k) => { const b = bars.find((x) => x.t <= k.t && k.t < x.t + M5); return b ? [[k.price - b.h, k.price - b.l]] : []; });
  if (!ranges.length) return 0;
  const [lo, hi] = [Math.max(...ranges.map((r) => r[0])), Math.min(...ranges.map((r) => r[1]))];
  const d = lo <= hi ? Math.min(Math.max(0, lo), hi) : (lo + hi) / 2;
  return Math.abs(d) <= limit ? d : 0;
}

export const shifted = (bars: readonly Candle[], d: number): Candle[] => (d ? bars.map((b) => add(b, d)) : [...bars]);

/**
 * Mumlar arasında boşluk kalmaz: her mum öncekinin kapanışından açılır. İşlem olmayan birkaç dakika düz mumla geçilir (en çok yarım saat);
 * altının bir saatlik günlük arası atlanır. Hafta sonu boşluğu gerçektir, olduğu gibi kalır.
 */
export function continuous(bars: readonly Candle[]): Candle[] {
  const out: Candle[] = [];
  for (const b of bars) {
    const prev = out[out.length - 1];
    if (!prev || b.t - prev.t > 2 * HOUR) { out.push({ ...b }); continue; }
    if (b.t - prev.t <= 7 * M5) for (let t = prev.t + M5; t < b.t; t += M5) out.push({ t, o: prev.c, h: prev.c, l: prev.c, c: prev.c });
    out.push({ t: b.t, o: prev.c, h: Math.max(b.h, prev.c), l: Math.min(b.l, prev.c), c: b.c });
  }
  return out;
}

/** Fiyatın olmadığı sürede duran mum */
export const flat = ({ c }: Candle, t: number): Candle => ({ t, o: c, h: c, l: c, c });

/* ---------- işlemle birlikte saklanan mumlar ----------
   Açılış bir önceki kapanış olduğundan yazılmaz; kalan üç sayı `tick` cinsinden farktır. Bir günün 5M mumları ~1.3 KB tutar. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const CODE = new Map([...ALPHABET].map((c, i) => [c, i] as const));

const put = (n: number): string => {
  let s = '';
  let v = Math.max(0, Math.round(n));
  do { const more = v >= 32; s += ALPHABET[(v % 32) + (more ? 32 : 0)]; v = Math.floor(v / 32); } while (v > 0);
  return s;
};

/** `step`: mumun süresi, 5M değilse */
export interface PackedCandles { t: number; tick: number; base: number; data: string; step?: number }

export function packCandles(bars: readonly Candle[], tick: number, step = M5): PackedCandles {
  const unit = (p: number) => Math.round(p / tick);
  const out: PackedCandles = { t: bars[0]?.t ?? 0, tick, base: bars.length ? unit(bars[0].o) : 0, data: '', ...(step === M5 ? {} : { step }) };
  let prev = out.base;
  let next = out.t;
  for (const b of bars) {
    // Aradaki kapalı süre "." ile, ardından yeni açılış gelir
    const o = unit(b.o);
    // Büyük mumlar öncekinin kapanışından açılmayabilir
    if (b.t !== next || (step !== M5 && o !== prev)) { out.data += `.${put((b.t - next) / M5)}${put(o >= prev ? (o - prev) * 2 : (prev - o) * 2 - 1)}`; prev = o; }
    const c = unit(b.c);
    out.data += put(c >= prev ? (c - prev) * 2 : (prev - c) * 2 - 1) + put(unit(b.h) - Math.max(prev, c)) + put(Math.min(prev, c) - unit(b.l));
    prev = c;
    next = b.t + step;
  }
  return out;
}

export function unpackCandles({ t, tick, base, data, step = M5 }: PackedCandles): Candle[] {
  const out: Candle[] = [];
  let i = 0;
  const take = (): number => {
    let v = 0, mul = 1;
    for (;;) {
      const n = CODE.get(data[i++]);
      if (n === undefined) throw new Error('Mum verisi bozuk');
      v += (n % 32) * mul;
      if (n < 32) return v;
      mul *= 32;
    }
  };
  const signed = () => { const v = take(); return v % 2 ? -(v + 1) / 2 : v / 2; };
  // 1e-5 gibi adımlarda kayan nokta artığı kalmasın
  const digits = Math.max(0, Math.ceil(-Math.log10(tick)) + 1);
  const price = (u: number) => Number((u * tick).toFixed(digits));
  let open = base;
  while (i < data.length) {
    if (data[i] === '.') { i++; t += take() * M5; open += signed(); }
    const c = open + signed();
    const h = Math.max(open, c) + take(), l = Math.min(open, c) - take();
    out.push({ t, o: price(open), h: price(h), l: price(l), c: price(c) });
    open = c;
    t += step;
  }
  return out;
}
