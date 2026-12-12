import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitSharedLevels } from '../src/lib/strategyLists';
import { sanitizeImportedSettings, SETTINGS_LIST_KEYS } from '../src/lib/appStorage';
import { normalizeTrade, hasRenamedValues, LEVEL_SPLIT_CUTOFF } from '../src/lib/tradeModel';
import { tradePoiZone, tradePoiLabel, dimensionValue, formSetupFromTrade } from '../src/lib/setupScorecard';
import { buildModelCheck } from '../src/lib/modelCheck';
import { DEFAULT_LEVELS, DEFAULT_TARGETS } from '../src/constants/constants';
import type { Trade } from '../src/types';

const BEFORE = LEVEL_SPLIT_CUTOFF - 24 * 60 * 60 * 1000; // ayrımdan önceki gün
const AFTER = LEVEL_SPLIT_CUTOFF + 60 * 60 * 1000;

let n = 0;
const raw = (p: Record<string, unknown>) => ({
  id: `s${n++}`, asset: 'EURUSD', type: 'SHORT', rr: 2, status: 'WIN', notes: '', screenshot: null, createdAt: BEFORE, ...p,
});
const tr = (p: Partial<Trade>, rr = 2): Trade => normalizeTrade(raw({ ...p, rr, status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN' }) as never);

test('Seviye / Target ayrımı: Seviye\'den Asia H/L çıkar, SMT Sweep eklenir; Target ortak listeden doğar, LRLR eklenir', () => {
  const shared = ['Asia H/L', 'PDH/PDL', 'PWH/PWL', 'PMH/PML', 'CRT', 'FVG'];
  assert.deepEqual(splitSharedLevels(shared), {
    levels: ['PDH/PDL', 'PWH/PWL', 'PMH/PML', 'CRT', 'FVG', 'SMT Sweep'],
    targets: ['Asia H/L', 'PDH/PDL', 'PWH/PWL', 'PMH/PML', 'CRT', 'LRLR', 'FVG'],
  });
  // Kullanıcının kendi eklediği değer iki listede de kalır; sıra korunur
  const custom = splitSharedLevels(['PDH/PDL', 'EQH/EQL', 'Asia H/L', 'FVG']);
  assert.deepEqual(custom.levels, ['PDH/PDL', 'EQH/EQL', 'FVG', 'SMT Sweep']);
  assert.deepEqual(custom.targets, ['PDH/PDL', 'EQH/EQL', 'Asia H/L', 'LRLR', 'FVG']);
  // Eski adlar tek CRT; büyük harfli Asia (Türkçe "I") da tanınır; zaten olan SMT Sweep / LRLR çiftlenmez
  // (kullanıcının ortak listeye eklediği LRLR iki listede de kalır)
  const mixed = splitSharedLevels(['ASIA H/L', 'CRT 01:00', 'CRT 05:00', 'SMT Sweep', 'LRLR']);
  assert.deepEqual(mixed.levels, ['CRT', 'SMT Sweep', 'LRLR']);
  assert.deepEqual(mixed.targets, ['ASIA H/L', 'CRT', 'LRLR']);
  // Asia H/L hiç yoksa Target'ta ilk hedef olarak başa eklenir
  assert.deepEqual(splitSharedLevels(['PDH/PDL']).targets, ['Asia H/L', 'PDH/PDL', 'LRLR']);
  // Yeni varsayılanlar zaten ayrı: ayrım Seviye varsayılanını değiştirmez, Target aynı değerleri taşır
  assert.deepEqual(splitSharedLevels(DEFAULT_LEVELS).levels, DEFAULT_LEVELS);
  assert.deepEqual([...splitSharedLevels(DEFAULT_LEVELS).targets].sort(), [...DEFAULT_TARGETS].sort());
  assert.ok(!DEFAULT_LEVELS.includes('Asia H/L') && DEFAULT_LEVELS.includes('SMT Sweep'));
  assert.ok(DEFAULT_TARGETS.includes('Asia H/L') && !DEFAULT_TARGETS.includes('SMT Sweep'));
});

test('Target listesi ayrı kayıt anahtarında; eski yedek yüklenirken ortak liste ikiye ayrılır', () => {
  assert.ok(SETTINGS_LIST_KEYS.some(([f, k]) => f === 'targets' && k === 'trading_targets_list'));
  const old = sanitizeImportedSettings({ levels: ['Asia H/L', 'PDH/PDL', 'CRT', 'FVG'] })!;
  assert.deepEqual(old.levels, ['PDH/PDL', 'CRT', 'FVG', 'SMT Sweep']);
  assert.deepEqual(old.targets, ['Asia H/L', 'PDH/PDL', 'CRT', 'LRLR', 'FVG']);
  // Yeni yedek: iki liste olduğu gibi
  const fresh = sanitizeImportedSettings({ levels: ['FVG', 'Asia H/L'], targets: ['Asia H/L'] })!;
  assert.deepEqual(fresh.levels, ['FVG', 'Asia H/L']);
  assert.deepEqual(fresh.targets, ['Asia H/L']);
});

test('Eski işlemlerde Seviye = Asia H/L: gap\'li işlem FVG, gap\'siz işlem SMT Sweep; Target dokunulmaz', () => {
  const gap = tr({ trend: 'Reversal', level: 'Asia H/L', target: 'Asia H/L' });
  assert.equal(gap.level, 'FVG');
  assert.equal(gap.target, 'Asia H/L');
  assert.equal(tr({ trend: 'Continuation', level: 'Asia H/L' }).level, 'FVG');
  assert.equal(tr({ poiTimeframe: '4H', level: 'asia h/l' }).level, 'FVG');
  assert.equal(tr({ level: 'ASIA H/L', trend: 'Reversal' }).level, 'FVG');
  // Gap'siz: eski POI Timeframe (No Gap / Gap Yok / SMT Sweep) ya da SMT Sweep etiketi
  assert.equal(tr({ trend: 'Reversal', level: 'Asia H/L', poiTimeframe: 'SMT Sweep' }).level, 'SMT Sweep');
  assert.equal(tr({ trend: 'Reversal', level: 'Asia H/L', poiTimeframe: 'No Gap' }).level, 'SMT Sweep');
  assert.equal(tr({ trend: 'Reversal', level: 'Asia H/L', confirmationTags: ['SMT Sweep'] }).level, 'SMT Sweep');
  // Bölgesi bilinmeyen (İşlem Tipi ve POI yok) eski işlem tahmin edilmez; ayrımdan sonraki işlem korunur
  assert.equal(tr({ level: 'Asia H/L' }).level, 'Asia H/L');
  assert.equal(normalizeTrade(raw({ level: 'Asia H/L', trend: 'Reversal', createdAt: AFTER }) as never).level, 'Asia H/L');
  // Diğer seviyeler değişmez; tekrar okununca aynı (bulut yalnızca bir kez yeniden yazılır)
  assert.equal(tr({ trend: 'Reversal', level: 'PDH/PDL' }).level, 'PDH/PDL');
  assert.deepEqual(normalizeTrade(gap as never), gap);
  const stored = raw({ trend: 'Reversal', level: 'Asia H/L' });
  assert.equal(hasRenamedValues(stored, normalizeTrade(stored as never)), true);
  const done = raw({ trend: 'Reversal', level: 'FVG' });
  assert.equal(hasRenamedValues(done, normalizeTrade(done as never)), false);
});

test('Seviye SMT Sweep: POI bölgesi SMT Sweep, SMT var; listede bölge tekrar yazılmaz', () => {
  const asiaSmt = tr({ trend: 'Reversal', level: 'SMT Sweep', confirmationTags: ['LRLR'] });
  assert.equal(tradePoiZone(asiaSmt), 'SMT Sweep');
  assert.equal(tradePoiLabel(asiaSmt), 'SMT Sweep');
  assert.equal(dimensionValue(asiaSmt, 'conf:SMT'), 'Var');
  // PDH'de gap'siz SMT: Seviye PDH/PDL + Confirmations'ta SMT Sweep
  const pdhSmt = tr({ trend: 'Reversal', level: 'PDH/PDL', confirmationTags: ['SMT Sweep'] });
  assert.equal(tradePoiZone(pdhSmt), 'SMT Sweep');
  // Gap'li işlem: Reversal → 4H+
  assert.equal(tradePoiZone(tr({ trend: 'Reversal', level: 'FVG' })), '4H+');
  const qs = buildModelCheck([asiaSmt, pdhSmt, tr({ trend: 'Reversal', level: 'FVG' }, -1), tr({ trend: 'Reversal', level: 'CRT' })]);
  assert.deepEqual(qs.find((q) => q.id === 'smt')!.rows.map((r) => [r.label, r.edge.n]), [['SMT var', 2], ['SMT yok', 2]]);
  assert.deepEqual(qs.find((q) => q.id === 'level')!.rows.map((r) => r.label), ['PDH/PDL', 'CRT', 'FVG', 'SMT Sweep']);
  // Eski POI Timeframe "SMT Sweep" ve Seviye zaten SMT Sweep: düzenlemede etiket ayrıca eklenmez
  assert.deepEqual(formSetupFromTrade({ poiTimeframe: 'SMT Sweep', level: 'SMT Sweep', confirmationTags: ['LRLR'] }), { confirmations: ['LRLR'] });
  assert.deepEqual(formSetupFromTrade({ poiTimeframe: 'SMT Sweep', level: 'PDH/PDL' }), { confirmations: ['SMT Sweep'] });
});

test('Model Kontrolü: Target soruları Target listesinin sırasıyla', () => {
  const qs = buildModelCheck([
    tr({ trend: 'Reversal', level: 'FVG', target: 'FVG' }),
    tr({ trend: 'Reversal', level: 'FVG', target: 'LRLR' }),
    tr({ trend: 'Reversal', level: 'CRT', target: 'Asia H/L' }, -1),
  ]);
  assert.deepEqual(qs.find((q) => q.id === 'target')!.rows.map((r) => r.label), ['Asia H/L', 'LRLR', 'FVG']);
});
