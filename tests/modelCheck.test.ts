import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModelCheck } from '../src/lib/modelCheck';
import { migrateStrategyList } from '../src/lib/strategyLists';
import { nyInputToTs } from '../src/lib/tradingTime';
import type { Trade } from '../src/types';

let n = 0;
const tr = (p: Partial<Trade>): Trade => ({
  id: `t${n++}`, asset: 'EURUSD', type: 'SHORT', rr: 2, status: 'WIN', notes: '', screenshot: null, createdAt: 1_700_000_000_000 + n * 1000, ...p,
} as Trade);

test('Model Kontrolü: işlem tipi, giriş saati, session, parite soruları; sıralama ve boş alanlar', () => {
  const day = nyInputToTs('2026-12-29T12:00')!;
  const trades = [
    tr({ createdAt: day, trend: 'Reversal', entryClock: '13:20', session: 'London', rr: 2 }),
    tr({ createdAt: day, trend: 'Reversal', entryClock: '13:55', session: 'London', rr: -1, status: 'LOSS', asset: 'XAUUSD' }),
    tr({ createdAt: day, trend: 'Continuation', entryClock: '02:30', session: 'Asia', rr: 3 }),
    tr({ createdAt: day, trend: 'Reversal', entryClock: '15:10', session: 'NY AM', rr: -1, status: 'LOSS' }),
    tr({ level: 'CRT', sweepTime: '02:05' }), // eski kayıt: kaldırılan alanlar soruya girmez
  ];
  const qs = buildModelCheck(trades, day);
  assert.deepEqual(qs.map((q) => q.id), ['trend', 'hour', 'session', 'asset']);
  const q = (id: string) => qs.find((x) => x.id === id)!;
  assert.deepEqual(q('trend').rows.map((r) => [r.label, r.edge.n]), [['Continuation', 1], ['Reversal', 3]]);
  assert.equal(q('trend').unspecified, 1);
  // Saatler New York, işlem günü sırasıyla (Asia akşamı önce); yanında Türkiye karşılığı
  assert.deepEqual(q('hour').rows.map((r) => [r.label, r.hint, r.edge.n]), [
    ['18:00–19:00', 'TSİ 02–03', 1],
    ['05:00–06:00', 'TSİ 13–14', 2],
    ['07:00–08:00', 'TSİ 15–16', 1],
  ]);
  assert.equal(q('hour').unspecified, 1);
  assert.deepEqual(q('session').rows.map((r) => [r.label, r.edge.n]), [['London', 2], ['Asia', 1], ['NY AM', 1]]);
  assert.deepEqual(q('asset').rows.map((r) => [r.label, r.edge.n]), [['EURUSD', 4], ['XAUUSD', 1]]);
  // Satırdaki işlemler o grubun işlemleri (dokununca açılan liste)
  assert.deepEqual(q('hour').rows[1].trades.map((t) => t.entryClock), ['13:20', '13:55']);
});

