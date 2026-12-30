import type { Trade } from '../../types';
import { cleanR, netROf, rOf } from '../tradeModel';
import { weekClose } from './history';
import { leftOf } from './left';
import type { Candle } from './levels';
import { AFTER_BARS, endOf, FAR, STOPPED_R, TARGETS, unsure, walk, type ExitRule, type Path } from './model';
import { flat, M5, unpackCandles } from './series';
import { marketRecord, tookOf, type StoredMarket } from './stored';

/**
 * Fiyattan çıkan analizler: yön okuması (giriş zamanından bağımsız), çıkış testi (aynı girişler, başka hedef ve stop kuralıyla), işlem
 * başı kazancın kaynağı, masada kalan R ve kazananların ters gidişi. Saf fonksiyonlar.
 *
 * Kıyasın bütün yanları aynı işlemlerdir ve aynı R'dir: fiyattan, ilk stopa göre, maliyetsiz (`tookOf`). Kayıtlı net R burada kullanılmaz;
 * bir yanı bilinmeyen işlem kıyasın hepsinden düşer, payda küçülür.
 */

const mean = (v: readonly number[]): number => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0);

/** Fiyat kaydı olan işlemler ve kapsamın dışında kalanlar: dışarıdakiler farklı kazanmışsa kartlar bütünü anlatmaz */
export interface Coverage { known: number; all: number; /** Kayıtlı net R */ knownR: number; outR: number; outLong: number; outShort: number }
export function priceCoverage(trades: readonly Trade[]): Coverage {
  const [known, out] = [true, false].map((v) => trades.filter((t) => !!marketRecord(t) === v));
  const outLong = out.filter((t) => t.type === 'LONG').length;
  return { known: known.length, all: trades.length, knownR: netROf(known), outR: netROf(out), outLong, outShort: out.length - outLong };
}

export interface DirectionStat {
  right: number;
  total: number;
  /** O yöndeki bütün işlemler, fiyatı bilinmeyenlerle */
  all: number;
  /** Aynı günlerde rastgele girilseydi fiyatın lehte olma oranı (0..1) */
  random: number;
}
export interface DirectionReading {
  short: DirectionStat;
  long: DirectionStat;
  /**
   * Stop olanlar: girişten 12 saat sonra fiyat girişin hangi yanındaydı. Yalnızca stopu o andan önce değmiş işlemler. `random`: aynı uzaklıkta
   * stopla rastgele girip stop olanlarda lehte olma oranı; biliniyorsa sayılar da yalnızca onu bilinen işlemlerdir
   */
  stops: { ahead: number; behind: number; /** Stop olan bütün işlemler, fiyatı bilinmeyenlerle */ all: number; random: number | null };
}

const enteredAt = (bars: readonly Candle[], at: number): number => bars.findIndex((b) => b.t <= at && at < b.t + M5);
/** Stop olan işlem: fiyatından, fiyatı bilinmiyorsa kayıtlı sonucundan */
const isStop = (t: Trade): boolean => { const m = marketRecord(t); return ((m && tookOf(m)) ?? rOf(t)) <= STOPPED_R; };
/** Stop, yönün ölçüldüğü andan önce mi değdi */
function stoppedBefore(m: StoredMarket): boolean {
  if (m.out === null || tookOf(m) === null) return false;
  const bars = unpackCandles(m.bars);
  const i = enteredAt(bars, m.at);
  const mark = i < 0 ? undefined : bars[i + AFTER_BARS];
  return !!mark && m.out <= mark.t;
}

/** Girişten 12 saat sonra fiyat işlem yönünde miydi; stop olanlarda da */
export function directionReading(trades: readonly Trade[]): DirectionReading {
  const side = (type: Trade['type']): DirectionStat => {
    const own = trades.filter((t) => t.type === type);
    const list = own.flatMap((t) => marketRecord(t)?.dir ?? []);
    return { right: list.filter((d) => d.ok).length, total: list.length, all: own.length, random: mean(list.map((d) => d.rand)) };
  };
  const stops = trades.filter(isStop);
  const stopped = stops.flatMap((t) => { const m = marketRecord(t); return m?.dir && stoppedBefore(m) ? [m.dir] : []; });
  const matched = stopped.filter((d) => d.stopped !== undefined);
  const list = matched.length ? matched : stopped;
  return {
    short: side('SHORT'),
    long: side('LONG'),
    stops: { ahead: list.filter((d) => d.ok).length, behind: list.filter((d) => !d.ok).length, all: stops.length, random: matched.length ? mean(matched.map((d) => d.stopped!)) : null },
  };
}

/* ---------- çıkış testi ----------
   Kural, işlemle birlikte saklanan mumlarda baştan oynatılır: sunucuya sorulmaz, kaynağın sildiği eski fiyatlar gerekmez. Yeni bir kural
   yalnızca burada yazılır, bütün eski işlemlerde de çalışır. */
