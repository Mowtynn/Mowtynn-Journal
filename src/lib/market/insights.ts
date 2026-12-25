import type { Trade } from '../../types';
import { rOf } from '../tradeModel';
import { weekClose } from './history';
import { endOf, FAR, STOPPED_R, TARGETS, walk, type ExitRule, type Path } from './model';
import type { Run } from './read';
import { flat, M5, unpackCandles } from './series';
import { earlyOf, tookOf, type LeftKey } from './steps';
import { marketRecord, type StoredMarket } from './stored';

/**
 * Fiyattan çıkan analizler: yön okuması (giriş zamanından bağımsız), çıkış testi (aynı girişler, başka hedef ve stop kuralıyla), işlem
 * başı kazancın kaynağı, masada kalan R ve kazananların ters gidişi. Saf fonksiyonlar.
 */

const mean = (v: readonly number[]): number => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0);

export interface DirectionStat { right: number; total: number; /** Aynı günlerde rastgele girilseydi haklı çıkma oranı (0..1) */ random: number }
export interface DirectionReading {
  short: DirectionStat;
  long: DirectionStat;
  /** Stop olanlar: yön yine de doğru muydu. `random`: aynı uzaklıkta stopla rastgele girip stop olanlarda bu oran; bilinmiyorsa null */
  stops: { early: number; wrong: number; random: number | null };
}

/** Girişten 12 saat sonra fiyat işlem yönünde miydi; stop olanlarda yön doğruysa giriş erkendi */
export function directionReading(trades: readonly Trade[]): DirectionReading {
  const side = (type: Trade['type']): DirectionStat => {
    const list = trades.filter((t) => t.type === type).flatMap((t) => marketRecord(t)?.dir ?? []);
    return { right: list.filter((d) => d.ok).length, total: list.length, random: mean(list.map((d) => d.rand)) };
  };
  const stopped = trades.filter((t) => rOf(t) <= -0.5).flatMap((t) => marketRecord(t)?.dir ?? []);
  const base = stopped.flatMap((d) => d.stopped ?? []);
  return {
    short: side('SHORT'),
    long: side('LONG'),
    stops: { early: stopped.filter((d) => d.ok).length, wrong: stopped.filter((d) => !d.ok).length, random: base.length ? mean(base) : null },
  };
}

interface Ran { run: Run; r: number }
const ranOf = (trades: readonly Trade[]): Ran[] => trades.flatMap((t) => { const run = marketRecord(t)?.run; return run ? [{ run, r: rOf(t) }] : []; });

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
    const entered = bars.findIndex((b) => b.t <= m.at && m.at < b.t + M5);
    // Erken kapanan cumada son mum haftanın kapanışından önce biter
    if (m.run?.end != null) bars.push(flat(bars[bars.length - 1], Math.max(until, bars[bars.length - 1].t + M5)));
    path = entered < 0 ? null : walk({ bars, entered, entry: m.entry, stop: m.stop, short: t.type === 'SHORT', out: m.est ? null : m.out, stopped: rOf(t) <= STOPPED_R, until }, Math.max(FAR, goalR(m) ?? 0));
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
  rows: ExitRow[];
  /** Aynı işlemlerin gerçek sonucu */
  own: { wins: number; netR: number };
  /** Stopu yerinde bırakmaya göre, karşı uca tutarken: kuralın kurtardığı ve götürdüğü (ikisi de artı R) */
  change: { saved: { n: number; r: number }; lost: { n: number; r: number } } | null;
}

/** Bundan küçük fark sayılmaz (R) */
const SAME = 0.05;

/**
 * Çıkış testi: aynı girişler, aynı ilk stop; hedef ve stop hep aynı kuralla yönetilseydi. Bütün satırlar aynı işlemlerdir (karşı ucu
 * bilinenler). Stopu yerinde bırakma, mumları kısa saklanmış eski kayıtta sunucunun ölçtüğü yolla hesaplanır.
 */
export function exitTest(trades: readonly Trade[], rule: ExitRule): ExitTest | null {
  const all = trades.flatMap((t) => {
    const m = marketRecord(t);
    if (!m?.run || m.stop === null) return [];
    const path = pathOf(t) ?? (rule === 'hold' ? { ...m.run, back: null } : null);
    return path ? [{ path, goal: goalR(m), r: rOf(t), rand: rule === 'hold' ? m.run.rand : m.run.managed?.[rule] }] : [];
  });
  const aimed = all.filter((x) => x.goal !== null);
  const list = aimed.length ? aimed : all;
  if (!list.length) return null;
  const targets: (number | null)[] = aimed.length ? [...TARGETS, null] : [...TARGETS];
  const rows = targets.map((target, k): ExitRow => {
    const results = list.map((x) => endOf(x.path, target ?? x.goal!, rule));
    const random = list.flatMap((x) => x.rand?.[k] ?? []);
    return { target, wins: results.filter((r) => r > 0).length, netR: results.reduce((s, r) => s + r, 0), random: random.length ? mean(random) : null };
  });
  const moved = rule === 'hold' || !aimed.length ? null : list.map((x) => endOf(x.path, x.goal!, rule) - endOf(x.path, x.goal!));
  const side = (sign: 1 | -1) => { const v = moved!.filter((d) => d * sign > SAME); return { n: v.length, r: v.reduce((s, d) => s + d * sign, 0) }; };
  return { n: list.length, rows, own: { wins: list.filter((x) => x.r > 0).length, netR: list.reduce((s, x) => s + x.r, 0) }, change: moved && { saved: side(1), lost: side(-1) } };
}

