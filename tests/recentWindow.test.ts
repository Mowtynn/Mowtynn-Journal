import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { inCloseOrder, sureEdges } from '../src/lib/closeOrder';
import { edgeOfTrades } from '../src/lib/edgeStats';
import { equityCurve } from '../src/lib/performance';
import { recentWindow } from '../src/lib/recentWindow';
import { recoveryOf } from '../src/lib/recovery';
import { applyGlobalFilters } from '../src/lib/tradeFilters';
import { sinceStart } from '../src/lib/statsStart';
import { trade } from './fixtures';

/** Kapanış sırasına dayanan iki ölçü: Son 20 İşlem ve zirveye dönüş. Sayılar uydurma */
const DAY = 86_400_000;
const START = Date.UTC(2027, 0, 4, 9);
let k = 0;
/** `day`. günün `minute`. dakikasında kapanan işlem; dakika verilmezse kapanışı bilinmez */
const closed = (r: number, day: number, minute?: number, more: Partial<Trade> = {}): Trade => {
  const at = START + day * DAY;
  return trade({
    id: `t${String(k++).padStart(4, '0')}`, rr: r, status: Math.abs(r) <= 0.1 ? 'BREAKEVEN' : r > 0 ? 'WIN' : 'LOSS', createdAt: at,
    ...(minute === undefined ? {} : { fill: { entry: 1, exit: 1, openedAt: at + 7, closedAt: at + minute * 60_000 + 7000 } }), ...more,
  });
};
const inRow = (rs: readonly number[]) => rs.map((r, i) => closed(r, i, 30));
const window = (list: readonly Trade[]) => recentWindow(inCloseOrder(list));
const repeat = (r: number, n: number) => Array.from({ length: n }, () => r);
/** Karışık ama her seferinde aynı sonuçlar */
const mixed = (n: number) => Array.from({ length: n }, (_, i) => [2, -1, -1, 0, 3.1, -0.6, 1.4][(i * 5) % 7]);

test('Son 20: 20, 21, 39, 40, 41, 100 ve 200 işlemde nokta sayısı; kıyas 40. işlemde başlar, geçmiş pencereyle örtüşmez', () => {
  assert.deepEqual([0, 19].map((n) => { const w = window(inRow(mixed(n))); return [w.n, w.points.length, w.last]; }), [[0, 0, null], [19, 0, null]]);
  for (const [n, points] of [[20, 1], [21, 2], [39, 20], [40, 21], [41, 22], [100, 81], [200, 181]]) {
    const rs = mixed(n);
    const w = window(inRow(rs));
    assert.equal(w.points.length, points, `${n} işlem`);
    assert.equal(w.past?.n ?? 0, n >= 40 ? n - 20 : 0, `${n} işlemde geçmiş`);
    assert.deepEqual(w.points.filter((p) => p.past !== null).map((p) => p.n)[0], n >= 40 ? 40 : undefined);
    // Her nokta yalnızca o ana kadar bilinenden, tek tek hesaplanınca da aynı
    const mean = (list: number[]) => Math.round((list.reduce((s, r) => s + r, 0) / list.length) * 1e6) / 1e6;
    for (const p of w.points) {
      assert.ok(Math.abs(p.last! - mean(rs.slice(p.n - 20, p.n))) < 2e-6);
      if (p.n >= 40) assert.ok(Math.abs(p.past! - mean(rs.slice(0, p.n - 20))) < 2e-6);
    }
    const end = w.points[w.points.length - 1];
    assert.deepEqual([end.last, end.past], [w.last!.expectancy, w.past?.expectancy ?? null], 'yazılan sayı eğrinin son noktasıdır');
  }
});

test('Son 20: iki dönemin ölçüleri ve fark; kayıp yoksa Profit Factor yazılmaz', () => {
  const w = window(inRow([...repeat(2, 10), ...repeat(-1, 10), ...repeat(2, 8), ...repeat(-1, 10), 0, 0]));
  assert.deepEqual([w.past!.expectancy, w.last!.expectancy, w.diff], [0.5, 0.3, -0.2]);
  assert.deepEqual([w.past!.winRate, w.last!.winRate, w.past!.profitFactor, w.last!.profitFactor], [50, 40, 2, 1.6]);
  assert.deepEqual([w.last!.avgWin, w.last!.avgLoss, w.last!.breakevens], [2, -1, 2]);
  const flat = window(inRow(repeat(0, 20)));
  assert.deepEqual([flat.last!.expectancy, flat.last!.winRate, flat.last!.profitFactor, flat.diff], [0, 0, null, null]);
  assert.equal(window(inRow(repeat(1.5, 20))).last!.profitFactor, null);
});

