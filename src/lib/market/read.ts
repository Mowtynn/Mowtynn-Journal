import { getNyParts } from '../tradingTime';
import { daily, dayOf, dayStart, fourHour, levelsAt, weekClose, weekly } from './history';
import { HOUR, type Candle, type ChartLevel, type GapBox, type GapFrame, type RangeBox, type SmtLine } from './levels';
import { RECORD_VERSION } from './query';
import { emaAt } from './ema';
import { framesOf, type Frames } from './frames';
import { AFTER_BARS, DAY_BARS, endOf, FAR, goalOf, isReference, kindOf, leftOn, playOut, STOPPED_R, TARGETS, walk, type Goal, type Kind, type Left, type Path } from './model';
import { entryReason, findGaps, freshGap, smtLevel, TOUCH_WINDOW, touchedGap, type Approach, type Reason, type Side, type Swept } from './reason';
import { M5, continuous, fillShift, fitted, flat, measuredCarry, packCandles, rollsIn, shifted, type CarryAt, type Contracts, type KnownPrice, type PackedCandles } from './series';
import { MARKETS, marketOf, type MarketSource } from './sources';

/**
 * İşlemin piyasa kaydı: grafikleri (5M, 4H, Daily mumlar, on seviye, SMT), işlem tipi, hedefi ve girişten sonra ne olduğu. Sunucuda bir
 * kez hesaplanır, işlemle birlikte saklanır; fiyat kaynağı 5M mumları 60 gün tuttuğundan sonradan yeniden üretilemez.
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
  /** Hesabın sürümü (`RECORD_VERSION`) */
  v: number;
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
  /** 4H ve Daily grafik; sekizinci sürümden önceki kayıtta yoktur */
  wide?: Frames | null;
  /** Dönüşün girişten önceki ucu: stop bilinmiyorsa girilen bölgenin öteki kenarı */
  tip?: number;
  /** İşlem Tipi, fiyattan; elle seçilen üstündür (stored: trendOf) */
  kind?: Kind | null;
  /** Girişten önce değilen FVG ve ondan çıkan giriş sebebi: ekranda gösterilmez (bölgeyi kullanıcı kendi çizer), sonraki incelemeler için durur */
  gaps: GapBox[];
  smt: SmtLine | null;
  reason: Reason | null;
  /** Girişte bilinenlerden bulunan hedef */
  plan: Plan | null;
  /**
   * 12 saat sonra fiyat işlem yönünde miydi. Aynı oranın çevresindeki günlerde rastgele girişler için karşılığı: `rand` hepsinde,
   * `stopped` işleminki kadar uzak stopu değmiş olanlarda
   */
  dir: { ok: boolean; rand: number; stopped?: number } | null;
  /** Stop değmeden önce gidilen en uzak yer (R); stop hiç değmediyse `end` hafta kapanırken durduğu yer */
  run: Run | null;
  /** Masada kalan R; hedefi ya da fiyatları bilinmeyen işlemde null */
  left: Left | null;
}

export interface Run {
  best: number;
  end: number | null;
  /** Çıkışa kadar en çok ne kadar ters gidildi (R) */
  worst?: number;
  /** Çevresindeki günlerde aynı yöne, aynı uzaklıkta stopla rastgele girişlerin her hedefteki ortalaması: `TARGETS` sırasıyla, sonda geçerli referansı olan işlemin kendi hedefi */
  rand?: number[];
}

export interface Plan {
  /** Fiyattan bulunan hedef (model · goalOf); referans mı, yalnızca aday mı olduğunu isReference söyler */
  goal: Goal | null;
}

/** Kaynaktan mumlar: anlar ms, mumlar zaman sıralı */
export type LoadCandles = (symbol: string, step: '5m' | '1h', from: number, to: number) => Promise<Candle[]>;

const DAY = 24 * HOUR;
/** Kaynağa bundan dar aralık sorulmaz */
const LEAST_ASKED = 10 * DAY;
/**
 * Kaynağa sorulacak aralık. Vadelilerde bir haftadan dar isteğe boş dönebiliyor (31 Aralık 2026'da böyleydi): yeni başlamış parça geriye, en eski
 * parça ileriye doğru genişler. İstenenin dışındaki mumları soran atar
 */
