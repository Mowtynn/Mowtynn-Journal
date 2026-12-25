import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOUR } from '../src/lib/market/levels';
import { matchRows, readMatchRows } from '../src/lib/market/match';
import { mergeShots, parseShot } from '../src/lib/shotText';
import { toDrafts } from '../src/lib/shotImport';
import { parseTable, tablePositions } from '../src/lib/shotTable';
import { at, euro, gold, load } from './feed';

const NOW = at(12, 18, 12);
const p2 = (n: number) => String(n).padStart(2, '0');

test('Tablo satırı: parite, yön, iki tarih ve sayılar her yazılışta bulunur', () => {
  const read = (line: string) => { const r = parseTable(line, NOW).rows[0]; return r && [r.asset, r.type, r.stamps, r.numbers.map((n) => n[0])]; };
  const stamps = [['2026-12-16T09:05:13', '2026-12-16T14:20:45']];
  // İşlem numarası, lot ve küçük tutarlar fiyat sayılmaz
  assert.deepEqual(read('51830137 2026-12-16 09:05:13 buy 1.50 EURUSD.r 1.08510 1.08400 1.08790 2026-12-16 14:20:45 1.08790 0.00 -7.00 420.00'), ['EURUSD', 'LONG', stamps, [1.0851, 1.084, 1.0879, 1.0879, 420]]);
  assert.deepEqual(read('XAUUSD Sell 16/12/2026 09:05:13.120 16/12/2026 14:20:45.330 4,120.50 4,101.20 0.35 Lots')?.slice(0, 3), ['XAUUSD', 'SHORT', stamps]);
  assert.deepEqual(read('US100 SHORT 2.00 25,310.5 25,190.0 $241.00 12/16/2026 09:05 AM 12/16/2026 02:20 PM')?.[2], [['2026-12-16T09:05:00', '2026-12-16T14:20:00']]);
  // Tutarın kuruşu gün sanılmaz; yılı yazmayan tarih bugünden geriye düşer; Türkçe ay adı da olur
  assert.deepEqual(read('EURUSD Buy 1.08510 1.08790 $7.00 $12 Dec 16, 2026 09:05 Dec 16, 2026 14:20')?.[2], [['2026-12-16T09:05:00', '2026-12-16T14:20:00']]);
  assert.deepEqual(read('EURUSD Long 16 Dec 09:05:13 16 Dec 14:20:45 1.50 1.08510 1.08790')?.[2], stamps);
  assert.deepEqual(read('EURUSD Long 28 Ara 09:05 28 Ara 14:20 1.50 1.08510 1.08790')?.[2], [['2025-12-28T09:05:00', '2025-12-28T14:20:00']]);
  // İki satırlık hücre: saatler bir alttaki satırda
  assert.deepEqual(read('EURUSD Buy 1.50 1.08510 1.08790 Dec 16, 2026 Dec 16, 2026 $420.00\n09:05:13 14:20:45')?.[2], stamps);
  // Başlık, tarih aralığı ve tek saatli satır işlem değildir; sonuncusu okunamadı sayılır
  assert.deepEqual(parseTable('Symbol Side Open Price Close Price Open Time Close Time\nDec 1, 2026 00:00 - Dec 31, 2026 23:59\nEURUSD Buy 1.08510 1.08790 2026-12-16 14:20:45', NOW), { rows: [], lost: 1 });
});

test('Gün mü ay mı önce: 12’den büyük sayı söyler, söylemiyorsa iki okunuş da denenir', () => {
  const line = (a: string, b: string) => `EURUSD Buy ${a} 09:05 ${b} 14:20 1.08510 1.08790`;
  assert.deepEqual(parseTable(line('03/12/2026', '03/12/2026'), NOW).rows[0].stamps, [['2026-12-03T09:05:00', '2026-12-03T14:20:00'], ['2026-03-12T09:05:00', '2026-03-12T14:20:00']]);
  assert.deepEqual(parseTable(`${line('03/12/2026', '03/12/2026')}\n${line('16/12/2026', '16/12/2026')}`, NOW).rows.map((r) => r.stamps.length), [1, 1]);
  assert.equal(parseTable(`${line('12/03/2026', '12/03/2026')}\n${line('12/16/2026', '12/16/2026')}`, NOW).rows[0].stamps[0][0], '2026-12-03T09:05:00');
});

/** Gerçek işlemler: girişi ve çıkışı o dakikanın fiyatında, stopu ve hedefi arada yazan bir tablo */
const DEALS = [
  { a: 'EURUSD', type: 'Sell', o: at(12, 16, 3, 41), c: at(12, 16, 9, 12) }, { a: 'XAUUSD', type: 'Buy', o: at(12, 15, 4, 7), c: at(12, 15, 11, 33) }, { a: 'EURUSD', type: 'Buy', o: at(12, 11, 2, 52), c: at(12, 11, 8, 26) },
  { a: 'XAUUSD', type: 'Sell', o: at(12, 9, 5, 18), c: at(12, 9, 13, 48) }, { a: 'EURUSD', type: 'Sell', o: at(12, 3, 4, 33), c: at(12, 3, 7, 4) },
];
const priceOf = (a: string, t: number) => (a === 'EURUSD' ? euro(t).toFixed(5) : gold(t).toFixed(2));
const stampOf = (t: number, ahead: number, us = false) => { const d = new Date(t + ahead * HOUR); const [y, m, g] = [d.getUTCFullYear(), p2(d.getUTCMonth() + 1), p2(d.getUTCDate())]; return `${us ? `${m}/${g}/${y}` : `${y}-${m}-${g}`} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:07`; };
const table = (ahead: number, deals = DEALS, us = false) => deals.map(({ a, type, o, c }) => {
  const [e, x] = [Number(priceOf(a, o)), Number(priceOf(a, c))];
  const step = Math.abs(e) * 0.0011 * (type === 'Buy' ? 1 : -1);
  const d = a === 'EURUSD' ? 5 : 2;
  return `5183${p2(o % 97)} ${stampOf(o, ahead, us)} ${type} 1.50 ${a} ${e.toFixed(d)} ${(e - step).toFixed(d)} ${(e + 2.5 * step).toFixed(d)} ${stampOf(c, ahead, us)} ${x.toFixed(d)} -7.00 24,955.20`;
}).join('\n');

