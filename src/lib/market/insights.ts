import type { Trade } from '../../types';
import { rOf } from '../tradeModel';
import { TARGETS, type Early } from './model';
import type { Run } from './read';
import { marketRecord } from './stored';

/**
 * Fiyattan çıkan analizler: yön okuması (giriş zamanından bağımsız), hedef testi (aynı girişler, sabit hedeflerle), işlem başı kazancın
 * kaynağı, masada kalan R ve kazananların ters gidişi. Saf fonksiyonlar.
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
/** Hedef hep `target` olsaydı bu işlemin sonucu. Hedefe de stopa da bir gün içinde varılmadıysa o anki yerinden kapanmış sayılır */
const fixedResult = ({ run }: Ran, target: number): number => (run.best >= target ? target : run.end ?? -1);

export interface TargetRow {
  target: number;
  n: number;
  wins: number;
  netR: number;
  /** Aynı günlerde aynı yöne rastgele girilseydi işlem başına kalacak R; bilinmiyorsa null */
  random: number | null;
}
export interface TargetTest {
  rows: TargetRow[];
  /** Aynı işlemlerin gerçek sonucu */
  own: { n: number; wins: number; netR: number };
}

/** Hedef testi: stopu bilinen işlemlerde stop yerinde dursaydı ve hedef hep aynı R olsaydı */
export function targetTest(trades: readonly Trade[]): TargetTest | null {
  const list = ranOf(trades);
  if (!list.length) return null;
  const rows = TARGETS.map((target, k) => {
    const results = list.map((x) => fixedResult(x, target));
    const random = list.flatMap(({ run }) => run.rand?.[k] ?? []);
    return { target, n: list.length, wins: results.filter((r) => r > 0).length, netR: results.reduce((s, r) => s + r, 0), random: random.length ? mean(random) : null };
  });
  return { rows, own: { n: list.length, wins: list.filter((x) => x.r > 0).length, netR: list.reduce((s, x) => s + x.r, 0) } };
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
  const fixed = mean(list.map((x) => fixedResult(x, TARGETS[BASE])));
  const total = mean(list.map((x) => x.r));
  return { n: list.length, drift, pick: fixed - drift, exits: total - fixed, total };
}

export interface EarlyGroup { r: number; trades: Trade[] }
export interface EarlySide {
  n: number;
  /** Masada kalan ve erken davranmanın kazandırdığı (ikisi de artı sayı) */
  left: EarlyGroup;
  saved: EarlyGroup;
}
export interface LeftSummary {
  /** Hedefi, stopu ve çıkışı bilinen işlemler */
  n: number;
  exit: EarlySide;
  entry: EarlySide;
  /** Bu işlemlerin gerçek toplamı */
  own: number;
  /** Onayla girilip hedefe tutulsaydı toplam ne kadar değişirdi: artıysa masada kaldı, eksiyse erken davranmak kazandırdı */
  net: number;
}

/** Masada kalan R: hedefe kadar tutulsaydı ve onay beklenseydi ne değişirdi. İki yan birlikte sayılır; rastgele bir piyasada net sıfıra yakındır */
export function leftSummary(trades: readonly Trade[]): LeftSummary | null {
  const list = trades.flatMap((t) => { const left = marketRecord(t)?.left; return left ? [{ t, left }] : []; });
  if (!list.length) return null;
  const side = (pick: (l: (typeof list)[number]['left']) => Early | null): EarlySide => {
    const early = list.flatMap(({ t, left }) => { const x = pick(left); return x ? [{ t, r: x.r }] : []; });
    const group = (sign: 1 | -1): EarlyGroup => {
      const g = early.filter((x) => x.r * sign > 0).sort((a, b) => (b.r - a.r) * sign);
      return { r: g.reduce((s, x) => s + x.r * sign, 0), trades: g.map((x) => x.t) };
    };
    return { n: early.length, left: group(1), saved: group(-1) };
  };
  const [exit, entry] = [side((l) => l.exit), side((l) => l.entry)];
  return { n: list.length, exit, entry, own: list.reduce((s, { t }) => s + rOf(t), 0), net: exit.left.r - exit.saved.r + entry.left.r - entry.saved.r };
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
