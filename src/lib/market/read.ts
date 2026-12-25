import { getNyParts } from '../tradingTime';
import { dayOf, dayStart, fourHour, levelsAt } from './history';
import { HOUR, type Candle, type ChartLevel, type GapBox, type RangeBox, type SmtLine } from './levels';
import { findGaps, smtLevel, touchedGap, type Side } from './reason';
import { M5, alignByCarry, alignToSpot, continuous, fillShift, packCandles, shifted, type KnownPrice, type PackedCandles } from './series';
import { MARKETS, marketOf, type MarketSource } from './sources';

/**
 * İşlemin piyasa kaydı: grafiği (mumlar, on seviye, 4H FVG, SMT), giriş sebebi ve girişten sonra ne olduğu. Sunucuda bir kez
 * hesaplanır, işlemle birlikte saklanır; fiyat kaynağı 5M mumları 60 gün tuttuğundan sonradan yeniden üretilemez.
 */
export interface MarketQuery {
  asset: string;
  side: Side;
  /** Giriş ve çıkış anı; çıkış elle kayıtta bilinmez */
  at: number;
  out?: number;
  entry?: number;
  exit?: number;
  stop?: number;
  /** Sonuç (R): fiyatı yazılmamış işlemde stop, bu sonuçla tutuyorsa kabul edilir */
  r: number;
}

export interface MarketRecord {
  v: 1;
  /** Bu andan sonra bir kez daha hesaplanır (devamı henüz yaşanmadı); 0: tamam */
  next: number;
  at: number;
  out: number | null;
  entry: number;
  exit: number | null;
  stop: number | null;
  /** Fiyatlar işlemin kendisinden değil, saatinden ve sonucundan bulundu */
  est?: true;
  bars: PackedCandles;
  /** İlk mumda EMA 50 ve 200 */
  ema: [number, number];
  levels: ChartLevel[];
  asia: RangeBox | null;
  gap: GapBox | null;
  smt: SmtLine | null;
  reason: '4H FVG' | 'SMT Sweep' | null;
  /**
   * 12 saat sonra fiyat işlem yönünde miydi. Aynı oranın çevresindeki günlerde rastgele girişler için karşılığı: `rand` hepsinde,
   * `stopped` işleminki kadar uzak stopu değmiş olanlarda
   */
  dir: { ok: boolean; rand: number; stopped?: number } | null;
  /** Stop değmeden önce gidilen en uzak yer (R); stop hiç değmediyse `end` bir gün sonraki yer */
  run: { best: number; end: number | null } | null;
}

/** Kaynaktan mumlar: anlar ms, mumlar zaman sıralı */
export type LoadCandles = (symbol: string, step: '5m' | '1h', from: number, to: number) => Promise<Candle[]>;

const DAY = 24 * HOUR;
/** Yön ve hedef ölçüsü: 12 saatlik ve bir günlük işlem süresi, 5M mum sayısıyla (hafta sonu sayılmaz) */
const AFTER_BARS = 144;
const RUN_BARS = 288;
/** Rastgele girişlerin alındığı günler: işlemin on gün öncesi ve sonrası */
const AROUND = 10 * DAY;

/** Hafta sonuna düşen başıboş mumlar atılır */
const clean = (bars: readonly Candle[]): Candle[] => bars.filter((b) => { const d = new Date(`${dayOf(b.t)}T00:00:00Z`).getUTCDay(); return d !== 0 && d !== 6; });
/** Son günlerin 5M mumları, öncesinin 1 saatlikleri */
export const joined = (h1: readonly Candle[], m5: readonly Candle[]): Candle[] => (m5.length ? [...h1.filter((b) => b.t + HOUR <= m5[0].t), ...m5] : [...h1]);

interface Prices { h1: Candle[]; m5: Candle[] }

