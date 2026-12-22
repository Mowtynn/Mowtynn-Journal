import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitSharedLevels, migrateStrategyList, pendingListMigration } from '../src/lib/strategyLists';
import { sanitizeImportedSettings, SETTINGS_LIST_KEYS } from '../src/lib/appStorage';
import { normalizeTrade, hasRenamedValues, LEVEL_SPLIT_CUTOFF } from '../src/lib/tradeModel';
import { DEFAULT_LEVELS, DEFAULT_PREMIUM_DISCOUNTS, DEFAULT_TARGETS } from '../src/constants/constants';
import type { Trade } from '../src/types';

/* Seviye, Target ve Confirmations formdan kalktı; listeleri yedekte / bulutta, değerleri eski işlemlerde durur.
   Bu testler o verinin okunurken ve yedekten yüklenirken bozulmadığını korur. */

const BEFORE = LEVEL_SPLIT_CUTOFF - 24 * 60 * 60 * 1000; // ayrımdan önceki gün
const AFTER = LEVEL_SPLIT_CUTOFF + 60 * 60 * 1000;

let n = 0;
const raw = (p: Record<string, unknown>) => ({
  id: `s${n++}`, asset: 'EURUSD', type: 'SHORT', rr: 2, status: 'WIN', notes: '', screenshot: null, createdAt: BEFORE, ...p,
});
const tr = (p: Partial<Trade>, rr = 2): Trade => normalizeTrade(raw({ ...p, rr, status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN' }) as never);

test('Seviye / Target ayrımı: Seviye\'den Asia H/L (ve SMT Sweep) çıkar; Target ortak listeden doğar, LRLR eklenir', () => {
  const shared = ['Asia H/L', 'PDH/PDL', 'PWH/PWL', 'PMH/PML', 'CRT', 'FVG'];
  assert.deepEqual(splitSharedLevels(shared), {
    levels: ['PDH/PDL', 'PWH/PWL', 'PMH/PML', 'CRT', 'FVG'],
    targets: ['Asia H/L', 'PDH/PDL', 'PWH/PWL', 'PMH/PML', 'CRT', 'LRLR', 'FVG'],
  });
  // Kullanıcının kendi eklediği değer iki listede de kalır; sıra korunur
  const custom = splitSharedLevels(['PDH/PDL', 'EQH/EQL', 'Asia H/L', 'FVG']);
  assert.deepEqual(custom.levels, ['PDH/PDL', 'EQH/EQL', 'FVG']);
  assert.deepEqual(custom.targets, ['PDH/PDL', 'EQH/EQL', 'Asia H/L', 'LRLR', 'FVG']);
  // Eski adlar tek CRT; büyük harfli Asia (Türkçe "I") da tanınır; SMT Sweep iki listede de yok; LRLR çiftlenmez
  const mixed = splitSharedLevels(['ASIA H/L', 'CRT 01:00', 'CRT 05:00', 'SMT Sweep', 'LRLR']);
  assert.deepEqual(mixed.levels, ['CRT', 'LRLR']);
  assert.deepEqual(mixed.targets, ['ASIA H/L', 'CRT', 'LRLR']);
  // Asia H/L hiç yoksa Target'ta ilk hedef olarak başa eklenir
  assert.deepEqual(splitSharedLevels(['PDH/PDL']).targets, ['Asia H/L', 'PDH/PDL', 'LRLR']);
  // Yeni varsayılanlar zaten ayrı: ayrım Seviye varsayılanını değiştirmez, Target aynı değerleri taşır
  assert.deepEqual(splitSharedLevels(DEFAULT_LEVELS).levels, DEFAULT_LEVELS);
  assert.deepEqual([...splitSharedLevels(DEFAULT_LEVELS).targets].sort(), [...DEFAULT_TARGETS].sort());
  assert.ok(!DEFAULT_LEVELS.includes('Asia H/L') && !DEFAULT_LEVELS.includes('SMT Sweep'));
  assert.ok(DEFAULT_TARGETS.includes('Asia H/L') && !DEFAULT_TARGETS.includes('SMT Sweep'));
});

test('Target listesi ayrı kayıt anahtarında; eski yedek yüklenirken ortak liste ikiye ayrılır', () => {
  assert.ok(SETTINGS_LIST_KEYS.some(([f, k]) => f === 'targets' && k === 'trading_targets_list'));
  const old = sanitizeImportedSettings({ levels: ['Asia H/L', 'PDH/PDL', 'CRT', 'FVG'] })!;
  assert.deepEqual(old.levels, ['PDH/PDL', 'CRT', 'FVG']);
  assert.deepEqual(old.targets, ['Asia H/L', 'PDH/PDL', 'CRT', 'LRLR', 'FVG']);
  // Yeni yedek: iki liste olduğu gibi
  const fresh = sanitizeImportedSettings({ levels: ['FVG', 'Asia H/L'], targets: ['Asia H/L'] })!;
  assert.deepEqual(fresh.levels, ['FVG', 'Asia H/L']);
  assert.deepEqual(fresh.targets, ['Asia H/L']);
});

test('Seviye listesinden SMT Sweep bir kez çıkar (v7); kullanıcının sırası korunur', () => {
  const live = ['PDH/PDL', 'PWH/PWL', 'PMH/PML', 'CRT', 'FVG', 'SMT Sweep'];
  assert.deepEqual(migrateStrategyList('levels', live, false, false, false, true), ['PDH/PDL', 'PWH/PWL', 'PMH/PML', 'CRT', 'FVG']);
  assert.equal(migrateStrategyList('levels', ['PDH/PDL', 'FVG'], false, false, false, true), null);
  // Target ve Confirmations listelerine dokunmaz
  assert.equal(migrateStrategyList('targets', ['Asia H/L', 'FVG'], false, false, false, true), null);
  assert.equal(migrateStrategyList('premiumDiscounts', ['SMT', 'SMT Sweep'], false, false, false, true), null);
  assert.equal(migrateStrategyList('levels', live, false, false, false, false), null);
});

test('Eski işlemlerde Seviye = Asia H/L: gap\'li işlem FVG; gap\'siz işlemde Seviye boşalır, SMT Sweep etikete geçer', () => {
  const gap = tr({ trend: 'Reversal', level: 'Asia H/L', target: 'Asia H/L' });
  assert.equal(gap.level, 'FVG');
  assert.equal(gap.target, 'Asia H/L');
  assert.equal(tr({ trend: 'Continuation', level: 'Asia H/L' }).level, 'FVG');
  assert.equal(tr({ poiTimeframe: '4H', level: 'asia h/l' }).level, 'FVG');
  assert.equal(tr({ level: 'ASIA H/L', trend: 'Reversal' }).level, 'FVG');
  // Gap'siz: eski POI Timeframe (No Gap / Gap Yok / SMT Sweep) ya da SMT Sweep etiketi
  const old = tr({ trend: 'Reversal', level: 'Asia H/L', poiTimeframe: 'SMT Sweep', confirmationTags: ['SMT'] });
  assert.equal(old.level, undefined);
  assert.deepEqual(old.confirmationTags, ['SMT', 'SMT Sweep']);
  assert.equal(tr({ trend: 'Reversal', level: 'Asia H/L', poiTimeframe: 'No Gap' }).level, undefined);
  const tagged = tr({ trend: 'Reversal', level: 'Asia H/L', confirmationTags: ['SMT Sweep'] });
  assert.equal(tagged.level, undefined);
  assert.deepEqual(tagged.confirmationTags, ['SMT Sweep']);
  // Kısa süre Seviye seçeneği olan SMT Sweep de etikete geçer
  const lvl = tr({ trend: 'Reversal', level: 'SMT Sweep', confirmationTags: ['LRLR'] });
  assert.equal(lvl.level, undefined);
  assert.deepEqual(lvl.confirmationTags, ['LRLR', 'SMT Sweep']);
  // Bölgesi bilinmeyen (İşlem Tipi ve POI yok) eski işlemde tahmin yok: Seviye boşalır;
  // ayrımdan sonraki işlem korunur
  const unknown = tr({ level: 'Asia H/L', target: 'Asia H/L' });
  assert.equal(unknown.level, undefined);
  assert.equal(unknown.target, 'Asia H/L');
  assert.equal(normalizeTrade(raw({ level: 'Asia H/L', trend: 'Reversal', createdAt: AFTER }) as never).level, 'Asia H/L');
  // Diğer seviyeler değişmez; tekrar okununca aynı (bulut yalnızca bir kez yeniden yazılır)
  assert.equal(tr({ trend: 'Reversal', level: 'PDH/PDL' }).level, 'PDH/PDL');
  assert.deepEqual(normalizeTrade(gap as never), gap);
  assert.deepEqual(normalizeTrade(old as never), old);
  const stored = raw({ trend: 'Reversal', level: 'Asia H/L' });
  assert.equal(hasRenamedValues(stored, normalizeTrade(stored as never)), true);
  const storedSweep = raw({ trend: 'Reversal', level: 'SMT Sweep' });
  assert.equal(hasRenamedValues(storedSweep, normalizeTrade(storedSweep as never)), true);
  const done = raw({ trend: 'Reversal', level: 'FVG' });
  assert.equal(hasRenamedValues(done, normalizeTrade(done as never)), false);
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