test('Son 20: yeni kapanış eski noktaları değiştirmez, eski işlemi düzeltmek yalnızca onu içeren pencereleri değiştirir', () => {
  const list = inRow(mixed(60));
  const before = window(list).points;
  assert.deepEqual(window([...list, closed(5, 60, 30)]).points.slice(0, before.length), before);
  // 30. işlem düzeltilir: onu içeren pencereler 30-49, geçmişe girdiği noktalar 50 ve sonrası
  const fixed = window(list.map((t, i) => (i === 29 ? { ...t, rr: t.rr + 1 } : t))).points;
  const changed = (key: 'last' | 'past') => fixed.filter((p, i) => p[key] !== before[i][key]).map((p) => p.n);
  assert.deepEqual([changed('last')[0], changed('last').length, changed('past')[0], changed('past').length], [30, 20, 50, 11]);
  // Listenin sırası önemsizdir; başlangıç günü eskileri sayımdan çıkarır
  assert.deepEqual(window([...list].reverse()).points, before);
  assert.equal(window(sinceStart(list, new Date(START + 45 * DAY).toISOString().slice(0, 10))).n, 15);
});

test('Son 20: Demo Prop’un penceresine girmez; filtreler kendi alt kümesini sayar', () => {
  const list = [...inRow(mixed(19)).map((t) => ({ ...t, prop: true })), closed(2, 19, 30, { accountCategory: 'DEMO' })];
  const none = { globalDateLimit: 'all', globalSelectedAssets: [], globalSelectedSessions: [], globalSelectedStatuses: [], globalSelectedTypes: [], globalSelectedTrendTypes: [] };
  const seen = (more: object) => window(applyGlobalFilters(list, { activeAccountCategory: 'PROP', ...none, ...more } as never, START + 30 * DAY));
  assert.deepEqual([seen({}), seen({ activeAccountCategory: 'DEMO' })].map((w) => [w.n, w.points.length]), [[19, 0], [1, 0]], 'Demo ilk noktayı açmaz');
  assert.equal(seen({ globalSelectedStatuses: ['WIN'] }).n, list.slice(0, 19).filter((t) => t.status === 'WIN').length);
});

test('Sırası bilinmeyen kapanışlar: pencerenin içindeyse önemsiz, sınırını kesiyorsa yalnızca o nokta belirsiz', () => {
  // 21 işlem; 5. gün kapanış saati yazılmamış iki farklı sonuç var
  const loose = (day: number, a: number, b: number) => [closed(a, day), closed(b, day)];
  const build = (at: number, a = 3, b = -1) => [...inRow(mixed(at)), ...loose(at, a, b), ...Array.from({ length: 19 }, (_, i) => closed(1, at + 1 + i, 30))];
  // İkili pencerenin sınırında: 21 işlemin ilk ikisi. Birinin dışarıda kaldığı son nokta belirsizdir
  const cut = window(build(0));
  assert.deepEqual([cut.n, cut.points.map((p) => p.last !== null), cut.unclear, cut.last], [21, [true, false], true, null]);
  assert.equal(window(build(0, 2, 2)).unclear, false, 'sonuçları aynıysa sıra fark etmez');
  // İkisi de pencerenin içinde: hesaplanır
  const inside = window([...inRow(mixed(10)), ...loose(10, 3, -1), ...Array.from({ length: 10 }, (_, i) => closed(1, 11 + i, 30))]);
  assert.deepEqual([inside.n, inside.unclear, inside.last !== null, inside.dayOnly], [22, false, true, 2]);
  // Aynı dakikada kapanan iki işlemin saniyesi yazıyorsa sıra bellidir, yazmıyorsa değildir
  const pair = (s1: number, s2: number) => { const [a, b] = [closed(2, 0, 30), closed(-1, 0, 30)]; a.fill!.closedAt += s1 - 7000; b.fill!.closedAt += s2 - 7000; return sureEdges(inCloseOrder([a, b]))[1]; };
  assert.deepEqual([pair(5000, 40_000), pair(5000, 5000), pair(0, 0)], [true, false, false]);
});