/** Paritenin mumları, aracı kurumun fiyatına oturtulmuş */
export async function pricesOf(source: MarketSource, load: LoadCandles, at: number, now: number, known: readonly KnownPrice[]): Promise<Prices> {
  const get = async (symbol: string): Promise<Prices> => {
    const [m5, h1] = await Promise.all([
      load(symbol, '5m', at - 6 * DAY, Math.min(now, at + 4 * DAY)),
      load(symbol, '1h', at - 70 * DAY, Math.min(now, at + AROUND + DAY)),
    ]);
    return { m5: clean(m5), h1: clean(h1) };
  };
  const [own, spot] = await Promise.all([get(source.series), source.spot ? get(source.spot) : null]);
  const { carry, bias } = source;
  const m5 = spot ? alignToSpot(own.m5, spot.m5, bias) : carry ? alignByCarry(own.m5, M5, carry) : own.m5;
  const h1 = spot ? alignToSpot(own.h1, spot.h1, bias) : carry ? alignByCarry(own.h1, HOUR, carry) : own.h1;
  // Dövizde en çok ~3 pip, taşıma maliyetiyle bulunan fiyatta (altın) ~5 dolar
  const d = known.length ? fillShift(m5, known, known[0].price * (carry ? 0.0015 : 0.0003)) : 0;
  return { m5: shifted(m5, d), h1: shifted(h1, d) };
}

/** Kapanışların üstel ortalaması; sonuç, istenen sıradaki değerdir */
function emaAt(bars: readonly Candle[], length: number, index: number): number {
  const k = 2 / (length + 1);
  let v = bars[0].c;
  for (let i = 1; i <= index; i++) v += k * (bars[i].c - v);
  return v;
}

/** Vadeli değeri virgülden sonra aracı kurumun yazdığı kadar basamakla saklanır */
const rounder = (digits: number) => (p: number): number => Number(p.toFixed(digits));

/**
 * İşlemin kaydı; parite tanınmıyorsa ya da o günün mumu yoksa null. `now`, bilinen son an: gelecek yaşanmadan `next` verilir ve
 * zamanı gelince aynı hesap baştan yapılır.
 */
