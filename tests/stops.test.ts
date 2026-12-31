import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { afterStop, stoppedOut } from '../src/lib/market/afterStop';
import type { Candle } from '../src/lib/market/levels';
import { AFTER_BARS } from '../src/lib/market/model';
import { M5, packCandles } from '../src/lib/market/series';
import { stopCases, stopTest, type StopCase } from '../src/lib/market/stopTest';
import { at, trade } from './priced';

/** Stoptan sonrası ve gövde ile fitil stopu. Fiyatlar uydurma */

/** 04:00'te başlayan mumlar: her sayı bir mumun kapanışı, gövde dışında fitil yok; sonrası düz */
const bars = (closes: number[], rest = 300): Candle[] => {
  const all = [100, ...closes, ...Array.from({ length: rest }, () => closes[closes.length - 1])];
  return all.map((c, i) => { const o = i ? all[i - 1] : c; return { t: at(4) + i * M5, o, h: Math.max(o, c), l: Math.min(o, c), c }; });
};
const flip = (list: Candle[]): Candle[] => list.map((b) => ({ t: b.t, o: 200 - b.o, h: 200 - b.l, l: 200 - b.h, c: 200 - b.c }));

type Fill = NonNullable<Trade['fill']>;
/** 100'den long, stop 99; `k`. mumun içinde stop olmuş */
const stopped = (list: Candle[], k: number, fill: Partial<Fill> = {}, goal: number | null = 103, short = false): Trade => {
  const m = (v: number) => (short ? 200 - v : v);
  const f = { entry: 100, exit: 99, stop: 99, closedAt: at(4) + k * M5 + 61_000, ...fill };
  const mirrored = { ...f, entry: m(f.entry), exit: m(f.exit), stop: f.stop === undefined ? undefined : m(f.stop), ...(f.target ? { target: m(f.target) } : {}) } as Fill;
  return trade(
    { entry: mirrored.entry, exit: mirrored.exit, stop: mirrored.stop ?? null, out: f.closedAt, bars: packCandles(short ? flip(list) : list, 0.01), plan: { swept: [], goal: goal === null ? null : { group: 'AS', side: short ? 'low' : 'high', price: m(goal) } } },
    { type: short ? 'SHORT' : 'LONG', rr: -1, status: 'LOSS', fill: mirrored },
  );
};

test('Stop çıkışı platformdan bellidir: çıkış stopta ya da ötesinde; -1R sonucu, elle çıkış ve taşınmış stop sayılmaz', () => {
  const out = (fill: Partial<Fill>, type: Trade['type'] = 'LONG') => stoppedOut({ type, fill: { entry: 100, exit: 99, closedAt: 1, ...fill } });
  assert.deepEqual([out({ stop: 99 }), out({ stop: 99, exit: 98.9 }), out({ stop: 99, by: 'sl', exit: 98.99 })], [true, true, true]);
  assert.equal(out({}), false, 'stop yazmıyor: -1R tek başına kanıt değil');
  assert.equal(out({ stop: 99, exit: 99.3 }), false, 'elle kapatılmış');
  assert.equal(out({ stop: 100, exit: 100, by: 'sl' }), false, 'girişe çekilmiş');
  assert.equal(out({ first: { stop: 99 }, stop: 99.6, exit: 99.6, by: 'sl' }), false, 'yolda taşınmış');
  assert.equal(out({ first: { stop: 99 }, stop: 99, by: 'sl' }), true);
  assert.equal(out({ stop: 101, exit: 101 }, 'SHORT'), true);
});

test('Stop sonrası hedef: kapanıştan sonra, girişten sonraki 12 saat içinde; TP ile referans ayrı sayılır', () => {
  const later = (n: number) => Array.from({ length: n }, () => 99.5);
  const hits = (t: Trade) => { const s = afterStop([t])!; return [s.tp, s.ref, s.skipped]; };
  const none = { late: 0, wait: 0, unsure: 0 };
  // 3. mumda stop, sonra 103'e gider: fitil de geçilmiş olabilir, yine sayılır
  const back = bars([99.8, 99.4, 98.2, 97.8, 100, 103.2]);
  for (const short of [false, true]) {
    assert.deepEqual(hits(stopped(back, 3, { target: 103 }, 103, short)), [{ hit: 1, total: 1 }, { hit: 1, total: 1 }, none]);
    assert.deepEqual(hits(stopped(back, 3, { target: 105 }, 103, short)), [{ hit: 0, total: 1 }, { hit: 1, total: 1 }, none], 'TP uzakta, referans yakında');
  }
  assert.deepEqual(hits(stopped(back, 3, {}, null)), [{ hit: 0, total: 0 }, { hit: 0, total: 0 }, none], 'hedefi bilinmeyen ikisine de girmez');
  // Emirdeki ilk TP kapanıştakinin önündedir
  assert.deepEqual(hits(stopped(back, 3, { target: 110, first: { stop: 99, target: 103 } }, null))[0], { hit: 1, total: 1 });
  // Stoptan önce görülen hedef sayılmaz; stopun mumunda görülenin sırası bilinmez
  assert.deepEqual(hits(stopped(bars([103.5, 99, 98.5, 98.6]), 3))[1], { hit: 0, total: 1 });
  const same = bars([99.8, 99.4, 98.2, 98.4]).map((b, i) => (i === 3 ? { ...b, h: 103.4 } : b));
  assert.deepEqual(hits(stopped(same, 3)), [{ hit: 0, total: 0 }, { hit: 0, total: 0 }, { ...none, unsure: 1 }]);
  // 12. saatin son mumu dahil, sonrası değil
  const arrive = (n: number) => bars([98.9, ...later(n - 2), 103.2]);
  assert.deepEqual([hits(stopped(arrive(AFTER_BARS), 1))[1], hits(stopped(arrive(AFTER_BARS + 1), 1))[1]], [{ hit: 1, total: 1 }, { hit: 0, total: 1 }]);
  // Pencereden sonra stop olan ve süresi dolmamış işlem dışarıda
  assert.deepEqual(hits(stopped(bars([...later(AFTER_BARS + 5), 98.5, 104]), AFTER_BARS + 6))[2], { ...none, late: 1 });
  assert.deepEqual(hits(stopped(bars([98.9, 99.2], 20), 1))[2], { ...none, wait: 1 });
  assert.equal(afterStop([trade(null), stopped(back, 3, { exit: 99.6 })]), null, 'stop olan yok');
  // Fiyat kaydı olmayan stop da sayılır ama ölçülemez
  assert.deepEqual(afterStop([{ ...stopped(back, 3), market: undefined }])!.skipped, { ...none, wait: 1 });
});