/** Kaynak ayrımının dayandığı hedef (R): stratejinin en küçük hedefi */
const BASE = TARGETS.indexOf(2);
export interface EdgeSources {
  n: number;
  /** Piyasanın gidişi: aynı günlerde, aynı yöne rastgele girişler */
  drift: number;
  /** Seçilen an: 2R hedefle, girişlerin rastgeleden farkı */
  pick: number;
  /** Çıkışlar: 2R'de kapatmak yerine gerçek çıkış */
  exits: number;
  /** Üçünün toplamı, işlem başı R */
  total: number;
}

/** İşlem başı kazanç nereden geliyor; rastgele kıyası olan işlemlerden */
export function edgeSources(trades: readonly Trade[]): EdgeSources | null {
  const list = ranOf(trades).filter(({ run }) => run.rand?.length);
  if (!list.length) return null;
  const drift = mean(list.map(({ run }) => run.rand![BASE]));
  const fixed = mean(list.map(({ run }) => endOf({ ...run, back: null }, TARGETS[BASE])));
  const total = mean(list.map((x) => x.r));
  return { n: list.length, drift, pick: fixed - drift, exits: total - fixed, total };
}

export interface EarlyGroup { r: number; trades: Trade[] }
export interface EarlySide {
  n: number;
  /** Kaybettirdiği ve kazandırdığı (ikisi de artı sayı) */
  lost: EarlyGroup;
  won: EarlyGroup;
}
export interface LeftSummary {
  /** Hedefi, stopu ve çıkışı bilinen, sonu yaşanmış işlemler */
  n: number;
  /** Erken kapama, onaydan önce giriş, onaydan sonra giriş */
  sides: Record<LeftKey, EarlySide>;
  /** Bu işlemlerin gerçek toplamı ve hepsinde onayda girilip hedefe tutulsaydı kalacak toplam */
  own: number;
  model: number;
}

/**
 * Masada kalan R. Her satır tek bir şeyi değiştirir ve gerçek sonuçla kıyaslanır, bu yüzden satırlar toplanmaz; ikisi birden değişseydi ne
 * olacağını `model` söyler. İki yan birlikte sayılır; rastgele bir piyasada fark sıfıra yakındır.
 */
export function leftSummary(trades: readonly Trade[]): LeftSummary | null {
  const list = trades.flatMap((t) => {
    const m = marketRecord(t);
    const early = earlyOf(t);
    if (!m?.left || m.left.wait || !early) return [];
    const enter = early.entry ?? early.late;
    return [{ t, early, model: rOf(t) + (enter ? enter.model! - tookOf(m) : early.exit?.r ?? 0) }];
  });
  if (!list.length) return null;
  const side = (key: LeftKey): EarlySide => {
    const rows = list.flatMap(({ t, early }) => { const x = early[key]; return x ? [{ t, r: x.r }] : []; });
    const group = (sign: 1 | -1): EarlyGroup => {
      const g = rows.filter((x) => x.r * sign > 0).sort((a, b) => (b.r - a.r) * sign);
      return { r: g.reduce((s, x) => s + x.r * sign, 0), trades: g.map((x) => x.t) };
    };
    return { n: rows.length, lost: group(1), won: group(-1) };
  };
  const sum = (pick: (x: (typeof list)[number]) => number) => list.reduce((s, x) => s + pick(x), 0);
  return { n: list.length, sides: { exit: side('exit'), entry: side('entry'), late: side('late') }, own: sum((x) => rOf(x.t)), model: sum((x) => x.model) };
}

export interface Adverse {
  /** Kazanan işlemlerin çıkıştan önceki en büyük ters gidişi (R, 0..1), küçükten büyüğe */
  worst: number[];
  median: number;
  /** Kazananların %80'i bundan az ters gitti */
  most: number;
}

/** Ters gidiş: kazanan işlemler stopa ne kadar yaklaştı. Stopun payı boşa mı gidiyor, dar mı kalıyor buradan görünür */
export function adverseMoves(trades: readonly Trade[]): Adverse | null {
  const worst = ranOf(trades).filter((x) => x.r > 0 && x.run.worst !== undefined).map((x) => Math.min(1, x.run.worst!)).sort((a, b) => a - b);
  if (!worst.length) return null;
  const at = (q: number) => worst[Math.min(worst.length - 1, Math.ceil(q * worst.length) - 1)];
  const half = worst.length / 2;
  return { worst, median: worst.length % 2 ? worst[Math.floor(half)] : (worst[half - 1] + worst[half]) / 2, most: at(0.8) };
}
