import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Basit localStorage / window taklidi
const store = new Map<string, string>();
const g = globalThis as unknown as Record<string, unknown>;
g.localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
};
const events: string[] = [];
g.window = { setTimeout: (fn: () => void) => (fn(), 0), dispatchEvent: (e: { type: string }) => (events.push(e.type), true) };
g.Event = class { type: string; constructor(t: string) { this.type = t; } };

const mod = await import('../src/lib/requiredFields');

beforeEach(() => { store.clear(); events.length = 0; });

test('kayıt yoksa yeni varsayılan', () => {
  assert.deepEqual(mod.loadRequiredFields(), ['trend', 'level', 'sweepTime']);
});

test('eski varsayılan kayıtlıysa bir kez yeni varsayılana geçer ve buluta yazılır', () => {
  store.set('tj_required_fields', JSON.stringify(['sweepTime', 'asiaRange']));
  assert.deepEqual(mod.loadRequiredFields(), ['trend', 'level', 'sweepTime']);
  assert.equal(events.length, 1);
  // Kullanıcı sonra eskisini bilerek seçerse korunur
  mod.saveRequiredFields(['sweepTime', 'trend']);
  assert.deepEqual(mod.loadRequiredFields(), ['sweepTime', 'trend']);
});

test('kullanıcının özel seçimi değişmez', () => {
  store.set('tj_required_fields', JSON.stringify(['trend']));
  assert.deepEqual(mod.loadRequiredFields(), ['trend']);
});

test('buluttan gelen eski varsayılan bir kez yeniye çevrilir', () => {
  mod.applyRequiredFieldsFromCloud(['asiaRange', 'sweepTime']);
  assert.deepEqual(JSON.parse(store.get('tj_required_fields')!), ['trend', 'level', 'sweepTime']);
  mod.applyRequiredFieldsFromCloud(['asiaRange', 'sweepTime']);
  // Asia Range formdan kalktı: kimliği artık geçersiz, yalnızca geçerli olanlar yazılır
  assert.deepEqual(JSON.parse(store.get('tj_required_fields')!), ['sweepTime']);
});

test('bir önceki varsayılan (Sweep · TF · İşlem Tipi) da yeni varsayılana geçer', () => {
  store.set('tj_required_fields', JSON.stringify(['trend', 'sweepTime', 'poiTimeframe']));
  assert.deepEqual(mod.loadRequiredFields(), ['trend', 'level', 'sweepTime']);
});

test('POI Timeframe zorunlu alanlardan kalktı: kayıtlı listede (yerel ya da bulut) kimliği düşer', () => {
  store.set('tj_required_fields', JSON.stringify(['trend', 'level', 'poiTimeframe', 'sweepTime', 'target']));
  assert.deepEqual(mod.loadRequiredFields(), ['trend', 'level', 'sweepTime', 'target']);
  assert.deepEqual(mod.missingRequired({ trend: 'Reversal', level: 'CRT', sweepTime: '03:10', target: 'PDH/PDL' }, mod.loadRequiredFields()), []);
  mod.applyRequiredFieldsFromCloud(['poiTimeframe', 'trend']);
  assert.deepEqual(JSON.parse(store.get('tj_required_fields')!), ['trend']);
  assert.equal(mod.REQUIRABLE_FIELDS.some((f) => (f.id as string) === 'poiTimeframe'), false);
});
