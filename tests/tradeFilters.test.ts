import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyGlobalFilters, countExtraFilters, describeFilters, EMPTY_EXTRA_FILTERS, getMinTimestamp, GlobalTradeFilters, sanitizeExtraFilters } from '../src/lib/tradeFilters';
import { recentSince } from '../src/lib/tradingTime';
import { NOW, DAY, trade } from './fixtures';

const none: GlobalTradeFilters = {
  activeAccountCategory: 'PROP',
  globalDateLimit: 'all',
  globalSelectedAssets: [],
  globalSelectedSessions: [],
  globalSelectedStatuses: [],
  globalSelectedTypes: [],
  globalSelectedTrendTypes: [],
};
const f = (p: Partial<GlobalTradeFilters>) => ({ ...none, ...p });

const p1 = trade({ status: 'WIN', rr: 3, accountId: 'a', accountStage: 1, accountCategory: 'CHALLENGE', platform: 'FTMO 10K · Phase 1', createdAt: NOW - 2 * DAY, asiaRangePips: 4 });
const p2 = trade({ status: 'LOSS', rr: -1, accountId: 'b', accountStage: 2, accountCategory: 'CHALLENGE', platform: 'FTMO 10K · Phase 2', createdAt: NOW - 10 * DAY });
const fu = trade({ status: 'WIN', rr: 2, accountId: 'c', accountStage: 0, accountCategory: 'FUNDED', platform: 'FTMO 10K · Funded', createdAt: NOW - 40 * DAY, asiaRangePips: 12 });
const demo = trade({ status: 'BREAKEVEN', rr: 0, accountCategory: 'DEMO', createdAt: NOW - DAY, session: 'London KZ' });
const legacy = trade({ status: 'WIN', rr: 1, createdAt: NOW - DAY }); // eski kayıt: hesap bilgisi yok
const all = [p1, p2, fu, demo, legacy];
const ids = (list: { id: string }[]) => list.map((t) => t.id);

test('PROP eski Challenge / Funded kayıtlarını ve yeni prop işlemlerini kapsar; hesapsızlar dışarıda', () => {
  assert.deepEqual(ids(applyGlobalFilters(all, none, NOW)), ids([p1, p2, fu]));
  const fresh = trade({ status: 'WIN', rr: 1, prop: true, createdAt: NOW - DAY });
  assert.deepEqual(ids(applyGlobalFilters([fresh, demo], none, NOW)), ids([fresh]));
});

test('Hesap Türü: Prop / Demo', () => {
  // hesap bilgisi olmayan eski kayıt Demo sayılır
  assert.deepEqual(ids(applyGlobalFilters(all, f({ activeAccountCategory: 'DEMO' }), NOW)), ids([demo, legacy]));
});

test('tarih aralığı "şimdi"ye göre', () => {
  assert.deepEqual(ids(applyGlobalFilters(all, f({ globalDateLimit: '1w' }), NOW)), ids([p1]));
  assert.deepEqual(ids(applyGlobalFilters(all, f({ activeAccountCategory: 'DEMO', globalDateLimit: '1w' }), NOW)), ids([demo, legacy]));
  assert.deepEqual(ids(applyGlobalFilters(all, f({ globalDateLimit: '1m' }), NOW)), ids([p1, p2]));
  assert.equal(getMinTimestamp('all', NOW), 0);
  assert.equal(getMinTimestamp('1w', NOW), recentSince(7, NOW)); // bugün dahil 7 gün, günün başından
});

test('filtreler birlikte VE ile çalışır', () => {
  const out = applyGlobalFilters(all, f({ globalSelectedStatuses: ['WIN'] }), NOW);
  assert.deepEqual(ids(out), ids([p1, fu]));
  assert.deepEqual(applyGlobalFilters(all, f({ activeAccountCategory: 'DEMO', globalSelectedStatuses: ['LOSS'] }), NOW), []);
});

test('seans filtresi metin normalizasyonuyla eşleşir', () => {
  assert.deepEqual(ids(applyGlobalFilters(all, f({ activeAccountCategory: 'DEMO', globalSelectedSessions: ['LONDON KZ'] }), NOW)), ids([demo]));
});

