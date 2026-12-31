import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daysFromTrades, daysPerWeek, passRange, simulateChallenge, tilted, type SimPlan } from '../src/lib/challengeSim';
import { meanError, tCrit80 } from '../src/lib/edgeStats';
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

test('challenge sim: tek günlük +2R, %1 risk ve %8 hedefle 3 günde hiçbiri, 4. günde hepsi geçer', () => {
  const run = (maxDays: number) => { const r = simulateChallenge([[2]], plan({ maxDays }))!; return [r.pass, r.timeout, r.failMax + r.failDaily]; };
  assert.deepEqual([run(3), run(4)], [[0, 4000, 0], [4000, 0, 0]]);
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

test('geçme aralığı: ortalamanın iki ucunda aynı plan; az kayıtta geniş, işlem arttıkça dar', () => {
  // Sekiz işlemlik desen: 3 kazanç, 5 kayıp, işlem başı +0.19R
  const once = [[2.5], [-1], [-1, 2], [-1], [2], [-1, -1]];
  const times = (k: number) => Array.from({ length: k }, () => once).flat();
  const p = plan({ riskPct: 1.25, target2: 5, dailyDd: 5, maxDays: 365 });
  const width = (k: number) => { const r = passRange(times(k), p, 2000)!; return r.hi - r.lo; };
  const middle = simulateChallenge(times(2), p, 2000)!.pass;
  const range = passRange(times(2), p, 2000)!;
  assert.ok(range.lo < middle && middle < range.hi, JSON.stringify([range, middle]));
  assert.ok(range.lo / 2000 < 0.35 && range.hi / 2000 > 0.85, 'on altı işlem neredeyse hiçbir şey söylemez');
  assert.ok(width(2) > width(8) && width(8) > width(40), JSON.stringify([2, 8, 40].map(width)));
  assert.deepEqual(passRange(times(2), p, 2000), range, 'aynı kayıt, aynı aralık');
  // Yazılan aralık ortalamanındır: gün kümeli %80 güven aralığı, uçları bu iki ortalamayla oynatılan denemelerden
  const span = meanError(times(2).flat(), times(2).flatMap((d, i) => d.map(() => `${i}`)));
  assert.deepEqual(range.mean, [span.mean - tCrit80(span.df) * span.se, span.mean + tCrit80(span.df) * span.se]);
  const pool = [...times(2), ...times(2).flat().map((r) => [r])];
  assert.deepEqual([range.lo, range.hi], range.mean.map((m) => simulateChallenge(pool, p, 2000, undefined, tilted(pool, m))!.pass));
  // Günler sıklaşır, sonuçlar değişmez: istenen ortalama birebir tutar
  const days = times(2);
  const { mean, se, df } = meanError(days.flat());
  for (const m of [mean - tCrit80(df) * se, mean, mean + tCrit80(df) * se]) {
    const w = tilted(days, m);
    const at = (f: (d: number[]) => number) => days.reduce((x, d, i) => x + w[i] * f(d), 0);
    assert.ok(Math.abs(at((d) => d.reduce((a, b) => a + b, 0)) / at((d) => d.length) - m) < 1e-9);
  }
  assert.deepEqual(tilted([[2], [-1], [1]], 3), [1, 0, 0], 'hiçbir günün varamadığı ortalama: en yakın gün');
  assert.deepEqual(tilted([[2], [-1], [1]], -2), [0, 1, 0]);
  // Yalnızca kazanç ya da yalnızca kayıp: aralık yok
  assert.deepEqual([passRange([[2], [3]], p), passRange([[-1]], p), passRange([], p), passRange([[0], [2]], p)], [null, null, null, null]);
  // Bir kazanç bir kayıp: her şey olabilir
  for (const days of [[[2], [-1]], [[2, -1]]]) { const { lo, hi } = passRange(days, p, 1000)!; assert.deepEqual([lo, hi], [0, 1000]); }
  // Kayıpla biten gün henüz yokken de alt uç kötü gidebilir
  const lucky = passRange([[2, -1], [2.5], [-1, 3]], p, 1000)!;
  assert.ok(lucky.lo < 700 && lucky.hi === 1000, JSON.stringify(lucky));
});

test('haftada kaç işlem günü: ilk kayıttan son kayda, bir haftadan kısaysa bir hafta', () => {
  assert.equal(daysPerWeek([]), null);
  assert.equal(daysPerWeek([W(ny('2027-01-04T09:00'))]), 1);
  assert.equal(daysPerWeek([W(ny('2027-01-04T09:00')), L(ny('2027-01-04T11:00')), W(ny('2027-01-06T09:00'))]), 2);
  // 4 Ocak – 17 Ocak: iki hafta, beş gün
  assert.equal(daysPerWeek([4, 5, 8, 12, 17].map((d) => W(ny(`2027-01-${String(d).padStart(2, '0')}T09:00`)))), 2.5);
  assert.equal(daysPerWeek([W(ny('2026-12-28T09:00')), W(ny('2027-01-10T09:00'))]), 1, 'yıl değişimi');
});
