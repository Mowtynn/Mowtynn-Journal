import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { afterStop, stoppedOut } from '../src/lib/market/afterStop';
import type { Candle } from '../src/lib/market/levels';
import { AFTER_BARS } from '../src/lib/market/model';
import { M5, packCandles } from '../src/lib/market/series';
import { at, trade } from './priced';

/** Stoptan sonrası. Fiyatlar uydurma */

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
  const mirrored = { ...f, entry: m(f.entry), exit: m(f.exit), stop: f.stop === undefined ? undefined : m(f.stop), ...(f.target ? { target: m(f.target) } : {}), ...(f.first ? { first: { ...(f.first.stop ? { stop: m(f.first.stop) } : {}), ...(f.first.target ? { target: m(f.first.target) } : {}) } } : {}) } as Fill;
  return trade(
    { entry: mirrored.entry, exit: mirrored.exit, stop: mirrored.stop ?? null, out: f.closedAt, bars: packCandles(short ? flip(list) : list, 0.01), plan: { goal: goal === null ? null : { group: 'AS', side: short ? 'low' : 'high', price: m(goal) } } },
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
  const planned = (target: number, more: Partial<Fill> = {}): Partial<Fill> => ({ first: { stop: 99, target }, ...more });
  const none = { late: 0, wait: 0, unsure: 0 };
  // 3. mumda stop, sonra 103'e gider: fitil de geçilmiş olabilir, yine sayılır
  const back = bars([99.8, 99.4, 98.2, 97.8, 100, 103.2]);
  for (const short of [false, true]) {
    assert.deepEqual(hits(stopped(back, 3, planned(103), 103, short)), [{ hit: 1, total: 1 }, { hit: 1, total: 1 }, none]);
    assert.deepEqual(hits(stopped(back, 3, planned(105), 103, short)), [{ hit: 0, total: 1 }, { hit: 1, total: 1 }, none], 'TP uzakta, referans yakında');
  }
  assert.deepEqual(hits(stopped(back, 3, {}, null)), [{ hit: 0, total: 0 }, { hit: 0, total: 0 }, none], 'hedefi bilinmeyen ikisine de girmez');
  // Kapanışta yazan TP ilk emir değildir: yakın da uzak da olsa oranı ne kurar ne değiştirir; ters yandaki TP de sayılmaz
  const own = (fill: Partial<Fill>) => { const s = afterStop([stopped(back, 3, fill, null)])!; return [s.tp, s.noTp]; };
  assert.deepEqual([own({ target: 103 }), own(planned(103, { target: 110 })), own({ first: { stop: 99 }, target: 103 }), own(planned(98))], [[{ hit: 0, total: 0 }, 1], [{ hit: 1, total: 1 }, 0], [{ hit: 0, total: 0 }, 1], [{ hit: 0, total: 0 }, 1]]);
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
