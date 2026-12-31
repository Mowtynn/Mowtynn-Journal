import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { calendarMonth, weekdaysOf } from '../src/lib/calendarMonth';
import { daysFromTrades, daysPerWeek, simulateChallenge, type SimPlan } from '../src/lib/challengeSim';
import { inCloseOrder } from '../src/lib/closeOrder';
import { dayContextOf, summarizeDays } from '../src/lib/dayContext';
import { afterLoss, oneADay, tradeDays } from '../src/lib/dayOrder';
import { edgeOfTrades } from '../src/lib/edgeStats';
import { doubtsIn, ideasOf, partsOf, recordsOf } from '../src/lib/ideas';
import { computeBreakdowns, equityCurve } from '../src/lib/performance';
import { afterStop } from '../src/lib/market/afterStop';
import { adverseMoves, directionReading, edgeSources, exitTest, leftSummary, priceCoverage } from '../src/lib/market/insights';
import type { MarketRecord } from '../src/lib/market/read';
import { byCreatedDesc, mergeCloudSnapshot, mergeImported } from '../src/lib/recordStore';
import { recentWindow } from '../src/lib/recentWindow';
import { recoveryOf } from '../src/lib/recovery';
import { breakevenWinRateOf, recentR } from '../src/lib/stats';
import { sinceStart } from '../src/lib/statsStart';
import { applyGlobalFilters } from '../src/lib/tradeFilters';
import { expectancyWithout } from '../src/lib/tradeInsight';
import { normalizeTrades, roundR, statusOfR } from '../src/lib/tradeModel';
import { nyDateKey } from '../src/lib/tradingTime';
import { weekObservations } from '../src/lib/weekObservations';
import { computeWeekReview, weekRows, weekStartOf } from '../src/lib/weeklyReview';
import { prepareTradeExportRows, tradeSummaryRows } from '../src/utils/exportTrades';
import { at, bare, ran } from './priced';
import { entryOf } from './split';

const MIN = 60_000;
/** Aynı tohum aynı günlüğü verir */
const dice = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const stamp = (t: number) => new Date(t).toISOString().slice(5, 19);

/**
 * `n` işlemlik iki günlük: `split`'te kimi işlemin riski iki ya da üç girişe eşit olmadan bölünmüş, `whole`'da aynı işlemler tek kayıt. Hangi
 * girişlerin hangi işleme ait olduğunu günlüğü kuran bilir, uygulama kendisi bulur
 */
function journals(n: number, seed: number, start = Date.UTC(2027, 0, 4)): { split: Trade[]; whole: Trade[]; entries: number } {
  const roll = dice(seed);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(roll() * list.length)];
  const [split, whole]: [Trade[], Trade[]] = [[], []];
  // Verilen pazartesiden, günde 1–3 işlem
  let day = start;
  while (whole.length < n) {
    const count = 1 + Math.floor(roll() * 3);
    let open = day + 6 * 60 * MIN + Math.floor(roll() * 120) * MIN + 7000;
    for (let i = 0; i < count && whole.length < n; i++) {
      const k = whole.length;
      const parts = roll() < 0.35 ? 2 + Math.floor(roll() * 2) : 1;
      const trade = { asset: pick(['EURUSD', 'XAUUSD', 'NAS100']), session: pick(['LON', 'NY']), ...(roll() < 0.1 ? { prop: undefined, accountCategory: 'DEMO' as const } : {}) };
      const sign = roll() < 0.5 ? 1 : -1;
      const [entry, stop] = [1000 + k, 1000 + k - sign * 10];
      const made = Array.from({ length: parts }, (_, j) => {
        const risk = 20 + Math.floor(roll() * 60);
        const r = roundR(roll() < 0.45 ? 1 + roll() * 4 : roll() < 0.15 ? 0 : -1);
        const at = open + j * 9 * MIN;
        // Altında lotun karşılığı bilinir (100), endekste bilinmez; ikisinde de risk lot × uzaklıktır
        return entryOf({ id: `k${k}-${j}`, open: stamp(at), close: stamp(open + (60 + 7 * j) * MIN), risk, r, entry, stop, trade, fill: { lots: risk / 1000, net: undefined } });
      });
      split.push(...made);
      const risk = made.reduce((s, t) => s + t.fill!.lots!, 0);
      const rr = roundR(made.reduce((s, t) => s + t.rr * t.fill!.lots!, 0) / risk);
      whole.push({ ...made[0], rr, status: statusOfR(rr), fill: { ...made[0].fill!, closedAt: made[parts - 1].fill!.closedAt } });
      open += (90 + Math.floor(roll() * 60)) * MIN;
    }
    day += (new Date(day).getUTCDay() === 5 ? 3 : 1) * 86_400_000;
  }
  return { split, whole, entries: split.length };
}

