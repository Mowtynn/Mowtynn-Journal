import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeDayOrder, rollingExpectancy, periodStats, groupStats } from '../src/lib/edgeAnalytics';
import { daysFromTrades, simulateChallenge, type SimPlan } from '../src/lib/challengeSim';
import { nyInputToTs } from '../src/lib/tradingTime';
import { trade } from './fixtures';

const ny = (s: string) => nyInputToTs(s)!;
const W = (createdAt: number, rr = 2) => trade({ status: 'WIN', rr, createdAt });
const L = (createdAt: number) => trade({ status: 'LOSS', rr: -1, createdAt });
const B = (createdAt: number) => trade({ status: 'BREAKEVEN', rr: 0, createdAt });

test('günün işlem sırası: 1., stop/BE sonrası 2., kazanç sonrası 2., 3+', () => {
  const list = [
    // Gün 1: L, W, W → ilk L, stop sonrası W, sonra W
    L(ny('2026-11-02T09:00')), W(ny('2026-11-02T10:00')), W(ny('2026-11-02T11:00'), 3),
    // Gün 2: W, L → kazanç sonrası L
    W(ny('2026-11-03T09:30')), L(ny('2026-11-03T10:30')),
    // Gün 3: BE, L → BE stop sayılır
    B(ny('2026-11-04T09:00')), L(ny('2026-11-04T09:45')),
    // Gün 4: tek işlem
    W(ny('2026-11-05T09:00')),
  ];
  // Sıra girdiden bağımsız (giriş zamanı)
  const d = computeDayOrder([...list].reverse());
  assert.equal(d.days, 4);
  assert.equal(d.multiDays, 3);
  assert.equal(d.first.n, 4);
  assert.equal(d.first.wins, 2);
  assert.equal(d.first.netR, 3); // -1 + 2 + 0 + 2
  assert.equal(d.afterStop.n, 2);
  assert.equal(d.afterStop.netR, 1); // +2 -1
  assert.equal(d.afterWin.n, 1);
  assert.equal(d.afterWin.netR, -1);
  assert.equal(d.later.n, 1);
  assert.equal(d.later.netR, 3);
  // Toplam korunur
  const all = d.first.netR + d.afterStop.netR + d.afterWin.netR + d.later.netR;
  assert.equal(all, groupStats(list).netR);
});

test('groupStats: WR, ortalama kazanç/kayıp, boş liste', () => {
  const g = groupStats([W(1, 2), W(2, 3), L(3), B(4)]);
  assert.equal(g.n, 4);
  assert.equal(g.wr, 50);
  assert.equal(g.avgWin, 2.5);
  assert.equal(g.avgLoss, -1);
  assert.equal(g.avgR, 1);
  const e = groupStats([]);
  assert.equal(e.n, 0);
  assert.equal(e.avgR, 0);
  assert.ok(Number.isFinite(e.wr));
});

test('kayan beklenti: pencere dolana kadar kısmi, sonra son N', () => {
  const base = ny('2026-11-02T09:00');
  const list = [W(base, 2), L(base + 1), L(base + 2), W(base + 3, 4), L(base + 4)];
  const { points, overall } = rollingExpectancy(list, 3);
  assert.equal(points.length, 5);
  assert.deepEqual(points.map((p) => p.partial), [true, true, false, false, false]);
  assert.equal(points[0].value, 2);
  assert.equal(points[1].value, 0.5);
  assert.equal(points[2].value, 0); // 2-1-1
  assert.equal(points[3].value, round((-1 - 1 + 4) / 3));
  assert.equal(points[4].value, round((-1 + 4 - 1) / 3));
  assert.equal(overall, 0.6);
  assert.deepEqual(rollingExpectancy([], 20), { points: [], overall: 0 });
});
const round = (v: number) => Math.round(v * 1e6) / 1e6;

test('dönem istatistikleri: uçlar dahil, ters aralık, boş uç', () => {
  const list = [
    W(ny('2026-10-31T09:00')), L(ny('2026-11-01T09:00')), W(ny('2026-11-15T09:00'), 3), L(ny('2026-11-30T23:00')), W(ny('2026-12-01T09:00')),
  ];
  const nov = periodStats(list, '2026-11-01', '2026-11-30');
  assert.equal(nov.n, 3);
  assert.equal(nov.netR, 1);
  assert.equal(nov.days, 3);
  assert.deepEqual(periodStats(list, '2026-11-30', '2026-11-01').n, 3);
  assert.equal(periodStats(list, '2026-11-15', '').n, 3);
  assert.equal(periodStats(list, '', '').n, 5);
  assert.equal(periodStats(list, '2027-01-01', '2027-01-31').n, 0);
});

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
