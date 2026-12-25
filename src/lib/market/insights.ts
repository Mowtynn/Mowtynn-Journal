import type { Trade } from '../../types';
import { rOf } from '../tradeModel';
import { endOf, STOPPED_R, TARGETS, walk, type Early, type ExitRule, type Path } from './model';
import type { Run } from './read';
import { M5, unpackCandles } from './series';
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
/** Mumların girişten sonrasını da taşıdığı ilk sürüm; öncekinde yalnızca kaybedenlerin yolu tamdı */
const WHOLE_PATH = 4;

/** İşlemin saklanan mumlardaki yolu; stopu bilinmiyorsa, günü dolmadıysa ya da kayıt eskiyse null */
export function pathOf(t: Trade): Path | null {
  const m = marketRecord(t);
  if (!m || m.v < WHOLE_PATH || m.stop === null) return null;
  let path = paths.get(m);
  if (path === undefined) {
    const bars = unpackCandles(m.bars);
    const entered = bars.findIndex((b) => b.t <= m.at && m.at < b.t + M5);
    path = entered < 0 ? null : walk({ bars, entered, entry: m.entry, stop: m.stop, short: t.type === 'SHORT', out: m.est ? null : m.out, stopped: rOf(t) <= STOPPED_R });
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
    const goal = m.plan?.goal ? Math.abs(m.plan.goal.price - m.entry) / Math.abs(m.entry - m.stop) : null;
    return path ? [{ path, goal, r: rOf(t), rand: rule === 'hold' ? m.run.rand : m.run.managed?.[rule] }] : [];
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
  /** Masada kalan ve böyle davranmanın kazandırdığı (ikisi de artı sayı) */
  left: EarlyGroup;
  saved: EarlyGroup;
}
export interface LeftSummary {
  /** Hedefi, stopu ve çıkışı bilinen işlemler */
  n: number;
  /** Erken kapama, onaydan önce giriş, onaydan sonra giriş */
  exit: EarlySide;
  entry: EarlySide;
  late: EarlySide;
  /** Bu işlemlerin gerçek toplamı */
  own: number;
  /** Onayda girilip hedefe tutulsaydı toplam ne kadar değişirdi: artıysa masada kaldı, eksiyse böylesi kazandırdı */
  net: number;
}

/** Masada kalan R: hedefe kadar tutulsaydı ve onayda girilseydi ne değişirdi. İki yan birlikte sayılır; rastgele bir piyasada net sıfıra yakındır */
export function leftSummary(trades: readonly Trade[]): LeftSummary | null {
  const list = trades.flatMap((t) => { const left = marketRecord(t)?.left; return left ? [{ t, left }] : []; });
  if (!list.length) return null;
  const side = (pick: (l: (typeof list)[number]['left']) => Early | null | undefined): EarlySide => {
    const early = list.flatMap(({ t, left }) => { const x = pick(left); return x ? [{ t, r: x.r }] : []; });
    const group = (sign: 1 | -1): EarlyGroup => {
      const g = early.filter((x) => x.r * sign > 0).sort((a, b) => (b.r - a.r) * sign);
      return { r: g.reduce((s, x) => s + x.r * sign, 0), trades: g.map((x) => x.t) };
    };
    return { n: early.length, left: group(1), saved: group(-1) };
  };
  const [exit, entry, late] = [side((l) => l.exit), side((l) => l.entry), side((l) => l.late)];
  return { n: list.length, exit, entry, late, own: list.reduce((s, { t }) => s + rOf(t), 0), net: [exit, entry, late].reduce((s, x) => s + x.left.r - x.saved.r, 0) };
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