const PLAN: SimPlan = { riskPct: 1.25, target1: 8, target2: null, maxDd: 10, dailyDd: null, trailing: false, maxDays: 365 };
/** Ekranlarda, dosyalarda ve simülatörde görünen her sayı; kayıtların kendisi değil */
function numbers(ideas: Trade[], all: Trade[], now: number) {
  const ids = new Set(ideas.map((t) => t.id));
  const days = tradeDays(all);
  const closings = inCloseOrder(ideas);
  const months = [0, 1, 2, 3, 4, 5, 9, 10, 11].map((m) => calendarMonth(ideas, 2027, m));
  const { trades: _t, ...after } = afterLoss(days, ids);
  const recent = recentWindow(closings);
  return {
    edge: edgeOfTrades(ideas), breakeven: breakevenWinRateOf(ideas), last7: recentR(ideas, 7, now), last30: recentR(ideas, 30, now),
    curve: equityCurve(ideas).map((p) => [p.trade.id, p.cum, p.drawdown]), recovery: recoveryOf(closings),
    recent: { ...recent, points: recent.points.map(({ trade, ...p }) => [trade.id, p]) },
    oneADay: oneADay(days, ids), after,
    breakdowns: Object.values(computeBreakdowns(ideas)).map((b) => [b.key, b.missing, b.rows.map(({ trades: _, ...r }) => r)]),
    calendar: months.map((m) => [m.netR, m.tradingDays, m.weeks.map((w) => [w.netR, w.trades.length, w.days.map((d) => d && [d.key, d.trades.length, d.netR])])]),
    weekdays: weekdaysOf(ideas), weeks: weekRows(ideas),
    review: weekRows(ideas).map((w) => { const { trades, ...r } = computeWeekReview(ideas, w.weekStart); return [r, weekObservations(trades)]; }),
    days: daysFromTrades(ideas), tempo: daysPerWeek(ideas), summary: tradeSummaryRows(ideas).filter((r) => !/Tarihi|Giriş Sayısı/.test(r.Metrik)),
    average: ideas.slice(0, 5).map((t) => expectancyWithout(t, ideas)),
  };
}

test('Bölünmüş riskli günlük, aynı işlemlerin tek kayıtlı haliyle her ekranda ve dosyada aynı sayıyı verir: 1–200 işlem', () => {
  for (const [k, n] of [1, 5, 19, 20, 21, 39, 40, 41, 50, 100, 200].entries()) {
    const { split, whole, entries } = journals(n, 70 + k);
    const now = Math.max(...whole.map((t) => t.createdAt)) + 5 * 3_600_000;
    const ideas = ideasOf(split);
    assert.deepEqual([ideas.length, recordsOf(ideas).length], [n, entries], `${n} işlem`);
    assert.deepEqual(numbers(ideas, ideas, now), numbers(whole, whole, now), `${n} işlem`);
    if (n > 20) assert.ok(entries > n);
    // Süzgeçler: parite, session, sonuç, hesap türü, tarih ve başlangıç günü
    const scope = { activeAccountCategory: 'PROP' as const, globalDateLimit: 'all', globalSelectedAssets: [], globalSelectedSessions: [], globalSelectedStatuses: [], globalSelectedTypes: [], globalSelectedTrendTypes: [] };
    for (const f of [{}, { activeAccountCategory: 'DEMO' as const }, { globalSelectedAssets: ['XAUUSD'] }, { globalSelectedSessions: ['NY'] }, { globalSelectedStatuses: ['WIN'] }, { globalSelectedStatuses: ['LOSS', 'BREAKEVEN'], globalSelectedTypes: ['LONG'] }, { globalDateLimit: '1w' }]) {
      const cut = (list: Trade[]) => sinceStart(applyGlobalFilters(list, { ...scope, ...f }, now), '2027-01-06');
      assert.deepEqual(numbers(cut(ideas), ideas, now), numbers(cut(whole), whole, now), `${n} işlem, ${JSON.stringify(f)}`);
    }
  }
});

