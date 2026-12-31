import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Trade } from '../src/types';
import { DayCard } from '../src/components/deepAnalysis/DayCard';
import { DrawdownMetric } from '../src/components/deepAnalysis/DrawdownMetric';
import { RecentPanel } from '../src/components/deepAnalysis/RecentPanel';
import { inCloseOrder } from '../src/lib/closeOrder';
import { afterLoss, oneADay, tradeDays } from '../src/lib/dayOrder';
import { edgeOfTrades } from '../src/lib/edgeStats';
import { formatPct, formatR } from '../src/lib/format';
import { leftSummary, leftTotal } from '../src/lib/market/insights';
import { entryInstant, RECORD_VERSION } from '../src/lib/market/query';
import { packCandles } from '../src/lib/market/series';
import { equityCurve } from '../src/lib/performance';
import { recoveryOf } from '../src/lib/recovery';
import { applyGlobalFilters } from '../src/lib/tradeFilters';
import { entryTimestamp } from '../src/lib/tradingTime';
import { trade } from './fixtures';

/**
 * Kabul örneği: Prop ve Demo'nun birlikte durduğu küçük bir journal'da bütün özetler. Günler, pariteler, saatler ve sonuçlar uydurmadır. Bir
 * hesap değişirse hangi özetin kaydığı buradan görünür.
 */
const MIN = 60_000;
/** Şubat 2027'nin `day`. günü. `clock` New York girişi, `held` kaç dakika sonra kapandığı; saat verilmezse eski kayıt gibi yalnızca günü bilinir */
const on = (day: number, rr: number, clock?: string, held = 40, more: Partial<Trade> = {}): Trade => {
  const createdAt = entryTimestamp(`2027-02-${String(day).padStart(2, '0')}`, clock ?? '05:00')!;
  const opened = entryInstant({ createdAt, entryNy: clock })!;
  return trade({
    asset: ['EURUSD', 'XAUUSD', 'NAS100'][day % 3], type: day % 2 ? 'LONG' : 'SHORT', rr, status: rr > 0.1 ? 'WIN' : rr < -0.1 ? 'LOSS' : 'BREAKEVEN', createdAt, prop: true,
    ...(clock ? { entryNy: clock, fill: { entry: 100, exit: 100 + rr, openedAt: opened + 7000, closedAt: opened + held * MIN + 11_000 } } : {}), ...more,
  });
};
/**
 * Fiyat kaydı: `took` R'de elle kapanmış, `goal` R uzaktaki CRT ucuna kadar tutulsaydı `kept` R kalırdı. Stop platformda yazar; kayıtlı sonuç
 * başka bir sayıdır ve değişmez
 */
const priced = (t: Trade, took: number, goal: number, kept: number): Trade => {
  const at = (r: number) => 100 + (t.type === 'LONG' ? r : -r);
  const fill = { ...t.fill!, exit: at(took), stop: at(-1) };
  const record = {
    v: RECORD_VERSION, key: '', next: 0, at: fill.openedAt, out: fill.closedAt, entry: 100, exit: at(took), stop: at(-1), bars: packCandles([], 0.01), ema: [100, 100], levels: [], asia: null, gaps: [], smt: null, reason: null, kind: 'Reversal',
    plan: { goal: { group: 'CRT', side: t.type === 'LONG' ? 'high' : 'low', price: at(goal) } }, dir: null, run: null, left: { exit: { r: kept - took, by: kept < 0 ? 'stop' : 'target', at: fill.closedAt + 60 * MIN } },
  };
  return { ...t, fill, market: JSON.stringify(record) };
};
const PROP: Trade[] = [
  priced(on(1, 3.5, '04:10'), 1.6, 3.1, 3.1), // 1.5R masada
  on(2, -1, '03:20', 90), on(2, -1, '04:05', 30), // ikincisi ilki daha açıkken açıldı
  on(3, 2.2), on(3, 2.6),
  on(4, 4.1, '09:35'),
  on(5, -1, '02:50'),
  on(8, 3.2, '05:15'),
  on(9, 3), on(9, -1),
  on(10, -1, '03:05', 25), on(10, 4.2, '08:40', 200), // ilk zarar kapandıktan sonra ikinci hak
  on(11, 1.9), on(11, 2.1), on(11, -1),
  on(12, 0, '04:45'),
  on(15, 2.4), on(15, 2.4),
  priced(on(16, 2, '03:55'), 1.8, 2.4, -1), // 2.8R korundu
];
/** Prop'un gününde açılmış tek Demo işlemi: Prop'un sırasına ve sayısına karışmaz */
const DEMO = on(10, 2, '02:10', 30, { prop: undefined, accountCategory: 'DEMO' });
const ALL = [DEMO, ...PROP];

