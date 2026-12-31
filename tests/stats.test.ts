import { test } from 'node:test';
import assert from 'node:assert/strict';
import { breakevenWinRateOf, recentR } from '../src/lib/stats';
import { edgeOfTrades } from '../src/lib/edgeStats';
import { NOW, trade } from './fixtures';
import { entryTimestamp } from '../src/lib/tradingTime';
import type { Trade } from '../src/types';

const t = (rr: number, p: Partial<Trade> = {}) => trade({ status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', rr, ...p });

test('son 7 / 30 gün: bugün dahil takvim günleri, günün başından', () => {
  const now = Date.parse('2026-12-23T09:00:00Z');
  const on = (day: string, rr: number, clock = '16:00') => t(rr, { createdAt: entryTimestamp(day, clock)! });
  const list = [on('2026-12-23', 3), on('2026-12-17', -1), on('2026-12-16', -2, '15:59'), on('2026-11-24', 2), on('2026-11-23', 5)];
  assert.deepEqual(recentR(list, 7, now), { r: 2, n: 2 });
  assert.deepEqual(recentR(list, 30, now), { r: 2, n: 4 });
  assert.deepEqual(recentR([], 7, NOW), { r: 0, n: 0 });
  // Kayan nokta artığı "0R" yerine "-0R" yazdırmasın; geçersiz R sıfır
  assert.deepEqual(recentR([t(0.7, { createdAt: NOW }), t(-0.4, { createdAt: NOW }), t(-0.3, { createdAt: NOW }), t(Number.NaN, { createdAt: NOW })], 7, NOW), { r: 0, n: 4 });
});

test('en derin düşüş listenin sırasına bağlı değil: hep kapanış sırasıyla', () => {
  const list = [3, -1, -1, 4, -1].map((rr, i) => t(rr, { createdAt: NOW + i * 86_400_000 }));
  for (const order of [list, [...list].reverse(), [list[2], list[0], list[4], list[1], list[3]]]) {
    assert.equal(edgeOfTrades(order).maxDrawdownR, 2);
    assert.equal(edgeOfTrades(order).netR, 4);
  }
});

test('breakeven kazanma oranı: BE paydada, beklenti 0 iken kazanma oranına eşit', () => {
  // 2 kazanç (3R), 4 kayıp (-1R), 2 BE: 1 ÷ (3 + 1) × 6/8 = %18.75
  assert.equal(breakevenWinRateOf([t(3), t(3), t(-1), t(-1), t(-1), t(-1), t(0), t(0)])!.toFixed(2), '18.75');
  const flat = [t(2), t(-1), t(-1), t(0)];
  assert.equal(edgeOfTrades(flat).expectancy, 0);
  assert.equal(breakevenWinRateOf(flat)!.toFixed(6), edgeOfTrades(flat).winRate.toFixed(6));
  // Kazanç ya da kayıp yoksa tanımsız
  assert.equal(breakevenWinRateOf([t(2), t(0)]), null);
  assert.equal(breakevenWinRateOf([]), null);
  // Girişten kapanan işlemin küçük R'si ortalamalara girmez ama toplama girer: +2, −1, −1, −0.1, +0.1, −0.1 → (3 × 1 + 0.1) ÷ (3 × 6)
  assert.equal(breakevenWinRateOf([t(2), t(-1), t(-1), t(-0.1), t(0.1), t(-0.1)])!.toFixed(4), ((3.1 / 18) * 100).toFixed(4));
});

test('breakeven oranında beklenti sıfırdır (rastgele listeler)', () => {
  let seed = 31;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 20; k++) {
    const list = Array.from({ length: 40 }, () => t([-1, -1, 0, 1.5 + rnd() * 2, 0.1, -0.1][Math.floor(rnd() * 6)]));
    const e = edgeOfTrades(list);
    const be = breakevenWinRateOf(list);
    if (be === null) continue;
    const need = (be / 100) * e.n; // breakeven için gereken kazanç sayısı
    const even = e.netR - e.wins * e.avgWin - e.losses * e.avgLoss;
    assert.ok(Math.abs(need * e.avgWin + (e.wins + e.losses - need) * e.avgLoss + even) < 1e-4);
  }
});
