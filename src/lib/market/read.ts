import { getNyParts } from '../tradingTime';
import { daily, dayOf, dayStart, fourHour, levelsAt, weekly } from './history';
import { HOUR, type Candle, type ChartLevel, type GapBox, type GapFrame, type RangeBox, type SmtLine } from './levels';
import { RECORD_VERSION } from './query';
import { DAY_BARS, endOf, EXIT_RULES, goalOf, leftOn, scanTurn, stepPath, STOPPED_R, TARGETS, walk, type ExitRule, type Goal, type Left, type LevelRef, type Path } from './model';
import { entryReason, findGaps, freshGap, smtLevel, TOUCH_WINDOW, touchedGap, zoneAt, type Approach, type Reason, type Side, type Swept } from './reason';
import { M5, continuous, fillShift, fitted, packCandles, rollsIn, shifted, type Contracts, type KnownPrice, type PackedCandles } from './series';
import { MARKETS, marketOf, type MarketSource } from './sources';

/**
 * İşlemin piyasa kaydı: grafiği (mumlar, on seviye, FVG, SMT), giriş sebebi, stratejinin adımları ve girişten sonra ne olduğu. Sunucuda bir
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
  /** Bölgeler, her mumdan en çok bir tane. Grafikte giriş sebebi olan (`reason`) çizilir; ötekiler sebep elle değiştirilirse */
  gaps: GapBox[];
  smt: SmtLine | null;
  reason: Reason | null;
  /** Stratejinin giriş anındaki adımları */
  plan: Plan | null;
  /**
   * 12 saat sonra fiyat işlem yönünde miydi. Aynı oranın çevresindeki günlerde rastgele girişler için karşılığı: `rand` hepsinde,
   * `stopped` işleminki kadar uzak stopu değmiş olanlarda
   */
  dir: { ok: boolean; rand: number; stopped?: number } | null;
  /** Stop değmeden önce gidilen en uzak yer (R); stop hiç değmediyse `end` bir gün sonraki yer */
  run: Run | null;
  /** Masada kalan R; hedefi ya da fiyatları bilinmeyen ve devamı henüz yaşanmamış işlemde null */
  left: Left | null;
}

export interface Run {
  best: number;
  end: number | null;
  /** Çıkışa kadar en çok ne kadar ters gidildi (R) */
  worst?: number;
  /** Çevresindeki günlerde aynı yöne, aynı uzaklıkta stopla rastgele girişlerin her hedefteki ortalaması: `TARGETS` sırasıyla, sonda işlemin kendi hedefi */
  rand?: number[];
  /** Aynısı, stopu girişe çekerek ve 1R'de yarısını kapatarak */
  managed?: Record<Exclude<ExitRule, 'hold'>, number[]>;
}

export interface Plan {
  /** İşlem gününde ilk süpürülen seviye ve alındığı an */
  swept: (LevelRef & { at: number }) | null;
  goal: Goal | null;
  /** Süpürmeden ya da bölgeye değildikten sonra, girişe kadar gelen dönüş onayının kapanışı */
  turn: number | null;
}

/** Kaynaktan mumlar: anlar ms, mumlar zaman sıralı */
export type LoadCandles = (symbol: string, step: '5m' | '1h', from: number, to: number) => Promise<Candle[]>;

const DAY = 24 * HOUR;
/** Yönün ölçüldüğü an: girişten 12 saatlik işlem süresi sonra, 5M mum sayısıyla (hafta sonu sayılmaz) */
const AFTER_BARS = 144;
/** Saklanan mumlar girişten iki işlem günü sonrasına uzar: kaynak 5M'yi 60 günde siler, sonradan denenecek bir çıkış kuralı buradan hesaplanır */
const KEPT_BARS = 2 * DAY_BARS;
/** Günlerce açık kalan işlemde saklanan en çok mum */
const MOST_BARS = 1400;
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