test('Zirveye dönüş: ilk düşüş ve zirveye varan işlem dahil; açık düşüş rekora girmez', () => {
  const of = (list: readonly Trade[]) => recoveryOf(inCloseOrder(list));
  assert.deepEqual(of(inRow([2, -1, -1, 2, -1])), { deepest: 2, longest: { days: 3, trades: 3 }, now: { r: 1, days: 1, trades: 1 }, daily: false });
  // Aynı günde, saatleri belli: gün bir, işlem üç
  const sameDay = [2, -1, -1, 2, -1].map((r, i) => closed(r, 0, 10 * (i + 1)));
  assert.deepEqual(of(sameDay), { deepest: 2, longest: { days: 1, trades: 3 }, now: { r: 1, days: 1, trades: 1 }, daily: false });
  // Aynı günde, saatleri bilinmiyor: gün sonu +1R, düşüş yaşandığı kanıtlanamaz
  assert.deepEqual(of([2, -1, -1, 2, -1].map((r) => closed(r, 0))), { deepest: 0, longest: null, now: null, daily: true });
  // Zararla başlangıç da düşüştür (zirve 0R); eski zirveye eşitlenince biter
  assert.deepEqual(of(inRow([-1, 1])), { deepest: 1, longest: { days: 2, trades: 2 }, now: null, daily: false });
  assert.deepEqual(of(inRow([1, 2, 0, 1])), { deepest: 0, longest: null, now: null, daily: false }, 'zirvede geçen süre sayılmaz');
  // En derin ile en uzun ayrı dönemler olabilir; eşit günde işlemi çok olan
  const two = of([...inRow([5, -3, 3]), ...[-1, 0.2, 0.2, 0.2, 0.4].map((r, i) => closed(r, 10 + i, 30))]);
  assert.deepEqual([two.deepest, two.longest, two.now], [3, { days: 5, trades: 5 }, null]);
  const tie = of([closed(2, 0, 10), closed(-1, 1, 10), closed(1, 2, 10), closed(-1, 3, 10), closed(-1, 3, 20), closed(2, 4, 10)]);
  assert.deepEqual(tie.longest, { days: 2, trades: 3 });
  // Kayan nokta artığı zirveye varışı geciktirmez
  assert.equal(of(inRow([0.3, -0.1, -0.2, 0.1, 0.2])).now, null);
});

test('Sıra yalnızca sonucu değiştiriyorsa gün sonuna geçilir; En Derin Düşüş, eğri ve dışa aktarım aynı hesaptandır', () => {
  // Saati bilinmeyen iki kayıp: hangisi önce olursa olsun düşüş aynıdır
  const same = [closed(2, 0, 30), closed(-1, 1), closed(-0.5, 1), closed(2, 2, 30)];
  assert.deepEqual(recoveryOf(inCloseOrder(same)), { deepest: 1.5, longest: { days: 2, trades: 3 }, now: null, daily: false });
  // Bir günün belirsizliği ertesi günün düşüşünü de değiştirir: önce +3 sonra −1 kapandıysa ertesi günün −1'i 2R'lik düşüş yapar
  const linked = [closed(3, 0), closed(-1, 0), closed(-1, 1), closed(3, 1), closed(1, 2, 30)];
  assert.deepEqual(recoveryOf(inCloseOrder(linked)), { deepest: 0, longest: null, now: null, daily: true });
  // Bir kazanç bir kayıp: gün içi dibi bilinmez
  const mixedDay = [closed(2, 0, 30), closed(-1, 1), closed(3, 1), closed(-1, 2, 30)];
  const edge = edgeOfTrades(mixedDay);
  assert.deepEqual([edge.maxDrawdownR, edge.dailyDrawdown], [1, true]);
  assert.deepEqual(equityCurve(mixedDay).map((p) => p.drawdown), [0, null, 0, -1], 'gün içindeki noktanın zirveden uzaklığı yazılmaz');
  const list = inRow(mixed(50));
  const [e, curve] = [edgeOfTrades(list), equityCurve([...list].reverse())];
  assert.deepEqual([e.maxDrawdownR, e.dailyDrawdown], [Math.max(...curve.map((p) => -p.drawdown!)), undefined]);
  assert.equal(curve[curve.length - 1].cum, e.netR);
  // Kapanış sırası giriş sırasından ayrı olabilir: önce açılan sonra kapanmış
  const [slow, quick] = [closed(3, 0, 600), closed(-1, 0, 60)];
  assert.deepEqual(equityCurve([slow, quick]).map((p) => p.cum), [-1, 2]);
});
