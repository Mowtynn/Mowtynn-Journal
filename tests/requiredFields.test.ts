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
const { nyInputToTs } = await import('../src/lib/tradingTime');

beforeEach(() => { store.clear(); events.length = 0; });

test('kayıt yoksa varsayılan: İşlem Tipi ve Giriş Saati', () => {
  assert.deepEqual(mod.loadRequiredFields(), ['trend', 'entryClock']);
});

test('eski varsayılan kayıtlıysa bir kez yeni varsayılana geçer ve buluta yazılır', () => {
  store.set('tj_required_fields', JSON.stringify(['sweepTime', 'asiaRange']));
  assert.deepEqual(mod.loadRequiredFields(), ['trend', 'entryClock']);
  assert.equal(events.length, 1);
  // Kullanıcı sonra seçimini daraltırsa korunur
  mod.saveRequiredFields(['entryClock']);
  assert.deepEqual(mod.loadRequiredFields(), ['entryClock']);
});

test('kullanıcının özel seçimi değişmez', () => {
  store.set('tj_required_fields', JSON.stringify(['trend']));
  assert.deepEqual(mod.loadRequiredFields(), ['trend']);
  store.set('tj_required_fields', JSON.stringify([]));
  assert.deepEqual(mod.loadRequiredFields(), []);
});

test('buluttan gelen eski varsayılan bir kez yeniye çevrilir', () => {
  mod.applyRequiredFieldsFromCloud(['asiaRange', 'sweepTime']);
  assert.deepEqual(JSON.parse(store.get('tj_required_fields')!), ['trend', 'entryClock']);
  mod.applyRequiredFieldsFromCloud(['asiaRange', 'sweepTime']);
  // Geçiş bir kez: sonra yalnızca geçerli kimlikler (POI Sweep Time → Giriş Saati) yazılır
  assert.deepEqual(JSON.parse(store.get('tj_required_fields')!), ['entryClock']);
});

test('formdan kalkan alanlar düşer, POI Sweep Time yerine Giriş Saati gelir (yerel ve bulut)', () => {
  // Önceki varsayılan: İşlem Tipi · Seviye · POI Sweep Time
  store.set('tj_required_fields', JSON.stringify(['trend', 'level', 'sweepTime']));
  assert.deepEqual(mod.loadRequiredFields(), ['trend', 'entryClock']);
  store.set('tj_required_fields', JSON.stringify(['trend', 'sweepTime', 'poiTimeframe']));
  assert.deepEqual(mod.loadRequiredFields(), ['trend', 'entryClock']);
  // Saati isteğe bağlı bırakmış kullanıcıda isteğe bağlı kalır
  mod.applyRequiredFieldsFromCloud(['poiTimeframe', 'trend', 'level', 'target', 'premiumDiscount']);
  assert.deepEqual(JSON.parse(store.get('tj_required_fields')!), ['trend']);
  // Yeni kimlik bulutta aynen durur
  mod.applyRequiredFieldsFromCloud(['trend', 'entryClock']);
  assert.deepEqual(JSON.parse(store.get('tj_required_fields')!), ['trend', 'entryClock']);
  assert.deepEqual(mod.REQUIRABLE_FIELDS.map((f) => f.id), ['trend', 'entryClock']);
});

test('giriş saati yalnızca sorulmaya başlandığı günden sonra zorunlu: eski kayıt saatsiz kaydedilebilir', () => {
  const eski = nyInputToTs('2026-12-22T14:00')!;
  const yeni = nyInputToTs('2026-12-23T14:00')!;
  const req = mod.loadRequiredFields();
  assert.deepEqual(mod.missingRequired({ trend: 'Reversal', createdAt: eski }, req), []);
  assert.deepEqual(mod.missingRequired({ createdAt: eski }, req), ['İşlem Tipi']);
  assert.deepEqual(mod.missingRequired({ trend: 'Reversal', createdAt: yeni }, req), ['Giriş Saati']);
  assert.deepEqual(mod.missingRequired({ trend: 'Reversal', createdAt: yeni, entryClock: '13:20' }, req), []);
});