export async function readMarket(q: MarketQuery, load: LoadCandles, now: number): Promise<MarketRecord | null> {
  const market = marketOf(q.asset);
  if (!market) return null;
  const { source } = market;
  const short = q.side === 'SHORT';
  const sign = short ? -1 : 1;
  const known: KnownPrice[] = [];
  if (q.entry !== undefined) known.push({ t: q.at, price: q.entry });
  if (q.exit !== undefined && q.out !== undefined) known.push({ t: q.out, price: q.exit });
  const [own, ...others] = await Promise.all([pricesOf(source, load, q.at, now, known), ...(source.mates ?? []).map((m) => pricesOf(MARKETS[m.asset], load, q.at, now, []))]);

  const m5 = continuous(own.m5);
  const i = m5.findIndex((b) => b.t <= q.at && q.at < b.t + M5);
  if (i < 0) return null;
  const all = joined(own.h1, m5);
  const { levels, asia } = levelsAt(all, q.at, now);
  const px = rounder(source.digits);

  // Süpürülen seviye: bu işlem gününde, işlem yönünde ilk alınan
  const today = dayStart(dayOf(q.at));
  const swept = levels.filter((l) => l.side === (short ? 'high' : 'low') && l.takenAt !== null && l.takenAt <= q.at && l.takenAt >= today).sort((a, b) => a.takenAt! - b.takenAt!)[0] ?? null;
  const gap = touchedGap(findGaps(fourHour(all, source.opensAt), m5[i].c * (source.carry ? 4e-4 : 1.2e-4)), q.side, swept && { price: swept.price, at: swept.takenAt! }, m5, q.at);

  // Dönüşün ucu: süpürmeden girişe kadar gidilen en uzak nokta. Stop oraya konur
  const since = Math.max(swept?.takenAt ?? 0, q.at - 12 * HOUR);
  const before = m5.filter((b) => b.t >= since && b.t <= q.at);
  const tip = before.reduce<Candle | null>((m, b) => (!m || (short ? b.h > m.h : b.l < m.l) ? b : m), null);

  // Eşinin alamadığı seviye (SMT): çizgi seviyeyi oluşturan mumdan dönüşün ucuna. Eşler sırayla denenir (önce DXY)
  let smt: SmtLine | null = null;
  for (const [k, mate] of (source.mates ?? []).entries()) {
    const theirs = others[k];
    if (smt || !tip || !theirs.m5.length) continue;
    const l = smtLevel(levels, levelsAt(joined(theirs.h1, theirs.m5), q.at, now).levels, !!mate.inverse, q.side, q.at);
    if (l && l.takenAt! >= today) smt = { from: l.group === 'AS' ? formedAt(m5, l, asia) : l.from, fromPrice: px(l.price), to: tip.t, toPrice: px(short ? tip.h : tip.l), against: mate.asset };
  }

  const prices = pricesOfTrade(q, m5, i, tip ? (short ? tip.h : tip.l) : null);
  const { entry, stop } = prices;

  // Girişten 12 saat sonrası ve aynı günlerde rastgele girişin oranı
  const later = m5[i + AFTER_BARS];
  const ahead = later ? { ok: (later.c - entry) * sign > 0, ...randomShares(own.h1, q.at, sign, stop === null ? null : Math.abs(entry - stop)) } : null;

  const run = stop !== null ? runOf(m5, i, entry, stop, sign, prices.est ? null : prices.out, q.r <= STOPPED_R) : null;

  // Grafikte saklanan mumlar: önceki günün öğleninden çıkıştan üç saat sonrasına
  const out = prices.out;
  const from = Math.min(today - 5 * HOUR, q.at - 10 * HOUR);
  const to = (out ?? q.at + 6 * HOUR) + 3 * HOUR;
  const first = m5.findIndex((b) => b.t >= from);
  const shown = m5.slice(first).filter((b) => b.t <= to).slice(0, 900);
  const chartEnd = shown[shown.length - 1].t + M5;

  // Devamı yaşanınca (bir işlem günü) bir kez, rastgele oranın öteki on günü dolunca bir kez daha hesaplanır
  const settled = m5.length > i + RUN_BARS && m5[m5.length - 1].t >= to - HOUR;
  const next = now >= q.at + AROUND + DAY ? 0 : settled ? q.at + AROUND + DAY : Math.max(afterTrading(q.at, 26 * HOUR), now + HOUR);
  return {
    v: 1,
    next,
    at: q.at,
    out,
    entry: px(entry),
    exit: prices.exit === null ? null : px(prices.exit),
    stop: stop === null ? null : px(stop),
    ...(prices.est ? { est: true as const } : {}),
    bars: packCandles(shown, source.tick),
    ema: [px(emaAt(m5, 50, first)), px(emaAt(m5, 200, first))],
    levels: levels.map((l) => ({ ...l, price: px(l.price), takenAt: l.takenAt !== null && l.takenAt < chartEnd ? l.takenAt : null })),
    asia: asia && { ...asia, high: px(asia.high), low: px(asia.low) },
    gap: gap && { ...gap, high: px(gap.high), low: px(gap.low) },
    smt,
    reason: gap ? '4H FVG' : smt ? 'SMT Sweep' : null,
    dir: ahead,
    run,
  };
}

/** Asia seviyesinin çizgisi seansın başından uzar; SMT ise tepeyi yapan mumdan başlar */
const formedAt = (bars: readonly Candle[], l: ChartLevel, asia: RangeBox | null): number =>
  bars.find((b) => asia && b.t >= asia.from && b.t < asia.to && (l.side === 'high' ? b.h >= l.price : b.l <= l.price))?.t ?? l.from;

/** Hafta sonuna düşen süre atlanır */
function afterTrading(at: number, ms: number): number {
  const end = at + ms;
  const p = getNyParts(end)!;
  const closed = (p.weekday === 5 && p.hour >= 17) || p.weekday === 6 || (p.weekday === 0 && p.hour < 17);
  const crossed = closed || (getNyParts(at)!.weekday === 5 && p.weekday !== 5);
  return crossed ? end + 2 * DAY : end;
}

/** Bundan büyük kayıp stoptur; daha küçüğü elle kapatılmıştır */
const STOPPED_R = -0.85;

interface TradePrices { entry: number; exit: number | null; stop: number | null; out: number | null; est: boolean }

/**
 * İşlemin fiyatları. Yazılmadıysa giriş, girilen dakikanın fiyatıdır; stop dönüşün ucundadır (strateji böyle). Bulunan stop yalnızca
 * işlemin gerçek sonucuyla tutuyorsa kabul edilir: kayıpta stop değmiş, kazançta o R'ye stoptan önce varılmış olmalı.
 */
