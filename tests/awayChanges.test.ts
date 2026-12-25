import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAway, AWAY_KEY, awayRecords, awaySettings, mergeAwaySetting, noteAway, noteAwaySetting, noteOldRemovals, settleAway, settleAwaySettings } from '../src/lib/awayChanges';
import { DATA_OWNER_KEY } from '../src/lib/appStorage';
import { saveSyncedIds } from '../src/lib/syncedIds';

const store = new Map<string, string>();
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};

type Rec = { id: string; rr?: number; notes?: string; market?: string; reason?: string };
const rec = (id: string, more: Partial<Rec> = {}): Rec => ({ id, rr: 1, notes: '', ...more });

beforeEach(() => {
  store.clear();
  saveSyncedIds('trades', ['a', 'b', 'c']);
});

test('yalnızca buluta ulaşmış kayıtların değişikliği tutulur', () => {
  noteAway('trades', [{ before: rec('a') }, { before: rec('yeni') }, { before: rec('b', { market: 'uzun' }), after: rec('b', { rr: 2 }) }]);
  assert.deepEqual(awayRecords('trades'), { a: { gone: true }, b: { base: rec('b') } });
  // Hiç değişiklik kalmayınca anahtar da kalkar
  settleAway('trades', ['a', 'b']);
  assert.equal(store.has(AWAY_KEY), false);
});

test('ikinci düzenleme ilk hali ezmez; silinip geri alınan kayıt düzenlenmiş haliyle kalır', () => {
  noteAway('trades', [{ before: rec('a'), after: rec('a', { rr: 2 }) }]);
  noteAway('trades', [{ before: rec('a', { rr: 2 }), after: rec('a', { rr: 3 }) }]);
  assert.deepEqual(awayRecords('trades').a, { base: rec('a') });
  noteAway('trades', [{ before: rec('a', { rr: 3 }) }]);
  assert.deepEqual(awayRecords('trades').a, { base: rec('a'), gone: true });
  noteAway('trades', [{ after: rec('a', { rr: 3 }) }]);
  assert.deepEqual(awayRecords('trades').a, { base: rec('a') });
  // Hiç düzenlenmemişse geri alınca iz kalmaz
  noteAway('trades', [{ before: rec('b') }]);
  noteAway('trades', [{ after: rec('b') }]);
  assert.equal('b' in awayRecords('trades'), false);
});

test('girişte silinen buluttan da silinir, değişen alan buluttakiyle birleşir', () => {
  noteAway('trades', [{ before: rec('a') }, { before: rec('b'), after: rec('b', { rr: 2 }) }]);
  const cloud = [rec('a'), rec('b', { notes: 'telefonda yazıldı' }), rec('c', { rr: 5 })];
  const { list, changed, gone } = applyAway(cloud, [rec('b', { rr: 2 }), rec('c')], awayRecords('trades'));
  assert.deepEqual(gone.map((x) => x.id), ['a']);
  // Cihazda sonuç, başka cihazda not değişmişti: ikisi de kalır. İşareti olmayan kayıtta bulut geçerlidir
  assert.deepEqual(changed, [rec('b', { rr: 2, notes: 'telefonda yazıldı' })]);
  assert.deepEqual(list, [changed[0], rec('c', { rr: 5 })]);
});

test('boşaltılan alan bulutta da boşalır; fiyat kaydı yalnızca cihazda varsa gider', () => {
  noteAway('trades', [{ before: rec('a', { reason: '4H FVG', market: 'eski' }), after: rec('a') }, { before: rec('b'), after: rec('b', { rr: 2 }) }]);
  const cloud = [rec('a', { reason: '4H FVG', market: 'eski' }), rec('b', { market: 'bulutta' })];
  const { changed } = applyAway(cloud, [rec('a', { market: 'yeni' }), rec('b', { rr: 2 })], awayRecords('trades'));
  assert.deepEqual(changed, [rec('a', { market: 'yeni' }), rec('b', { rr: 2, market: 'bulutta' })]);
});

test('buluttaki hal zaten aynıysa yeniden yazılmaz; silinip geri eklenen silinmez', () => {
  noteAway('trades', [{ before: rec('a'), after: rec('a', { rr: 2 }) }, { before: rec('b') }]);
  const marks = awayRecords('trades');
  const { list, changed, gone } = applyAway([rec('a', { rr: 2 }), rec('b')], [rec('a', { rr: 2 }), rec('b')], marks);
  assert.deepEqual([changed, gone, list.length], [[], [], 2]);
});