export function askedRange(from: number, to: number, now: number): { from: number; to: number } {
  const end = Math.min(now, Math.max(to, from + LEAST_ASKED));
  return { from: Math.min(from, end - LEAST_ASKED), to: end };
}
/** Saklanan mumlar girişten iki işlem günü sonrasına uzar: kaynak 5M'yi 60 günde siler, sonradan denenecek bir çıkış kuralı buradan hesaplanır */
const KEPT_BARS = 2 * DAY_BARS;
/** Günlerce açık kalan işlemde saklanan en çok mum: pazartesi girilen işlemin haftası kapanışına kadar sığar */
const MOST_BARS = 5 * DAY_BARS + 12;
/** Rastgele girişlerin alındığı günler: işlemin on gün öncesi ve sonrası */
const AROUND = 10 * DAY;
/** Daily ve Weekly FVG'ler için geriye bakış; kaynak 1 saatlik mumları iki yıl tutar */
const HISTORY = 700 * DAY;
const RECENT = 70 * DAY;

/** Hafta sonuna düşen başıboş mumlar atılır */
const clean = (bars: readonly Candle[]): Candle[] => bars.filter((b) => { const d = new Date(`${dayOf(b.t)}T00:00:00Z`).getUTCDay(); return d !== 0 && d !== 6; });
/** Son günlerin 5M mumları, öncesinin 1 saatlikleri */
export const joined = (h1: readonly Candle[], m5: readonly Candle[]): Candle[] => (m5.length ? [...h1.filter((b) => b.t + HOUR <= m5[0].t), ...m5] : [...h1]);

interface Prices {
  h1: Candle[];
  m5: Candle[];
  /** 70 günden eski 1 saatlikler; yalnızca işlemin paritesinde */
  old: Candle[];
}

/** Vadelinin bu aralıkta geçtiği yeni sözleşmelerin kendi mumları; alınamayan atlanır */
export async function contractsFor(source: MarketSource, load: LoadCandles, step: '5m' | '1h', from: number, to: number, now: number): Promise<Contracts> {
  return new Map(await Promise.all(rollsIn(source, from, to, now).map(async (r) => [r.symbol, await load(r.symbol, step, r.from, r.to).catch(() => [])] as const)));
}

/** Taşıma maliyetinin ölçüldüğü günler aralıktan bu kadar önce başlar: sözleşme değişiminin haftasında da birkaç kapanış bulunur */
const CARRY_DAYS = 20 * DAY;
/** Aralığın ölçülmüş taşıma maliyeti (series · measuredCarry); nakit endeksi olmayan paritede ya da endeks alınamayınca undefined */
export async function carryFor(source: MarketSource, load: LoadCandles, from: number, to: number, now: number): Promise<CarryAt | undefined> {
  if (!source.cash || !source.carry) return undefined;
  const since = from - CARRY_DAYS;
  const [hours, cash, contracts] = await Promise.all([load(source.series, '1h', since, to), load(source.cash, '1h', since, to).catch(() => []), contractsFor(source, load, '1h', since, to, now)]);
  return measuredCarry(source.carry, hours, cash, contracts);
}

/** Paritenin mumları, aracı kurumun fiyatına oturtulmuş. `mate`: SMT'de bakılan eş, yalnızca işlemin çevresi gerekir */
export async function pricesOf(source: MarketSource, load: LoadCandles, at: number, now: number, known: readonly KnownPrice[], mate = false): Promise<Prices> {
  // 5M mumlar saat başından başlar: 1 saatlikler tam orada biter, arada fiyatı bilinmeyen dakikalar kalmaz (haftanın ucu orada olabilir)
  const [since, until] = [Math.floor((at - (mate ? 6 * DAY : AROUND)) / HOUR) * HOUR, Math.min(now, at + (mate ? DAY : AROUND + DAY))];
  const get = async (symbol: string) => {
    const [m5, h1, old] = await Promise.all([load(symbol, '5m', since, until), load(symbol, '1h', at - RECENT, until), mate ? [] : load(symbol, '1h', at - HISTORY, at - RECENT)]);
    return { m5: clean(m5), h1: clean([...old, ...h1]) };
  };
  const [own, spot, soon, hourly, rateAt] = await Promise.all([
    get(source.series), source.spot ? get(source.spot) : null, contractsFor(source, load, '5m', since, until, now), contractsFor(source, load, '1h', at - RECENT, until, now),
    carryFor(source, load, at - RECENT, until, now),
  ]);
  const m5 = fitted(source, own.m5, spot && spot.m5, M5, soon, rateAt);
  const h1 = fitted(source, own.h1, spot && spot.h1, HOUR, hourly, rateAt);
  // Dövizde en çok ~3 pip, taşıma maliyetiyle bulunan fiyatta (altın) ~5 dolar
  const d = known.length ? fillShift(m5, known, known[0].price * (source.carry ? 0.0015 : 0.0003)) : 0;
  const hours = shifted(h1, d);
  return { m5: shifted(m5, d), h1: hours.filter((b) => b.t >= at - RECENT), old: hours.filter((b) => b.t < at - RECENT) };
}