const paths = new WeakMap<StoredMarket, Path | null>();
/** Mumların sonuç belli olana ya da hafta kapanana kadar taşındığı ilk sürüm */
const WHOLE_PATH = 7;
/** Hedefin girişe uzaklığı (R) */
const goalR = (m: StoredMarket): number | null => (m.plan?.goal && m.stop !== null ? Math.abs(m.plan.goal.price - m.entry) / Math.abs(m.entry - m.stop) : null);

/** İşlemin saklanan mumlardaki yolu; stopu bilinmiyorsa, sonu henüz yaşanmadıysa ya da kayıt eskiyse null */
export function pathOf(t: Trade): Path | null {
  const m = marketRecord(t);
  if (!m || m.v < WHOLE_PATH || m.stop === null) return null;
  let path = paths.get(m);
  if (path === undefined) {
    const bars = unpackCandles(m.bars);
    const until = weekClose(m.at);
    const entered = enteredAt(bars, m.at);
    // Erken kapanan cumada son mum haftanın kapanışından önce biter
    if (m.run?.end != null && bars.length) bars.push(flat(bars[bars.length - 1], Math.max(until, bars[bars.length - 1].t + M5)));
    path = entered < 0 ? null : walk({ bars, entered, entry: m.entry, stop: m.stop, short: t.type === 'SHORT', out: m.est ? null : m.out, stopped: isStop(t), until }, Math.max(FAR, goalR(m) ?? 0));
    paths.set(m, path);
  }
  return path;
}

export interface ExitRow {
  /** Sabit hedef (R); null: süpürülen seviyenin karşı ucu, her işlemde başka uzaklıkta */
  target: number | null;
  wins: number;
  netR: number;
  /** Aynı günlerde aynı yöne rastgele girilip aynı kuralla çıkılsaydı işlem başına kalacak R; bilinmiyorsa null */
  random: number | null;
}
export interface ExitTest {
  n: number;
  /** Hedefi ve stopu aynı mumda görüldüğü için sayılmayan işlemler */
  unsure: number;
  rows: ExitRow[];
  /** Aynı işlemlerin gerçek çıkışı, fiyattan */
  own: { wins: number; netR: number };
  /** Stopu yerinde bırakmaya göre, karşı uca tutarken: kuralın kurtardığı ve götürdüğü (ikisi de artı R) */
  change: { saved: { n: number; r: number }; lost: { n: number; r: number } } | null;
}

/** Bundan küçük fark sayılmaz (R) */
const SAME = 0.05;

/**
 * Çıkış testi: aynı girişler, aynı ilk stop; hedef ve stop hep aynı kuralla yönetilseydi. Bütün satırlar, gerçek çıkış ve rastgele giriş
 * aynı işlemlerdir: karşı ucu ya da rastgele kıyası bilinmeyen ve sırası belirsiz olan hiçbirine girmez. Stopu yerinde bırakma, mumları
 * kısa saklanmış eski kayıtta sunucunun ölçtüğü yolla hesaplanır.
 */
export function exitTest(trades: readonly Trade[], rule: ExitRule): ExitTest | null {
  const known = trades.flatMap((t) => {
    const m = marketRecord(t);
    const took = m && tookOf(m);
    if (!m?.run || took === null) return [];
    const path = pathOf(t) ?? (rule === 'hold' ? { ...m.run, back: null } : null);
    return path ? [{ path, goal: goalR(m), took, rand: (rule === 'hold' ? m.run.rand : m.run.managed?.[rule]) ?? [] }] : [];
  });
  const aimed = known.filter((x) => x.goal !== null);
  const targets: (number | null)[] = aimed.length ? [...TARGETS, null] : [...TARGETS];
  const pool = aimed.length ? aimed : known;
  const compared = pool.filter((x) => x.rand.length >= targets.length);
  const base = compared.length ? compared : pool;
  const list = base.filter((x) => !targets.some((target) => unsure(x.path, target ?? x.goal!, rule)));
  if (!list.length) return null;
  const rows = targets.map((target, k): ExitRow => {
    const results = list.map((x) => endOf(x.path, target ?? x.goal!, rule));
    return { target, wins: results.filter((r) => r > 0).length, netR: results.reduce((s, r) => s + r, 0), random: compared.length ? mean(list.map((x) => x.rand[k])) : null };
  });
  const moved = rule === 'hold' || !aimed.length ? null : list.map((x) => endOf(x.path, x.goal!, rule) - endOf(x.path, x.goal!));
  const side = (sign: 1 | -1) => { const v = moved!.filter((d) => d * sign > SAME); return { n: v.length, r: v.reduce((s, d) => s + d * sign, 0) }; };
  return {
    n: list.length,
    unsure: base.length - list.length,
    rows,
    own: { wins: list.filter((x) => x.took > 0).length, netR: list.reduce((s, x) => s + x.took, 0) },
    change: moved && { saved: side(1), lost: side(-1) },
  };
}