const NONE = { globalDateLimit: 'all', globalSelectedAssets: [], globalSelectedSessions: [], globalSelectedStatuses: [], globalSelectedTypes: [], globalSelectedTrendTypes: [] };
const scoped = (activeAccountCategory: 'PROP' | 'DEMO', more: object = {}) => applyGlobalFilters(ALL, { activeAccountCategory, ...NONE, ...more } as never, Date.UTC(2027, 1, 20));
const ids = (list: readonly Trade[]) => new Set(list.map((t) => t.id));
const text = <P extends object>(card: ComponentType<P>, props: P): string => renderToStaticMarkup(createElement(card, props)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('Kabul örneği: Prop 19 işlem, 12 kazanç, 6 kayıp, 1 breakeven, +27.6R, işlem başı +1.45R, Profit Factor 5.60; Demo tek işlem, +2R', () => {
  const e = edgeOfTrades(scoped('PROP'));
  assert.deepEqual([e.n, e.wins, e.losses, e.breakevens, formatR(e.netR), formatR(e.expectancy), formatPct(e.winRate, 1), e.profitFactor!.toFixed(2)], [19, 12, 6, 1, '+27.6R', '+1.45R', '%63.2', '5.60']);
  assert.deepEqual([scoped('DEMO').length, edgeOfTrades(scoped('DEMO')).netR], [1, 2]);
  assert.match(text(RecentPanel, { list: inCloseOrder(scoped('PROP')), byResult: false }), /^Son 20 İşlem 19\/20 · İlk Değer İçin 1 İşlem Daha$/);
});

test('Kabul örneği: gün sonu düşüşü -2R, toparlanma 2 işlem günü ve 4 işlem; kart, eğri ve dışa aktarımın özeti aynı', () => {
  const list = scoped('PROP');
  const r = recoveryOf(inCloseOrder(list));
  assert.deepEqual(r, { deepest: 2, longest: { days: 2, trades: 4 }, now: null, daily: true });
  assert.equal(text(DrawdownMetric, { data: r }), 'En Derin Düşüş Gün Sonu -2R En Uzun Toparlanma 2 Gün, 4 İşlem Şu An Zirvede');
  const e = edgeOfTrades(list);
  assert.deepEqual([e.maxDrawdownR, e.dailyDrawdown, equityCurve(list).at(-1)!.cum], [2, true, 27.6]);
});

test('Kabul örneği: Günlük Tek İşlem 8 günde +13R ile +9.8R, fark +3.2R; İlk Zarar Sonrası 1/3 gün, +4.2R, en iyisi çıkınca —', () => {
  for (const all of [ALL, [...ALL].reverse(), [...ALL].sort((a, b) => b.rr - a.rr), [...ALL].sort((a, b) => a.rr - b.rr)]) {
    const [days, shown] = [tradeDays(all), ids(scoped('PROP'))];
    const one = oneADay(days, shown);
    assert.deepEqual([one.days, one.unclear, one.all.netR, one.first.netR, formatR(one.all.netR - one.first.netR)], [8, 4, 13, 9.8, '+3.2R']);
    const after = afterLoss(days, shown);
    assert.deepEqual([after.used, after.days, after.open, after.n, after.netR, after.withoutBest], [1, 3, 1, 1, 4.2, null]);
    const card = text(DayCard, { days, shown, pool: shown, byResult: false, onOpen: () => {} });
    assert.match(card, /İkinci Hak 1\/3 Gün Toplam Katkı \+4\.2R 1 İşlem En İyi İkinci İşlem Hariç —/);
    assert.match(card, /\+13R/);
    assert.match(card, /\+9\.8R/);
    assert.match(card, /\+3\.2R/);
  }
  // Demo kendi havuzudur: Prop'un günlerini ve ilk girişini değiştirmez
  const own = oneADay(tradeDays(ALL), ids(scoped('DEMO')));
  assert.deepEqual([own.days, own.all.netR, own.first.netR], [1, 2, 2]);
});

test('Kabul örneği: masada kalan 1.5R, korunan 2.8R; fiyatı bilinmeyen on yedi işlem sıfır sayılmaz, kayıtlı toplam değişmez', () => {
  const s = leftSummary(scoped('PROP'))!;
  assert.deepEqual([s.n, s.early, leftTotal(s.lost.trades, 'lost'), leftTotal(s.won.trades, 'won'), formatR(s.diff, 1)], [2, 2, '1.5R Masada Kaldı', '2.8R Korudun', '-1.3R']);
  assert.deepEqual([leftSummary(scoped('DEMO')), edgeOfTrades(scoped('PROP')).netR], [null, 27.6]);
});