/** Paritenin mumları, aracı kurumun fiyatına oturtulmuş. `mate`: SMT'de bakılan eş, yalnızca işlemin çevresi gerekir */
export async function pricesOf(source: MarketSource, load: LoadCandles, at: number, now: number, known: readonly KnownPrice[], mate = false): Promise<Prices> {
  const [since, until] = [at - (mate ? 6 * DAY : AROUND), Math.min(now, at + (mate ? DAY : AROUND + DAY))];
  const get = async (symbol: string) => {
    const [m5, h1, old] = await Promise.all([load(symbol, '5m', since, until), load(symbol, '1h', at - RECENT, until), mate ? [] : load(symbol, '1h', at - HISTORY, at - RECENT)]);
    return { m5: clean(m5), h1: clean([...old, ...h1]) };
  };
  const [own, spot, soon, hourly] = await Promise.all([
    get(source.series), source.spot ? get(source.spot) : null, contractsFor(source, load, '5m', since, until, now), contractsFor(source, load, '1h', at - RECENT, until, now),
  ]);
  const m5 = fitted(source, own.m5, spot && spot.m5, M5, soon);
  const h1 = fitted(source, own.h1, spot && spot.h1, HOUR, hourly);
  // Dövizde en çok ~3 pip, taşıma maliyetiyle bulunan fiyatta (altın) ~5 dolar
  const d = known.length ? fillShift(m5, known, known[0].price * (source.carry ? 0.0015 : 0.0003)) : 0;
  const hours = shifted(h1, d);
  return { m5: shifted(m5, d), h1: hours.filter((b) => b.t >= at - RECENT), old: hours.filter((b) => b.t < at - RECENT) };
}

/** Kapanışların üstel ortalaması; sonuç, istenen sıradaki değerdir */
function emaAt(bars: readonly Candle[], length: number, index: number): number {
  const k = 2 / (length + 1);
  let v = bars[0].c;
  for (let i = 1; i <= index; i++) v += k * (bars[i].c - v);
  return v;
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
  const past = [...own.old, ...all.filter((b) => b.t <= q.at)];
  const wide = ([['Daily', daily(past)], ['Weekly', weekly(past)]] as const).map(([tf, bars]) => [tf, wideGaps(tf, bars)] as const);
  const fours = wideGaps('4H', fourBars, q.at);
  const cause = touchedGap(fours, approach, m5) ?? wide.reduce<GapBox | null>((found, [tf, gaps]) => found ?? freshGap(tf, gaps, approach, past), null);

  // Dönüş: süpürmeden (yoksa bölgeye değilmesinden) girişe kadar gidilen en uzak nokta, stop oraya konur; ve onu izleyen 5M onayı
  const since = Math.max(swept?.at ?? cause?.touchedAt ?? 0, q.at - TOUCH_WINDOW);
  const turn = scanTurn(m5, m5.findIndex((b) => b.t >= since), i, short) ?? { tip: i, done: null };
  /** Dönüşün başladığı yer belli: seviye süpürüldü ya da bölgeye değildi. Yoksa 5M onayı aranmaz */
  const staged = !!(swept || cause);
  const tip = m5[turn.tip];
  const wall = short ? tip.h : tip.l;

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

  const spare = ([['4H', fours], ...wide] as const).flatMap(([tf, gaps]) => (tf === cause?.tf ? [] : zoneAt(tf, gaps, approach, wall, tip.t) ?? []));
  const gaps = [...(cause ? [cause] : []), ...spare];
  const goal = goalOf(taken, levels, entry, risk, q.at, q.side);

  // Girişten 12 saat sonrası ve aynı günlerde rastgele girişin oranı
  const later = m5[i + AFTER_BARS];
  const ahead = later ? { ok: (later.c - entry) * sign > 0, ...randomShares(own.h1, q.at, sign, risk) } : null;

  // Girişten sonra ne olduğu: stop yerinde dursaydı, hedefe kadar tutulsaydı, onay beklenseydi
  const closed = out === null ? -1 : m5.findIndex((b) => b.t <= out && out < b.t + M5);
  const path = stop === null ? null : walk({ bars: m5, entered: i, entry, stop, short, out: prices.est ? null : out, stopped: q.r <= STOPPED_R });
  const run = path && { best: path.best, end: path.end, worst: worstOf(m5, i, closed, entry, risk!, sign), ...randomRuns(m5, q.at, risk!, sign, goal && Math.abs(goal.price - entry) / risk!) };
  const early = goal && stop !== null && exit !== null && closed >= i ? { bars: m5, at: q.at, entered: i, closed, entry, exit, stop, goal: goal.price, short, turn: staged ? turn : null, until: today + DAY, day: DAY_BARS } : null;
  const left = early && leftOn(early);

  // Saklanan mumlar: önceki günün öğleninden, girişten iki işlem günü sonrasına. Uzun süren işlemde çıkıştan, erken kapananda hedefe ya da
  // stopa varıştan sonrasına kadar
  const from = Math.min(today - 5 * HOUR, q.at - 10 * HOUR);
  const to = Math.max((out ?? q.at + 6 * HOUR) + 3 * HOUR, (left?.exit?.at ?? 0) + HOUR);
  const first = m5.findIndex((b) => b.t >= from);
  const shown = m5.slice(first).filter((b, k) => b.t <= to || first + k <= i + KEPT_BARS).slice(0, MOST_BARS);
  const chartEnd = shown[shown.length - 1].t + M5;

  // Yeniden hesap: çıkıştan bir işlem günü sonra (devamı), girişten iki işlem günü sonra (saklanan mumlar tamam), on bir gün sonra (rastgele
  // oranın öteki yanı). Tatilde mum gelmediyse bir saat sonra yeniden
  const settled = m5.length > Math.max(i, closed) + DAY_BARS && m5[m5.length - 1].t >= to - HOUR && !(early && !left);
  const steps = [afterTrading(out ?? q.at, 26 * HOUR), afterTrading(q.at, 50 * HOUR), q.at + AROUND + DAY];
  const next = now >= steps[2] ? 0 : settled ? steps.find((t) => t > now)! : Math.max(steps[0], now + HOUR);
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
    gaps: gaps.map((g) => ({ ...g, high: px(g.high), low: px(g.low) })),
    smt,
    reason: entryReason(cause, smt),
    plan: {
      swept: swept && { group: taken[0].group, side: taken[0].side, at: swept.at },
      goal: goal && { ...goal, price: px(goal.price) },
      turn: turn.done === null || !staged ? null : m5[turn.done].t + M5,
    },
    dir: ahead,
    run,
    left,
  };
}

