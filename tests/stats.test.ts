import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakevenWinRate, breakevenWinRateOf, recentR } from '../src/lib/stats';
import { edgeOfTrades } from '../src/lib/edgeStats';
import { NOW, DAY, trade } from './fixtures';
import type { Trade } from '../src/types';

const t = (rr: number, p: Partial<Trade> = {}) => trade({ status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', rr, ...p });

test('son 7 / 30 gün: "şimdi"ye göre, sınır dahil', () => {
  const list = [t(3, { createdAt: NOW - DAY }), t(-1, { createdAt: NOW - 7 * DAY }), t(-2, { createdAt: NOW - 7 * DAY - 1 }), t(2, { createdAt: NOW - 29 * DAY }), t(5, { createdAt: NOW - 40 * DAY })];
  assert.deepEqual(recentR(list, 7, NOW), { r: 2, n: 2 });
  assert.deepEqual(recentR(list, 30, NOW), { r: 2, n: 4 });
  assert.deepEqual(recentR([], 7, NOW), { r: 0, n: 0 });
  // Kayan nokta artığı "0R" yerine "-0R" yazdırmasın; geçersiz R sıfır
  assert.deepEqual(recentR([t(0.7, { createdAt: NOW }), t(-0.4, { createdAt: NOW }), t(-0.3, { createdAt: NOW }), t(Number.NaN, { createdAt: NOW })], 7, NOW), { r: 0, n: 4 });
});

test('başabaş kazanma oranı: BE paydada, beklenti 0 iken kazanma oranına eşit', () => {
  // 2 kazanç (3R), 4 kayıp (-1R), 2 BE: 1 ÷ (3 + 1) × 6/8 = %18.75
  assert.equal(breakevenWinRateOf([t(3), t(3), t(-1), t(-1), t(-1), t(-1), t(0), t(0)])!.toFixed(2), '18.75');
  const flat = [t(2), t(-1), t(-1), t(0)];
  assert.equal(edgeOfTrades(flat).expectancy, 0);
  assert.equal(breakevenWinRateOf(flat)!.toFixed(6), edgeOfTrades(flat).winRate.toFixed(6));
  // Kazanç ya da kayıp yoksa tanımsız
  assert.equal(breakevenWinRateOf([t(2), t(0)]), null);
  assert.equal(breakevenWinRateOf([]), null);
  // Ortalama kayıp eksi ya da artı verilse de aynı
  assert.equal(breakevenWinRate(2, 4, 8, 3, -1), breakevenWinRate(2, 4, 8, 3, 1));
});

test('başabaş oranında beklenti sıfırdır (rastgele listeler)', () => {
  let seed = 31;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 20; k++) {
    const list = Array.from({ length: 40 }, () => t([-1, -1, 0, 1.5 + rnd() * 2][Math.floor(rnd() * 4)]));
    const e = edgeOfTrades(list);
    const be = breakevenWinRateOf(list);
    if (be === null) continue;
    const need = (be / 100) * e.n; // başabaş için gereken kazanç sayısı
    assert.ok(Math.abs(need * e.avgWin + (e.wins + e.losses - need) * e.avgLoss) < 1e-4);
  }
});
