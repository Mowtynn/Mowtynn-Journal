import type { Trade } from '../../types';
import { rOf } from '../tradeModel';
import { marketRecord } from './stored';

/** Fiyattan çıkan iki analiz: yön okuması (giriş zamanından bağımsız) ve hedef testi (aynı girişler, sabit hedeflerle). Saf fonksiyonlar */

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
    return { right: list.filter((d) => d.ok).length, total: list.length, random: list.length ? list.reduce((s, d) => s + d.rand, 0) / list.length : 0 };
  };
  const stopped = trades.filter((t) => rOf(t) <= -0.5).flatMap((t) => marketRecord(t)?.dir ?? []);
  const base = stopped.flatMap((d) => d.stopped ?? []);
  return {
    short: side('SHORT'),
    long: side('LONG'),
    stops: { early: stopped.filter((d) => d.ok).length, wrong: stopped.filter((d) => !d.ok).length, random: base.length ? base.reduce((s, x) => s + x, 0) / base.length : null },
  };
}

export const TARGETS = [1, 1.5, 2, 2.5, 3] as const;
export interface TargetRow { target: number; n: number; wins: number; netR: number }
export interface TargetTest {
  rows: TargetRow[];
  /** Aynı işlemlerin gerçek sonucu */
  own: { n: number; wins: number; netR: number };
}

/**
 * Hedef testi: stopu bilinen işlemlerde stop yerinde dursaydı ve hedef hep aynı R olsaydı. Hedefe de stopa da bir gün içinde varılmadıysa
 * o anki yerinden kapanmış sayılır.
 */
export function targetTest(trades: readonly Trade[]): TargetTest | null {
  const list = trades.flatMap((t) => { const run = marketRecord(t)?.run; return run ? [{ run, r: rOf(t) }] : []; });
  if (!list.length) return null;
  const rows = TARGETS.map((target) => {
    const results = list.map(({ run }) => (run.best >= target ? target : run.end ?? -1));
    return { target, n: list.length, wins: results.filter((r) => r > 0).length, netR: results.reduce((s, r) => s + r, 0) };
  });
  return { rows, own: { n: list.length, wins: list.filter((x) => x.r > 0).length, netR: list.reduce((s, x) => s + x.r, 0) } };
}