test('Liste göçü: eski varsayılanlar gider, kullanıcının ekledikleri kalır, ikinci kez değişmez', () => {
  const poi = migrateStrategyList('poiTimeframes', ['15M', '1H', '4H', 'Daily', 'Monthly'])!;
  assert.deepEqual(poi, ['1H', '4H', 'Daily', 'Weekly', 'SMT Sweep', 'Monthly']);
  assert.equal(migrateStrategyList('poiTimeframes', poi), null);
  const conf = migrateStrategyList('premiumDiscounts', ['Premium', 'Discount', 'Equilibrium / OTE', 'cTrend', 'LRLR', 'Breaker'])!;
  assert.deepEqual(conf, ['SMT', 'cTrend', 'LRLR', '2nd Entry', 'SMT Sweep', 'Breaker']);
  assert.equal(migrateStrategyList('assets', ['EURUSD']), null);
  // 1. adımı almış liste: yalnızca yeniden adlandırma (kullanıcının sırası ve ekledikleri korunur)
  assert.deepEqual(
    migrateStrategyList('poiTimeframes', ['1H', '1H (4H İçinde)', '4H', 'Daily', 'Weekly', 'Gap Yok'], false),
    ['1H', '4H', 'Daily', 'Weekly', 'SMT Sweep'],
  );
  assert.deepEqual(
    migrateStrategyList('premiumDiscounts', ['SMT', 'cTrend', 'LRLR', '2. Giriş', 'TYNN', 'IFVG', 'FVG IN FVG'], false, true, false),
    ['SMT', 'cTrend', 'LRLR', '2nd Entry', 'TYNN', 'IFVG', 'FVG IN FVG'],
  );
  assert.deepEqual(
    migrateStrategyList('levels', ['Asia H/L', 'PDH/PDL', 'PWH/PWL', 'PMH/PML', 'CRT 01:00', 'CRT 05:00'], false),
    ['Asia H/L', 'PDH/PDL', 'PWH/PWL', 'PMH/PML', 'CRT', 'FVG'],
  );
});

test('eski adlı işlem değerleri okunurken yeni ada çevrilir', async () => {
  const { normalizeTrade } = await import('../src/lib/tradeModel');
  const t = normalizeTrade(tr({ poiTimeframe: '1H (4H İçinde)', level: 'CRT 05:00', confirmationTags: ['2. Giriş', 'SMT'] }));
  assert.equal(t.poiTimeframe, '4H');
  assert.equal(t.level, 'CRT');
  assert.deepEqual(t.confirmationTags, ['2nd Entry', 'SMT']);
  const u = normalizeTrade(tr({ poiTimeframe: '1H(inFVG)' }));
  assert.equal(u.poiTimeframe, '4H');
  assert.equal(u.confirmationTags, undefined);
  assert.equal(normalizeTrade(tr({ poiTimeframe: 'Gap Yok' })).poiTimeframe, 'SMT Sweep');
});

test('bulut belgesinde eski ad: yeniden yazılacak belgeler', async () => {
  const { normalizeTrade, hasRenamedValues } = await import('../src/lib/tradeModel');
  const raw = { ...tr({}), poiTimeframe: 'Gap Yok', level: 'PDH/PDL' } as unknown as Record<string, unknown>;
  assert.equal(hasRenamedValues(raw, normalizeTrade(raw as never)), true);
  const ok = { ...tr({}), poiTimeframe: 'SMT Sweep', level: 'CRT', confirmationTags: ['SMT'] } as unknown as Record<string, unknown>;
  assert.equal(hasRenamedValues(ok, normalizeTrade(ok as never)), false);
  const tags = { ...tr({}), confirmationTags: ['2. Giriş'] } as unknown as Record<string, unknown>;
  assert.equal(hasRenamedValues(tags, normalizeTrade(tags as never)), true);
});

test('Target: Seviye listesiyle aynı adlandırma ve bulut eşitleme', async () => {
  const { normalizeTrade, hasRenamedValues } = await import('../src/lib/tradeModel');
  assert.equal(normalizeTrade(tr({ target: 'CRT 05:00' } as Partial<Trade>)).target, 'CRT');
  const raw = { ...tr({}), poiTimeframe: '4H', level: 'CRT', target: 'crt 01:00' } as unknown as Record<string, unknown>;
  assert.equal(hasRenamedValues(raw, normalizeTrade(raw as unknown as Trade)), true);
});

test('Seviye listesine FVG bir kez eklenir; kullanıcının sırası korunur', () => {
  assert.deepEqual(migrateStrategyList('levels', ['PDH/PDL', 'Asia H/L', 'CRT 01:00'], false, true), ['PDH/PDL', 'Asia H/L', 'CRT', 'FVG']);
  assert.equal(migrateStrategyList('levels', ['Asia H/L', 'FVG'], false, true), null);
});