const cents = (v: number): number => Math.round(v * 100) / 100;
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
  const [own, ...others] = await Promise.all([pricesOf(source, load, q.at, now, known), ...(source.mates ?? []).map((m) => pricesOf(MARKETS[m.asset], load, q.at, now, [], true))]);

  const m5 = continuous(own.m5);
  const i = m5.findIndex((b) => b.t <= q.at && q.at < b.t + M5);
  if (i < 0) return null;
  const all = joined(own.h1, m5);
  const { levels, asia } = levelsAt(all, q.at, now);
  const px = rounder(source.digits);

  // Süpürülen seviyeler: bu işlem gününde, işlem yönünde alınanlar, sırayla
  const today = dayStart(dayOf(q.at));
  const taken = levels.filter((l) => l.side === (short ? 'high' : 'low') && l.takenAt !== null && l.takenAt <= q.at && l.takenAt >= today).sort((a, b) => a.takenAt! - b.takenAt!);
  const swept: Swept | null = taken.length ? { price: taken[0].price, at: taken[0].takenAt! } : null;

  // Giriş sebebi: önce değilen 4H FVG, yoksa bu harekette ilk kez değilen Daily, sonra Weekly
  const fourBars = fourHour(all, source.opensAt);
  const span = spanOf(fourBars.filter((b) => b.t <= q.at));
  const slack = SLACK * span;
  const entered = q.entry ?? m5[i].c;
  const approach: Approach = { side: q.side, at: q.at, entry: entered, leg: legStart(m5, i, short, entered, knownStop(q), slack), swept, slack, over: OVER * span };
  const before = [...own.old, ...all.filter((b) => b.t <= q.at)];
  const wide = ([['Daily', daily(before)], ['Weekly', weekly(before)]] as const).map(([tf, bars]) => [tf, wideGaps(tf, bars)] as const);
  const fours = findGaps(fourBars);
  const [thick, slim] = [fours.filter((g) => g.high - g.low >= THIN * span), fours.filter((g) => g.high - g.low < THIN * span)];
  const cause = touchedGap(thick, approach, m5)
    ?? wide.reduce<GapBox | null>((found, [tf, gaps]) => found ?? freshGap(tf, gaps, approach, before), null)
    // İnce boşluk ancak fiyat tam ondan döndüyse sebeptir: iki aracı kurumda genişliği bir iki pip farklıdır
    ?? touchedGap(slim, { ...approach, over: slack }, m5);

  // Dönüş: süpürmeden (yoksa bölgeye değilmesinden) girişe kadar gidilen en uzak nokta, stop oraya konur. İkisi de yoksa dönüşün
  // başladığı yer belli değildir: son altı saate bakılır
  const since = swept || cause ? Math.max(swept?.at ?? cause!.touchedAt, q.at - TOUCH_WINDOW) : Math.max(approach.leg, q.at - TOUCH_WINDOW / 2);
  const start = Math.min(i, Math.max(0, m5.findIndex((b) => b.t >= since)));
  const tip = m5.slice(start, i + 1).reduce((a, b) => ((short ? b.h > a.h : b.l < a.l) ? b : a));
  const wall = short ? tip.h : tip.l;
  // İşlem Tipi stopun arkasındaki uca bakar: gün içinde daha önce yapılmış uca değil, bu girişi doğuran hareketinkine
  const kind = kindOf({ levels, side: q.side, at: q.at, entry: entered, today, leg: m5.slice(0, i + 1).filter((b) => b.t >= approach.leg), blur: source.blur * entered });

  // Eşinin alamadığı seviye (SMT): çizgi seviyeyi oluşturan mumdan dönüşün ucuna. Eşler sırayla denenir (önce DXY)
  let smt: SmtLine | null = null;
  for (const [k, mate] of (source.mates ?? []).entries()) {
    const theirs = others[k];
    if (smt || !theirs.m5.length) continue;
    const l = smtLevel(levels, levelsAt(joined(theirs.h1, theirs.m5), q.at, now).levels, !!mate.inverse, q.side, q.at);
    if (l && l.takenAt! >= today) smt = { from: l.group === 'AS' ? formedAt(m5, l, asia) : l.from, fromPrice: px(l.price), to: tip.t, toPrice: px(wall), against: mate.asset };
  }

  const prices = pricesOfTrade(q, m5, i, wall);
  const { entry, exit, stop, out } = prices;
  const risk = stop === null ? null : Math.abs(entry - stop);

  // Hedef yalnızca giriş anında bilinenlerden; 2R şartı platformda yazan stopla ölçülür
  const goal = goalOf({ swept: taken, levels, entry, risk: q.stop === undefined ? null : risk, at: q.at, today, side: q.side });
  // Girişten sonrası yalnızca geçerli referansa göre ölçülür, aday hedef yerine geçmez. Uzaklık saklanan (yuvarlanmış) fiyatlardan: karar ekrandakiyle aynıdır
  const away = goal && stop !== null ? Math.abs(px(goal.price) - px(entry)) / Math.abs(px(entry) - px(stop)) : 0;
  const mark = goal && isReference(goal, away) ? goal.price : null;

  // Girişten 12 saat sonrası ve önceki / sonraki 10 günde rastgele girişin oranı
  const later = m5[i + AFTER_BARS];
  const ahead = later ? { ok: (later.c - entry) * sign > 0, ...randomShares(own.h1, q.at, sign, risk) } : null;

  // Girişten sonra ne olduğu: stop yerinde dursaydı, hedefe kadar tutulsaydı, hedeften sonra nereye gitti. Hepsi en geç haftanın
  // kapanışına kadar
  const closed = out === null ? -1 : m5.findIndex((b) => b.t <= out && out < b.t + M5);
  const close = weekClose(q.at);
  // Erken kapanan cumada son mum kapanıştan önce biter
  const bars = now >= close && m5[m5.length - 1].t < close ? [...m5, flat(m5[m5.length - 1], close)] : m5;
  const far = Math.max(FAR, mark !== null ? Math.abs(mark - entry) / risk! : 0);
  const path = stop === null ? null : walk({ bars, entered: i, entry, stop, short, out: prices.est ? null : out, stopped: q.r <= STOPPED_R, until: close }, far);
  const run = path && { best: cents(path.best), end: path.end === null ? null : cents(path.end), worst: worstOf(m5, i, closed, entry, risk!, sign), rand: randomRuns(m5, q.at, risk!, sign, mark === null ? null : Math.abs(mark - entry) / risk!) };
  const left = stop !== null && exit !== null && out !== null && closed >= i
    ? leftOn({ bars, closed, out, entry, exit, stop, goal: mark, short, close: weekClose(out) })
    : null;
  /** Çıkış kurallarının işlem penceresinde ve analizde yeniden oynatılabildiği son an */
  const played = stop === null ? null : playOut(bars, i + 1, entry, stop, entry + sign * far * risk!, short, close);

  // Saklanan mumlar: önceki günün öğleninden, girişten iki işlem günü sonrasına. Uzun süren işlemde çıkıştan, erken kapananda hedefe ya da
  // stopa varıştan sonrasına kadar
  const from = Math.min(today - 5 * HOUR, q.at - 10 * HOUR);
  const to = Math.max((out ?? q.at + 6 * HOUR) + 3 * HOUR, (left?.exit?.at ?? 0) + HOUR, (played?.at ?? 0) + HOUR);
  const first = m5.findIndex((b) => b.t >= from);
  const shown = m5.slice(first).filter((b, k) => b.t <= to || first + k <= i + KEPT_BARS).slice(0, MOST_BARS);
  const chartEnd = shown[shown.length - 1].t + M5;

  // Yeniden hesap: çıkıştan bir işlem günü sonra (devamı), girişten iki işlem günü sonra (saklanan mumlar tamam), haftanın kapanışında (hedeften
  // sonrası), on bir gün sonra (rastgele oranın öteki yanı). Hedefe de stopa da henüz varılmadıysa ya da tatilde mum gelmediyse üç saat sonra yeniden
  const settled = !!later && m5[m5.length - 1].t >= Math.min(to, close) - HOUR && !left?.wait && (stop === null || !!played);
  const steps = [afterTrading(out ?? q.at, 26 * HOUR), afterTrading(q.at, 50 * HOUR), ...(left?.later?.open ? [weekClose(out!) + HOUR / 2] : []), q.at + AROUND + DAY];
  const next = now >= steps[steps.length - 1] ? 0 : settled ? Math.min(...steps.filter((t) => t > now)) : now + 3 * HOUR;
  return {
    v: RECORD_VERSION,
    next,
    at: q.at,
    out,
    entry: px(entry),
    exit: exit === null ? null : px(exit),
    stop: stop === null ? null : px(stop),
    ...(prices.est ? { est: true as const } : {}),
    bars: packCandles(shown, source.tick),
    ema: [px(emaAt(m5, 50, first)), px(emaAt(m5, 200, first))],
    levels: levels.map((l) => ({ ...l, price: px(l.price), takenAt: l.takenAt !== null && l.takenAt < chartEnd ? l.takenAt : null })),
    asia: asia && { ...asia, high: px(asia.high), low: px(asia.low) },
    wide: framesOf([...own.old, ...all], source.opensAt, q.at, source.tick, px),
    tip: px(wall),
    kind,
    gaps: (cause ? [cause] : []).map((g) => ({ ...g, high: px(g.high), low: px(g.low) })),
    smt,
    reason: entryReason(cause, smt),
    plan: { goal: goal && { ...goal, price: px(goal.price) } },
    dir: ahead,
    run,
    left,
  };
}

