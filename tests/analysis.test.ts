import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidTrade, normalizeTrade, normalizeTrades } from '../src/lib/tradeModel';
import { breakevenWinRateOf, recentR } from '../src/lib/stats';
import { edgeOfTrades } from '../src/lib/edgeStats';
import { computeBreakdowns, equityCurve } from '../src/lib/performance';
import { computeWeekReview, weekStartOf } from '../src/lib/weeklyReview';
import { weekObservations } from '../src/lib/weekObservations';
import { summarizeDays } from '../src/lib/dayContext';
import { expectancyWithout } from '../src/lib/tradeInsight';
import { daysFromTrades, simulateChallenge } from '../src/lib/challengeSim';
import { summarizeIncomplete } from '../src/lib/tradeCompleteness';
import { applyGlobalFilters } from '../src/lib/tradeFilters';
import { tradeSummaryRows, prepareTradeExportRows } from '../src/utils/exportTrades';
import { byEntryTime } from '../src/lib/tradeModel';
import { nyDateKey, nyInputToTs } from '../src/lib/tradingTime';
import { NOW, DAY } from './fixtures';
import type { Trade } from '../src/types';

/**
 * Ekranların kullandığı bütün hesaplar tek yerde sınanır: bozuk ve eksik kayıtlarla çökmez, NaN üretmez, işlemlerin saklanma
 * sırasından etkilenmez, aynı sayı her ekranda aynı çıkar ve binlerce işlemde hızlı kalır.
 */

let seed = Number(process.env.FUZZ_SEED) || 12345;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const maybe = <T,>(v: T, p = 0.7): T | undefined => (rnd() < p ? v : undefined);
const WEIRD = [NaN, Infinity, -Infinity, 0, -0, 1e-12, 1e9, -3.333333, null as never, undefined as never, '2.5' as never];

function raw(i: number, weird: boolean): Record<string, unknown> {
  const status = pick(['WIN', 'LOSS', 'BREAKEVEN', 'WIN', 'LOSS', weird ? 'FOO' : 'WIN']);
  const rr = weird && rnd() < 0.2 ? pick(WEIRD) : status === 'WIN' ? +(rnd() * 5).toFixed(1) : status === 'LOSS' ? -+(rnd() * 1.2).toFixed(1) : 0;
  return {
    id: `t${i}`,
    asset: pick(['EURUSD', 'GBPUSD', 'eur/usd', 'XAUUSD', '', weird ? undefined : 'EURUSD']),
    type: pick(['LONG', 'SHORT', weird ? 'X' : 'LONG']),
    status,
    rr,
    createdAt: NOW - Math.floor(rnd() * 200) * DAY - Math.floor(rnd() * 1440) * 60_000 + (weird && rnd() < 0.05 ? NaN : 0),
    session: maybe(pick(['ASIA', 'LON', 'NY', '']), 0.8),
    trend: maybe(pick(['Reversal', 'Continuation'])),
    entryNy: maybe(pick(['13:20', '02:05', '00:00', '23:59', weird ? '99:99' : '15:45']), 0.6),
    level: maybe(pick(['PDH/PDL', 'CRT']), 0.3),
    sweepTime: maybe(pick(['21:30', '02:15', weird ? '99:99' : '03:00']), 0.3),
    prop: maybe(true, 0.7),
    quickEntry: maybe(true, 0.1),
    notes: '',
  };
}
const make = (n: number, weird = false): Trade[] => Array.from({ length: n }, (_, i) => normalizeTrade(raw(i, weird) as never));

function finite(v: unknown, path: string): void {
  if (typeof v === 'number') return assert.ok(Number.isFinite(v), `${path}: ${v}`);
  if (v instanceof Map) return [...v.entries()].forEach(([k, x]) => finite(x, `${path}.${k}`));
  if (Array.isArray(v)) return v.forEach((x, i) => finite(x, `${path}[${i}]`));
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== 'trades' && k !== 'trade') finite(x, `${path}.${k}`);
}

/** Toplama sırasından gelen son basamak farkı (1e-9) karşılaştırmaya girmez */
const tidy = (v: unknown) => JSON.parse(JSON.stringify(v, (_k, x) => (typeof x === 'number' ? Math.round(x * 1e9) / 1e9 : x)));