test('Kış saatine geçiş: önce Avrupa, bir hafta sonra Amerika; bölünmüş günlük yine tek kayıtlı ikizidir', () => {
  const { split, whole, entries } = journals(40, 90, Date.UTC(2027, 9, 18));
  const days = whole.map((t) => nyDateKey(t.createdAt));
  assert.ok(entries > 40 && days[0] < '2027-10-25' && days[39] > '2027-11-08');
  const now = Date.UTC(2027, 10, 30, 12);
  assert.deepEqual(numbers(ideasOf(split), ideasOf(split), now), numbers(whole, whole, now));
});

test('Yedek, geri yükleme ve eşitleme: birleşme saklanmaz, her cihazda kayıtlardan yeniden bulunur', () => {
  const split = [...journals(40, 9).split].sort(byCreatedDesc);
  const read = (list: readonly Trade[]) => ideasOf(list).map((t) => [t.id, t.rr, partsOf(t).length]);
  // Yedekte yalnızca girişler vardır; aynı yedek iki kez yüklenince kayıt çoğalmaz
  const back = normalizeTrades(JSON.parse(JSON.stringify(split)));
  assert.equal(back.length, split.length);
  assert.deepEqual(read(back), read(split));
  assert.deepEqual(read(mergeImported(mergeImported([], back, byCreatedDesc), back, byCreatedDesc)), read(split));
  // Öteki cihaz girişlerin yarısını henüz göndermemiş: gelince işlem tamamlanır, bu cihazdaki kayıt kaybolmaz
  const half = split.filter((_, i) => i % 2);
  const merged = (cloud: Trade[]) => mergeCloudSnapshot(cloud, split, { fromServer: true, held: new Set(), synced: new Set(half.map((t) => t.id)), sort: byCreatedDesc }).list;
  assert.deepEqual([read(merged(half)), read(merged(split))], [read(split), read(split)]);
  // Bölünmüş işlemin girişi silinince kalan giriş kendi sonucuyla durur
  const idea = ideasOf(split).find((t) => partsOf(t).length === 2)!;
  const [kept, gone] = partsOf(idea).map((p) => p.trade);
  assert.deepEqual(read(split.filter((t) => t !== gone)).find(([id]) => id === kept.id), [kept.id, kept.rr, 1]);
  // Hesap anahtarı olmayan eski kayıtlar tahminle birleşmez, kayıtları da değişmez
  const old = split.map((t) => { const { account: _a, ...fill } = t.fill!; return { ...t, fill }; });
  assert.equal(ideasOf(old).length, old.length);
  assert.equal(doubtsIn(old, old).account, split.length - ideasOf(split).length);
});

test('Challenge Simülatörü bölünmüş girişleri günün ayrı işlemleri saymaz: bir ve iki aşamalı plan', () => {
  const { split, whole } = journals(60, 5);
  const day = daysFromTrades(ideasOf(split));
  assert.deepEqual(day, daysFromTrades(whole));
  assert.notDeepEqual(day, daysFromTrades(split));
  for (const plan of [PLAN, { ...PLAN, target2: 5 }]) assert.deepEqual(simulateChallenge(day, plan), simulateChallenge(daysFromTrades(whole), plan));
});

test('Bölünmüş girişler ikinci işlem hakkı değildir; ilki zararla kapandıktan sonraki giriş yine ikinci haktır', () => {
  const [a, b] = [entryOf({ open: '02-09T07:10:21', close: '02-09T09:30:05', r: -1 }), entryOf({ open: '02-09T07:40:33', close: '02-09T09:30:05', r: -1 })];
  const next = entryOf({ open: '02-09T11:00:12', close: '02-09T12:30:00', r: 2.5 });
  const of = (list: Trade[]) => { const ideas = ideasOf(list); const [days, ids] = [tradeDays(ideas), new Set(ideas.map((t) => t.id))]; return [oneADay(days, ids), afterLoss(days, ids)] as const; };
  const [one, after] = of([a, b]);
  assert.deepEqual([one.days, one.multi, one.all.n, one.all.netR, one.first.netR, after.days, after.used, after.open], [1, 0, 1, -1, -1, 1, 0, 0]);
  const [day, second] = of([next, b, a]);
  assert.deepEqual([day.multi, day.all.n, day.all.netR, day.first.netR, second.used, second.n, second.netR], [1, 2, 1.5, -1, 1, 1, 2.5]);
  // Aynı anda açık ama bağımsız ikinci giriş, ilk zarardan sonra sayılmaz
  const apart = of([a, { ...b, fill: { ...b.fill!, account: 'öteki' } }])[1];
  assert.deepEqual([apart.days, apart.used, apart.open], [1, 0, 1]);
});

