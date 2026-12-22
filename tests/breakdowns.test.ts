import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeBreakdowns, winRatePct, avgR, WEEK_ORDER } from '../src/lib/breakdowns';
import { trade, NOW, DAY } from './fixtures';
import type { Trade } from '../src/types';

const HOUR = 3600000;
const t = (rr: number, at: number, p: Partial<Trade> = {}) =>
  trade({ status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', rr, createdAt: at, ...p });

test('gün dağılımı NY gününe göre: TR pazartesi gecesi açılan işlem NY pazarına yazılır', () => {
  // 19 Ekim 2026 pazartesi 03:00 UTC = 18 Ekim pazar 23:00 NY (EDT)
  const sundayNy = Date.UTC(2026, 9, 19, 3, 0);
  // NOW = 22 Ekim perşembe 12:00 UTC = 08:00 NY
  const b = computeBreakdowns([t(2, sundayNy), t(-1, NOW), t(1.5, NOW + HOUR)]);
  assert.equal(b.days.Paz.total, 1);
  assert.equal(b.days.Paz.rr, 2);
  assert.equal(b.days.Pzt.total, 0);
  assert.equal(b.days.Per.total, 2);
  assert.equal(b.days.Per.wins, 1);
  assert.equal(b.days.Per.losses, 1);
  assert.equal(b.days.Per.rr, 0.5);
  assert.deepEqual(Object.keys(b.days), [...WEEK_ORDER]);
});

test('parite R eğrisi gelen sıradan bağımsız olarak tarih sırasıyla birikir; son işlem zamanı tutulur', () => {
  const list = [t(-1, NOW), t(2, NOW - 2 * DAY), t(1, NOW - DAY)];
  const [eu] = computeBreakdowns(list).assets;
  assert.equal(eu.label, 'EURUSD');
  assert.deepEqual(eu.curve, [0, 2, 3, 2]);
  assert.equal(eu.lastAt, NOW);
  assert.equal(eu.total, 3);
  assert.equal(eu.wins, 2);
  assert.equal(eu.losses, 1);
  assert.equal(eu.be, 0);
  assert.equal(eu.rr, 2);
});

test('pariteler tek biçimde gruplanır, boş parite BELİRSİZ olur; sıralama net R azalan', () => {
  const b = computeBreakdowns([
    t(2, NOW, { asset: 'xau/usd' }),
    t(1, NOW, { asset: 'XAUUSD' }),
    t(0, NOW, { asset: 'GBPUSD' }),
    t(-1, NOW, { asset: '' }),
    t(4, NOW, { asset: 'EURUSD' }),
  ]);
  assert.deepEqual(b.assets.map((a) => [a.label, a.rr, a.total]), [
    ['EURUSD', 4, 1],
    ['XAUUSD', 3, 2],
    ['GBPUSD', 0, 1],
    ['BELİRSİZ', -1, 1],
  ]);
  const gbp = b.assets.find((a) => a.label === 'GBPUSD')!;
  assert.equal(gbp.be, 1);
  assert.equal(winRatePct(gbp), 0);
});

test('seans boşsa Belirtilmemiş; işlem tipi ve giriş saati yalnızca girilmiş işlemlerden', () => {
  // NOW = 22 Ekim (yaz saati: Türkiye 7 saat ileride)
  const b = computeBreakdowns([
    t(2, NOW, { session: 'NY', trend: 'Reversal', entryClock: '14:30' }),
    t(-1, NOW, { entryClock: '02:15' }),
    t(1, NOW, { session: 'NY', entryClock: '14:05' }),
    t(4, NOW, { session: 'NY', sweepTime: '05:10' }), // eski kayıt: saat dağılımına girmez
  ]);
  assert.deepEqual(b.sessions.map((s) => [s.label, s.total, s.rr]), [
    ['NY', 3, 7],
    ['Belirtilmemiş', 1, -1],
  ]);
  // Saatler New York, işlem günü sırasıyla: Asia akşamı → London → NY
  assert.deepEqual(b.hours.map((x) => [x.label, x.total, x.rr]), [
    ['19:00–20:00', 1, -1],
    ['07:00–08:00', 2, 3],
  ]);
  assert.deepEqual(b.trendTypes.map((x) => [x.label, x.total]), [['Reversal', 1]]);
});

test('bozuk kayıt hesabı durdurmaz: geçersiz tarih gün dağılımına girmez, geçersiz R sıfır sayılır', () => {
  const b = computeBreakdowns([t(1, Number.NaN), trade({ status: 'WIN', rr: Number.NaN as number, createdAt: NOW })]);
  const totalDays = Object.values(b.days).reduce((s, d) => s + d.total, 0);
  assert.equal(totalDays, 1);
  assert.equal(b.assets[0].total, 2);
  assert.equal(b.assets[0].rr, 1);
  assert.ok(b.assets[0].curve.every(Number.isFinite));
});

test('ortalama R ve WR yardımcıları boş satırda sıfır döner', () => {
  assert.equal(avgR({ rr: 3, total: 4 }), 0.75);
  assert.equal(avgR({ rr: 3, total: 0 }), 0);
  assert.equal(winRatePct({ wins: 3, total: 4 }), 75);
  assert.equal(winRatePct({ wins: 0, total: 0 }), 0);
});
