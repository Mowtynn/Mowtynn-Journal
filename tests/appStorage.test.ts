import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanForFirestore, readStoredArray, sanitizeImportedSettings, onlyStrings, SETTINGS_LIST_KEYS } from '../src/lib/appStorage';
import { DEFAULT_DEFINITION_TITLES } from '../src/constants/constants';

test('buluta yazım temizliği: tanımsız, NaN ve fonksiyon düşer; iç içe nesne ve dizideki nesneler de temizlenir', () => {
  const when = new Date(0);
  const out = cleanForFirestore({
    a: 1,
    b: undefined,
    c: NaN,
    d: () => 1,
    e: null,
    f: 'x',
    g: { h: undefined, i: 2, j: { k: NaN, l: 'ok' } },
    m: [1, undefined, NaN, { n: undefined, o: 3 }, [4]],
    when,
  } as Record<string, unknown>);
  assert.deepEqual(out, { a: 1, e: null, f: 'x', g: { i: 2, j: { l: 'ok' } }, m: [1, { o: 3 }, [4]], when });
  assert.equal(out.when, when, 'tarih nesnesi olduğu gibi kalır');
});

test('yedekten gelen ayarlar: yalnızca bilinen alanlar; listeler kırpılır, harf farkıyla tekrar edenler tek kalır', () => {
  assert.equal(sanitizeImportedSettings(null), null);
  assert.equal(sanitizeImportedSettings('çöp'), null);
  assert.equal(sanitizeImportedSettings({ yabanci: [1, 2] }), null, 'tanınan alan yoksa hiçbir şey yazılmaz');
  const s = sanitizeImportedSettings({
    premiumDiscounts: [' SMT ', 'smt', 'LRLR', 3, '', null],
    sessions: ['London', 'NY AM'],
    assets: 'EURUSD',
    trendTypes: [],
    definitionTitles: { sessions: 'Kill Zone', bilinmeyen: 'x' },
    zararli: { __proto__: { x: 1 } },
  });
  assert.ok(s);
  if (!s) return;
  assert.deepEqual(s.premiumDiscounts, ['SMT', 'LRLR']);
  assert.equal('sessions' in s, false, "session'lar sabittir: eski yedekteki liste alınmaz");
  assert.equal(s.assets, undefined, 'dizi olmayan liste alınmaz');
  assert.deepEqual(s.trendTypes, [], 'boş liste geçerlidir (kullanıcı listeyi boşaltmış olabilir)');
  assert.equal(s.definitionTitles?.sessions, 'Kill Zone');
  assert.equal((s.definitionTitles as unknown as Record<string, unknown>).bilinmeyen, undefined);
  assert.equal(s.definitionTitles?.assets, DEFAULT_DEFINITION_TITLES.assets, 'eksik başlıklar varsayılanla tamamlanır');
  assert.equal('zararli' in s, false);
});

test('yedekten gelen ayarlar: zorunlu alanlar taşınır, tanınmayan düşer, eski yedekte dokunulmaz', () => {
  assert.deepEqual(sanitizeImportedSettings({ requiredFields: ['trend', 'entryClock', 'level', 5] })?.requiredFields, ['entryClock']);
  assert.deepEqual(sanitizeImportedSettings({ requiredFields: [] })?.requiredFields, [], 'hiçbiri zorunlu değil de geçerli bir seçimdir');
  assert.equal(sanitizeImportedSettings({ trendTypes: ['Reversal'] })?.requiredFields, undefined);
});

test("yedekten gelen ayarlar: eski yedekteki prop hesaplarının payout'ları taşınır", () => {
  const s = sanitizeImportedSettings({
    propAccounts: [{ firm: 'FTMO', certificates: [{ id: 'p1', kind: 'PAYOUT', date: '2026-10-01', amount: 950, createdAt: 1 }, { id: 'c1', kind: 'CERT' }] }],
  });
  assert.equal(s?.payouts?.length, 1);
  assert.equal(s?.payouts?.[0].firm, 'FTMO');
  assert.equal(s?.payouts?.[0].amount, 950);
  // Yeni biçim varsa eski alan yok sayılır
  const s2 = sanitizeImportedSettings({ payouts: [], propAccounts: [{ firm: 'X', certificates: [{ id: 'p', kind: 'PAYOUT', date: '2026-10-01', amount: 1 }] }] });
  assert.deepEqual(s2?.payouts, []);
});

test('cihaz kaydı okuma: yok, bozuk ya da dizi değilse null; dizi ise olduğu gibi', () => {
  const store = new Map<string, string>([['ok', '[1,"a"]'], ['bozuk', '{x'], ['nesne', '{"a":1}']]);
  const prev = (globalThis as { localStorage?: unknown }).localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null };
  try {
    assert.deepEqual(readStoredArray('ok'), [1, 'a']);
    assert.equal(readStoredArray('bozuk'), null);
    assert.equal(readStoredArray('nesne'), null);
    assert.equal(readStoredArray('yok'), null);
    assert.deepEqual(onlyStrings([1, 'a', null, 'b']), ['a', 'b']);
  } finally {
    (globalThis as { localStorage?: unknown }).localStorage = prev;
  }
});

test('ayar listesi anahtarları: tanım listeleri ve zorunlu alanlar, cihazdaki eski anahtar adlarıyla', () => {
  assert.deepEqual(SETTINGS_LIST_KEYS, [
    ['assets', 'trading_assets_list'],
    ['trendTypes', 'trading_trend_types_list'],
    ['poiTimeframes', 'trading_poi_timeframes_list'],
    ['premiumDiscounts', 'trading_premium_discounts_list'],
    ['levels', 'trading_levels_list'],
    ['targets', 'trading_targets_list'],
    ['requiredFields', 'tj_required_fields'],
  ]);
});
