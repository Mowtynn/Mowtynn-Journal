import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyGlobalFilters, describeFilters, EMPTY_EXTRA_FILTERS, getMinTimestamp, GlobalTradeFilters } from '../src/lib/tradeFilters';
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

test('Hesap Türü: Prop / Hesapsız', () => {
  // hesap bilgisi olmayan eski kayıt Hesapsız sayılır
  assert.deepEqual(ids(applyGlobalFilters(all, f({ activeAccountCategory: 'DEMO' }), NOW)), ids([demo, legacy]));
});

test('tarih aralığı "şimdi"ye göre', () => {
  assert.deepEqual(ids(applyGlobalFilters(all, f({ globalDateLimit: '1w' }), NOW)), ids([p1]));
  assert.deepEqual(ids(applyGlobalFilters(all, f({ activeAccountCategory: 'DEMO', globalDateLimit: '1w' }), NOW)), ids([demo, legacy]));
  assert.deepEqual(ids(applyGlobalFilters(all, f({ globalDateLimit: '1m' }), NOW)), ids([p1, p2]));
  assert.equal(getMinTimestamp('all', NOW), 0);
  assert.equal(getMinTimestamp('1w', NOW), NOW - 7 * DAY);
});

test('filtreler birlikte VE ile çalışır', () => {
  const out = applyGlobalFilters(all, f({ globalSelectedStatuses: ['WIN'] }), NOW);
  assert.deepEqual(ids(out), ids([p1, fu]));
  assert.deepEqual(applyGlobalFilters(all, f({ activeAccountCategory: 'DEMO', globalSelectedStatuses: ['LOSS'] }), NOW), []);
});

test('seans filtresi metin normalizasyonuyla eşleşir', () => {
  assert.deepEqual(ids(applyGlobalFilters(all, f({ activeAccountCategory: 'DEMO', globalSelectedSessions: ['LONDON KZ'] }), NOW)), ids([demo]));
});

test('ek alan filtreleri: Asia Range, hızlı kayıt; kaldırılan alanların eski filtreleri yok sayılır', async () => {
  const { EMPTY_EXTRA_FILTERS, countExtraFilters, sanitizeExtraFilters } = await import('../src/lib/tradeFilters');
  const a = trade({ status: 'WIN', rr: 2, asiaRange: 'Swept', newsDay: true, confirmationTags: ['Discount', '1H POI'], tpTargets: ['PDH / PDL'], asiaRangeFvg: 'Var', riskPct: 0.5 });
  const b = trade({ status: 'LOSS', rr: -1, asiaRange: 'Range', newsDay: false, confirmationTags: ['Premium'], tpTargets: ['Asia High / Low'], riskPct: 1, quickEntry: true });
  const c = trade({ status: 'WIN', rr: 1 }); // alanlar girilmemiş
  const list = [a, b, c];
  // a, b, c hesapsız işlemler: HESAPSIZ kapsamında süzülür
  const x = (p: Partial<typeof EMPTY_EXTRA_FILTERS>) => f({ activeAccountCategory: 'DEMO', globalExtra: { ...EMPTY_EXTRA_FILTERS, ...p } });

  assert.deepEqual(ids(applyGlobalFilters(list, x({}), NOW)), ids(list), 'boş ek filtre listeyi değiştirmez');
  assert.deepEqual(ids(applyGlobalFilters(list, x({ asiaRanges: ['swept'] }), NOW)), [a.id]);
  // Eski kayıtlı (kaldırılmış) News Day / Target / Asia FVG / Confirmations filtreleri temizlenir, listeyi daraltmaz
  assert.deepEqual(ids(applyGlobalFilters(list, f({ activeAccountCategory: 'DEMO', globalExtra: sanitizeExtraFilters({ newsDay: 'YES', tpTargets: ['PDH / PDL'], asiaRangeFvgs: ['Var'], premiumDiscounts: ['Premium'] }) }), NOW)), ids(list));
  assert.deepEqual(ids(applyGlobalFilters(list, x({ onlyIncomplete: true }), NOW)), [b.id]);
  assert.equal(countExtraFilters({ ...EMPTY_EXTRA_FILTERS, asiaRanges: ['Range'], onlyIncomplete: true }), 2);
  assert.deepEqual(sanitizeExtraFilters({ newsDay: 'X', riskPcts: [1, 'a', -2], asiaRanges: ['A', 3] }), { ...EMPTY_EXTRA_FILTERS, asiaRanges: ['A'] });
});

test('türetilmiş boyut filtreleri: giriş saati; eski kayıtlı kaldırılmış boyut yok sayılır', async () => {
  const { EMPTY_EXTRA_FILTERS, sanitizeExtraFilters } = await import('../src/lib/tradeFilters');
  const a = trade({ id: 'fa', status: 'BREAKEVEN', rr: 0, entryClock: '09:10', afterExitTp: true });
  const b = trade({ id: 'fb', status: 'LOSS', rr: -1, entryClock: '10:40' });
  const run = (dims: any) => ids(applyGlobalFilters([a, b], f({ activeAccountCategory: 'DEMO', globalExtra: { ...EMPTY_EXTRA_FILTERS, dims } }), NOW));
  // Ekim: Türkiye 7 saat ileride, 09:10 → 02:10 New York
  assert.deepEqual(run({ entryHour1h: ['02:00–03:00'] }), ['fa']);
  assert.deepEqual(run({ entryHour1h: ['02:00–03:00', '03:00–04:00'] }), ['fa', 'fb']);
  assert.deepEqual(run({}), ['fa', 'fb']);
  // Depoda kalmış eski "İşlem Yönetimi" / "Planlanan R:R" seçimi temizlenir, listeyi gizlice süzmez
  const clean = sanitizeExtraFilters({ dims: { management: ['Kısmi Kâr'], plannedRR: ['1:4+'], afterExitTp: ['x'], rangeSize: ['Dar (< 0.8×)'] } });
  assert.deepEqual(clean.dims, {});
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
        globalExtra: { ...EMPTY_EXTRA_FILTERS, onlyIncomplete: true, dims: { weekday: ['Salı'], entryHour1h: ['05:00–06:00'], tradeOfDay: ['1. İşlem'] } },
      }),
    ),
    ['Son 3 ay', 'Salı', 'EURUSD / XAUUSD', 'Short', 'Win / BE', 'London', '05:00–06:00 NY', 'Günün 1. işlemi', 'Tamamlanmamış hızlı kayıtlar'],
  );
});