test('Gün satırı ve işlem penceresi: girişler ayrı görünür, toplam işlemindir', () => {
  const list = [entryOf({ open: '02-09T07:10:21', close: '02-09T11:30:05', r: 3 }), entryOf({ open: '02-09T07:40:33', close: '02-09T12:15:40', r: -1 }), entryOf({ open: '02-09T13:00:00', close: '02-09T14:00:00', r: 2, trade: { asset: 'XAUUSD' } })];
  assert.deepEqual([...summarizeDays(ideasOf(list)).values()], [{ n: 2, netR: 3, entries: 3 }]);
  const { others, ...day } = dayContextOf(list[1], list)!;
  assert.deepEqual([day, others.map((t) => t.id)], [{ n: 2, netR: 3, entries: 3 }, [list[0].id, list[2].id]]);
  assert.deepEqual(dayContextOf(list[0], list.slice(0, 2))!.netR, 1);
  assert.equal(dayContextOf(list[2], [list[2]]), null);
});

test('Excel ve CSV: her giriş kendi satırında ve kendi sonucuyla; işlem sonucu sütununun toplamı Net R', () => {
  const list = [entryOf({ open: '02-09T07:10:21', close: '02-09T11:30:05', r: 3, risk: 60 }), entryOf({ open: '02-09T07:40:33', close: '02-09T12:15:40', r: -1, risk: 20 }), entryOf({ open: '02-10T13:00:00', close: '02-10T14:00:00', r: -1 })];
  const ideas = ideasOf(list);
  const rows = prepareTradeExportRows(ideas) as Record<string, string | number>[];
  assert.deepEqual(rows.map((r) => [r['Sonuç (R)'] ?? r[Object.keys(r).find((k) => k.endsWith('(R)'))!], r['Risk Payı (%)'], r['İşlemin Sonucu (R)']]), [[3, 75, 2], [-1, 25, '-'], [-1, '-', -1]]);
  const summary = Object.fromEntries(tradeSummaryRows(ideas).map((r) => [r.Metrik, r.Değer]));
  assert.deepEqual([summary['İşlem Sayısı'], summary['Net R'], summary['Giriş Sayısı']], [2, 1, '3 (Riski Bölünmüş İşlemler Bir Kez Sayılır)']);
  // Bölünmüş işlem yoksa sütunlar da satır da yoktur
  assert.ok(!('Risk Payı (%)' in (prepareTradeExportRows(ideas.slice(1)) as object[])[0]));
  assert.ok(!tradeSummaryRows(ideas.slice(1)).some((r) => r.Metrik === 'Giriş Sayısı'));
});

test('Girişler haftanın iki gününe yayılsa da işlem ilk girişin günündedir, haftada bir kez sayılır', () => {
  const list = [entryOf({ open: '02-09T18:00:00', close: '02-10T11:00:00', r: 2 }), entryOf({ open: '02-10T07:00:00', close: '02-10T11:00:00', r: 4 })];
  const ideas = ideasOf(list);
  const week = computeWeekReview(ideas, weekStartOf(nyDateKey(list[0].createdAt)));
  assert.deepEqual([ideas.length, partsOf(ideas[0]).length, week.totals.n, week.totals.netR, week.days.map((d) => d.n)], [1, 2, 1, 3, [0, 1, 0, 0, 0, 0, 0]]);
});

/* ---------- fiyat kartları ---------- */
/** Fiyat kaydı olan girişler: yol dakikası dakikasına bilinir. Her biri kendi fiyatından girmiş, kendi yerinde kapanmış */
const PATH = [100.8, 101.6, 100.4, 102.4, 103.2, 101.8, 104.3, 102.2, 99.6, 98.6, 98.4, 100.2, 104.6];
const priced = (entry: number, exit: number, lots: number, minute: number, more: Partial<MarketRecord> = {}): Trade => {
  const r = roundR((exit - entry) / (entry - 99));
  const took = (exit - entry) / (entry - 99);
  const left: MarketRecord['left'] = took <= -1 ? { exit: null } : { exit: { r: (104 - entry) / (entry - 99) - took, by: 'target' } };
  const t = ran(PATH, 104, exit - 100, { entry, exit, out: at(4, minute), run: { best: 1, end: null, worst: 0.4, rand: [0.1, 0.2, 0.3, 0.1, -0.1, 0.3] }, dir: { ok: true, rand: 0.5, stopped: 0.4 }, left, ...more });
  return { ...t, rr: r, status: statusOfR(r), fill: { entry, exit, stop: 99, openedAt: at(4) + minute * 1000, closedAt: at(4, minute) + 1000, lots, account: 'hesap' } };
};

