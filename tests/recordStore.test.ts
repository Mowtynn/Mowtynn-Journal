import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byCreatedDesc, byJournalDateDesc, mergeCloudSnapshot, mergeImported, missingInCloud, prepareNoteSave, prepareTradeSave, removeById, restoreDeleted, rollbackUpsert, upsertById } from '../src/lib/recordStore';
import { trade } from './fixtures';
import type { JournalEntry, Note, Trade } from '../src/types';
import { normalizeTrade } from '../src/lib/tradeModel';
import { entryTimestamp } from '../src/lib/tradingTime';

const ids = (l: { id: string }[]) => l.map((x) => x.id).join(',');

test('ekle / güncelle / sil ve sıralama', () => {
  const a = trade({ id: 'a', status: 'WIN', rr: 1, createdAt: 100 });
  const b = trade({ id: 'b', status: 'LOSS', rr: -1, createdAt: 200 });
  let list = upsertById([a], b, byCreatedDesc);
  assert.equal(ids(list), 'b,a');
  list = upsertById(list, { ...a, rr: 3 }, byCreatedDesc);
  assert.equal(list.length, 2);
  assert.equal(list.find((t) => t.id === 'a')!.rr, 3);
  assert.equal(ids(removeById(list, 'b')), 'a');
});

test('geri alma: yeni kayıt çıkar, düzenleme eski haline döner; silme geri alınırken çift kayıt olmaz', () => {
  const a = trade({ id: 'a', status: 'WIN', rr: 1, createdAt: 100 });
  const edited = { ...a, rr: 5 };
  assert.equal(rollbackUpsert([edited], 'a', a)[0].rr, 1);
  assert.equal(rollbackUpsert([edited], 'a', undefined).length, 0);
  assert.equal(restoreDeleted([], a, byCreatedDesc).length, 1);
  assert.equal(restoreDeleted([a], a, byCreatedDesc).length, 1);
  assert.equal(restoreDeleted([a], undefined).length, 1);
});

test('işlem kaydı: yeni kimlik ve zaman; düzenlemede birleşir, boşaltılan alan düşer', () => {
  const now = 1_000;
  const fresh = prepareTradeSave([], { asset: 'EURUSD', status: 'WIN', rr: 2 } as any, now, () => 'new1');
  assert.equal(fresh.isNew, true);
  assert.equal(fresh.trade.id, 'new1');
  assert.equal(fresh.trade.createdAt, now);

  const old = trade({ id: 'x', status: 'WIN', rr: 2, createdAt: 50, quickEntry: true, notes: 'eski' });
  const edit = prepareTradeSave([old], { id: 'x', rr: 3, quickEntry: undefined } as any, now, () => 'unused');
  assert.equal(edit.isNew, false);
  assert.equal(edit.trade.createdAt, 50);
  assert.equal(edit.previous, old);
  assert.equal(edit.trade.rr, 3);
  assert.equal(edit.trade.notes, 'eski'); // gönderilmeyen alan korunur
  assert.equal(edit.trade.createdAt, 50);
  assert.equal('quickEntry' in edit.trade, false); // bilerek boşaltılan alan düşer
});

test('not kaydı: kimliksiz not yeni kimlik alır', () => {
  const n = prepareNoteSave([], { id: '', title: 'a', content: 'b', createdAt: 1, updatedAt: 1 } as Note, () => 'n1');
  assert.equal(n.isNew, true);
  assert.equal(n.note.id, 'n1');
});

test('günlük sıralaması tarih metniyle (saat dilimine bağlı değil), aynı günde son güncellenen önce', () => {
  const e = (id: string, date: string, updatedAt: number) => ({ id, date, updatedAt, createdAt: 0, title: '', content: '' }) as JournalEntry;
  const list = [e('a', '2026-10-19', 1), e('b', '2026-10-20', 1), e('c', '2026-10-20', 5)].sort(byJournalDateDesc);
  assert.equal(ids(list), 'c,b,a');
});

const t3 = (id: string, createdAt: number, rr = 1) => trade({ id, status: 'WIN', rr, createdAt });
const birlestir = (cloud: ReturnType<typeof t3>[], local: ReturnType<typeof t3>[], o: { fromServer?: boolean; held?: string[]; synced?: string[] } = {}) =>
  mergeCloudSnapshot(cloud, local, { fromServer: o.fromServer ?? true, held: new Set(o.held), synced: new Set(o.synced), sort: byCreatedDesc });

