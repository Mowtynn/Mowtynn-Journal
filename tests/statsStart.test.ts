import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanStatsStart, countedIn, isCounted, sinceStart, startMark, statsStartAt, statsStartFrom } from '../src/lib/statsStart';
import { edgeOfTrades } from '../src/lib/edgeStats';
import { sanitizeImportedSettings } from '../src/lib/appStorage';
import { tradeSummaryRows } from '../src/utils/exportTrades';
import { nyInputToTs } from '../src/lib/tradingTime';
import type { Trade } from '../src/types';

const at = (day: string, clock: string, rr: number, id = `${day}-${clock}`): Trade =>
  ({ id, asset: 'EURUSD', type: 'LONG', status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', rr, notes: '', screenshot: null, createdAt: nyInputToTs(`${day}T${clock}`)! }) as Trade;

test('başlangıç günü: yalnızca gerçek takvim günü kabul edilir', () => {
  assert.equal(cleanStatsStart('2026-12-10'), '2026-12-10');
  assert.equal(cleanStatsStart('2028-02-29'), '2028-02-29');
  for (const v of ['2026-02-31', '2027-02-29', '2026-13-01', '10.12.2026', '2026-12-10T00:00', '', null, undefined, 20261210, {}]) assert.equal(cleanStatsStart(v), '');
});

test('o günün ilk dakikası sayılır, bir önceki günün son dakikası sayılmaz', () => {
  const list = [at('2026-12-09', '23:59', 5), at('2026-12-10', '00:00', 2), at('2026-12-10', '23:59', -1), at('2027-01-04', '13:00', 3)];
  assert.deepEqual(sinceStart(list, '2026-12-10').map((t) => t.rr), [2, -1, 3]);
  assert.equal(edgeOfTrades(sinceStart(list, '2026-12-10')).netR, 4);
  assert.equal(isCounted(list[0], '2026-12-10'), false);
  // Başlangıç yokken liste olduğu gibi (aynı dizi: ekran boşuna yeniden hesaplamaz)
  assert.equal(sinceStart(list, ''), list);
  assert.equal(sinceStart(list, '2027-02-01').length, 0);
});

test('başlangıcın yazılışı: ekler okunuşa uyar, yıl yalnızca başka yıldaysa', () => {
  const say = (d: string) => statsStartFrom(d, '2026-12-23');
  assert.deepEqual(
    ['2026-01-05', '2026-02-05', '2026-03-05', '2026-04-05', '2026-05-05', '2026-06-05', '2026-07-05', '2026-08-05', '2026-09-05', '2026-10-05', '2026-11-05', '2026-12-10'].map(say),
    ["5 Ocak'tan", "5 Şubat'tan", "5 Mart'tan", "5 Nisan'dan", "5 Mayıs'tan", "5 Haziran'dan", "5 Temmuz'dan", "5 Ağustos'tan", "5 Eylül'den", "5 Ekim'den", "5 Kasım'dan", "10 Aralık'tan"],
  );
  assert.deepEqual(['2025-12-01', '2027-01-01', '2029-01-01', '2030-01-01', '2040-01-01'].map(say), ["1 Aralık 2025'ten", "1 Ocak 2027'den", "1 Ocak 2029'dan", "1 Ocak 2030'dan", "1 Ocak 2040'tan"]);
  assert.equal(statsStartAt('2026-12-10', '2026-12-23'), "10 Aralık'ta");
});

test('ayraç: sayılanla sayılmayanın arasındaki ilk satırın üstünde', () => {
  const [a, b, c, d] = [at('2026-12-08', '10:00', 1), at('2026-12-09', '10:00', 1), at('2026-12-10', '10:00', 1), at('2026-12-11', '10:00', 1)];
  const S = '2026-12-10';
  assert.equal(startMark([d, c, b, a], S), b.id); // en yeni üstte: ilk eski işlem
  assert.equal(startMark([a, b, c, d], S), c.id); // en eski üstte: ilk sayılan işlem
  assert.equal(startMark([b, a], S), b.id); // hepsi eski: listenin başı
  assert.equal(startMark([a, b], S), null);
  assert.equal(startMark([b], S), b.id);
  assert.equal(startMark([d, c], S), null); // hepsi sayılıyor
  assert.equal(startMark([c, a, d], S), null); // tarih sırasında değil
  assert.equal(startMark([d, a], ''), null);
  assert.equal(startMark([], S), null);
});

test('indirilen listenin özeti: başlangıçtan önceki işlemler sayılmaz, listenin tamamı eskiyse hepsi sayılır', () => {
  const old = [at('2026-12-01', '10:00', 5), at('2026-12-02', '10:00', -1)];
  const now = [at('2026-12-10', '10:00', 2), at('2026-12-11', '10:00', -1)];
  const S = '2026-12-10';
  assert.deepEqual(countedIn([...now, ...old], S), { list: now, since: S });
  assert.deepEqual(countedIn(old, S), { list: old, since: '' });
  assert.deepEqual(countedIn(now, S), { list: now, since: '' });
  assert.deepEqual(countedIn(now, ''), { list: now, since: '' });
  const rows = (list: Trade[], start?: string) => Object.fromEntries(tradeSummaryRows(list, 'x', start).map((r) => [r.Metrik, r.Değer]));
  const since = rows([...now, ...old], S);
  assert.equal(since['Net R'], 1);
  assert.equal(since['İşlem Sayısı'], 2);
  assert.equal(since['İstatistiklerin Başlangıcı'], '10.12.2026');
  assert.equal(since['İşlem Tarih Aralığı'], '01.12.2026 – 11.12.2026'); // tablo hepsini yazar
  const all = rows([...now, ...old]);
  assert.equal(all['Net R'], 5);
  assert.ok(!('İstatistiklerin Başlangıcı' in all));
  assert.equal(rows(old, S)['Net R'], 4);
});

test('yedekteki başlangıç günü alınır; bozuksa yok sayılır', () => {
  assert.deepEqual(sanitizeImportedSettings({ statsStart: '2026-12-10' }), { statsStart: '2026-12-10' });
  assert.equal(sanitizeImportedSettings({ statsStart: '2026-02-31' }), null);
});