/** Ekranlara giden bütün sonuçlar */
function everything(trades: Trade[]) {
  const week = weekStartOf(nyDateKey(NOW - 10 * DAY));
  const sorted = [...trades].sort(byEntryTime);
  return {
    edge: edgeOfTrades(sorted),
    be: breakevenWinRateOf(trades) ?? 0,
    week7: recentR(trades, 7, NOW),
    month: recentR(trades, 30, NOW),
    curve: equityCurve(trades).map((p) => [p.trade.id, p.cum, p.drawdown]),
    breakdowns: Object.values(computeBreakdowns(trades)).map((b) => [b.key, b.missing, b.rows.map((r) => [r.label, r.n, r.wins, r.losses, r.netR])]),
    review: (({ trades: _t, ...r }) => r)(computeWeekReview(trades, week)),
    notes: weekObservations(computeWeekReview(trades, week).trades),
    days: [...summarizeDays(trades)].sort(([a], [b]) => a.localeCompare(b)),
    incomplete: summarizeIncomplete(trades).trades.map((t) => t.id),
    sim: simulateChallenge(daysFromTrades(trades), { riskPct: 1, target1: 8, target2: 5, maxDd: 10, dailyDd: 5, trailing: true, maxDays: 60 }, 200),
    excel: tradeSummaryRows(trades).filter((r) => r.Metrik !== 'Dışa Aktarma Tarihi').map((r) => [r.Metrik, r.Değer]),
  };
}

for (const weird of [false, true]) {
  for (const size of [0, 1, 2, 5, 31, 140]) {
    test(`${size} işlem${weird ? ' (bozuk değerli)' : ''}: hiçbir hesap çökmez ya da NaN üretmez`, () => {
      const all = make(size, weird);
      for (const t of all) {
        // Sonucu okunamayan kayıt sayı uydurmaz, geçersiz kalır
        if (!Number.isFinite(t.rr)) { assert.equal(isValidTrade(t), false); continue; }
        if (t.status === 'WIN') assert.ok(t.rr >= 0);
        if (t.status === 'LOSS') assert.ok(t.rr <= 0);
        if (t.status === 'BREAKEVEN') assert.ok(Math.abs(t.rr) <= 0.1);
      }
      // Uygulamadaki gibi: zamanı ya da sonucu okunamayan kayıt analizlere girmez
      const trades = all.filter((t) => Number.isFinite(t.createdAt) && Number.isFinite(t.rr));
      finite(everything(trades), 'sonuç');
      prepareTradeExportRows(trades);
      if (trades.length) finite(expectancyWithout(trades[0], trades) ?? {}, 'ortalama');
    });
  }
}

test('saklanma sırası sonucu değiştirmez (aynı dakikaya düşen işlemler dahil)', () => {
  for (const n of [7, 45, 130]) {
    const trades = make(n).map((t, i, a) => (i % 4 === 3 ? { ...t, createdAt: a[i - 1].createdAt } : t));
    const base = tidy(everything(trades));
    const shuffled = [...trades].map((t) => [rnd(), t] as const).sort((a, b) => a[0] - b[0]).map(([, t]) => t);
    assert.deepEqual(tidy(everything(shuffled)), base);
    assert.deepEqual(tidy(everything([...trades].reverse())), base);
  }
});

test('aynı sayı her ekranda aynı: panel, performans, kırılım, takvim, Excel', () => {
  // Kapanış saatleri saniyesiyle biliniyor
  const trades = make(160).map((t, i): Trade => ({ ...t, fill: { entry: 1, exit: 1, closedAt: Math.floor(t.createdAt / 60_000) * 60_000 + 3_600_000 + i * 2000 + 1000 } }));
  const e = edgeOfTrades([...trades].sort(byEntryTime));
  assert.equal(e.dailyDrawdown, undefined);
  const curve = equityCurve(trades);
  assert.equal(curve[curve.length - 1].cum, e.netR);
  assert.ok(Math.abs(Math.min(...curve.map((p) => p.drawdown!)) + e.maxDrawdownR) < 1e-6);
  const b = computeBreakdowns(trades);
  assert.ok(Math.abs(b.direction.rows.reduce((s, r) => s + r.netR, 0) - e.netR) < 1e-6);
  const excel = Object.fromEntries(tradeSummaryRows(trades).map((r) => [r.Metrik, r.Değer]));
  assert.equal(excel['Net R'], Number(e.netR.toFixed(2)));
  assert.equal(excel['Kazanma Oranı (%)'], Number(e.winRate.toFixed(1)));
  assert.equal(excel['En Derin Düşüş (R)'], -Number(e.maxDrawdownR.toFixed(2)));
  assert.equal(excel['Kazanç'], e.wins);
  assert.equal(b.asset.rows.reduce((s, r) => s + r.wins, 0), e.wins);
});

