import test from 'node:test';
import assert from 'node:assert/strict';
import { watchCloud } from '../src/lib/cloudWatch';

type Snap = { v: string; metadata: { fromCache: boolean } };
const sunucu = (v: string): Snap => ({ v, metadata: { fromCache: false } });
const onbellek = (v: string): Snap => ({ v, metadata: { fromCache: true } });
const red = { code: 'permission-denied' };

/** Her açılışta sıradaki senaryoyu oynatan sahte dinleyici */
function kur(senaryo: ((next: (s: Snap) => void, fail: (e: unknown) => void) => void)[], tazele: () => Promise<unknown> = async () => undefined) {
  const k = { acilis: 0, kapanis: 0, tazeleme: 0, gelen: [] as string[], hata: [] as unknown[] };
  let sonNext: (s: Snap) => void = () => {};
  let sonFail: (e: unknown) => void = () => {};
  const kapat = watchCloud<Snap>(
    (next, fail) => {
      sonNext = next;
      sonFail = fail;
      senaryo[Math.min(k.acilis, senaryo.length - 1)](next, fail);
      k.acilis++;
      return () => { k.kapanis++; };
    },
    (s) => k.gelen.push(s.v),
    (e) => k.hata.push(e),
    () => { k.tazeleme++; return tazele(); },
  );
  return { k, kapat, next: (s: Snap) => sonNext(s), fail: (e: unknown) => sonFail(e) };
}
/** Zamanlayıcıyı ilerletir ve ardından gelen promise'leri bitirir */
const ilerlet = async (t: { mock: { timers: { tick: (ms: number) => void } } }, ms: number) => {
  t.mock.timers.tick(ms);
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

test('sorunsuz açılış: bir kez kurulur, veri gelir, kapatınca kapanır', () => {
  const { k, kapat } = kur([(n) => n(sunucu('a'))]);
  assert.deepEqual([k.acilis, k.gelen, k.hata.length], [1, ['a'], 0]);
  kapat();
  assert.equal(k.kapanis, 1);
});

test('ilk açılışta oturum reddi: oturum tazelenir, dinleyici yeniden kurulur, hata gösterilmez', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { k } = kur([(_n, f) => f(red), (n) => n(sunucu('b'))]);
  assert.deepEqual([k.acilis, k.hata.length], [1, 0]);
  await ilerlet(t, 800);
  assert.deepEqual([k.acilis, k.tazeleme, k.gelen, k.hata.length], [2, 1, ['b'], 0]);
});

test('hep reddedilirse üç denemeden sonra bir kez hata; önbellek görüntüsü deneme sayısını sıfırlamaz', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { k } = kur([(n, f) => { n(onbellek('eski')); f(red); }]);
  for (const ms of [800, 3000, 10000, 60000, 60000]) await ilerlet(t, ms);
  assert.deepEqual([k.acilis, k.tazeleme, k.hata], [4, 3, [red]]);
});

test('sunucudan veri geldikten sonraki red yeniden baştan denenir', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = kur([(_n, f) => f(red), (_n, f) => f(red), (n) => n(sunucu('c')), (n) => n(sunucu('d'))]);
  await ilerlet(t, 800);
  await ilerlet(t, 3000);
  assert.deepEqual(w.k.gelen, ['c']);
  w.fail({ code: 'unauthenticated' });
  await ilerlet(t, 800);
  assert.deepEqual([w.k.gelen, w.k.hata.length], [['c', 'd'], 0]);
});

test('başka türden hata hemen bildirilir; bağlantı yokken tazeleme başarısız olsa da yeniden kurulur', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const a = kur([(_n, f) => f({ code: 'failed-precondition' })]);
  await ilerlet(t, 60000);
  assert.deepEqual([a.k.acilis, a.k.hata.length], [1, 1]);
  const b = kur([(_n, f) => f(red), (n) => n(sunucu('e'))], async () => { throw new Error('ağ yok'); });
  await ilerlet(t, 800);
  assert.deepEqual([b.k.gelen, b.k.hata.length], [['e'], 0]);
});

test('beklerken çıkış yapılırsa yeniden kurulmaz, geç gelen veri ve hata yok sayılır', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const w = kur([(_n, f) => f(red)]);
  w.kapat();
  await ilerlet(t, 60000);
  w.next(sunucu('geç'));
  w.fail(red);
  assert.deepEqual([w.k.acilis, w.k.tazeleme, w.k.gelen.length, w.k.hata.length], [1, 0, 0, 0]);
});