test('yedekten yükleme: aynı kimlikli kaydın yerine geçer, yenisi sıraya girer, dosyada iki kez geçen kayıt çoğalmaz', () => {
  const a = trade({ id: 'a', status: 'WIN', rr: 1, createdAt: 100 });
  const b = trade({ id: 'b', status: 'LOSS', rr: -1, createdAt: 200 });
  const c = trade({ id: 'c', status: 'WIN', rr: 2, createdAt: 150 });
  const out = mergeImported([b, a], [{ ...a, rr: 5 }, c, c], byCreatedDesc);
  assert.equal(ids(out), 'b,c,a');
  assert.equal(out.find((t) => t.id === 'a')!.rr, 5);
  const list = [b, a];
  assert.equal(mergeImported(list, [], byCreatedDesc), list); // boş yedek listeyi yeniden çizdirmez
});

test('bulut birleştirme: hiç gönderilmemiş kayıt korunur ve döner, başka cihazda silinen düşer', () => {
  const cloud = [t3('c', 300)];
  const ilk = birlestir(cloud, [t3('l', 200), t3('p', 100)]);
  assert.equal(ids(ilk.list), 'c,l,p');
  assert.equal(ids(ilk.unsent), 'l,p');
  // "l" daha önce buluttaydı, artık yok: başka cihazda silinmiş; geri yüklenmez
  const sonra = birlestir(cloud, [t3('l', 200), t3('p', 100)], { synced: ['c', 'l'] });
  assert.equal(ids(sonra.list), 'c,p');
  assert.equal(ids(sonra.unsent), 'p');
});

test('bulut birleştirme: önbellek görüntüsünde bulunmamak silinmiş sayılmaz', () => {
  const r = birlestir([], [t3('a', 200), t3('b', 100)], { fromServer: false, synced: ['a', 'b'] });
  assert.equal(ids(r.list), 'a,b');
});

test('bulut birleştirme: yazımı süren kaydın cihazdaki hali geçerlidir', () => {
  // düzenleme: bulut hâlâ eski sürümü gösteriyor
  assert.equal(birlestir([t3('a', 100, 1)], [t3('a', 100, 5)], { held: ['a'], synced: ['a'] }).list[0].rr, 5);
  assert.equal(birlestir([t3('a', 100, 1)], [t3('a', 100, 5)], { synced: ['a'] }).list[0].rr, 1);
  // silme: bulut kaydı hâlâ gösteriyor, listeye geri dönmez
  assert.equal(birlestir([t3('a', 100)], [], { held: ['a'], synced: ['a'] }).list.length, 0);
  // yeni kayıt: bulutta henüz yok, listede kalır
  assert.equal(ids(birlestir([t3('c', 300)], [t3('n', 400)], { held: ['n'], synced: ['c', 'n'] }).list), 'n,c');
});

test('not / günlük okuma onarımı: bozuk kayıt atılır, eksik alan tamamlanır', async () => {
  const { normalizeNotes, normalizeJournals } = await import('../src/lib/recordStore');
  const notes = normalizeNotes([{ id: 'n1', title: 5, createdAt: 10 }, { title: 'kimliksiz' }, null, 'x']);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].title, '');
  assert.equal(notes[0].content, '');
  assert.equal(notes[0].updatedAt, 10);
  const js = normalizeJournals([
    { id: 'j1', date: '2026-10-19', mood: 'harika', tags: ['a', 3], weekly: { good: 'x' } },
    { id: 'j2', date: 'dün' },
  ]);
  assert.equal(js.length, 1);
  assert.equal(js[0].mood, undefined);
  assert.deepEqual(js[0].tags, ['a']);
  assert.deepEqual(js[0].weekly, { good: 'x', avoid: '', focus: '' });
});

test('düzenlemede Confirmations tamamen boşaltılınca eski tek değer geri gelmez', () => {
  const old = trade({ status: 'WIN', rr: 1, premiumDiscount: 'Premium' } as any);
  // Form her kayıtta eski alanı bilinçli olarak undefined gönderir (AddTradeForm)
  const { trade: saved } = prepareTradeSave([old], { id: old.id, confirmationTags: undefined, premiumDiscount: undefined } as any, 1, () => 'x');
  assert.equal('premiumDiscount' in saved, false);
  assert.equal('confirmationTags' in saved, false);
});