/** Kaynak ayrımının dayandığı hedef (R): stratejinin en küçük hedefi */
const BASE = TARGETS.indexOf(2);
export interface EdgeSources {
  n: number;
  /**
   * Piyasanın gidişi: rastgele girişlerin ortalaması. İşlemin on gün öncesinden on gün sonrasına, yarım saatte bir, günün her saatinden
   * (session'a bakılmaz; cuma öğleden sonrası hariç); aynı yönde, işleminki kadar uzak stopla (lib/market/read · randomRuns)
   */
  drift: number;
  /** Girişlerin rastgeleden farkı, 2R hedefle. Saat, bölge, giriş modeli ve şans birlikte: hangisinin payı olduğu buradan bilinmez */
  pick: number;
  /** Çıkışlar: 2R'de kapatmak yerine gerçek çıkış */
  exits: number;
  /** Üçünün toplamı, işlem başı R (fiyattan) */
  total: number;
}

/** İşlem başı kazanç nereden geliyor; rastgele kıyası olan, sırası belirsiz olmayan işlemlerden */
export function edgeSources(trades: readonly Trade[]): EdgeSources | null {
  const list = trades.flatMap((t) => {
    const m = marketRecord(t);
    const took = m && tookOf(m);
    const random = m?.run?.rand?.[BASE];
    if (!m?.run || took === null || random === undefined) return [];
    const path = pathOf(t) ?? { ...m.run, back: null };
    return unsure(path, TARGETS[BASE]) ? [] : [{ took, random, fixed: endOf(path, TARGETS[BASE]) }];
  });
  if (!list.length) return null;
  const [drift, fixed, total] = [mean(list.map((x) => x.random)), mean(list.map((x) => x.fixed)), mean(list.map((x) => x.took))];
  return { n: list.length, drift, pick: fixed - drift, exits: total - fixed, total };
}

export interface EarlyGroup { r: number; trades: Trade[] }
export interface LeftSummary {
  /** Hedefi, stopu ve çıkışı bilinen, sonu yaşanmış işlemler */
  n: number;
  /** Bunlardan hedeften önce kapananlar; `broker` kadarı platformdaki TP'siyle, kalanı referans hedefle kıyaslanır */
  early: number;
  broker: number;
  /** Hedef ve stop aynı mumda görüldüğü için sayılmayanlar */
  unsure: number;
  /** Erken kapamanın masada bıraktığı ve koruduğu (ikisi de artı sayı) */
  lost: EarlyGroup;
  won: EarlyGroup;
  /** Bu işlemlerin gerçek toplamı ve hepsi hedefe kadar tutulsaydı kalacak toplam; ikisi de fiyattan */
  own: number;
  held: number;
}

/** Masada kalan R. İki yan birlikte sayılır; rastgele bir piyasada fark sıfıra yakındır */
export function leftSummary(trades: readonly Trade[]): LeftSummary | null {
  const seen = trades.flatMap((t) => { const v = leftOf(t); return v && !v.wait && v.aim ? [{ t, v }] : []; });
  const list = seen.flatMap(({ t, v }) => (v.kept?.r === null ? [] : [{ t, took: v.took, held: v.kept ? v.kept.r : v.took, early: !!v.kept, broker: !!v.kept && v.aim!.source === 'tp' }]));
  if (!list.length) return null;
  const group = (sign: 1 | -1): EarlyGroup => {
    const g = list.map((x) => ({ t: x.t, r: (x.held - x.took) * sign })).filter((x) => x.r > SAME).sort((a, b) => b.r - a.r);
    return { r: g.reduce((s, x) => s + x.r, 0), trades: g.map((x) => x.t) };
  };
  return {
    n: list.length,
    early: list.filter((x) => x.early).length,
    broker: list.filter((x) => x.broker).length,
    unsure: seen.length - list.length,
    lost: group(1),
    won: group(-1),
    own: cleanR(list.reduce((s, x) => s + x.took, 0)),
    held: cleanR(list.reduce((s, x) => s + x.held, 0)),
  };
}

export interface Adverse {
  /** Kazanan işlemlerin çıkıştan önceki en büyük ters gidişi (R, 0..1), küçükten büyüğe */
  worst: number[];
  /** Bütün kazananlar, fiyatı bilinmeyenlerle */
  all: number;
  median: number;
  /** Kazananların %80'i bundan az ters gitti */
  most: number;
}

/** Ters gidiş: kazanan işlemler stopa ne kadar yaklaştı. Stopun payı boşa mı gidiyor, dar mı kalıyor buradan görünür */
export function adverseMoves(trades: readonly Trade[]): Adverse | null {
  const won = trades.filter((t) => rOf(t) > 0);
  const worst = won.flatMap((t) => { const w = marketRecord(t)?.run?.worst; return w === undefined ? [] : [Math.min(1, w)]; }).sort((a, b) => a - b);
  if (!worst.length) return null;
  const at = (q: number) => worst[Math.min(worst.length - 1, Math.ceil(q * worst.length) - 1)];
  const half = worst.length / 2;
  return { worst, all: won.length, median: worst.length % 2 ? worst[Math.floor(half)] : (worst[half - 1] + worst[half]) / 2, most: at(0.8) };
}