/** Son yirmi mumun ortalama boyunun bu kadarından dar boşluk grafikte seçilmez, sayılmaz */
const THIN = 0.12;
/** 4H mumun ortalama boyunun bu kadarı, iki aracı kurumun fiyatı arasındaki farktır (EURUSD'de ~1.3 pip, altında ~2 dolar) */
const SLACK = 0.05;
/** Bölgeden, 4H mumun ortalama boyunun üçte birinden çok taşan fiyat onu geçmiş sayılır (EURUSD'de ~9 pip, altında ~15 dolar) */
const OVER = 1 / 3;
/** Son yirmi kapanmış mumun ortalama boyu */
const spanOf = (bars: readonly Candle[]): number => { const last = bars.slice(-21, -1); return last.reduce((s, b) => s + b.h - b.l, 0) / Math.max(1, last.length); };
const wideGaps = (tf: GapFrame, bars: readonly Candle[], at = Infinity) => findGaps(bars, THIN * spanOf(bars.filter((b) => b.t <= at)), tf);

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

/** Aynı yönde, `risk` kadar uzak stopla rastgele girişlerin ortalaması (R): her çıkış kuralında, her hedefte ve işlemin kendi hedefinde (`goal`, R). Üç mumda bir girilir */
function randomRuns(m5: readonly Candle[], at: number, risk: number, sign: number, goal: number | null): Pick<Run, 'rand' | 'managed'> {
  const targets = goal ? [...TARGETS, goal] : TARGETS;
  const far = Math.max(...targets);
  const sums = EXIT_RULES.map(() => targets.map(() => 0));
  let n = 0;
  for (let k = 0; k + DAY_BARS < m5.length; k += 3) {
    if (Math.abs(m5[k].t - at) > AROUND) continue;
    const entry = m5[k].c;
    const path: Path = { best: 0, end: ((m5[k + DAY_BARS].c - entry) * sign) / risk, back: null };
    for (let j = k + 1; j <= k + DAY_BARS && path.best < far; j++) {
      const b = m5[j];
      const low = (((sign > 0 ? b.l : b.h) - entry) * sign) / risk;
      stepPath(path, low, (((sign > 0 ? b.h : b.l) - entry) * sign) / risk, low <= -1);
      if (low <= -1) { path.end = null; break; }
    }
    EXIT_RULES.forEach((rule, y) => targets.forEach((t, x) => { sums[y][x] += endOf(path, t, rule); }));
    n++;
  }
  const [hold, be, half] = sums.map((v) => (n ? v.map((x) => cents(x / n)) : []));
  return { rand: hold, managed: { be, half } };
}