test('Fiyat kartları: işlemin ölçüsü, girişlerinkinin risk paylarıyla toplamıdır; sayılar işlemdir', () => {
  // İlk giriş 104'te kapanmış, ikincisi stopta: riskleri 3 × 1 ve 4/3 × 1.5
  const [a, b] = [priced(100, 104, 3, 35), priced(100.5, 99, 4 / 3, 47)];
  const [idea, ...rest] = ideasOf([a, b]);
  assert.deepEqual([rest.length, idea.rr, partsOf(idea).map((p) => p.share)], [0, 2, [0.6, 0.4]]);
  const mix = (read: (list: Trade[]) => number) => 0.6 * read([a]) + 0.4 * read([b]);
  const same = (x: number, y: number, name: string) => assert.ok(Math.abs(x - y) < 1e-9, `${name}: ${x} ≠ ${y}`);
  const whole = exitTest([idea])!;
  assert.deepEqual([whole.fixed!.n, whole.ref!.n, whole.same], [1, 1, true]);
  whole.fixed!.rows.forEach((row, k) => {
    same(row.netR, mix((l) => exitTest(l)!.fixed!.rows[k].netR), `${row.target}R`);
    same(row.random!, mix((l) => exitTest(l)!.fixed!.rows[k].random!), 'rastgele');
    assert.equal(row.wins, row.netR > 0.1 ? 1 : 0);
  });
  same(whole.ref!.rows[0].netR, mix((l) => exitTest(l)!.ref!.rows[0].netR), 'referans');
  same(whole.fixed!.own.netR, 0.6 * 4 - 0.4, 'gerçek çıkış');
  for (const k of ['drift', 'pick', 'exits', 'total'] as const) same(edgeSources([idea])![k], mix((l) => edgeSources(l)![k]), k);
  const left = leftSummary([idea])!;
  same(left.own, mix((l) => leftSummary(l)!.own), 'masada, gerçek');
  same(left.held, mix((l) => leftSummary(l)!.held), 'masada, hedefe kadar');
  assert.deepEqual([left.n, left.early + left.stopped + left.reached + left.near], [1, 1]);
  const cover = priceCoverage([idea]);
  assert.deepEqual([cover.all, cover.known, cover.sure, cover.knownR, cover.priceR], [1, 1, 1, 2, 2]);
  // Yön ve stop bir kez gözlenir; ters gidiş her girişin kendisidir
  const direction = directionReading([idea]);
  assert.deepEqual([direction.long.total, direction.long.all, direction.stops.ahead + direction.stops.behind, direction.stops.all], [1, 1, 1, 1]);
  assert.deepEqual([afterStop([idea])!.stops, afterStop([a, b])!.stops], [1, 1]);
  assert.deepEqual([adverseMoves([idea])!.worst.length, adverseMoves([idea])!.all, adverseMoves([idea])!.split, adverseMoves([a])!.split], [1, 1, true, false]);
});

test('Fiyat kartları: bir girişi ölçülemeyen işlem yarım ölçülmez, nedeniyle birlikte dışarıda kalır', () => {
  const [a, b] = [priced(100, 104, 3, 35), priced(100.5, 99, 4 / 3, 47)];
  const { market: _m, ...unpriced } = b;
  const [idea] = ideasOf([a, unpriced]);
  assert.deepEqual([partsOf(idea).length, exitTest([idea]), edgeSources([idea]), leftSummary([idea])], [2, null, null, null]);
  assert.deepEqual([priceCoverage([idea]).known, priceCoverage([idea]).outR], [0, 2]);
  // Stopu ekranda yazmayan giriş zaten birleşmez
  assert.equal(ideasOf([a, { ...bare(b), fill: { ...b.fill!, stop: undefined } }]).length, 2);
  // Aynı fiyattan girip aynı yerde kapanan iki yarım, tek girişle aynı sonucu verir
  const half = priced(100, 104, 1.5, 35);
  const [joined] = ideasOf([half, { ...half, id: 'yarım', fill: { ...half.fill!, openedAt: half.fill!.openedAt! + 4000 } }]);
  assert.deepEqual([exitTest([joined]), edgeSources([joined]), directionReading([joined])], [exitTest([a]), edgeSources([a]), directionReading([a])]);
});