/** Haftanın kapanışına bundan az kala işlem açılmaz (cuma 12:00) */
const LAST_ENTRY = 4 * HOUR;
/** Son yirmi mumun ortalama boyunun bu kadarından dar boşluk grafikte zor seçilir */
const THIN = 0.12;
/** 4H mumun ortalama boyunun bu kadarı, iki aracı kurumun fiyatı arasındaki farktır (EURUSD'de ~1.3 pip, altında ~2 dolar) */
const SLACK = 0.05;
/** Bölgeden, 4H mumun ortalama boyunun üçte birinden çok taşan fiyat onu geçmiş sayılır (EURUSD'de ~9 pip, altında ~15 dolar) */
const OVER = 1 / 3;
/** Son yirmi kapanmış mumun ortalama boyu */
const spanOf = (bars: readonly Candle[]): number => { const last = bars.slice(-21, -1); return last.reduce((s, b) => s + b.h - b.l, 0) / Math.max(1, last.length); };
const wideGaps = (tf: GapFrame, bars: readonly Candle[]) => findGaps(bars, THIN * spanOf(bars), tf);

/** İşlemin yazılı stopu; ekranda yazmıyorsa sonuçtan bulunur: çıkış kaç R ise stop girişe o kadar yakındır */
function knownStop(q: MarketQuery): number | null {
  if (q.entry === undefined) return null;
  const sign = q.side === 'SHORT' ? -1 : 1;
  if (q.stop !== undefined) return (q.entry - q.stop) * sign > 0 ? q.stop : null;
  const won = q.exit === undefined ? 0 : (q.exit - q.entry) * sign;
  return q.r !== 0 && won / q.r > 0 ? q.entry - (sign * won) / q.r : null;
}

