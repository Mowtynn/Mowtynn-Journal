import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readLaunch } from '../src/lib/launch';
import { mergeLeaving } from '../src/lib/exitList';

test('kısayol ve paylaşılan grafik linki okunur; ilgisiz adres hiçbir şey açmaz', () => {
  const u = (q: string) => readLaunch(`https://site.test/${q}`);
  assert.deepEqual(u('?ac=islem'), { trade: true, chart: null });
  assert.deepEqual(u('?ac=analiz'), { tab: 'deep-analysis' });
  assert.deepEqual(u('?ac=notlar'), { tab: 'notes' });
  // Telefonda paylaşılan ekran görüntüsünü servis çalışanı kutuya koyar, adres yalnızca haber verir
  assert.deepEqual(u('?ac=goruntu'), { shots: true });
  // TradingView linki metnin içinde gönderir
  const q = new URLSearchParams({ paylas_baslik: 'EURUSD', paylas_metin: 'EURUSD chart https://www.tradingview.com/x/AbC123/ by me' });
  assert.deepEqual(u(`?${q}`), { trade: true, chart: 'https://www.tradingview.com/x/AbC123/' });
  assert.deepEqual(u(`?${new URLSearchParams({ paylas_link: 'https://www.tradingview.com/x/zz/' })}`), { trade: true, chart: 'https://www.tradingview.com/x/zz/' });
  for (const bad of ['', '?ac=', '?ac=__proto__', '?ac=toString', '?paylas_metin=merhaba', '?paylas_link=javascript:alert(1)', '?x=1']) assert.equal(u(bad), null, bad);
  assert.equal(readLaunch('::::'), null);
});

test('silinen satır kapanana kadar eski yerinde durur; çok satır birden değişirse geçiş yok', () => {
  const key = (x: string) => x;
  const first = mergeLeaving<string>(null, ['a', 'b', 'c', 'd'], key);
  assert.ok(first.every((x) => x.still && !x.leaving));
  const out = mergeLeaving(first, ['a', 'c', 'd'], key);
  assert.deepEqual(out.map((x) => [x.key, x.leaving]), [['a', false], ['b', true], ['c', false], ['d', false]]);
  // İlk satır silinince başta kalır; ikinci silme birincinin kapanışını bozmaz
  const two = mergeLeaving(out, ['c', 'd'], key);
  assert.deepEqual(two.map((x) => [x.key, x.leaving]), [['a', true], ['b', true], ['c', false], ['d', false]]);
  // Geri gelen satır yeniden açılır
  assert.deepEqual(mergeLeaving(out, ['a', 'b', 'c', 'd'], key).map((x) => x.leaving), [false, false, false, false]);
  // Yeni satır geçişle açılır, eskiler yerinde durur
  assert.deepEqual(mergeLeaving(first, ['a', 'b', 'x', 'c', 'd'], key).map((x) => x.still), [true, true, false, true, true]);
  // Arama: dört satırdan üçü birden gider
  assert.deepEqual(mergeLeaving(first, ['d'], key).map((x) => x.key), ['d']);
});