test('aynı saate girilmiş işlemler: sonra kaydedilen önde; buluttan hangi sırayla gelirse gelsin satırlar yer değiştirmez', () => {
  const at = Date.UTC(2026, 11, 22, 10);
  const first = trade({ id: 'trade-1766400000000-aaaa', status: 'WIN', rr: 2, createdAt: at });
  const second = trade({ id: 'trade-1766400099999-bbbb', status: 'LOSS', rr: -1, createdAt: at });
  const local = upsertById([first], second, byCreatedDesc);
  assert.deepEqual(local.map((x) => x.id), [second.id, first.id]);
  // Bulut belgeleri kimlik sırasıyla döner
  assert.deepEqual([first, second].sort(byCreatedDesc).map((x) => x.id), local.map((x) => x.id));
});

test('Platformdan gelen fiyatlar okundukları işlemindir: günü, saati, paritesi ya da yönü değişince düşer', () => {
  const createdAt = entryTimestamp('2027-03-02', '08:10')!;
  const fill = { entry: 1.205, exit: 1.2056, openedAt: Date.UTC(2027, 2, 2, 13, 10, 25), closedAt: Date.UTC(2027, 2, 2, 14, 20) };
  const old = { id: 'x', asset: 'EURUSD', type: 'SHORT', rr: -1, status: 'LOSS', notes: '', screenshot: null, createdAt, entryNy: '08:10', fill } as Trade;
  const save = (data: Partial<Trade>) => prepareTradeSave([old], { id: 'x', ...data }, 1, () => 'y').trade;
  assert.deepEqual(save({ notes: 'yeni', rr: -0.9 }).fill, fill);
  for (const change of [{ entryNy: '08:15' }, { createdAt: createdAt + 86_400_000 }, { asset: 'GBPUSD' }, { type: 'LONG' as const }]) assert.equal(save(change).fill, undefined, JSON.stringify(change));
  // Bozuk fiyat kaydı okunurken temizlenir
  assert.equal(normalizeTrade({ ...old, fill: { entry: 'x' } as never }).fill, undefined);
  assert.deepEqual(normalizeTrade({ ...old, fill: { ...fill, stop: -1, fazla: 1 } }).fill, fill);
  assert.equal(normalizeTrade({ ...old, market: 5 as never }).market, undefined);
});

test('Giriş yapılmadan tamamlanan işlem eşitlemede kaybolmaz: saat, fiyat ve grafik bulut kaydına eklenir, gerisinde bulut geçerlidir', () => {
  const day = Date.UTC(2026, 11, 11, 17);
  const cloud = { id: 'a', asset: 'EURUSD', type: 'SHORT', rr: 2, status: 'WIN', notes: 'bulut', screenshot: null, createdAt: day } as Trade;
  const fill = { entry: 1.2, exit: 1.19, openedAt: day - 3_600_000, closedAt: day };
  const local = { ...cloud, notes: 'cihaz', createdAt: day - 3_600_000, entryNy: '06:18', session: 'NY', fill, market: '{}', reason: 'SMT Sweep' } as Trade;
  assert.deepEqual(missingInCloud(cloud, local), { entryNy: '06:18', createdAt: day - 3_600_000, session: 'NY', fill, market: '{}', reason: 'SMT Sweep' });
  assert.equal(missingInCloud({ ...cloud, ...missingInCloud(cloud, local) }, local), null, 'bir kez eklenir');
  assert.equal(missingInCloud(cloud, cloud), null);
  // Başka cihazda saati ya da paritesi değişen işleme eski fiyatlar yapışmaz
  assert.deepEqual(missingInCloud({ ...cloud, entryNy: '07:00' }, local), { reason: 'SMT Sweep' });
  assert.deepEqual(missingInCloud({ ...cloud, asset: 'XAUUSD', entryNy: '06:18' }, local), { reason: 'SMT Sweep' });
  assert.equal(missingInCloud({ ...cloud, createdAt: day - 5 * 86_400_000 }, { ...local, reason: undefined }), null, 'başka güne taşınmış');
});