function pricesOfTrade(q: MarketQuery, m5: readonly Candle[], i: number, tip: number | null): TradePrices {
  const sign = q.side === 'SHORT' ? -1 : 1;
  const b = m5[i];
  if (q.entry !== undefined) {
    // Stop yazmayan ekranda (The5ers) uzaklığı sonuçtan bulunur: çıkış kaç R ise stop girişe o kadar yakındır
    const won = q.exit === undefined ? 0 : (q.exit - q.entry) * sign;
    const stop = q.stop !== undefined && (q.entry - q.stop) * sign > 0 ? q.stop : q.stop === undefined && q.r !== 0 && won / q.r > 0 ? q.entry - (sign * won) / q.r : null;
    return { entry: q.entry, exit: q.exit ?? null, stop, out: q.out ?? null, est: false };
  }
  const entry = b.o + ((b.c - b.o) * (q.at - b.t)) / M5;
  const none = { entry, exit: null, stop: null, out: q.out ?? null, est: true };
  const risk = tip === null ? 0 : (entry - tip) * sign;
  if (tip === null || !(risk > 0)) return none;
  const goal = entry + sign * q.r * risk;
  for (let k = i + 1; k < m5.length && k <= i + 3 * RUN_BARS; k++) {
    const c = m5[k];
    const stopped = sign > 0 ? c.l <= tip : c.h >= tip;
    // Sonuç −0.9R ile −1.1R arasıysa stop işlemin stopudur; daha küçük kayıp ve kazançta çıkış fiyatı R'den bulunur
    if (stopped) return q.r <= STOPPED_R ? { entry, exit: tip, stop: tip, out: c.t, est: true } : none;
    if (q.r > 0 && (sign > 0 ? c.h >= goal : c.l <= goal)) return { entry, exit: goal, stop: tip, out: c.t, est: true };
  }
  return none;
}

/** Aynı yönde rastgele girişlerin 12 saat sonra haklı çıkma oranı (0..1): hepsinde ve `risk` kadar uzak stopu değmiş olanlarda */
function randomShares(h1: readonly Candle[], at: number, sign: number, risk: number | null): { rand: number; stopped?: number } {
  const all = { right: 0, total: 0 }, hit = { right: 0, total: 0 };
  for (let k = 0; k + 12 < h1.length; k++) {
    if (Math.abs(h1[k].t - at) > AROUND) continue;
    const move = (h1[k + 12].c - h1[k].c) * sign;
    if (move === 0) continue;
    const touched = risk !== null && h1.slice(k + 1, k + 13).some((b) => (h1[k].c - (sign > 0 ? b.l : b.h)) * sign >= risk);
    for (const s of touched ? [all, hit] : [all]) {
      s.total++;
      if (move > 0) s.right++;
    }
  }
  const share = (s: typeof all) => Math.round((s.right / s.total) * 1000) / 1000;
  return { rand: all.total ? share(all) : 0.5, ...(hit.total >= 20 ? { stopped: share(hit) } : {}) };
}

/**
 * Girişten sonra bir işlem günü: stop değene kadar en uzak yer. Aynı mumda ikisi de olduysa önce stop sayılır. Gün dolmadıysa null.
 * `out`: platformdaki kapanış. İşlem o ana kadar açıktı, stop daha önce değmiş olamaz (kaynağın mumu bir iki pip farklı olabilir);
 * stop olan işlemde de stop o an değmiştir.
 */
function runOf(m5: readonly Candle[], i: number, entry: number, stop: number, sign: number, out: number | null, stopped: boolean): MarketRecord['run'] {
  const risk = Math.abs(entry - stop);
  const r = (p: number) => Math.round((((p - entry) * sign) / risk) * 100) / 100;
  let best = 0;
  const end = i + RUN_BARS;
  for (let k = i + 1; k <= end && k < m5.length; k++) {
    const b = m5[k];
    const open = out !== null && b.t + M5 <= out;
    if (!open && ((stopped && out !== null) || (sign > 0 ? b.l <= stop : b.h >= stop))) return { best, end: null };
    best = Math.max(best, r(sign > 0 ? b.h : b.l));
  }
  return m5[end] ? { best, end: r(m5[end].c) } : null;
}
