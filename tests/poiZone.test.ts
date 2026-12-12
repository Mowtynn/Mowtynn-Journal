import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  tradePoiZone,
  tradePoiLabel,
  formSetupFromTrade,
  dimensionValue,
  UNSPECIFIED,
  SETUP_DIMENSIONS,
} from '../src/lib/setupScorecard';
import { buildModelCheck } from '../src/lib/modelCheck';
import { migrateStrategyList, pendingListMigration } from '../src/lib/strategyLists';
import { scanDimensionsFor } from '../src/lib/edgeSummary';
import { FILTER_DIMENSIONS, sanitizeExtraFilters } from '../src/lib/tradeFilters';
import { DEFAULT_PREMIUM_DISCOUNTS } from '../src/constants/constants';
import { prepareTradeSave } from '../src/lib/recordStore';
import { trade } from './fixtures';
import type { Trade } from '../src/types';

const tr = (p: Partial<Trade>, rr = 1): Trade => trade({ status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', rr, ...p });

test('POI bölgesi türetilir: SMT Sweep etiketi → kayıtlı eski POI Timeframe → İşlem Tipi', () => {
  // Yeni işlem: yalnızca İşlem Tipi
  assert.equal(tradePoiZone(tr({ trend: 'Reversal' })), '4H+');
  assert.equal(tradePoiZone(tr({ trend: 'Continuation' })), '1H');
  // SMT Sweep etiketi her şeyden önce (büyük-küçük harf duyarsız)
  assert.equal(tradePoiZone(tr({ trend: 'Reversal', confirmationTags: ['SMT Sweep'] })), 'SMT Sweep');
  assert.equal(tradePoiZone(tr({ trend: 'Continuation', confirmationTags: ['smt sweep', 'LRLR'] })), 'SMT Sweep');
  assert.equal(tradePoiZone(tr({ poiTimeframe: '4H', confirmationTags: ['SMT Sweep'] })), 'SMT Sweep');
  // Eski işlem: kayıtlı değer İşlem Tipi'nden önce
  assert.equal(tradePoiZone(tr({ trend: 'Continuation', poiTimeframe: '4H' })), '4H+');
  assert.equal(tradePoiZone(tr({ trend: 'Reversal', poiTimeframe: '1H' })), '1H');
  assert.equal(tradePoiZone(tr({ trend: 'Reversal', poiTimeframe: 'SMT Sweep' })), 'SMT Sweep');
  assert.equal(tradePoiZone(tr({ poiTimeframe: 'Daily' })), '4H+');
  // Belirlenemiyor
  assert.equal(tradePoiZone(tr({})), UNSPECIFIED);
  assert.equal(tradePoiZone(tr({ confirmationTags: ['SMT'] })), UNSPECIFIED);
  assert.equal(tradePoiLabel(tr({})), '');
  assert.equal(tradePoiLabel(tr({ trend: 'Reversal' })), '4H+');
  // Boyut değeri aynı tanımdan; POI Timeframe artık ayrı boyut değil
  assert.equal(dimensionValue(tr({ trend: 'Continuation' }), 'poiZone'), '1H');
  assert.equal(SETUP_DIMENSIONS.some((d) => (d.id as string) === 'poiTimeframe'), false);
  assert.equal((FILTER_DIMENSIONS as readonly string[]).includes('poiTimeframe'), false);
});

test('SMT Sweep SMT ile alınır: SMT etiketi ayrıca işaretlenmese de SMT var sayılır', () => {
  const sweepOnly = tr({ trend: 'Reversal', confirmationTags: ['SMT Sweep'] });
  const oldSweep = tr({ trend: 'Reversal', poiTimeframe: 'SMT Sweep' }); // etiketsiz eski işlem
  const both = tr({ trend: 'Reversal', confirmationTags: ['SMT', 'SMT Sweep'] });
  const plain = tr({ trend: 'Reversal', confirmationTags: ['LRLR'] });
  assert.equal(dimensionValue(sweepOnly, 'conf:SMT'), 'Var');
  assert.equal(dimensionValue(oldSweep, 'conf:SMT'), 'Var');
  assert.equal(dimensionValue(plain, 'conf:SMT'), 'Yok');
  assert.equal(dimensionValue(tr({ trend: 'Reversal' }), 'conf:SMT'), UNSPECIFIED);
  // Confirmation sayısında SMT Sweep SMT olarak sayılır: ikisi birlikte tek
  assert.equal(dimensionValue(both, 'confCount'), '1 confirmation');
  assert.equal(dimensionValue(sweepOnly, 'confCount'), '1 confirmation');
  assert.equal(dimensionValue(tr({ confirmationTags: ['SMT Sweep', 'LRLR'] }), 'confCount'), '2 confirmation');

  const qs = buildModelCheck([sweepOnly, oldSweep, both, plain, tr({ trend: 'Continuation' }, -1)]);
  const smt = qs.find((q) => q.id === 'smt')!;
  assert.deepEqual(smt.rows.map((r) => [r.label, r.edge.n]), [['SMT var', 3], ['SMT yok', 2]]);
  const zone = qs.find((q) => q.id === 'zone')!;
  assert.deepEqual(zone.rows.map((r) => [r.label, r.edge.n]), [['4H+', 1], ['1H', 1], ['SMT Sweep', 3]]);
  assert.equal(zone.unspecified, 0);
});

test('Edge taraması: SMT Sweep ayrı confirmation boyutu olmaz, SMT olarak sayılır', () => {
  const trades: Trade[] = [];
  for (let i = 0; i < 12; i++) trades.push(tr({ trend: 'Reversal', confirmationTags: ['SMT Sweep'] }, i % 3 ? 1 : -1));
  for (let i = 0; i < 12; i++) trades.push(tr({ trend: 'Reversal', confirmationTags: ['LRLR'] }, i % 2 ? 1 : -1));
  const dims = scanDimensionsFor(trades, 5) as string[];
  assert.ok(dims.includes('poiZone'));
  assert.ok(!dims.includes('poiTimeframe'));
  assert.ok(!dims.some((d) => d.toLowerCase() === 'conf:smt sweep'));
  assert.ok(dims.includes('conf:SMT'));
});

test('Form: eski "SMT Sweep" Confirmations\'a etiket olarak gelir, diğer eski POI değerleri görünmeden korunur', () => {
  assert.deepEqual(formSetupFromTrade(null), { confirmations: [] });
  assert.deepEqual(formSetupFromTrade(tr({ poiTimeframe: 'SMT Sweep', confirmationTags: ['LRLR'] })), { confirmations: ['LRLR', 'SMT Sweep'] });
  // Etiket zaten varsa çift olmaz
  assert.deepEqual(formSetupFromTrade(tr({ poiTimeframe: 'SMT Sweep', confirmationTags: ['SMT Sweep'] })), { confirmations: ['SMT Sweep'] });
  // Okunmadan önceki eski adlar da (No Gap / Gap Yok)
  assert.deepEqual(formSetupFromTrade({ poiTimeframe: 'No Gap' }), { confirmations: ['SMT Sweep'] });
  assert.deepEqual(formSetupFromTrade(tr({ poiTimeframe: '4H', confirmationTags: ['SMT'] })), { confirmations: ['SMT'], keptPoiTimeframe: '4H' });
  assert.deepEqual(formSetupFromTrade(tr({ confirmationTags: ['cTrend'] })), { confirmations: ['cTrend'], keptPoiTimeframe: undefined });
});

test('Confirmations listesi (v5): SMT Sweep eklenir, FVG IN FVG çıkar; bir kez, kullanıcının sırası korunur', () => {
  assert.ok(DEFAULT_PREMIUM_DISCOUNTS.includes('SMT Sweep'));
  const before = ['SMT', 'cTrend', 'LRLR', '2nd Entry', 'TYNN', 'IFVG', 'FVG IN FVG'];
  const after = migrateStrategyList('premiumDiscounts', before, false, false, true)!;
  assert.deepEqual(after, ['SMT', 'cTrend', 'LRLR', '2nd Entry', 'TYNN', 'IFVG', 'SMT Sweep']);
  assert.equal(migrateStrategyList('premiumDiscounts', after, false, false, true), null);
  // Büyük-küçük harf duyarsız; listede zaten olan SMT Sweep çiftlenmez
  assert.deepEqual(migrateStrategyList('premiumDiscounts', ['SMT SWEEP', 'fvg in fvg', 'SMT'], false, false, true), ['SMT SWEEP', 'SMT']);
  // Diğer listelere dokunmaz; Seviye listesine FVG bu adımda yeniden eklenmez (kullanıcı silmiş olabilir)
  assert.equal(migrateStrategyList('levels', ['Asia H/L', 'CRT'], false, false, true), null);
  assert.equal(migrateStrategyList('poiTimeframes', ['1H', '4H'], false, false, true), null);
  // Adım kapalıyken değişiklik yok
  assert.equal(migrateStrategyList('premiumDiscounts', before, false, false, false), null);
});

test('Liste göçü bayrakları: v5 / v7 adımları bu cihazda ve bulutta birer kez', () => {
  const store = new Map<string, string>();
  const g = globalThis as unknown as Record<string, unknown>;
  const prev = g.localStorage;
  g.localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
  try {
    // Önceki adımları almış cihaz: yalnızca v5 ve v7
    store.set('tj_strategy_lists_v1', '1');
    store.set('tj_strategy_lists_v4', '1');
    assert.deepEqual(pendingListMigration(false), { withDefaults: false, withRenames: false, withTagUpdates: true, withLevelCleanup: true });
    assert.equal(pendingListMigration(false), null);
    // Bulut belgesi ayrı bayrak; hiç göç almamış bulut tüm adımları alır
    assert.deepEqual(pendingListMigration(true), { withDefaults: true, withRenames: true, withTagUpdates: true, withLevelCleanup: true });
    assert.equal(pendingListMigration(true), null);
  } finally {
    g.localStorage = prev;
  }
});

test('Kayıtlı eski POI Timeframe filtresi okunurken düşer (gizli filtre kalmaz)', () => {
  const f = sanitizeExtraFilters({ dims: { poiTimeframe: ['4H'], poiZone: ['4H+'] } });
  assert.deepEqual(f.dims, { poiZone: ['4H+'] });
});

test('Düzenleyip kaydetme: eski "SMT Sweep" etikete taşınır, diğer eski POI değeri kalır', () => {
  const oldSweep = tr({ id: 'a', trend: 'Reversal', poiTimeframe: 'SMT Sweep', confirmationTags: ['LRLR'] });
  const old4h = tr({ id: 'b', trend: 'Continuation', poiTimeframe: '4H' });
  // Formun kaydettiği: Confirmations formdaki seçim, poiTimeframe yalnızca korunacak eski değer
  const save = (t: Trade, edit: Partial<Trade> = {}) => {
    const f = formSetupFromTrade(t);
    return prepareTradeSave([oldSweep, old4h], { id: t.id, confirmationTags: f.confirmations, poiTimeframe: f.keptPoiTimeframe, ...edit }, 0, () => 'x').trade;
  };
  const a = save(oldSweep);
  assert.equal('poiTimeframe' in a, false);
  assert.deepEqual(a.confirmationTags, ['LRLR', 'SMT Sweep']);
  assert.equal(tradePoiZone(a), 'SMT Sweep');
  // Etiket kaldırılırsa bölge İşlem Tipi'nden gelir (eski alan geri dönmez)
  const a2 = save(oldSweep, { confirmationTags: ['LRLR'] });
  assert.equal(tradePoiZone(a2), '4H+');
  const b = save(old4h);
  assert.equal(b.poiTimeframe, '4H');
  assert.equal(tradePoiZone(b), '4H+');
});