test('20.000 işlemde bütün hesaplar hızlı kalır', () => {
  const trades = make(20_000);
  const t0 = performance.now();
  const sorted = [...trades].sort(byEntryTime);
  edgeOfTrades(sorted);
  breakevenWinRateOf(sorted);
  recentR(sorted, 30, NOW);
  equityCurve(sorted);
  computeBreakdowns(sorted);
  summarizeDays(sorted);
  computeWeekReview(sorted, weekStartOf(nyDateKey(NOW)));
  const ms = performance.now() - t0;
  assert.ok(ms < 3000, `${ms.toFixed(0)} ms`);
});

test('zamanı bozuk kayıt: çıkış zamanı varsa onarılır, yoksa hiçbir ekrana girmez', () => {
  const fixed = normalizeTrade({ id: 'x', asset: 'EURUSD', type: 'LONG', status: 'WIN', rr: 2, createdAt: NaN, exitAt: NOW } as never);
  assert.equal(fixed.createdAt, NOW);
  const broken = normalizeTrade({ id: 'y', asset: 'EURUSD', type: 'LONG', status: 'WIN', rr: 2, createdAt: 'çöp', prop: true } as never);
  const ok = normalizeTrade({ id: 'z', asset: 'EURUSD', type: 'LONG', status: 'WIN', rr: 1, createdAt: NOW, prop: true } as never);
  const out = applyGlobalFilters([ok, broken], { activeAccountCategory: 'PROP', globalDateLimit: 'all', globalSelectedAssets: [], globalSelectedSessions: [], globalSelectedStatuses: [], globalSelectedTypes: [], globalSelectedTrendTypes: [] }, NOW);
  assert.deepEqual(out.map((x) => x.id), ['z']);
});

test('bozuk yedek: her şey güvenle elenir ya da onarılır', () => {
  const junk = [null, 1, 'x', [], { id: 5 }, { id: 'ok', asset: 'eurusd', type: 'short', status: 'loss', rr: '-1', createdAt: String(NOW) }, { id: 'big', asset: 'X'.repeat(100000), type: 'LONG', status: 'WIN', rr: 1e308 * 10, createdAt: NOW }];
  const out = normalizeTrades(junk as never);
  assert.deepEqual(out.filter((t) => isValidTrade(t)).map((t) => t.id), ['ok'], 'sonucu, paritesi ya da yönü okunamayan atlanır');
  const ok = out.find((t) => t.id === 'ok')!;
  assert.deepEqual([ok.status, ok.rr, ok.asset], ['LOSS', -1, 'EURUSD']);
  assert.equal(normalizeTrades({} as never).length, 0);
});

test('yaz saati geçişi: gün anahtarı doğru kalır', () => {
  // EDT → EST: 1 Kasım 2026 Pazar 02:00 (NY). 01:30 EDT = 05:30Z, 01:30 EST = 06:30Z: ikisi de 1 Kasım
  assert.equal(nyDateKey(Date.UTC(2026, 10, 1, 5, 30)), '2026-11-01');
  assert.equal(nyDateKey(Date.UTC(2026, 10, 1, 6, 30)), '2026-11-01');
  // 8 Mart 2026 02:30 NY yoktur (ileri sarma); girdi yine de sonlu ve doğru güne düşer
  assert.equal(nyDateKey(nyInputToTs('2026-03-08T02:30')!), '2026-03-08');
  assert.notEqual(nyDateKey(nyInputToTs('2026-06-10T23:59')!), nyDateKey(nyInputToTs('2026-06-11T00:00')!));
});
