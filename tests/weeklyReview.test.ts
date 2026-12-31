import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeWeekReview, currentWeekStart, isWeeklyEntry, planQuestion, planStats, weekLabel, weekRows, weekStartOf, weeklyEntryScope } from '../src/lib/weeklyReview';
import { normalizeJournal } from '../src/lib/recordStore';
import { asksOnPanel, asksPlan, openSteps, planOf } from '../src/lib/market/steps';
import { queryOf, RECORD_VERSION } from '../src/lib/market/query';
import { packMarket } from '../src/lib/market/stored';
import { entryTimestamp, nyInputToTs } from '../src/lib/tradingTime';
import { trade } from './fixtures';
import type { JournalEntry, Trade } from '../src/types';

const at = (day: string, clock = '05:20') => entryTimestamp(day, clock)!;
const t = (id: string, day: string, rr: number, onPlan?: boolean) => trade({ id, status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', rr, createdAt: at(day), ...(onPlan === undefined ? {} : { onPlan }) });
const old = (date: string, over: Partial<JournalEntry> = {}): JournalEntry => ({ id: `weekly-${date}`, date, title: '', content: '', createdAt: 1, updatedAt: 1, ...over });

test('hafta sınırları: Pazartesi–Pazar; ay ve yıl geçişi', () => {
  assert.equal(weekStartOf('2026-10-22'), '2026-10-19'); // Perşembe → Pazartesi
  assert.equal(weekStartOf('2026-10-19'), '2026-10-19'); // Pazartesi kendisi
  assert.equal(weekStartOf('2026-10-25'), '2026-10-19'); // Pazar aynı haftada
  assert.equal(weekStartOf('2027-01-01'), '2026-12-28'); // yıl geçişi
  assert.equal(weekLabel('2026-10-19'), '19–25 Eki 2026');
  assert.equal(weekLabel('2026-10-26'), '26 Eki – 1 Kas 2026');
});

test('bu hafta Türkiye\'de Pazartesi gece yarısı değişir (yaz ve kış)', () => {
  assert.equal(currentWeekStart(Date.UTC(2026, 11, 20, 20, 59)), '2026-12-14');
  assert.equal(currentWeekStart(Date.UTC(2026, 11, 20, 21, 0)), '2026-12-21');
  assert.equal(currentWeekStart(Date.UTC(2026, 6, 5, 20, 59)), '2026-06-29');
  assert.equal(currentWeekStart(Date.UTC(2026, 6, 5, 21, 0)), '2026-07-06');
});

test('haftanın özeti: toplamlar, günler, önceki hafta', () => {
  const trades = [t('a', '2026-10-19', 2), t('b', '2026-10-20', -1), t('c', '2026-10-20', 0), t('d', '2026-10-25', 1), t('p', '2026-10-14', -1)];
  const r = computeWeekReview(trades, '2026-10-19');
  assert.deepEqual([r.totals.n, r.totals.netR, r.totals.wins, r.totals.losses, r.totals.breakevens, r.totals.winRate], [4, 2, 2, 1, 1, 50]);
  assert.deepEqual([r.previous.n, r.previous.netR], [1, -1]);
  assert.deepEqual(r.days.map((d) => d.n), [1, 2, 0, 0, 0, 0, 1]);
  assert.equal(r.days[0].netR, 2);
});

test('haftanın sorusu: hafta sonu bu hafta, hafta içi geçen hafta; hepsi işaretliyse sorulmaz', () => {
  const now = (iso: string) => Date.parse(iso);
  const list = [t('a', '2026-12-29', 2), t('b', '2026-12-31', -1), t('c', '2027-01-05', 3)];
  // Cuma: biten hafta henüz sorulmaz, bir önceki haftada işlem yok
  assert.equal(planQuestion(list, now('2027-01-01T18:00:00Z')), null);
  const sat = planQuestion(list, now('2027-01-02T09:00:00Z'))!;
  assert.deepEqual([sat.weekStart, sat.current, sat.total, sat.open.map((x) => x.id)], ['2026-12-28', true, 2, ['a', 'b']]);
  // Cumartesi Türkiye'de gece yarısı başlar
  assert.equal(planQuestion(list, now('2027-01-01T20:59:00Z')), null);
  assert.equal(planQuestion(list, now('2027-01-01T21:00:00Z'))?.weekStart, '2026-12-28');
  // Hafta içi cevaplanmamış geçen hafta
  const wed = planQuestion(list, now('2027-01-06T09:00:00Z'))!;
  assert.deepEqual([wed.weekStart, wed.current], ['2026-12-28', false]);
  // İşaretlenince kalkar; o haftaya sonradan işlem eklenirse yalnızca o sorulur
  const marked = [t('a', '2026-12-29', 2, true), t('b', '2026-12-31', -1, false), t('c', '2027-01-05', 3)];
  assert.equal(planQuestion(marked, now('2027-01-06T09:00:00Z')), null);
  const late = planQuestion([...marked, t('d', '2026-12-30', 1)], now('2027-01-06T09:00:00Z'))!;
  assert.deepEqual([late.total, late.open.map((x) => x.id)], [3, ['d']]);
  assert.equal(planQuestion([], now('2027-01-02T09:00:00Z')), null);
});

test('haftanın cevabı Kural Kontrolü’nden: adımlar tamsa uydu, belirsiz uymadı sayılmaz ve sorulmaz, ilk TP 2R altındaysa uymadı', () => {
  const now = Date.parse('2027-01-02T09:00:00Z');
  const plan = (price: number) => ({ swept: [{ group: 'AS' as const, side: 'high' as const, at: at('2026-12-29', '02:05'), open: true }], goal: { group: 'AS' as const, side: 'low' as const, price } });
  const read = (x: Trade, price: number, first = false): Trade => {
    const stop = x.type === 'LONG' ? 0.99 : 1.01;
    const priced = { ...x, asset: 'EURUSD', entryNy: '05:20', fill: { entry: 1, exit: 1, stop, closedAt: x.createdAt, target: price, ...(first ? { first: { stop, target: price } } : {}) } };
    const q = queryOf(priced)!;
    return { ...priced, market: packMarket(q, { v: RECORD_VERSION, next: 0, at: q.at, out: null, entry: 1, exit: null, stop: x.type === 'LONG' ? 0.99 : 1.01, bars: { t0: 0, step: 1, data: '' } as never, ema: [1, 1], levels: [], asia: null, gaps: [], smt: null, reason: 'SMT Sweep', plan: plan(price), dir: null, run: null, left: null }) };
  };
  const away = (x: Trade, r: number, first = false) => read(x, x.type === 'LONG' ? 1 + r / 100 : 1 - r / 100, first);
  const kept = away(t('a', '2026-12-29', 2), 3, true);
  const early = away(t('b', '2026-12-30', -1), 1.2);
  const s = planStats([kept, early]);
  assert.deepEqual([s.on.n, s.off.n, s.open], [1, 0, 1]);
  assert.deepEqual([openSteps(kept), openSteps(early), openSteps({ ...early, onPlan: false })], [[], ['İlk TP Yazmıyor'], []]);
  assert.equal(planQuestion([kept, early], now), null, 'eksik bilgi yeni soru çıkarmaz');
  assert.deepEqual(planStats([kept, { ...early, onPlan: false }]).off.n, 1, 'elle');
  assert.deepEqual(planStats([kept, away(t('e', '2026-12-30', -1), 1.2, true)]).off.n, 1, 'emirdeki ilk TP 2R altında');
  // Kurallar 24 Aralık 2026'da son halini aldı: daha eskisi elle işaretlenir, Ana Panel'de sorulmaz
  const before = away(t('c', '2026-12-23', 1), 1.2);
  assert.deepEqual([planOf(before), asksPlan(before, now), asksOnPanel(before, now)], [undefined, true, false]);
  // Kaydı birazdan hesaplanacak işlem beklenir; saati yazılmamış olan sorulur
  const soon = { ...t('d', '2026-12-31', 1), asset: 'EURUSD', entryNy: '05:20' };
  assert.deepEqual([asksOnPanel(soon, now), asksOnPanel({ ...soon, entryNy: undefined }, now)], [false, true]);
});

test('plana uyan ve uymayan: işlem başı ortalama; işaretsizler ayrı sayılır', () => {
  const s = planStats([t('a', '2026-12-14', 2, true), t('b', '2026-12-14', -1, true), t('c', '2026-12-15', -1, false), t('d', '2026-12-16', 3)]);
  assert.deepEqual(s.on, { n: 2, netR: 1, avgR: 0.5 });
  assert.deepEqual(s.off, { n: 1, netR: -1, avgR: -1 });
  assert.equal(s.open, 1);
  assert.deepEqual(planStats([]).on, { n: 0, netR: 0, avgR: 0 });
});

test('geçmiş haftalar: işlem alınmış ya da yazılmış her hafta, en yeni önce; eski yazı ve odak korunur', () => {
  const rows = weekRows(
    [t('a', '2026-11-30', 2, true), t('b', '2026-12-06', -1), t('c', '2026-12-08', 3), trade({ id: 'x', status: 'WIN', rr: 1, createdAt: Number.NaN })],
    [
      old('2026-11-23', { weekly: { good: '', avoid: '', focus: ' sabırlı ol ' } }),
      old('2026-11-30', { focusKept: 'yes' }),
      old('2026-11-16'), // boş kayıt: satır açmaz
    ],
  );
  assert.deepEqual(rows.map((r) => r.weekStart), ['2026-12-07', '2026-11-30', '2026-11-23']);
  assert.deepEqual([rows[1].totals.n, rows[1].totals.netR, rows[1].plan.on.n, rows[1].plan.open], [2, 1, 1, 1]);
  assert.equal(rows[1].focus, 'sabırlı ol'); // uyum işaretinin hangi odağa ait olduğu
  assert.equal(rows[1].entry?.focusKept, 'yes');
  assert.equal(rows[2].totals.n, 0);
  assert.equal(rows[0].entry, undefined);
});

test('eski haftalık kayıt: kapsamı kimliğinden okunur, bilinmeyen uyum işareti düşer', () => {
  assert.equal(weeklyEntryScope({ id: 'weekly-2026-10-19' }), '');
  assert.equal(weeklyEntryScope({ id: 'weekly-2026-10-19--demo' }), 'demo');
  assert.ok(isWeeklyEntry(old('2026-10-19')));
  assert.equal(isWeeklyEntry({ id: 'j1' }), false);
  assert.equal(normalizeJournal(old('2026-10-19', { focusKept: 'no' }))?.focusKept, 'no');
  assert.equal(normalizeJournal({ ...old('2026-10-19'), focusKept: 'belki' })?.focusKept, undefined);
  // Eski kayıtların zaman damgası değişmez
  assert.equal(nyInputToTs('2026-10-19T09:30'), Date.parse('2026-10-19T13:30:00Z'));
});
