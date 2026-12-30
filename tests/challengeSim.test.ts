import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysFromTrades, simulateChallenge, type SimPlan } from '../src/lib/challengeSim';
import { formatShare } from '../src/lib/format';
import { nyInputToTs } from '../src/lib/tradingTime';
import { trade } from './fixtures';

const ny = (s: string) => nyInputToTs(s)!;
const W = (createdAt: number, rr = 2) => trade({ status: 'WIN', rr, createdAt });
const L = (createdAt: number) => trade({ status: 'LOSS', rr: -1, createdAt });
const plan = (p: Partial<SimPlan> = {}): SimPlan => ({
  riskPct: 1, target1: 8, target2: null, maxDd: 10, dailyDd: null, trailing: false, maxDays: 250, ...p,
});

test('challenge sim: günleri bütün örnekler, deterministik, sonuçlar denemelerin hepsi', () => {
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
  assert.equal(a.pass + a.failMax + a.failDaily + a.timeout, a.runs, 'payda bütün denemelerdir');
  assert.equal(a.basis.trades, 6);
  assert.equal(a.basis.days, 4);
  assert.ok(a.pass > 0 && a.pass < a.runs);
});

test('challenge sim: kesin sonuçlar ve kurallar', () => {
  // Hep kazanan: her zaman geçer, düşüş yok
  const win = [[2]];
  const r = simulateChallenge(win, plan({ riskPct: 1, target1: 8 }))!;
  assert.equal(r.pass, r.runs);
  assert.equal(r.medianDays, 4);
  assert.equal(r.medianTrades, 4);
  assert.equal(r.ddP95, 0);
  // İki aşama: 8 + 5 → 4 gün + 3 gün
  const two = simulateChallenge(win, plan({ target2: 5 }))!;
  assert.deepEqual([two.pass, two.phase1], [two.runs, two.runs]);
  assert.equal(two.medianDays, 7);
  // Hep kaybeden: azami düşüşten kalır
  const lose = simulateChallenge([[-1]], plan({ riskPct: 2, maxDd: 10 }))!;
  assert.deepEqual([lose.failMax, lose.pass, lose.medianDays, lose.medianTrades], [lose.runs, 0, null, null], 'geçen yoksa ortanca da yok');
  // Günlük sınır: günde 3 kayıp, %2 risk, günlük %5 → günlük sınırdan kalır
  const daily = simulateChallenge([[-1, -1, -1]], plan({ riskPct: 2, dailyDd: 5 }))!;
  assert.equal(daily.failDaily, daily.runs);
  // Takipli düşüş: +4, -1 x5 → statikte (10) geçmez/kalmaz, takipli (5) kalır
  const seq = [[4], [-1], [-1], [-1], [-1], [-1]];
  const t = simulateChallenge(seq, plan({ target1: 100, maxDd: 5, trailing: true, maxDays: 6 }), 500)!;
  const s = simulateChallenge(seq, plan({ target1: 100, maxDd: 5, trailing: false, maxDays: 6 }), 500)!;
  assert.ok(t.failMax >= s.failMax);
  // Süre: kazanç yok kayıp yok → süre dolar
  const flat = simulateChallenge([[0]], plan({ maxDays: 30 }))!;
  assert.deepEqual([flat.timeout, flat.pass, flat.failMax], [flat.runs, 0, 0], 'bitmeyen deneme ne geçmiş ne kalmıştır');
  // Geçersiz plan / boş veri
  assert.equal(simulateChallenge([], plan()), null);
  assert.equal(simulateChallenge(win, plan({ riskPct: 0 })), null);
});

test('challenge sim: az günlük örneklemde kalan denemeler yuvarlanıp kaybolmaz', () => {
  // On üç gün, on dokuz kayıt: kayıp günleri seyrek
  const days = [[2.5], [-1, 3.6], [1.4], [-1, 0, -1], [2.8], [2.1], [3.9], [1.7], [-1], [-1], [2.2, 1.6], [4.4, 2.3], [-1, 1.5]];
  const risks = [0.5, 1, 1.5, 2].map((riskPct) => simulateChallenge(days, plan({ riskPct, maxDays: 365 }))!);
  for (const r of risks) {
    assert.deepEqual([r.runs, r.basis.days, r.basis.trades], [4000, 13, 19]);
    assert.equal(r.pass + r.failMax + r.failDaily + r.timeout, 4000);
    assert.equal(formatShare(r.pass, r.runs) === '%100', r.pass === r.runs, `${r.pass}`);
  }
  assert.ok(risks[3].failMax > risks[1].failMax && risks[3].pass < 4000, 'risk büyüyünce kalan da görünür');
  // Yan yana riskler aynı günleri yaşar
  assert.deepEqual(simulateChallenge(days, plan({ riskPct: 1, maxDays: 365 })), risks[1]);
});

test('pay yüzdesi: %100 yalnızca hepsi, %0 yalnızca hiçbiri', () => {
  const show = (n: number) => formatShare(n, 4000);
  assert.deepEqual([4000, 3999, 3994, 3973, 3900, 2000, 30, 1, 0].map(show), ['%100', '>%99.9', '%99.9', '%99.3', '%98', '%50', '%0.8', '<%0.1', '%0']);
  assert.equal(formatShare(0, 0), '—', 'payda yoksa oran da yok');
});
