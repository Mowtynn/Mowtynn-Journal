import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOUR } from '../src/lib/market/levels';
import { checkRows, matchRows, readCheckRows, readMatchRows, type CheckRow } from '../src/lib/market/match';
import { parseShot, type ShotPosition } from '../src/lib/shotText';
import { toDrafts } from '../src/lib/shotImport';
import { checkRow, priced } from '../src/lib/shotMatch';
import { parseTable, tablePositions, type TableRow } from '../src/lib/shotTable';
import { voteShots } from '../src/lib/shotVote';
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
  assert.equal(parseTable('Symbol Side Open Price Close Price Open Time Close Time\nDec 1, 2026 00:00 - Dec 31, 2026 23:59\nEURUSD Buy 1.08510 1.08790 2026-12-16 14:20:45', NOW).lost.length, 1);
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
/** Tablonun saatlerinde yazan saniye: kayda o da geçer */
const SEC = 7_000;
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
    assert.deepEqual(m.rows.map((r) => r && [r.open, r.close, r.entry, r.exit]), DEALS.map(({ a, o, c }) => [o + SEC, c + SEC, Number(priceOf(a, o)), Number(priceOf(a, c))]), `UTC${ahead}`);
  }
});

/** Tablonun okumaları → oylanmış pozisyonlar */
const matched = async (tables: TableRow[][]): Promise<ShotPosition[]> => voteShots(tablePositions(tables, await matchRows(tables.flat(), load, NOW))).result.positions;

test('Eşlenen tablo kayda döner: saat New York, stop ve sonuç yerinde, bakiye stop sanılmaz', async () => {
  const shot = parseShot(table(2), NOW);
  const positions = await matched(shot.tables!);
  const [first, second] = toDrafts(positions, [], ['EURUSD', 'XAUUSD']);
  assert.deepEqual([first.trade.asset, first.trade.type, first.trade.entryNy, first.trade.session, first.suspect], ['EURUSD', 'SHORT', '03:41', 'LON', null]);
  assert.deepEqual([first.fill.openedAt, first.fill.closedAt], [DEALS[0].o + SEC, DEALS[0].c + SEC]);
  const e = Number(priceOf('EURUSD', DEALS[0].o));
  assert.ok(Math.abs(first.fill.stop! - e * 1.0011) < 2e-5 && Math.abs(first.fill.target! - e * (1 - 0.00275)) < 2e-5);
  assert.equal(first.r, Math.round(((e - Number(priceOf('EURUSD', DEALS[0].c))) / (e * 0.0011)) * 10) / 10 || 0);
  assert.equal(second.trade.asset, 'XAUUSD');
});

test('İki okuma: aynı satır bir kez gelir, kaçan satır eklenir, ayrı okunan fiyat işaretlenir', async () => {
  const all = table(2).split('\n');
  const e = priceOf('EURUSD', DEALS[0].o);
  const off = (Number(e) + 0.00001).toFixed(5);
  const read = (lines: string[]) => parseShot(lines.join('\n'), NOW);
  const { result, open } = voteShots([read([...all.slice(0, 4), '']), read([all[0].replace(e, off), ...all.slice(1)])]);
  assert.deepEqual([result.positions.length, result.tables!.map((t) => t.length)], [0, [4, 5]]);
  assert.deepEqual(open.map((p) => p.y), [0, 40], 'ayrı okunan ve tek okumada görünen satır yakından okunur');
  const out = await matched(result.tables!);
  assert.equal(out.length, 5);
  assert.deepEqual(out.filter((p) => p.unsure).map((p) => p.at!.open), [DEALS[0].o + SEC]);
});

/** Bilinen platformdan okunmuş satırlar: MT5 sunucu saatiyle */
const known = (ahead = 2, deals = DEALS): ShotPosition[] => deals.map(({ a, type, o, c }, i) => {
  const wall = (t: number) => new Date(t + ahead * HOUR).toISOString().slice(0, 19);
  return { zone: 'mt5', symbol: a, type: type === 'Buy' ? 'LONG' : 'SHORT', lots: 1, entry: Number(priceOf(a, o)), exit: Number(priceOf(a, c)), stop: null, target: null, profit: null, openedAt: wall(o), closedAt: wall(c), ticket: `${i}`, place: { y: i * 10, h: 6, top: i * 10 - 3, bottom: i * 10 + 3 } };
});
const checked = async (list: ShotPosition[]) => priced(list, await checkRows(list.map(checkRow), 'mt5', load, NOW));

test('Okunan işlem gerçek fiyatla sınanır: yanlış saat, gün ve fiyat yakalanır; okumaların ayrı söylediğinin doğrusu alınır', async () => {
  const list = known();
  assert.deepEqual((await checked(list)).map((p) => p.priced), list.map(() => true));
  const one = async (over: Partial<ShotPosition>) => (await checked([{ ...list[0], ...over }, ...list.slice(1)]))[0];
  assert.equal((await one({ openedAt: list[0].openedAt!.replace('T10', 'T16') })).priced, false, 'kapanıştan sonra açılmış');
  assert.equal((await one({ entry: list[0].entry + 0.003 })).priced, false);
  assert.equal((await one({ closedAt: list[0].closedAt.replace('12-16', '12-18') })).priced, false);
  // Hafta sonu: piyasa kapalıyken açılmış işlem olmaz
  assert.equal((await one({ openedAt: '2026-12-12T10:41:00' })).priced, false);
  // İki okuma ayrı söylediyse tutan alınır, işaret kalkar; stop kuşkusu kalır
  const wrong = { unsure: 'price' as const, exit: list[0].exit + 0.004, rivals: { openedAt: [], closedAt: [], entry: [], exit: [list[0].exit] } };
  const fixed = await one(wrong);
  assert.deepEqual([fixed.priced, fixed.exit, fixed.unsure], [true, list[0].exit, undefined]);
  assert.equal((await one({ ...wrong, unsure: 'look' })).unsure, 'look');
  // Fiyatı bilinmeyen parite sınanmaz, olduğu gibi kalır
  assert.equal((await one({ symbol: 'EURCAD', entry: 1.5, exit: 1.51 })).priced, undefined);
  assert.equal((await one({ openedAt: null })).priced, true, 'açılış saati görünmüyorsa çıkışa bakılır');
  // Gelecekte kapanan işlem olmaz
  assert.equal((await one({ closedAt: list[0].closedAt.replace('12-16', '12-29') })).priced, false);
});