/** Girişi doğuran hareketin başı: stop hareketin ucuna konur, fiyatın stopun ötesinde kaldığı son mum o hareketten değildir */
function legStart(m5: readonly Candle[], i: number, short: boolean, entry: number, stop: number | null, slack: number): number {
  const from = m5[i].t - TOUCH_WINDOW;
  if (stop === null) return from;
  // Kaynağın ucu aracı kurumunkinden biraz ileride olabilir
  const past = stop + (short ? 1 : -1) * Math.max(slack, 0.1 * Math.abs(entry - stop));
  let k = i;
  while (k > 0 && m5[k].t > from && (short ? m5[k].h <= past : m5[k].l >= past)) k--;
  return k === i ? from : m5[k + 1].t;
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

interface TradePrices { entry: number; exit: number | null; stop: number | null; out: number | null; est: boolean }

/**
 * İşlemin fiyatları. Yazılmadıysa giriş, girilen dakikanın fiyatıdır; stop dönüşün ucundadır (strateji böyle). Bulunan stop yalnızca
 * işlemin gerçek sonucuyla tutuyorsa kabul edilir: kayıpta stop değmiş, kazançta o R'ye stoptan önce varılmış olmalı.
 */
function pricesOfTrade(q: MarketQuery, m5: readonly Candle[], i: number, tip: number): TradePrices {
  const sign = q.side === 'SHORT' ? -1 : 1;
  const b = m5[i];
  if (q.entry !== undefined) {
    return { entry: q.entry, exit: q.exit ?? null, stop: knownStop(q), out: q.out ?? null, est: false };
  }
  const entry = b.o + ((b.c - b.o) * (q.at - b.t)) / M5;
  const none = { entry, exit: null, stop: null, out: q.out ?? null, est: true };
  const risk = (entry - tip) * sign;
  if (!(risk > 0)) return none;
  const goal = entry + sign * q.r * risk;
  for (let k = i + 1; k < m5.length && k <= i + 3 * DAY_BARS; k++) {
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

/** Girişle çıkış arasında en çok ne kadar ters gidildi (R) */
function worstOf(m5: readonly Candle[], entered: number, closed: number, entry: number, risk: number, sign: number): number {
  let worst = 0;
  for (let k = entered + 1; k < closed; k++) worst = Math.max(worst, ((entry - (sign > 0 ? m5[k].l : m5[k].h)) * sign) / risk);
  return Math.round(worst * 100) / 100;
}

/** Rastgele girişler bu kadar mumda bir alınır (yarım saat) */
const RANDOM_STEP = 6;

/** Aynı yönde, `risk` kadar uzak stopla rastgele girişlerin ortalaması (R): her hedefte ve işlemin kendi hedefinde (`goal`, R). İşlem gibi haftanın kapanışına kadar tutulur */
function randomRuns(m5: readonly Candle[], at: number, risk: number, sign: number, goal: number | null): number[] {
  const targets = goal ? [...TARGETS, goal] : TARGETS;
  const far = Math.max(...targets);
  const sums = targets.map(() => 0);
  // Sıcak döngü: işlem yönünde fiyatlar R cinsinden, düz dizilerde
  const near = m5.filter((b) => Math.abs(b.t - at) <= AROUND + 7 * DAY);
  const [against, along, last] = [new Float64Array(near.length), new Float64Array(near.length), new Float64Array(near.length)];
  near.forEach((b, j) => {
    against[j] = ((sign > 0 ? b.l : b.h) * sign) / risk;
    along[j] = ((sign > 0 ? b.h : b.l) * sign) / risk;
    last[j] = (b.c * sign) / risk;
  });
  const known = near[near.length - 1].t;
  let n = 0;
  let close = 0, end = 0;
  for (let k = 0; k < near.length; k += RANDOM_STEP) {
    const t = near[k].t;
    if (Math.abs(t - at) > AROUND) continue;
    if (t >= close) {
      close = weekClose(t);
      while (end < near.length && near[end].t < close) end++;
    }
    // Haftası bitmemiş giriş alınmaz (yalnızca çabuk bitenler sayılmış olurdu); cuma öğleden sonra da işlem açılmaz
    if (close > known) break;
    if (close - t < LAST_ENTRY) continue;
    const entry = last[k];
    const path: Path = { best: 0, end: null };
    let j = k + 1;
    for (; j < end; j++) {
      if (against[j] - entry <= -1) break;
      path.best = Math.max(path.best, along[j] - entry);
      if (path.best >= far) break;
    }
    if (j === end) path.end = last[end - 1] - entry;
    for (let x = 0; x < targets.length; x++) sums[x] += endOf(path, targets[x]);
    n++;
  }
  return n ? sums.map((x) => cents(x / n)) : [];
}