test('eksik hızlı kayıt filtresi; kaldırılan filtrelerin kayıtlı seçimleri listeyi gizlice daraltmaz', () => {
  const a = trade({ id: 'fa', status: 'WIN', rr: 2, asiaRange: 'Swept', entryNy: '09:10' });
  const b = trade({ id: 'fb', status: 'LOSS', rr: -1, quickEntry: true });
  const run = (globalExtra: GlobalTradeFilters['globalExtra']) => ids(applyGlobalFilters([a, b], f({ activeAccountCategory: 'DEMO', globalExtra }), NOW));
  assert.deepEqual(run(EMPTY_EXTRA_FILTERS), ['fa', 'fb']);
  assert.deepEqual(run({ ...EMPTY_EXTRA_FILTERS, onlyIncomplete: true }), ['fb']);
  assert.deepEqual(sanitizeExtraFilters({ reasons: ['SMT Sweep'], onlyIncomplete: true }), { onlyIncomplete: true }, 'kaldırılan giriş sebebi süzgeci');
  assert.equal(countExtraFilters({ ...EMPTY_EXTRA_FILTERS, onlyIncomplete: true }), 1);
  const eski = sanitizeExtraFilters({ asiaRanges: ['Swept'], newsDay: 'YES', tpTargets: ['PDH / PDL'], dims: { weekday: ['Salı'], entryHour1h: ['02:00–03:00'], management: ['x'] } });
  assert.deepEqual(eski, EMPTY_EXTRA_FILTERS);
  assert.deepEqual(run(eski), ['fa', 'fb']);
  for (const bad of [null, undefined, 5, 'x', []]) assert.deepEqual(sanitizeExtraFilters(bad as never), EMPTY_EXTRA_FILTERS);
});

test('İşlem Tipi süzgeci: elle seçilmemişse fiyattan bulunan tipe bakar', () => {
  const kind = (id: string, k: string | null, trend?: string) => trade({ id, status: 'WIN', rr: 1, trend, market: JSON.stringify({ v: 8, key: '', bars: { t: 0, tick: 1, base: 1, data: '' }, levels: [], gaps: [], entry: 1, kind: k }) });
  const list = [kind('bulunan', 'Reversal'), kind('elle', 'Reversal', 'Continuation'), kind('bos', null)];
  const run = (v: string) => ids(applyGlobalFilters(list, f({ activeAccountCategory: 'DEMO', globalSelectedTrendTypes: [v] }), NOW));
  assert.deepEqual([run('Reversal'), run('CONTINUATION')], [['bulunan'], ['elle']]);
});

test('durumu ya da yönü bozuk kayıt analizlere girmez (net R ile WR / Long-Short toplamları tutarlı kalır)', () => {
  const badStatus = trade({ status: 'OPEN' as any, rr: 5, accountCategory: 'CHALLENGE', createdAt: NOW - DAY });
  const badType = trade({ type: 'X' as any, status: 'WIN', rr: 2, accountCategory: 'CHALLENGE', createdAt: NOW - DAY });
  assert.deepEqual(ids(applyGlobalFilters([...all, badStatus, badType], none, NOW)), ids([p1, p2, fu]));
});

test('describeFilters: açık filtreler kısa metne döner, filtre yoksa boş', () => {
  assert.deepEqual(describeFilters(none), []);
  assert.deepEqual(
    describeFilters(
      f({
        globalDateLimit: '3m',
        globalSelectedAssets: ['EURUSD', 'XAUUSD'],
        globalSelectedTypes: ['SHORT'],
        globalSelectedStatuses: ['WIN', 'BREAKEVEN'],
        globalSelectedSessions: ['London'],
        globalExtra: { ...EMPTY_EXTRA_FILTERS, onlyIncomplete: true },
      }),
    ),
    ['Son 3 Ay', 'EURUSD / XAUUSD', 'Short', 'London', 'Kazanç / Breakeven', 'Tamamlanmamış Hızlı Kayıtlar'],
  );
});