test('Gövde ve fitil stopu: aynı giriş ve hedef, her stop kendi riskiyle; kurtarılan işlem ayrı örneklemdedir', () => {
  const until = at(4) + 200 * M5;
  const make = (closes: number[], goal: number, edge = { body: 99, wick: 98 }, short = false): StopCase =>
    short ? { bars: flip(bars(closes)), entered: 0, entry: 100, short, edge: { body: 200 - edge.body, wick: 200 - edge.wick }, goal: 200 - goal, until } : { bars: bars(closes), entered: 0, entry: 100, short, edge, goal, until };
  for (const short of [false, true]) {
    // Önce 99, sonra 98'e değmeden 104
    const saved = stopTest([make([99.5, 98.6, 101, 104.1], 104, undefined, short)]);
    assert.deepEqual([saved.n, saved.body!.perTrade, saved.wick!.perTrade, saved.narrow, saved.cut, saved.saved], [1, -1, 2, 0, 1, 1]);
    // Hedef 103: fitille 1.5R, ortak kıyasa girmez; fiyat yolu sorusunda kalır
    const narrow = stopTest([make([99.5, 98.6, 101, 103.1], 103, undefined, short)]);
    assert.deepEqual([narrow.n, narrow.body, narrow.narrow, narrow.cut, narrow.saved], [0, null, 1, 1, 1]);
    // Fitil de geçilir, hedef sonra gelir: fitil kurtarmamıştır
    const both = stopTest([make([98.6, 97.8, 101, 104.1], 104, undefined, short)]);
    assert.deepEqual([both.body!.perTrade, both.wick!.perTrade, both.cut, both.saved], [-1, -1, 1, 0]);
  }
  // Aynı seviyedeki gövde ve fitil kurtarılan işlem üretemez
  assert.deepEqual((({ cut, saved }) => [cut, saved])(stopTest([make([98.6, 101, 104.1], 104, { body: 99, wick: 99 })])), [0, 0]);
  // Hedef ile stop aynı mumda: sonucu belli değildir, iki yönde de
  const reach = (c: StopCase, k: number, to: number): StopCase => ({ ...c, bars: c.bars.map((b, i) => (i !== k ? b : c.short ? { ...b, l: 200 - to } : { ...b, h: to })) });
  for (const short of [false, true]) {
    const wild = reach(make([99.8, 98.6, 101], 104, undefined, short), 2, 104.5);
    assert.deepEqual((({ n, unsure }) => [n, unsure])(stopTest([wild])), [0, 1]);
    // Gövde stopu daha önce değmiş, fitil stopu ile hedef aynı mumda: gövdenin sonucu belli, fitilinki değil. Kıyasa da kurtarılana da girmez
    const late = stopTest([reach(make([98.6, 98.4, 97.8, 101], 104, undefined, short), 3, 104.5)]);
    assert.deepEqual([late.n, late.unsure, late.cut, late.saved], [0, 1, 0, 0]);
  }
  // Hafta kapanırken ikisine de varılmadıysa o anki yeri, her stopun kendi riskiyle
  const time = stopTest([make([100.5, 101], 104)]);
  assert.deepEqual([time.body!.perTrade, time.wick!.perTrade], [1, 0.5]);
  const run = stopTest([make([98.6, 101, 104.1], 104), make([101, 104.1], 104), make([98.6, 97.5], 104)]);
  assert.deepEqual([run.n, run.body, run.wick], [3, { wins: 1, avgWin: 4, perTrade: 0.666667, drawdown: 1 }, { wins: 2, avgWin: 2, perTrade: 1, drawdown: 1 }]);
  // Tynn referansı fiyattan uydurulmaz: yazılmamış işlem kıyasa girmez
  assert.deepEqual(stopCases([stopped(bars([98.9, 104]), 1, { target: 104 })]), []);
});
