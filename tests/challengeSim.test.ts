import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysFromTrades, simulateChallenge, type SimPlan } from '../src/lib/challengeSim';
import { nyInputToTs } from '../src/lib/tradingTime';
import { trade } from './fixtures';

const ny = (s: string) => nyInputToTs(s)!;
const W = (createdAt: number, rr = 2) => trade({ status: 'WIN', rr, createdAt });
const L = (createdAt: number) => trade({ status: 'LOSS', rr: -1, createdAt });
const plan = (p: Partial<SimPlan> = {}): SimPlan => ({
  riskPct: 1, target1: 8, target2: null, maxDd: 10, dailyDd: null, trailing: false, maxDays: 250, ...p,
});

test('challenge sim: günleri bütün örnekler, deterministik, oranlar toplamı 1', () => {
  const list = [
    W(ny('2026-11-02T09:00')), L(ny('2026-11-02T10:00')),
    L(ny('2026-11-03T09:00')),
    W(ny('2026-11-04T09:00'), 3),
    L(ny('2026-11-05T09:00')), L(ny('2026-11-05T10:00')),
  ];
  const days = daysFromTrades(list);
  assert.deepEqual(days.map((d) => d.length), [2, 1, 1, 2]);
  const a = simulateChallenge(days, plan(), 2000)!;
  const b = simulateChallenge(days, plan(), 2000)!;
  assert.deepEqual(a, b);
  const sum = a.pass + a.failMax + a.failDaily + a.timeout;
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.equal(a.basis.trades, 6);
  assert.equal(a.basis.days, 4);
  assert.ok(a.pass > 0 && a.pass < 1);
});

test('challenge sim: kesin sonuçlar ve kurallar', () => {
  // Hep kazanan: her zaman geçer, düşüş yok
  const win = [[2]];
  const r = simulateChallenge(win, plan({ riskPct: 1, target1: 8 }))!;
  assert.equal(r.pass, 1);
  assert.equal(r.medianDays, 4);
  assert.equal(r.medianTrades, 4);
  assert.equal(r.ddP95, 0);
  // İki aşama: 8 + 5 → 4 gün + 3 gün
  const two = simulateChallenge(win, plan({ target2: 5 }))!;
  assert.equal(two.pass, 1);
  assert.equal(two.phase1, 1);
  assert.equal(two.medianDays, 7);
  // Hep kaybeden: azami düşüşten kalır
  const lose = simulateChallenge([[-1]], plan({ riskPct: 2, maxDd: 10 }))!;
  assert.equal(lose.failMax, 1);
  // Günlük sınır: günde 3 kayıp, %2 risk, günlük %5 → günlük sınırdan kalır
  const daily = simulateChallenge([[-1, -1, -1]], plan({ riskPct: 2, dailyDd: 5 }))!;
  assert.equal(daily.failDaily, 1);
  // Takipli düşüş: +4, -1 x5 → statikte (10) geçmez/kalmaz, takipli (5) kalır
  const seq = [[4], [-1], [-1], [-1], [-1], [-1]];
  const t = simulateChallenge(seq, plan({ target1: 100, maxDd: 5, trailing: true, maxDays: 6 }), 500)!;
  const s = simulateChallenge(seq, plan({ target1: 100, maxDd: 5, trailing: false, maxDays: 6 }), 500)!;
  assert.ok(t.failMax >= s.failMax);
  // Süre: kazanç yok kayıp yok → süre dolar
  const flat = simulateChallenge([[0]], plan({ maxDays: 30 }))!;
  assert.equal(flat.timeout, 1);
  // Geçersiz plan / boş veri
  assert.equal(simulateChallenge([], plan()), null);
  assert.equal(simulateChallenge(win, plan({ riskPct: 0 })), null);
});