const ID = (n: number) => `trade-${1_793_000_000_000 + n}-abcd`;

test('liste tutulmadan önce silinenler: buluta ulaşmış, cihazda yok, en yeni işlemden eski ve az sayıda', () => {
  const here = [ID(50), ID(60)].map((id) => ({ id }));
  saveSyncedIds('trades', [ID(10), ID(20), ID(50), ID(60)]);
  noteOldRemovals(here);
  assert.deepEqual(awayRecords('trades'), { [ID(10)]: { gone: true }, [ID(20)]: { gone: true } });
  // Bir kez bakılır
  noteOldRemovals([]);
  assert.deepEqual(Object.keys(awayRecords('trades')), [ID(10), ID(20)]);
});

test('liste okunamamış ya da son kayıt cihaza yazılamamışsa hiçbir şey silinmiş sayılmaz', () => {
  for (const [synced, here] of [
    // Cihazda hiç işlem yok
    [[ID(1), ID(2)], []],
    // En yeni kayıt eksik: cihaza yazılamamış olabilir
    [[ID(1), ID(50), ID(90)], [ID(1), ID(50)]],
    // Çok sayıda eksik
    [[1, 2, 3, 4, 5, 6, 90].map(ID), [ID(90)]],
    // Kimliğinde an yok
    [['elle-yazılmış', ID(90)], [ID(90)]],
  ] as [string[], string[]][]) {
    store.clear();
    saveSyncedIds('trades', synced);
    noteOldRemovals(here.map((id) => ({ id })));
    assert.deepEqual(awayRecords('trades'), {}, JSON.stringify([synced, here]));
  }
});

test('ayarlar: ilk değişiklikten önceki hal tutulur, hesabı olmayan cihazda tutulmaz', () => {
  noteAwaySetting('assets', ['EURUSD']);
  assert.deepEqual(awaySettings(), {});
  store.set(DATA_OWNER_KEY, 'u1');
  noteAwaySetting('assets', ['EURUSD']);
  noteAwaySetting('assets', ['EURUSD', 'XAUUSD']);
  noteAwaySetting('statsStart', undefined);
  assert.deepEqual(awaySettings(), { assets: ['EURUSD'], statsStart: null });
  settleAwaySettings(['assets']);
  assert.deepEqual(awaySettings(), { statsStart: null });
  settleAwaySettings(['statsStart']);
  assert.equal(store.has(AWAY_KEY), false);
});

test('ayar birleştirme: listelerde iki yanın eklediği kalır, cihazda çıkarılan çıkar; tek değerde cihazdaki geçerlidir', () => {
  assert.deepEqual(mergeAwaySetting(['EURUSD', 'GBPUSD'], ['EURUSD', 'XAUUSD'], ['EURUSD', 'GBPUSD', 'NAS100']), ['EURUSD', 'NAS100', 'XAUUSD']);
  // Buluttaki liste değişmediyse cihazdaki sıra korunur
  assert.deepEqual(mergeAwaySetting(['a', 'b'], ['b', 'a', 'c'], ['a', 'b']), ['b', 'a', 'c']);
  assert.equal(mergeAwaySetting('2026-12-01', '2027-01-01', '2026-11-01'), '2027-01-01');
  assert.equal(mergeAwaySetting('2026-12-01', null, '2026-12-01'), null);
  // Bulutta hiç olmayan ayar
  assert.deepEqual(mergeAwaySetting(null, ['EURUSD'], undefined), ['EURUSD']);
});

test('payoutlar kimlikle eşlenir: cihazda düzeltilen, eklenen ve silinen buluttakine işlenir', () => {
  const p = (id: string, amount: number) => ({ id, amount });
  assert.deepEqual(
    mergeAwaySetting([p('1', 10), p('2', 20)], [p('1', 15), p('4', 40)], [p('1', 10), p('2', 20), p('3', 30)]),
    [p('1', 15), p('3', 30), p('4', 40)],
  );
  // Başka cihazda silinen, cihazda dokunulmadıysa geri gelmez
  assert.deepEqual(mergeAwaySetting([p('1', 10), p('2', 20)], [p('1', 11), p('2', 20)], [p('1', 10)]), [p('1', 11)]);
});