test('Az önce kapanan işlemin çıkış mumu henüz yoktur: girişi sınanır, çıkışı okunduğu gibi kalır', async () => {
  const [deal] = DEALS;
  const now = deal.c + 6 * 60_000;
  const late: typeof load = (symbol, step, from, to) => load(symbol, step, from, Math.min(to, now - 12 * 60_000));
  const list = known(2, [deal]);
  const ask = async (over: Partial<ShotPosition>) => { const rows = [{ ...list[0], ...over }]; return priced(rows, await checkRows(rows.map(checkRow), 'mt5', late, now))[0]; };
  assert.deepEqual([(await ask({})).priced, (await ask({})).exit], [undefined, list[0].exit]);
  assert.equal((await ask({ exit: list[0].exit + 0.004 })).priced, undefined, 'bilinmeyen uç yanlış sayılmaz');
  assert.equal((await ask({ entry: list[0].entry + 0.003 })).priced, false);
  // Kaynağın eksik günleri kapalı piyasa sayılmaz: sınanamayan satır işaretlenmez
  const holed: typeof load = async (symbol, step, from, to) => (await load(symbol, step, from, to)).filter((b) => b.t < deal.o - 5 * 24 * HOUR);
  assert.equal(priced(list, await checkRows([...list, ...known(2, [DEALS[4]])].map(checkRow), 'mt5', holed, now + 24 * HOUR))[0].priced, undefined);
  // Bir saat sonra ikisi de bilinir
  assert.equal(priced(list, await checkRows(list.map(checkRow), 'mt5', load, now + 2 * HOUR))[0].priced, true);
});

test('Platformun saati beklenen dilimde değilse gerçek saat bulunur', async () => {
  const moved = await checked(known(-3));
  assert.deepEqual(moved.map((p) => [p.priced, p.at?.open, p.at?.close]), DEALS.map(({ o, c }) => [true, o, c]));
  assert.equal(toDrafts(moved, [], ['EURUSD', 'XAUUSD'])[0].trade.entryNy, '03:41');
  // Bir iki satırdan dilim çıkarılmaz: satırlar işaretlenir
  assert.deepEqual((await checked(known(-3, DEALS.slice(0, 2)))).map((p) => p.priced), [false, false]);
});

test('Fiyatla tutmayan tablo kaydedilmez; tanınmayan parite yalnızca kendi satırını düşürür', async () => {
  const shifted = table(2).replace(/1\.0(\d)/g, '1.1$1').replace(/3(\d{3}\.\d\d)/g, '4$1');
  const none = await matchRows(parseShot(shifted, NOW).tables!.flat(), load, NOW);
  assert.deepEqual([none.sure, none.rows.every((r) => r === null)], [false, true]);
  const mixed = parseShot(`${table(2)}\n518399 2026-12-16 10:00:00 Buy 1.50 EURCAD 1.50100 1.49900 1.50600 2026-12-16 15:00:00 1.50300 -7.00`, NOW);
  const m = await matchRows(mixed.tables!.flat(), load, NOW);
  assert.deepEqual([m.sure, m.rows.map((r) => !!r)], [true, [true, true, true, true, true, false]]);
});

test('Sunucuya gelen sınama denetlenir', () => {
  const row: CheckRow = { asset: 'EURUSD', opens: ['2026-12-16T09:05:13'], closes: ['2026-12-16T14:20:45'], entries: [1.0851], exits: [1.0879] };
  assert.deepEqual(readCheckRows({ zone: 'mt5', rows: [{ ...row, fazla: 1 }] }), { zone: 'mt5', rows: [row] });
  assert.ok(readCheckRows({ zone: 'tr', rows: [{ ...row, opens: [] }] }));
  for (const bad of [null, { rows: [row] }, { zone: 'toString', rows: [row] }, { zone: 'mt5', rows: [] }, { zone: 'mt5', rows: Array(241).fill(row) }, { zone: 'mt5', rows: [{ ...row, closes: [] }] }, { zone: 'mt5', rows: [{ ...row, entries: ['1'] }] }]) assert.equal(readCheckRows(bad), null);
});

test('Sunucuya gelen tablo denetlenir', () => {
  const row = { asset: 'EURUSD', stamps: [['2026-12-16T09:05:13', '2026-12-16T14:20:45']], numbers: [[1.0851], [1.0879]] };
  assert.deepEqual(readMatchRows({ rows: [{ ...row, fazla: 1 }] }), [row]);
  for (const bad of [null, {}, { rows: [] }, { rows: Array(300).fill(row) }, { rows: [{ ...row, asset: 5 }] }, { rows: [{ ...row, stamps: [['16.12.2026', 'x']] }] }, { rows: [{ ...row, numbers: [['1']] }] }]) assert.equal(readMatchRows(bad), null);
});
