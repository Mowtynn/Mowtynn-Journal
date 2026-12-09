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
  assert.equal(poiZone('1H (4H İçinde)'), '1H (4H İçinde)');
  assert.equal(poiZone('1H'), '1H ve Altı');
  assert.equal(poiZone('15M'), '1H ve Altı');
  assert.equal(poiZone('Gap Yok'), 'Gap Yok');
  assert.equal(poiZone(''), 'Belirtilmemiş');
  assert.ok(timeframeOrder('1H') < timeframeOrder('1H (4H İçinde)'));
  assert.ok(timeframeOrder('1H (4H İçinde)') < timeframeOrder('4H'));
  assert.ok(timeframeOrder('Weekly') < timeframeOrder('Gap Yok'));
});

test('Model Kontrolü: sorular, sıralama, boş alanlar ve etiket varsayımları', () => {
  const trades = [
    tr({ poiTimeframe: '4H', level: 'PDH/PDL', rr: 2 }),
    tr({ poiTimeframe: 'Daily', level: 'Asia H/L', rr: -1, status: 'LOSS', confirmationTags: ['cTrend'] }),
    tr({ poiTimeframe: 'Gap Yok', level: 'PDH/PDL', rr: 3, confirmationTags: ['SMT'] }),
    tr({ poiTimeframe: '1H', rr: -1, status: 'LOSS' }),
  ];
  const qs = buildModelCheck(trades);
  const zone = qs.find((q) => q.id === 'zone')!;
  assert.deepEqual(zone.rows.map((r) => [r.label, r.edge.n]), [['4H+', 2], ['1H ve Altı', 1], ['Gap Yok', 1]]);
  const level = qs.find((q) => q.id === 'level')!;
  assert.deepEqual(level.rows.map((r) => r.label), ['Asia H/L', 'PDH/PDL']);
  assert.equal(level.unspecified, 1);
  const bias = qs.find((q) => q.id === 'bias')!;
  assert.deepEqual(bias.rows.map((r) => [r.label, r.edge.n]), [['Bias yönünde', 3], ['cTrend', 1]]);
  const smt = qs.find((q) => q.id === 'smt')!;
  assert.deepEqual(smt.rows.map((r) => [r.label, r.edge.n]), [['SMT var', 1], ['SMT yok', 3]]);
});

test('Liste göçü: eski varsayılanlar gider, kullanıcının ekledikleri kalır, ikinci kez değişmez', () => {
  const poi = migrateStrategyList('poiTimeframes', ['15M', '1H', '4H', 'Daily', 'Monthly'])!;
  assert.deepEqual(poi, ['1H', '1H (4H İçinde)', '4H', 'Daily', 'Weekly', 'Gap Yok', 'Monthly']);
  assert.equal(migrateStrategyList('poiTimeframes', poi), null);
  const conf = migrateStrategyList('premiumDiscounts', ['Premium', 'Discount', 'Equilibrium / OTE', 'cTrend', 'LRLR', 'Breaker'])!;
  assert.deepEqual(conf, ['SMT', 'cTrend', 'LRLR', '2. Giriş', 'Breaker']);
  assert.equal(migrateStrategyList('assets', ['EURUSD']), null);
});
