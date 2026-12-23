import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudWriter } from '../src/lib/cloudWrite';

const red = () => Object.assign(new Error('red'), { code: 'permission-denied' });
type Saat = { mock: { timers: { enable: (o: { apis: ['setTimeout'] }) => void; tick: (ms: number) => void } } };
const bitir = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
/** Yeniden deneme aralıklarının tamamını (0,8 + 3 + 10 sn) geçirir */
const hepsiniGec = async (t: Saat) => { for (const ms of [800, 3000, 10000]) { t.mock.timers.tick(ms); await bitir(); } };

/** Sıradaki kaç yazımın reddedileceği verilen sahte bulut */
function kur(redSayisi: number) {
  const k = { bulut: new Map<string, unknown>(), deneme: 0, tazeleme: 0, red: redSayisi };
  const yazar = createCloudWriter(async () => { k.tazeleme++; });
  const yaz = (id: string, deger: unknown, isNew = false) =>
    yazar.write(id, async () => {
      k.deneme++;
      if (k.red > 0) { k.red--; throw red(); }
      k.bulut.set(id, deger);
    }, { isNew });
  const sil = (id: string) =>
    yazar.remove(id, async () => {
      k.deneme++;
      // Kurallar gibi: olmayan belge silinemez
      if (k.red > 0) { k.red--; throw red(); }
      if (!k.bulut.has(id)) throw red();
      k.bulut.delete(id);
    });
  return { k, yazar, yaz, sil };
}

test('sorunsuz yazım: sürerken tutulur, bitince bırakılır', async () => {
  const { k, yazar, yaz } = kur(0);
  const p = yaz('a', 1, true);
  assert.equal(yazar.held.has('a'), true);
  assert.equal(yazar.isRunning('a'), true);
  assert.equal(await p, true);
  assert.deepEqual([k.bulut.get('a'), k.tazeleme, yazar.held.size, yazar.isUnsent('a')], [1, 0, 0, false]);
});

test('oturum reddi: oturum tazelenir, aynı yazım yeniden denenir', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { k, yazar, yaz } = kur(1);
  const p = yaz('a', 1, true);
  await bitir();
  assert.equal(yazar.held.has('a'), true);
  t.mock.timers.tick(800);
  assert.equal(await p, true);
  assert.deepEqual([k.deneme, k.tazeleme, k.bulut.get('a'), yazar.held.size], [2, 1, 1, 0]);
});

test('hep reddedilen yeni kayıt cihazda tutulur; sonraki yazım başarılı olunca bırakılır', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { k, yazar, yaz } = kur(4);
  const p = yaz('a', 1, true);
  const hata = p.then(() => null, (e) => e);
  await bitir();
  await hepsiniGec(t);
  assert.equal((await hata)?.code, 'permission-denied');
  assert.deepEqual([k.deneme, yazar.held.has('a'), yazar.isUnsent('a'), yazar.isRunning('a')], [4, true, true, false]);
  assert.equal(await yaz('a', 2), true);
  assert.deepEqual([k.bulut.get('a'), yazar.held.size, yazar.isUnsent('a')], [2, 0, false]);
});

test('hep reddedilen düzenleme tutulmaz (çağıran eski haline döndürür)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { yazar, yaz } = kur(4);
  const hata = yaz('a', 1).then(() => null, (e) => e);
  await bitir();
  await hepsiniGec(t);
  assert.ok(await hata);
  assert.equal(yazar.held.size, 0);
});

test('başka türden hata yeniden denenmez', async () => {
  const yazar = createCloudWriter(async () => {});
  let n = 0;
  await assert.rejects(yazar.write('a', async () => { n++; throw Object.assign(new Error('x'), { code: 'invalid-argument' }); }, { isNew: true }));
  assert.equal(n, 1);
  assert.equal(yazar.isUnsent('a'), true);
});

test('beklerken gelen yeni yazım eskisinin yerine geçer: eski değer yenisini ezmez', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { k, yazar, yaz } = kur(1);
  const ilk = yaz('a', 'eski', true);
  await bitir();
  assert.equal(await yaz('a', 'yeni'), true);
  assert.equal(yazar.held.has('a'), true); // ilk yazım hâlâ bekliyor
  await hepsiniGec(t);
  assert.equal(await ilk, false);
  assert.deepEqual([k.bulut.get('a'), k.deneme, yazar.held.size, yazar.isUnsent('a')], ['yeni', 2, 0, false]);
});

test('silme: buluta hiç ulaşmamış kayıtta bulut çağrılmaz, reddi hata sayılmaz', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { k, yazar, yaz, sil } = kur(4);
  const hata = yaz('a', 1, true).then(() => null, (e) => e);
  await bitir();
  await hepsiniGec(t);
  await hata;
  const once = k.deneme;
  await sil('a');
  assert.deepEqual([k.deneme, yazar.held.size], [once, 0]);

  // Yazımı beklerken silinen yeni kayıt: olmayan belgeyi silme reddi hata değildir
  k.red = 1;
  const yazim = yaz('b', 1, true);
  await bitir();
  const silme = sil('b').then(() => 'tamam', () => 'hata');
  await bitir();
  await hepsiniGec(t);
  assert.equal(await yazim, false);
  assert.equal(await silme, 'tamam');
  assert.deepEqual([k.bulut.has('b'), yazar.held.size], [false, 0]);
});

test('silme: buluttaki kaydın silinmesi reddedilirse yeniden denenir, hep reddedilirse hata döner', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { k, yazar, yaz, sil } = kur(0);
  await yaz('a', 1, true);
  k.red = 1;
  const p = sil('a');
  await bitir();
  await hepsiniGec(t);
  await p;
  assert.equal(k.bulut.has('a'), false);
  await yaz('c', 1, true);
  k.red = 99;
  const hata = sil('c').then(() => null, (e) => e);
  await bitir();
  await hepsiniGec(t);
  assert.ok(await hata);
  assert.deepEqual([k.bulut.has('c'), yazar.held.size], [true, 0]);
});
