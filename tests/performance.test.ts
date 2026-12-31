import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avgROf, BREAKDOWN_KEYS, computeBreakdowns, equityCurve, winRateOf } from '../src/lib/performance';
import { guideValues, monotonePath } from '../src/lib/curve';
import { trade, NOW, DAY } from './fixtures';
import type { Trade } from '../src/types';

const t = (rr: number, at: number, p: Partial<Trade> = {}) =>
  trade({ status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', rr, createdAt: at, ...p });

test('R eğrisi: saklanma sırasından bağımsız, kapanış sırasıyla birikir; zirveden uzaklık her noktada', () => {
  const list = [t(-1, NOW, { id: 'c' }), t(2, NOW - 2 * DAY, { id: 'a' }), t(1, NOW - DAY, { id: 'b' }), t(0.5, NOW + DAY, { id: 'd' })];
  const c = equityCurve(list);
  assert.deepEqual(c.map((p) => p.trade.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(c.map((p) => p.cum), [2, 3, 2, 2.5]);
  assert.deepEqual(c.map((p) => p.drawdown), [0, 0, -1, -0.5]);
  assert.deepEqual(equityCurve([]), []);
});

test('R eğrisi: kayan nokta artığı birikmez, geçersiz R nokta olmaz', () => {
  const c = equityCurve([t(0.7, NOW), t(-0.4, NOW + 1), t(-0.3, NOW + 2), t(Number.NaN, NOW + 3)]);
  assert.deepEqual(c.map((p) => p.cum), [0.7, 0.3, 0]);
});

test('kırılımlar formdaki girdilerle birebir ve yalnızca onlar', () => {
  assert.deepEqual(BREAKDOWN_KEYS, ['trend', 'direction', 'session', 'asset', 'hour']);
});

test('pariteler tek biçimde gruplanır, sıralama net R azalan (eşitse ada göre)', () => {
  const b = computeBreakdowns([t(2, NOW, { asset: 'xau/usd' }), t(1, NOW, { asset: 'XAUUSD' }), t(0, NOW, { asset: 'GBPUSD' }), t(4, NOW, { asset: 'EURUSD' }), t(-1, NOW, { asset: 'EURUSD' })]).asset;
  assert.deepEqual(b.rows.map((r) => [r.label, r.netR, r.n, r.wins, r.losses]), [['EURUSD', 3, 2, 1, 1], ['XAUUSD', 3, 2, 2, 0], ['GBPUSD', 0, 1, 0, 0]]);
  assert.equal(winRateOf(b.rows[0]), 50);
  assert.equal(avgROf(b.rows[0]), 1.5);
});

test('boş alan satır açmaz, sayısı ayrı tutulur; giriş saati işlem gününün akışıyla dizilir', () => {
  const b = computeBreakdowns([
    t(2, NOW, { session: 'NY', trend: 'Reversal', entryNy: '07:30' }),
    t(-1, NOW, { entryNy: '19:15' }),
    t(1, NOW, { session: 'NY', entryNy: '07:05', type: 'SHORT' }),
    t(4, NOW, { session: 'NY', sweepTime: '05:10' }), // eski kayıt: giriş saati yok
  ]);
  assert.deepEqual(b.session.rows.map((r) => [r.label, r.n, r.netR]), [['NY', 3, 7]]);
  assert.equal(b.session.missing, 1);
  assert.deepEqual(b.hour.rows.map((r) => [r.label, r.n, r.netR]), [['19:00–20:00', 1, -1], ['07:00–08:00', 2, 3]]);
  assert.equal(b.hour.missing, 1);
  assert.deepEqual(b.trend.rows.map((r) => [r.label, r.n]), [['Reversal', 1]]);
  assert.deepEqual(b.direction.rows.map((r) => [r.label, r.n]).sort(), [['Long', 3], ['Short', 1]]);
});

test('her kırılım bütünü böler: satırlar + boşlar = tüm işlemler, R toplamı korunur', () => {
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
  const list = Array.from({ length: 180 }, (_, i) =>
    t(Math.round((rnd() * 5 - 1.5) * 10) / 10, NOW - i * DAY, { asset: pick(['EURUSD', 'XAUUSD', 'eur/usd']), type: pick(['LONG', 'SHORT']), session: pick(['LON', 'NY', undefined as never]), trend: pick(['Reversal', 'Continuation', '']), entryNy: pick(['05:20', '19:05', undefined as never]) }));
  const total = list.reduce((s, x) => s + x.rr, 0);
  const b = computeBreakdowns(list);
  for (const k of BREAKDOWN_KEYS) {
    assert.equal(b[k].rows.reduce((s, r) => s + r.n, 0) + b[k].missing, list.length, k);
    assert.equal(new Set(b[k].rows.flatMap((r) => r.trades.map((x) => x.id))).size, list.length - b[k].missing, `${k}: işlem iki satıra girmez`);
    if (!b[k].missing) assert.ok(Math.abs(b[k].rows.reduce((s, r) => s + r.netR, 0) - total) < 1e-6, k);
    for (const r of b[k].rows) assert.ok(r.wins + r.losses <= r.n);
  }
});

test('boş satırda oranlar sıfır', () => {
  assert.equal(avgROf({ netR: 3, n: 0 }), 0);
  assert.equal(winRateOf({ wins: 0, n: 0 }), 0);
});

test('eğri yolu: noktalardan geçer, olmayan tepe ya da dip çizmez', () => {
  const p = [{ x: 0, y: 50 }, { x: 10, y: 20 }, { x: 20, y: 20 }, { x: 30, y: 45 }, { x: 40, y: 0 }];
  const nums = (monotonePath(p).match(/-?\d+(\.\d+)?/g) || []).map(Number);
  // M x,y ardından her parça: iki denetim noktası + uç
  assert.equal(nums.length, 2 + 6 * (p.length - 1));
  for (let i = 0; i < p.length - 1; i++) {
    const [, y1, , y2, x3, y3] = nums.slice(2 + 6 * i, 8 + 6 * i);
    assert.deepEqual([x3, y3], [p[i + 1].x, p[i + 1].y]);
    const lo = Math.min(p[i].y, p[i + 1].y);
    const hi = Math.max(p[i].y, p[i + 1].y);
    for (const y of [y1, y2]) assert.ok(y >= lo - 0.01 && y <= hi + 0.01, `parça ${i}: ${y} [${lo}, ${hi}]`);
  }
  assert.equal(monotonePath([]), '');
  assert.equal(monotonePath([{ x: 1, y: 2 }]), 'M1,2');
});

test('kılavuz çizgileri: yuvarlak değerler, en çok 5 çizgi, sıfır her zaman tam', () => {
  assert.deepEqual(guideValues(0, 28.4), [0, 10, 20]);
  assert.deepEqual(guideValues(-2, 6), [-2, 0, 2, 4, 6]);
  // İşlem başı R'nin dar aralığı: yalnızca 0R yazıp ölçeksiz kalmaz
  assert.deepEqual([guideValues(0, 0.31), guideValues(-0.32, 0.4)], [[0, 0.1, 0.2, 0.3], [-0.2, 0, 0.2, 0.4]]);
  for (const [lo, hi] of [[-3.1, 0.4], [0, 1], [-1, 450], [-12.5, 13]]) {
    const g = guideValues(lo, hi);
    assert.ok(g.length >= 1 && g.length <= 5, `${lo}…${hi}: ${g}`);
    assert.ok(g.every((v) => v >= lo - 1e-9 && v <= hi + 1e-9));
  }
});
