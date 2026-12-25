import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { adverseMoves, edgeSources, leftSummary, targetTest } from '../src/lib/market/insights';

import type { MarketRecord } from '../src/lib/market/read';
import { packCandles } from '../src/lib/market/series';
import { leftRows, planOf, reasonText, stepsOf } from '../src/lib/market/steps';

/** 28 Aralık 2026 Pazartesi, New York saatiyle */
const at = (h: number, m = 0) => Date.UTC(2026, 11, 28, h + 5, m);
let n = 0;
const trade = (record: Partial<MarketRecord> | null, t: Partial<Trade> = {}): Trade => ({
  id: `t${n++}`, asset: 'EURUSD', type: 'SHORT', rr: 2, status: 'WIN', notes: '', screenshot: null, createdAt: at(4), entryNy: '04:00', ...t,
  ...(record ? { market: JSON.stringify({ v: 3, key: '', next: 0, at: at(4), out: at(8), entry: 1, exit: 1, stop: 1, bars: packCandles([], 1e-5), ema: [1, 1], levels: [], asia: null, gaps: [], smt: null, reason: null, plan: null, dir: null, run: null, left: null, ...record }) } : {}),
});
const zone = (tf: '4H' | 'Daily' | 'Weekly') => ({ tf, from: 0, high: 2, low: 1, touchedAt: at(3) });
const swept = { group: 'AS', side: 'high', at: at(2, 5) } as const;
const goal = { group: 'AS', side: 'low', price: 1 } as const;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('Kural Kontrolü: süpürme, giriş sebebi ve 5M onay; üçü de tamsa modele uygun', () => {
  const full = trade({ gaps: [zone('4H'), zone('Daily')], reason: '4H FVG', plan: { swept, goal, turn: at(3, 40) } });
  assert.deepEqual(stepsOf(full)!.map((s) => [s.label, s.ok, s.value]), [['Sweep', true, 'Asia High 02:05'], ['Giriş Sebebi', true, '4H ve Daily FVG'], ['5M Onay', true, '03:40']]);
  assert.equal(planOf(full), true);
  assert.equal(planOf({ ...full, onPlan: false }), false, 'elle verilen cevap geçerlidir');
  const bare = trade({ plan: { swept: null, goal: null, turn: null } });
  assert.deepEqual(stepsOf(bare)!.map((s) => [s.ok, s.value]), [[false, 'Yok'], [false, 'Yok'], [false, 'Yok']]);
  const late = trade({ reason: 'SMT Sweep', smt: { from: 0, fromPrice: 1, to: 1, toPrice: 1, against: 'DXY' }, plan: { swept, goal: null, turn: null }, left: { exit: null, entry: { r: 1, by: 'stop', at: at(4, 25) } } });
  assert.deepEqual(stepsOf(late)!.map((s) => [s.ok, s.value]), [[false, 'Asia High, Karşı Uç Alınmış'], [true, 'SMT Sweep, DXY'], [false, '04:25, Girişten Sonra']]);
  assert.equal(planOf(late), false);
  // Continuation işleminde süpürme aranmaz, varsa yazılır
  assert.deepEqual([stepsOf({ ...bare, trend: 'Continuation' })!.map((s) => s.key), stepsOf({ ...full, trend: 'Continuation' })!.length], [['reason', 'turn'], 3]);
  assert.equal(planOf({ ...late, trend: 'Continuation', market: late.market!.replace('"turn":null', `"turn":${at(3, 50)}`) }), true);
  // Fiyat kaydı yoksa bilinmez, haftalıkta sorulur
  assert.deepEqual([stepsOf(trade(null)), planOf(trade(null)), planOf(trade(null, { onPlan: true }))], [null, undefined, true]);
});

test('Giriş sebebinin yazısı: değilen bölgeler, SMT’nin eşi; elle düzeltilen önce gelir', () => {
  assert.equal(reasonText(trade({ gaps: [zone('4H'), zone('Daily'), zone('Weekly')], reason: '4H FVG' })), '4H, Daily ve Weekly FVG');
  assert.equal(reasonText(trade({ gaps: [zone('Weekly')], reason: 'Weekly FVG' })), 'Weekly FVG');
  assert.equal(reasonText(trade({ gaps: [zone('4H')], reason: '4H FVG' }, { reason: 'SMT Sweep' })), 'SMT Sweep');
  assert.equal(reasonText(trade(null, { level: 'FVG' })), '4H FVG', 'eski işaret');
  assert.equal(reasonText(trade({})), '');
});