test('Saat dilimi, giriş ve çıkış gerçek fiyattan bulunur: sunucu saati, UTC, Türkiye, New York ya da başka bir yer', async () => {
  for (const [ahead, us] of [[2, false], [0, true], [3, false], [-5, true], [1, false], [-8, false], [9, true]] as const) {
    const shot = parseShot(table(ahead, DEALS, us), NOW);
    const m = await matchRows(shot.tables!.flat(), load, NOW);
    assert.equal(m.sure, true, `UTC${ahead}`);
    assert.deepEqual(m.rows.map((r) => r && [r.open, r.close, r.entry, r.exit]), DEALS.map(({ a, o, c }) => [o, c, Number(priceOf(a, o)), Number(priceOf(a, c))]), `UTC${ahead}`);
  }
});

test('Eşlenen tablo kayda döner: saat New York, stop ve sonuç yerinde, bakiye stop sanılmaz', async () => {
  const shot = parseShot(table(2), NOW);
  const positions = tablePositions(shot.tables!, await matchRows(shot.tables!.flat(), load, NOW));
  const [first, second] = toDrafts(positions, [], ['EURUSD', 'XAUUSD']);
  assert.deepEqual([first.trade.asset, first.trade.type, first.trade.entryNy, first.trade.session, first.suspect, first.count], ['EURUSD', 'SHORT', '03:41', 'LON', false, 1]);
  assert.deepEqual([first.fill.openedAt, first.fill.closedAt], [DEALS[0].o, DEALS[0].c]);
  const e = Number(priceOf('EURUSD', DEALS[0].o));
  assert.ok(Math.abs(first.fill.stop! - e * 1.0011) < 2e-5 && Math.abs(first.fill.target! - e * (1 - 0.00275)) < 2e-5);
  assert.equal(first.r, Math.round(((e - Number(priceOf('EURUSD', DEALS[0].c))) / (e * 0.0011)) * 10) / 10 || 0);
  assert.equal(second.trade.asset, 'XAUUSD');
});

test('İki okuma: aynı satır bir kez gelir, kaçan satır eklenir, ayrı okunan fiyat işaretlenir', async () => {
  const all = table(2).split('\n');
  const e = priceOf('EURUSD', DEALS[0].o);
  const off = (Number(e) + 0.00001).toFixed(5);
  const shot = mergeShots(parseShot(all.slice(0, 4).join('\n'), NOW), parseShot(all.slice(1).concat(all[0].replace(e, off)).join('\n'), NOW));
  assert.deepEqual([shot.positions.length, shot.tables!.map((t) => t.length)], [0, [4, 5]]);
  const out = tablePositions(shot.tables!, await matchRows(shot.tables!.flat(), load, NOW));
  assert.equal(out.length, 5);
  assert.deepEqual(out.filter((p) => p.unsure).map((p) => p.at!.open), [DEALS[0].o]);
});

test('Fiyatla tutmayan tablo kaydedilmez; tanınmayan parite yalnızca kendi satırını düşürür', async () => {
  const shifted = table(2).replace(/1\.0(\d)/g, '1.1$1').replace(/3(\d{3}\.\d\d)/g, '4$1');
  const none = await matchRows(parseShot(shifted, NOW).tables!.flat(), load, NOW);
  assert.deepEqual([none.sure, none.rows.every((r) => r === null)], [false, true]);
  const mixed = parseShot(`${table(2)}\n518399 2026-12-16 10:00:00 Buy 1.50 EURCAD 1.50100 1.49900 1.50600 2026-12-16 15:00:00 1.50300 -7.00`, NOW);
  const m = await matchRows(mixed.tables!.flat(), load, NOW);
  assert.deepEqual([m.sure, m.rows.map((r) => !!r)], [true, [true, true, true, true, true, false]]);
});

test('Sunucuya gelen tablo denetlenir', () => {
  const row = { asset: 'EURUSD', stamps: [['2026-12-16T09:05:13', '2026-12-16T14:20:45']], numbers: [[1.0851], [1.0879]] };
  assert.deepEqual(readMatchRows({ rows: [{ ...row, fazla: 1 }] }), [row]);
  for (const bad of [null, {}, { rows: [] }, { rows: Array(300).fill(row) }, { rows: [{ ...row, asset: 5 }] }, { rows: [{ ...row, stamps: [['16.12.2026', 'x']] }] }, { rows: [{ ...row, numbers: [['1']] }] }]) assert.equal(readMatchRows(bad), null);
});
