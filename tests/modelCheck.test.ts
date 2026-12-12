import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModelCheck } from '../src/lib/modelCheck';
import { poiZone, timeframeOrder } from '../src/lib/setupScorecard';
import { migrateStrategyList } from '../src/lib/strategyLists';
import type { Trade } from '../src/types';

let n = 0;
const tr = (p: Partial<Trade>): Trade => ({
  id: `t${n++}`, asset: 'EURUSD', type: 'SHORT', rr: 2, status: 'WIN', notes: '', screenshot: null, createdAt: 1_700_000_000_000 + n * 1000, ...p,
} as Trade);

test('POI bölgesi gruplaması', () => {
  assert.equal(poiZone('4H'), '4H+');
  assert.equal(poiZone('Daily'), '4H+');
  assert.equal(poiZone('Weekly'), '4H+');
  assert.equal(poiZone('1H(inFVG)'), '4H+');
  assert.equal(poiZone('1H (4H İçinde)'), '4H+');
  assert.equal(poiZone('1H'), '1H');
  assert.equal(poiZone('15M'), '1H');
  assert.equal(poiZone('SMT Sweep'), 'SMT Sweep');
  assert.equal(poiZone('No Gap'), 'SMT Sweep');
  assert.equal(poiZone('Gap Yok'), 'SMT Sweep');
  assert.equal(poiZone(''), 'Belirtilmemiş');
  assert.ok(timeframeOrder('1H') < timeframeOrder('4H'));
  assert.ok(timeframeOrder('Weekly') < timeframeOrder('SMT Sweep'));
});

test('Model Kontrolü: sorular, sıralama, boş alanlar ve etiket varsayımları', () => {
  const trades = [
    tr({ poiTimeframe: '4H', level: 'PDH/PDL', rr: 2 }),
    tr({ poiTimeframe: 'Daily', level: 'FVG', rr: -1, status: 'LOSS', confirmationTags: ['cTrend'] }),
    tr({ poiTimeframe: 'SMT Sweep', level: 'PDH/PDL', rr: 3, confirmationTags: ['SMT'] }),
    tr({ poiTimeframe: '1H', rr: -1, status: 'LOSS' }),
    tr({ poiTimeframe: '1H', rr: 2, confirmationTags: ['FVG IN FVG'] }), // etiket artık bölgeyi değiştirmez
  ];
  const qs = buildModelCheck(trades);
  const zone = qs.find((q) => q.id === 'zone')!;
  assert.deepEqual(zone.rows.map((r) => [r.label, r.edge.n]), [['4H+', 2], ['1H', 2], ['SMT Sweep', 1]]);
  const level = qs.find((q) => q.id === 'level')!;
  // Seviye listesinin sırasıyla (PDH/PDL … FVG, SMT Sweep)
  assert.deepEqual(level.rows.map((r) => r.label), ['PDH/PDL', 'FVG']);
  assert.equal(level.unspecified, 2);
  const bias = qs.find((q) => q.id === 'bias')!;
  assert.deepEqual(bias.rows.map((r) => [r.label, r.edge.n]), [['Bias yönünde', 4], ['cTrend', 1]]);
  const smt = qs.find((q) => q.id === 'smt')!;
  assert.deepEqual(smt.rows.map((r) => [r.label, r.edge.n]), [['SMT var', 1], ['SMT yok', 4]]);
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

test('Target: Seviye listesiyle aynı adlandırma; Model Kontrolü sorusu ve bulut eşitleme', async () => {
  const { normalizeTrade, hasRenamedValues } = await import('../src/lib/tradeModel');
  assert.equal(normalizeTrade(tr({ target: 'CRT 05:00' } as Partial<Trade>)).target, 'CRT');
  const raw = { ...tr({}), poiTimeframe: '4H', level: 'CRT', target: 'crt 01:00' } as unknown as Record<string, unknown>;
  assert.equal(hasRenamedValues(raw, normalizeTrade(raw as unknown as Trade)), true);
  const qs = buildModelCheck([
    tr({ poiTimeframe: '4H', level: 'Asia H/L', target: 'CRT', rr: 2 } as Partial<Trade>),
    tr({ poiTimeframe: '4H', level: 'PDH/PDL', target: 'Asia H/L', rr: -1 } as Partial<Trade>),
  ]);
  const q = qs.find((x) => x.id === 'target')!;
  assert.deepEqual(q.rows.map((r) => r.label), ['Asia H/L', 'CRT']);
});

test('Seviye listesine FVG bir kez eklenir; kullanıcının sırası korunur', () => {
  assert.deepEqual(migrateStrategyList('levels', ['PDH/PDL', 'Asia H/L', 'CRT 01:00'], false, true), ['PDH/PDL', 'Asia H/L', 'CRT', 'FVG']);
  assert.equal(migrateStrategyList('levels', ['Asia H/L', 'FVG'], false, true), null);
});