test('Masada kalan R satırları: ne kadar, ne oldu', () => {
  const show = (left: MarketRecord['left']) => leftRows(trade({ left }))!.map((x) => [x.label, x.amount, x.text]);
  assert.deepEqual(show({ exit: { r: 2.01, by: 'target', at: at(12) }, entry: { r: -3.61, by: 'small', at: at(4, 25) } }), [
    ['Erken Kapama', '2R Masada', 'Kapattıktan 4 saat sonra hedefe gitti.'],
    ['Erken Giriş', '3.6R Kazandırdı', 'Onay girişten 25 dakika sonra geldi, hedefe 2R kalmamıştı.'],
  ]);
  assert.deepEqual(show({ exit: { r: -2.8, by: 'stop', at: at(9, 10) }, entry: { r: 3.5, by: 'target', at: at(6) } }), [
    ['Erken Kapama', '2.8R Korudun', 'Kapattıktan 70 dakika sonra stopa döndü.'],
    ['Erken Giriş', '3.5R Masada', 'Onay girişten 2 saat sonra geldi, o giriş hedefe gitti.'],
  ]);
  assert.deepEqual(show({ exit: { r: 0.02, by: 'time' }, entry: { r: 1, by: 'none' } }).map((x) => x[1]), ['Fark Yok', '1R Masada']);
  assert.deepEqual(show({ exit: null, entry: null }), []);
  assert.equal(leftRows(trade({ left: null })), null);
});

test('Masada kalan R toplamı: iki yan ayrı, net ve gerçek sonuç birlikte', () => {
  const list = [
    trade({ left: { exit: { r: 2, by: 'target' }, entry: { r: -3, by: 'small' } } }),
    trade({ left: { exit: { r: -1.5, by: 'stop' }, entry: null } }),
    trade({ left: { exit: { r: 6, by: 'target' }, entry: null } }),
    trade({ left: { exit: null, entry: { r: 0, by: 'stop' } } }),
    trade({}), trade(null),
  ];
  const s = leftSummary(list)!;
  assert.deepEqual([s.n, s.exit.n, s.entry.n], [4, 3, 2]);
  assert.deepEqual([s.exit.left.r, s.exit.saved.r, s.entry.left.r, s.entry.saved.r, s.own, s.net], [8, 1.5, 0, 3, 8, 3.5]);
  assert.deepEqual(s.exit.left.trades.map((t) => t.id), [list[2].id, list[0].id], 'büyükten küçüğe');
  assert.equal(leftSummary([trade({}), trade(null)]), null);
});

test('İşlem başı kazancın kaynağı: piyasanın gidişi, seçilen an ve yön, çıkışlar', () => {
  const list = [
    trade({ run: { best: 4, end: null, rand: [0, 0, 0.1, 0, 0] } }, { rr: 3 }),
    trade({ run: { best: 0.5, end: null, rand: [0, 0, -0.1, 0, 0] } }, { rr: -1, status: 'LOSS' }),
    trade({ run: { best: 1.5, end: 0.4, rand: [0, 0, 0.3, 0, 0] } }, { rr: 1 }),
    trade({ run: { best: 3, end: null } }, { rr: 9 }),
  ];
  const s = edgeSources(list)!;
  assert.equal(s.n, 3, 'rastgele kıyası olmayan sayılmaz');
  near(s.drift, 0.1);
  near(s.pick, (2 - 1 + 0.4) / 3 - 0.1);
  near(s.exits, 1 - (2 - 1 + 0.4) / 3);
  near(s.drift + s.pick + s.exits, s.total);
  assert.equal(edgeSources([list[3]]), null);
  const two = targetTest(list)!.rows[2];
  near(two.random!, 0.1);
  assert.equal(targetTest([list[3]])!.rows[2].random, null);
});

test('Kazananların ters gidişi: ortanca ve %80', () => {
  const list = [0.9, 0.1, 0.5, 0.3, 1.2].map((worst) => trade({ run: { best: 3, end: null, worst } })).concat(trade({ run: { best: 0, end: null, worst: 1 } }, { rr: -1 }), trade({ run: { best: 3, end: null } }));
  assert.deepEqual(adverseMoves(list), { worst: [0.1, 0.3, 0.5, 0.9, 1], median: 0.5, most: 0.9 });
  assert.equal(adverseMoves([trade(null)]), null);
});
