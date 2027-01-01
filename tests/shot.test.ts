import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Trade } from '../src/types';
import { closeUps, cutBand, finish, inkMap, inkRender, readPlan, splitBands, toneIn } from '../src/lib/shotImage';
import { parseAtlas, parseHub, parseShot, type ShotPosition, type ShotResult } from '../src/lib/shotText';
import { isConsistent, soundness } from '../src/lib/shotMoney';
import { voteShots } from '../src/lib/shotVote';
import { linesFrom, type Tone, type Word } from '../src/lib/shotLines';
import { fillPatch, guessR, toDrafts, unknownPairs } from '../src/lib/shotImport';
import { joinParts } from '../src/lib/shotParts';
import { nyDateKey } from '../src/lib/tradingTime';
import { resultR } from './mt5';

/** Telefondan okunan yazının biçimi (sayılar uydurma): üstte özet, ok yerine farklı işaretler, son pozisyon yarım */
const TEXT = `9:41 & G Zr
Gegmis
POZISYONLAR EMIRLER ISLEMLER
Kar: .............. -30.00
Bakiye 2026.03.02 10:00:00
EURUSD, sell 1.00 2026.03.03 16:20:10
1.20500 = 1.20570 -70.00
#10000001 Agilis: 2026.03.03 15:12:05
S/L: 1.20570 Swap: 0.00
T/P: 1.20320 Komisyon: -5.00
XAUUSD, buy 0.10 2026.03.04 18:02:11
4 120.50 — 4 145.50 250.00
#10000002 Agilis: 2026.03.04 16:01:00
S/L: 4 110.50 Swap: 0.00
T/P: 4 152.00 Komisyon: -1.00
GBPUSD.r, sell 0.50 2026.03.05 01:10:00
1.30000 → 1.30000 0.00
#10000003 Acilis: 2026.03.05 00:40:00
S/L: Swap: 0.00`;

test('MT5 geçmişi: üç pozisyon, özet satırları karışmaz', () => {
  const p = parseShot(TEXT).positions;
  assert.equal(p.length, 3);
  assert.deepEqual({ ...p[0], place: null }, { place: null, zone: 'mt5', symbol: 'EURUSD', type: 'SHORT', lots: 1, entry: 1.20500, exit: 1.20570, stop: 1.20570, target: 1.20320, profit: -70, swap: 0, fees: -5, raw: 'EURUSD', openedAt: '2026-03-03T15:12:05', closedAt: '2026-03-03T16:20:10', ticket: '10000001' });
  assert.equal(p[1].entry, 4120.5);
  assert.equal(p[1].stop, 4110.5);
  // Stop yazmıyorsa yandaki Swap değeri stop sanılmaz
  assert.equal(p[2].stop, null);
  assert.equal(p[2].target, null);
});

test('MT5: başlığı ya da fiyatı okunamayan pozisyon sayılır, ekranın kenarında yarım kalan sayılmaz', () => {
  const count = (text: string) => { const r = parseShot(text); return [r.positions.length, r.lost.length]; };
  assert.deepEqual(count(TEXT), [3, 0]);
  assert.deepEqual(count(TEXT.replace('XAUUSD, buy 0.10', 'XAUUSD, bvy 0.10')), [3, 0]);
  assert.deepEqual(count(TEXT.replace('XAUUSD, buy 0.10', 'XAUUSD, 6=y 0.10')), [2, 1]);
  assert.deepEqual(count(TEXT.replace('sell 1.00 2026.03.03 16:20:10', 'sell 1.00 2026.O3.O3 l6:2O:1O')), [2, 1]);
  assert.deepEqual(count(TEXT.replace('4 120.50 — 4 145.50 250.00', '4 l2O.SO — 4 l4S.SO')), [2, 1]);
  const [only] = [TEXT.split('\n').slice(0, 10).join('\n').replace('1.20500 = 1.20570', 'l.2OSOO = l.2OS7O')];
  assert.deepEqual(count(only), [0, 1]);
  assert.deepEqual(count(`${TEXT}\nEURUSD, sell 1.00 2026.03.05 16:20:10`), [3, 0]);
  assert.deepEqual(count(TEXT.split('\n').slice(6).join('\n')), [2, 0]);
});

test('Sonuç stoptan hesaplanır; stop yoksa ya da girişe çekilmişse hesaplanmaz', () => {
  const p = parseShot(TEXT).positions;
  // Komisyon düşülür: -70 - 5 → 70 dolarlık riske göre; giderleri görünmeyen satırda yalnızca fiyat farkı
  assert.equal(resultR(p[0])!.toFixed(6), '-1.071429');
  assert.equal(resultR(p[1])!.toFixed(6), '2.490000');
  assert.equal(resultR({ ...p[0], fees: null })!.toFixed(6), '-1.000000');
  assert.equal(resultR(p[2]), null);
  assert.equal(resultR({ ...p[1], stop: p[1].entry }), null);
  assert.equal(resultR({ ...p[1], stop: p[1].entry + 5 }), null);
});

test('Girişin hemen gerisine çekilmiş stop da ilk risk değildir: -1R de +8R de yazılmaz; ilk stop emirden biliniyorsa risk odur', () => {
  const [base] = parseShot(TEXT).positions;
  const draft = (stop: number, exit: number, more: Partial<ShotPosition> = {}) => {
    const [d] = toDrafts([{ ...base, entry: 1.205, stop, exit, profit: Math.round((1.205 - exit) * 1e7) / 100, fees: 0, ...more }], [], ['EURUSD']);
    return [d.r, guessR(d), d.fill.stop];
  };
  // Short 1.20500: stop yarım pip geriye çekilmiş ve orada kapanmış, sonra 8 pip kârda elle kapanmış
  assert.deepEqual(draft(1.20505, 1.20505, { by: 'sl' }), [null, 0, undefined]);
  assert.deepEqual(draft(1.2051, 1.2042), [null, null, undefined]);
  // Dar ama gerçek stop: 2 pip
  assert.deepEqual(draft(1.2052, 1.2052, { by: 'sl' }), [-1, null, 1.2052]);
  assert.deepEqual(draft(1.20505, 1.20505, { by: 'sl', first: { stop: 1.206, target: null } }), [-0.1, null, 1.20505]);
});

test('Yanlış okunan tek rakam kâr / zararla yakalanır', () => {
  const p = parseShot(TEXT).positions;
  assert.ok(p.every(isConsistent));
  assert.equal(isConsistent({ ...p[0], entry: 1.21300 }), false);
  assert.equal(isConsistent({ ...p[1], exit: 4150.5 }), false);
});

test('Kayda çevirme: saat New York, gün Türkiye, session saatten', () => {
  const d = toDrafts(parseShot(TEXT).positions, [], ['EURUSD', 'GBPUSD', 'XAUUSD']);
  assert.deepEqual(d.map((x) => x.trade.asset), ['GBPUSD', 'XAUUSD', 'EURUSD']);
  const eur = d[2].trade;
  assert.equal(eur.entryNy, '08:12');
  assert.equal(eur.session, 'NY');
  assert.equal(nyDateKey(eur.createdAt), '2026-03-03');
  assert.equal(eur.rr, -1.1);
  // Sunucuda 5 Mart 00:40 = New York 4 Mart 17:40 = Türkiye 5 Mart 01:40
  assert.equal(d[0].trade.entryNy, '17:40');
  assert.equal(nyDateKey(d[0].trade.createdAt), '2026-03-05');
  assert.equal(d[0].r, null);
});

test('Yaz saatinde de sunucu New York’tan 7 saat ileridedir', () => {
  const [d] = toDrafts(parseShot(TEXT.replaceAll('2026.03.', '2026.07.')).positions, [], ['GBPUSD']).slice(-1);
  assert.equal(d.trade.entryNy, '08:12');
});

test('Journal’da olan işlem ikinci kez eklenmez', () => {
  const drafts = toDrafts(parseShot(TEXT).positions, [], ['EURUSD']);
  const eur = drafts.find((d) => d.trade.asset === 'EURUSD')!;
  const typed = { ...eur.trade, id: 'a', entryNy: '08:08', notes: '', screenshot: null } as Trade;
  const again = toDrafts(parseShot(TEXT).positions, [typed], ['EURUSD']);
  assert.equal(again.find((d) => d.trade.asset === 'EURUSD')!.existing?.id, 'a');
  assert.equal(again.find((d) => d.trade.asset === 'XAUUSD')!.existing, null);
  // Aynı gün, başka saatteki işlem ayrı sayılır ama sorulur: saati elle yanlış yazılmış aynı işlem olabilir
  const near = (t: Partial<Trade>) => toDrafts(parseShot(TEXT).positions, [{ ...typed, entryNy: '09:32', ...t }], ['EURUSD']).find((d) => d.trade.asset === 'EURUSD')!;
  assert.deepEqual([near({}).existing, near({}).similar?.id], [null, 'a']);
  // Aynı işlemse yenisi eklenmez: kaydın saati düzeltilir, fiyatları eklenir
  assert.deepEqual(fillPatch(near({})), { id: 'a', createdAt: eur.trade.createdAt, entryNy: '08:12', session: 'NY', fill: eur.fill });
  assert.equal(near({ rr: 2, status: 'WIN' }).similar, null, 'sonucu ters');
  assert.equal(near({ fill: { ...eur.fill, openedAt: eur.fill.openedAt! + 80 * 60_000, closedAt: eur.fill.closedAt + 90 * 60_000 } }).similar, null, 'fiyatları kayıtlı, başka işlem');
});

test('Saatsiz eski işlem gün ve sonuçtan tanınır; giriş saati ve fiyatları tamamlanır, gerisi olduğu gibi kalır', () => {
  const read = toDrafts(parseShot(TEXT).positions, [], ['EURUSD']);
  const xau = read.find((d) => d.trade.asset === 'XAUUSD')!;
  const old = { ...xau.trade, id: 'eski', entryNy: undefined, session: 'NY', rr: 2.4, status: 'WIN', notes: 'not', screenshot: null } as unknown as Trade;
  const again = (list: Trade[]) => toDrafts(parseShot(TEXT).positions, list, ['EURUSD']).find((d) => d.trade.asset === 'XAUUSD')!;
  const d = again([old]);
  assert.equal(d.existing?.id, 'eski');
  assert.deepEqual(fillPatch(d), { id: 'eski', createdAt: xau.trade.createdAt, entryNy: xau.trade.entryNy, session: xau.trade.session, fill: xau.fill });
  // Sonucu tutmayan ya da başka günün işlemi aynı işlem değildir
  assert.equal(again([{ ...old, rr: -1 }]).existing, null);
  assert.equal(again([{ ...old, createdAt: old.createdAt - 3 * 86_400_000 }]).existing, null);
  // İki saatsiz kayıttan sonucu en yakın olan eşleşir; fiyatı olan yeniden tamamlanmaz
  assert.equal(again([{ ...old, id: 'uzak', rr: 2.3 }, { ...old, id: 'yakın', rr: 2.5 }]).existing?.id, 'yakın');
  assert.equal(fillPatch(again([{ ...old, entryNy: xau.trade.entryNy, fill: xau.fill }])), null);
});

/** Stop yazmayan tablodan bir satır; saatler Türkiye, 2 Mart 2027 */
const row = (open: string, close: string, entry: number, exit: number, o: Partial<ShotPosition> = {}): ShotPosition => ({
  zone: 'tr', symbol: entry > 1000 ? 'XAUUSD' : 'EURUSD', type: 'SHORT', lots: 0.5, entry, exit, stop: null, target: null, profit: null, openedAt: `2027-03-02T${open}:00`, closedAt: `2027-03-02T${close}:00`, ticket: null, place: { y: 0, h: 6, top: -3, bottom: 3 }, ...o,
});

test('Her pozisyon bir kayıttır: aynı anda açılmış iki pozisyon birleşmez, kayıtlı olanın kendisi yeniden eklenmez', () => {
  const list = [row('14:35', '16:20', 1.205, 1.2033, { stop: 1.2059 }), row('14:41', '16:24', 1.2051, 1.2034, { stop: 1.2059 }), row('16:30', '17:10', 1.2036, 1.2041)];
  const d = toDrafts(list, [], ['EURUSD', 'XAUUSD']);
  assert.deepEqual(d.map((x) => [x.fill.entry, x.twin]), [[1.2036, false], [1.2051, false], [1.205, false]]);
  const saved = { ...d[2].trade, id: 'a', fill: d[2].fill, notes: '', screenshot: null } as Trade;
  // Kayıtlı pozisyon da aynı görüntüdeyse öteki aynı hesabın ayrı pozisyonudur; değilse başka hesaptaki kopya olabilir, sorulur
  assert.deepEqual(toDrafts(list, [saved], ['EURUSD']).map((x) => [x.existing?.id ?? null, x.twin]), [[null, false], [null, false], ['a', false]]);
  assert.deepEqual(toDrafts([list[1]], [saved], ['EURUSD']).map((x) => [x.existing, x.twin]), [[null, true]]);
  // İki görüntü ortak bir pozisyon gösteriyorsa hesap birdir
  const linked = [{ ...list[0], shots: [0] }, { ...list[2], shots: [0, 1] }, { ...list[1], shots: [1] }];
  assert.deepEqual(toDrafts(linked, [saved], ['EURUSD']).map((x) => x.twin), [false, false, false]);
  // Aynı ana denk gelen iki platform: sonucu bilinen seçili gelir, stop yazmayan sorulur
  const panel: ShotPosition = { ...list[0], zone: 'utc', openedAt: '2027-03-02T11:36:10', closedAt: '2027-03-02T13:20:05', entry: 1.20502, shots: [1] };
  assert.deepEqual(toDrafts([{ ...list[0], stop: null, shots: [0] }, panel], [], ['EURUSD']).map((x) => [x.r === null, x.twin]).sort(), [[false, false], [true, true]]);
});

test('Parça parça kapanan pozisyon tek işlemdir: çıkışı lotla ağırlıklı, kapanışı son parçanınki', () => {
  // 10 pip stop; 0.6 lot +1R'de, 0.4 lot +3R'de kapanmış: +1.8R
  const part = (lots: number, exit: number, close: string, more: Partial<ShotPosition> = {}): ShotPosition => ({
    zone: 'mt5', symbol: 'EURUSD', type: 'SHORT', lots, entry: 1.205, exit, stop: 1.206, target: null, profit: Math.round((1.205 - exit) * lots * 1e7) / 100,
    openedAt: '2026-03-03T15:12:05', closedAt: `2026-03-03T${close}`, ticket: '10000001', place: { y: 0, top: 0, bottom: 1, h: 1 }, ...more,
  });
  const [a, b] = [part(0.6, 1.204, '16:20:10'), part(0.4, 1.202, '18:05:40')];
  const joined = joinParts([a, b, { ...b }]); // ikinci görüntüde de duran satır yeniden sayılmaz
  assert.deepEqual([joined.length, joined[0].lots, Number(joined[0].exit.toFixed(5)), joined[0].closedAt, joined[0].profit], [1, 1, 1.2032, '2026-03-03T18:05:40', 180]);
  const drafts = toDrafts([b, a], [], ['EURUSD']);
  assert.deepEqual([drafts.length, drafts[0].r, drafts[0].suspect, drafts[0].trade.entryNy, drafts[0].fill.lots], [1, 1.8, null, '08:12', 1]);
  // Stop ilk parçadan sonra taşındıysa risk değişmez, satırların sırası da sonucu değiştirmez: ilk kapanan parçanın stopu alınır
  for (const moved of [1.2052, 1.205, 1.2044, null]) for (const list of [[a, { ...b, stop: moved }], [{ ...b, stop: moved }, a]]) {
    const [d, ...more] = toDrafts(list, [], ['EURUSD']);
    assert.deepEqual([more.length, d.r, d.fill.stop], [0, 1.8, 1.206], `${moved}`);
  }
  // Numarası yoksa saniyesiyle aynı an gerekir; yalnızca dakikası aynıysa ya da lotu görünmüyorsa birleşmez
  const bare = { ticket: null } as const;
  assert.equal(joinParts([{ ...a, ...bare }, { ...b, ...bare }]).length, 1);
  assert.equal(joinParts([{ ...a, ...bare, openedAt: '2026-03-03T15:12:00' }, { ...b, ...bare, openedAt: '2026-03-03T15:12:00' }]).length, 2);
  assert.equal(joinParts([a, { ...b, lots: null }]).length, 2);
  assert.equal(joinParts([a, { ...b, ticket: '10000002' }]).length, 2);
});

test('Saati yanlış yazılmış kayıt en çok bir satıra benzer: sonucu, sonra saati en yakın olana', () => {
  const rows = [row('10:05', '11:20', 1.203, 1.2041, { stop: 1.2041 }), row('14:35', '16:20', 1.203, 1.2041, { stop: 1.2041 }), row('17:35', '18:20', 1.203, 1.2009, { stop: 1.204 })];
  const saved = (rr: number, entryNy: string) => ({ id: 'a', asset: 'EURUSD', type: 'SHORT', rr, entryNy, createdAt: Date.parse('2027-03-02T17:00:00Z'), notes: '', screenshot: null }) as unknown as Trade;
  const ids = (t: Trade) => toDrafts(rows, [t], ['EURUSD']).map((d) => d.similar?.id ?? null);
  // Yeniden eskiye: 17:35 (+2.1R), 14:35 (-1R), 10:05 (-1R); kayıt New York saatiyle
  assert.deepEqual(ids(saved(-1, '08:30')), [null, 'a', null]);
  assert.deepEqual(ids(saved(-1, '04:10')), [null, null, 'a']);
  assert.deepEqual(ids(saved(2, '04:10')), ['a', null, null]);
  assert.deepEqual(ids(saved(0, '04:10')), [null, null, null]);
  // Giriş saati görünmeyen satır kaydın saatini düzeltemez
  const [closed] = toDrafts([{ ...rows[1], openedAt: null }], [saved(-1, '08:30')], ['EURUSD']);
  assert.deepEqual([closed.similar?.id, fillPatch(closed)], ['a', null]);
});

test('Saatsiz kayıt o günün aynı yönlü işlemiyle, R farklı yazılmış olsa da kazancı ve kaybıyla eşleşir', () => {
  const [win, loss] = [row('14:35', '16:20', 1.205, 1.2022, { stop: 1.2059 }), row('17:35', '18:20', 1.203, 1.2041)];
  const saved = (id: string, rr: number, day = '2027-03-02') => ({ id, asset: 'EURUSD', type: 'SHORT', rr, createdAt: Date.parse(`${day}T17:00:00Z`), notes: '', screenshot: null }) as unknown as Trade;
  const ids = (list: Trade[]) => toDrafts([win, loss], list, ['EURUSD']).map((d) => d.existing?.id ?? null);
  assert.deepEqual(ids([saved('kayıp', -1), saved('kazanç', 2.1)]), ['kayıp', 'kazanç']);
  assert.deepEqual(ids([saved('kazanç', 2.1)]), [null, 'kazanç']);
  // Komşu günde yalnızca R de tutuyorsa
  assert.deepEqual(ids([saved('dün', 2.1, '2027-03-01')]), [null, null]);
  assert.deepEqual(ids([saved('dün', 3.2, '2027-03-01')]), [null, 'dün']);
});

test('Başlangıç riski bilinmeyen satır: yerinde kapanan 0 önerilir; zarar -1R sayılmaz, kazanç gibi elle yazılır', () => {
  const guess = (p: ShotPosition) => guessR(toDrafts([p], [], ['EURUSD'])[0]);
  assert.equal(guess(row('14:35', '16:20', 1.203, 1.2041)), null);
  assert.equal(guess(row('14:35', '16:20', 1.203, 1.2031)), 0);
  assert.equal(guess(row('14:35', '16:20', 1.203, 1.201)), null);
  assert.equal(guess(row('14:35', '16:20', 1.203, 1.2041, { stop: 1.2041 })), null, 'sonuç zaten hesaplandı');
});

/** Atlas Funded tablosunun okunmuş hali (sayılar uydurma): sol menü karışır, etiket yanlış okunur, stop alttaki satırdadır */
const ATLAS = `TRADE Trade history | 3
6) Home Side Size Open Close TP/SL Opened Closed Flagged Commission Fee Swap P&L
© Accounts 1p
4,070.55
, _. 0.02 4,120.50 4,070.50 > Feb 3 - 15:41:07 UTC Feb 4-01:12:48UTC = — -$0.10 0.00 0.62 +$100.50
Statistics Sell SL $ $ $
4,159.40
TP
pu) 0.30 1.22500 1.22700 122700 Jan 18- 12:26:34 UTC Jan 13 -13:48:49UTC = — -$1.50 $0.00 $0.00 +$58.50 oe
SL 1.224
TP
EURUSD Sell 0.40 1.19200 1.19280 ge Dec g - 10:27:07 UTC Dec 9-13:31:04UTC = — -$2.00 $0.00 $0.00 -$34.00 Ps
1.19280`;

test('Atlas tablosu: stop alttaki satırdan, yön kâr / zarardan, parite fiyattan, yıl bugünden', () => {
  const { positions: p, lost } = parseAtlas(ATLAS, Date.UTC(2027, 1, 10));
  assert.equal(lost.length, 0);
  assert.equal(p.length, 3);
  assert.deepEqual(p.map((x) => [x.type, x.entry, x.exit, x.stop, x.profit]), [['SHORT', 4120.5, 4070.5, 4159.4, 100.5], ['LONG', 1.225, 1.227, 1.224, 58.5], ['SHORT', 1.192, 1.1928, 1.1928, -34]]);
  assert.equal(p[0].target, 4070.55);
  assert.equal(p[0].openedAt, '2027-02-03T15:41:07');
  // Açılış günü yanlış okunmuş (18), kapanışın günü alınır; Aralık geçen yıldır
  assert.equal(p[1].openedAt, '2027-01-13T12:26:34');
  assert.equal(p[2].openedAt, '2026-12-09T10:27:07');
  // Tahminle doldurulan yer işaretlenir
  assert.deepEqual(p.map(isConsistent), [true, false, true]);
  const d = toDrafts(p, [], ['EURUSD', 'XAUUSD']);
  assert.deepEqual(d.map((x) => [x.trade.asset, x.trade.entryNy, x.r]), [['XAUUSD', '10:41', 1.3], ['EURUSD', '07:26', 2], ['EURUSD', '05:27', -1.1]]);
});

test('The5ers tablosu: saat Türkiye, stop yok, sonuç elle yazılır; okunamayan parite fiyattan bulunur', () => {
  const { positions: p } = parseHub(`10.0k EURUSD 03.02.2714:35 —03.02.2716:20 —=—«-$ 1.20500 $1.20330 0.5 ~—--$2 $0 +$83
XAUUS0 01.02.27 13:20 01.02.27 14:52 $4,120.5 $4,135.5 0.03 -$0.22. $0 -$45.22`);
  assert.deepEqual(p.map((x) => [x.symbol, x.type, x.entry, x.exit, x.profit]), [['EURUSD', 'SHORT', 1.205, 1.2033, 83], ['', 'SHORT', 4120.5, 4135.5, -45.22]]);
  const d = toDrafts(p, [], ['EURUSD', 'XAUUSD']);
  assert.deepEqual(d.map((x) => [x.trade.asset, x.trade.entryNy, x.r]), [['EURUSD', '06:35', null], ['XAUUSD', '05:20', null]]);
});

test('Kaybolan noktalar ve büyük tutarlar: tarih, fiyat ve binlik yine doğru okunur', () => {
  const now = Date.UTC(2027, 1, 10);
  const hub = (line: string) => { const [p] = parseHub(line, now).positions; return p && [p.type, p.entry, p.exit, p.profit, p.openedAt, p.closedAt]; };
  const days = ['2027-02-03T14:35:00', '2027-02-03T16:20:00'];
  assert.deepEqual(hub('EURUSD 0302271435 0302.27 1620 $120500 $120330 0.5 -$2 $0 +$83'), ['SHORT', 1.205, 1.2033, 83, ...days]);
  // Fiyatı bilinen paritenin yerinden bölünür: 161.293, 1.61293 değil
  assert.deepEqual(hub('USDJPY 03.02.27 14:35 03.02.27 16:20 $161293 $161382 0.31 -$1.24 $0 -$18.34')?.slice(0, 3), ['SHORT', 161.293, 161.382]);
  assert.deepEqual(hub('XAGUSD 03.02.27 14:35 03.02.27 16:20 $44198 $44143 0.2 -$0.88 $0 +$54.12')?.slice(0, 3), ['SHORT', 44.198, 44.143]);
  assert.deepEqual(hub('XAGUSD 03.02.27 14:35 03.02.27 16:20 $43791 $4376 0.02 -$0.09 $0 +$3.01')?.slice(0, 3), ['SHORT', 43.791, 43.76]);
  // Kuruşunun noktası kaybolan tutar: "5050" 50.50'dir; ilk rakamı atılmış hali (0.50) satırın lotunu düşürmez
  const [sold] = parseAtlas('Sell 0.5 1.20500 1.20596 Feb 2 · 15:10:00 UTC Feb 2 · 16:40:00 UTC — -$2.50 $0.00 $0.00 -$5050\n1.20596', now).positions;
  assert.deepEqual([sold.type, sold.lots, sold.entry, sold.exit, sold.profit, sold.stop], ['SHORT', 0.5, 1.205, 1.20596, -50.5, 1.20596]);
  // Gelecek yılı söyleyen on rakam tarih değildir
  assert.equal(hub('EURUSD 0302281435 0302281620 $1.20500 $1.20330 0.5 -$2 $0 +$83'), undefined);
  for (const money of ['+$1,248.00', '+$1.248.00', '+$1 248.00', '+$1248,00']) assert.equal(hub(`GBPUSD 03.02.27 14:35 03.02.27 16:20 $1.32500 $1.32000 2.5 -$10 $0 ${money}`)?.[3], 1248, money);
});

test('Stop girişe yaklaştırılmışsa R hesaplanmaz, stop saklanmaz', () => {
  const [p] = parseShot(TEXT).positions;
  assert.equal(resultR({ ...p, exit: 1.2030, stop: 1.20510 }), null);
  // O stop saklanmaz da: grafikteki stopun yeri sonuçtan bulunur
  const [d] = toDrafts([{ ...p, exit: 1.2030, stop: 1.20510 }], [], ['EURUSD']);
  assert.deepEqual([d.r, d.fill.stop], [null, undefined]);
});

test('Görüntü hazırlama: her büyütmede ölçü tam sayıdır ve veri başlıkla tutar', () => {
  const [w, h] = [21, 13];
  // Koyu zeminde 3 × 3 açık benek: zemin beyaza, yazı koyuya döner
  const px = new Uint8Array(w * h * 4).fill(20);
  for (const y of [5, 6, 7]) px.fill(220, (y * w + 9) * 4, (y * w + 12) * 4);
  for (const scale of [1, 1.25, 1.5, 1.75, 2]) {
    const im = finish(inkRender(finish(inkMap(px, w, h)), { scale, lo: 2, hi: 2 }));
    const head = `P5\n${im.w} ${im.h}\n255\n`;
    assert.ok(Number.isInteger(im.w) && Number.isInteger(im.h));
    assert.equal(new TextDecoder().decode(im.bytes.slice(0, head.length)), head);
    assert.equal(im.bytes.length, head.length + im.w * im.h);
    const at = (x: number, y: number) => im.bytes[head.length + Math.floor((y + 0.5) * scale) * im.w + Math.floor((x + 0.5) * scale)];
    assert.ok(at(10, 6) < 90, `yazı koyu olmalı (${scale})`);
    assert.equal(at(2, 2), 255);
  }
});

test('Okuma planı: telefon 2 kat büyür, 4K ekran olduğu gibi kalır, büyütme 1–3 arasındadır', () => {
  assert.equal(readPlan(720, 1612)[0].scale, 2);
  assert.equal(readPlan(3840, 2400)[0].scale, 1);
  assert.equal(readPlan(2520, 1985)[0].scale, 1.5);
  for (const [w, h] of [[400, 900], [1080, 2400], [1920, 1200], [7680, 4320]]) {
    assert.ok(readPlan(w, h).every((p) => p.scale >= 1 && p.scale <= 3));
    assert.ok(closeUps(w, h).every((p) => p.scale > readPlan(w, h)[0].scale && p.scale <= 4), 'yakından okuma daha büyüktür');
  }
});

test('Okumalar oylanır: kaçan satır ötekinden gelir, çoğunluğun söylediği alınır, eşitlikte satır işaretlenir', () => {
  const now = Date.UTC(2027, 1, 10);
  const all = parseAtlas(ATLAS, now);
  const vote = (...list: ShotResult[]) => voteShots(list).result;
  const missing: ShotResult = { positions: all.positions.slice(1), lost: [all.positions[0].place] };
  assert.deepEqual([vote(missing, all).positions.length, vote(missing, all).lost.length], [3, 0]);
  // İki okuma ayrı söylüyor: hangisinin doğru olduğu bilinmez, öteki değer saklanır. Üçüncü okuma karar verir
  const other = parseAtlas(ATLAS.replace('15:41:07', '15:14:07'), now);
  const tie = vote(all, other).positions[0];
  assert.deepEqual([tie.unsure, tie.rivals?.openedAt.length], ['price', 1]);
  assert.deepEqual([vote(all, other, all).positions[0].openedAt, vote(other, all, all).positions[0].unsure], ['2027-02-03T15:41:07', undefined]);
  // Kapanış saati de oylanır
  assert.equal(vote(all, parseAtlas(ATLAS.replace('01:12:48', '07:12:48'), now)).positions[0].unsure, 'price');
  // Stopu yalnızca göz ayırır
  assert.equal(vote(all, parseAtlas(ATLAS.replace('4,159.40', '4,156.40'), now)).positions[0].unsure, 'look');
  // Sonu kesilmiş sayı uzununa tamamlanır; sağlaması tutmayan okuma tutana yenilir
  const cut = parseAtlas(ATLAS.replaceAll('4,070.50', '4,07'), now);
  assert.equal(vote(cut, all).positions[0].exit, 4070.5);
  assert.equal(vote(parseAtlas(ATLAS.replace('4,120.50', '4,126.50'), now), all).positions[0].entry, 4120.5);
});

test('Yeniden okunacak satırlar: tek okumaya dayanan, ayrı okunan, çözülemeyen ve aradaki boşluktan belli olan', () => {
  const hub = (n: number, entry = '1.20500') => `EURUSD (Sell) ${String(28 - n).padStart(2, '0')}.01.27 14:35 ${String(28 - n).padStart(2, '0')}.01.27 16:20 $${entry} $1.20330 0.5 -$2 $0 +$83`;
  const text = (skip: number[]) => Array.from({ length: 6 }, (_, i) => (skip.includes(i) ? '' : hub(i))).join('\n');
  const full = parseHub(text([]));
  assert.deepEqual([voteShots([full, full]).open.length, voteShots([full]).open.length], [0, 6]);
  assert.deepEqual(voteShots([full, parseHub(text([2]))]).open.map((p) => p.y), [20]);
  // Hiçbir okumanın görmediği satır: aralık bir kat genişse oradadır
  assert.deepEqual(voteShots([parseHub(text([3])), parseHub(text([3]))]).open.map((p) => p.y), [30]);
  const blind: ShotResult = { positions: [], lost: [full.positions[0].place] };
  assert.equal(voteShots([blind]).result.lost.length, 1);
  assert.equal(voteShots([blind, { positions: [], lost: [] }]).result.lost.length, 0, 'tek okumanın gördüğü leke satır sayılmaz');
});

test('Sırasına uymayan gün: komşu günler aday olur, fiyat söyleyene kadar satır işaretlidir', () => {
  const hub = (open: string, close: string) => `EURUSD (Sell) ${open} 14:35 ${close} 16:20 $1.20500 $1.20330 0.5 -$2 $0 +$83`;
  const read = parseHub([hub('28.01.27', '28.01.27'), hub('26.01.27', '26.01.27'), hub('25.07.27', '25.07.27'), hub('22.01.27', '22.01.27')].join('\n'));
  const p = voteShots([read, read]).result.positions.find((x) => x.place.y === 20)!;
  assert.equal(p.unsure, 'price');
  assert.ok(p.closedAt <= '2027-01-26T16:20:00' && p.rivals!.closedAt.length > 0, p.closedAt);
  // Aylar önce açılmış görünen işlem: açılışın ayı yanlış okunmuştur
  const long = parseHub(hub('28.07.26', '28.01.27'));
  assert.equal(voteShots([long, long]).result.positions[0].openedAt, '2027-01-28T14:35:00');
});

test('Kâr / zararın işareti renginden: silik ya da kayıp + ve − yerine konur, lot ve komisyona dokunulmaz', () => {
  const words = (text: string): Word[] => text.split(' ').map((t, i) => ({ text: t, bbox: { x0: i * 40, y0: 0, x1: i * 40 + 30, y1: 12 } }));
  const line = (text: string, tone: Tone, at: number) => linesFrom([{ paragraphs: [{ lines: [{ words: words(text) }] }] }], 2, 100, (box) => (box.x0 === at * 20 ? tone : null))[0];
  const hub = 'EURUSD 03.02.27 14:35 03.02.27 16:20 $1.20500 $1.20330 0.5 -$2 $0 ';
  assert.equal(line(`${hub}-$83 Win`, 'up', 10).text, `${hub}+$83 Win`);
  assert.equal(line(`${hub}= $83 1 Win`, 'up', 11).text.replace(/\s+/g, ' '), `${hub}+$83 1 Win`);
  // İşareti ve rengi bilinmeyen tutarda komisyonun eksisi alınmaz: yön ters çıkardı
  assert.equal(parseHub(`${hub}$83`).positions.length, 0);
  assert.equal(parseHub(line(`${hub}$83`, 'up', 10).text).positions[0].type, 'SHORT');
  // MT5'te "sell 1.00" kırmızıdır: o sayı lottur
  assert.equal(line('EURUSD, sell 1.00 2027.03.02 16:20:00', 'down', 2).text, 'EURUSD, sell 1.00 2027.03.02 16:20:00');
  // Binliği boşlukla ayrılan tutarda işaret binliğin önüne gelir, yandaki fiyata uzanmaz
  const money = (text: string, tone: Tone, from: number) => linesFrom([{ paragraphs: [{ lines: [{ words: words(text) }] }] }], 2, 100, (box) => (box.x0 >= from * 20 ? tone : null))[0].text;
  assert.equal(money('3 662.15 — 3 686.28 3 619.50', 'up', 5), '3 662.15 — 3 686.28 +3 619.50');
  assert.equal(money('3 662.15 — 3 641.93 -3 033.00', 'down', 5), '3 662.15 — 3 641.93 -3 033.00');
  assert.equal(money('21 497.0 — 21 472.3 370.50', 'down', 5), '21 497.0 — 21 472.3 -370.50');
  assert.deepEqual([line('x 12', null, 0).y, line('x 12', null, 0).h], [103, 6]);
});

test('Yazının rengi: yeşil ve mavi kazanç, kırmızı kayıp; beyaz, gri ve renkli zemindeki beyaz renksizdir', () => {
  const [w, h] = [32, 32];
  const tone = (ground: number[], ink: number[]) => {
    const px = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) px.set([...ground, 255], i * 4);
    for (let y = 12; y < 20; y++) for (let x = 10; x < 13; x++) px.set([...ink, 255], (y * w + x) * 4);
    return toneIn(px, finish(inkMap(px, w, h)), { x0: 6, y0: 8, x1: 20, y1: 24 });
  };
  const dark = [33, 33, 45];
  assert.deepEqual([[0, 128, 0], [80, 220, 130], [64, 140, 255], [255, 80, 80], [240, 240, 240], [130, 130, 130]].map((c) => tone(dark, c)), ['up', 'up', 'up', 'down', null, null]);
  assert.deepEqual([tone([96, 84, 160], [250, 250, 250]), tone([96, 84, 160], [10, 130, 20]), tone([255, 255, 255], [20, 20, 20]), tone([255, 255, 255], [200, 30, 30])], [null, 'up', null, 'down']);
});

test('Şeritlere bölme: kesim satır arasındadır, bütün satırlar bir şeritte kalır', () => {
  const [w, h] = [200, 640];
  const ink = new Uint8Array(w * h);
  // 40 px arayla 12 px'lik yazı satırları
  const rows = Array.from({ length: 16 }, (_, i) => 14 + i * 40);
  for (const y of rows) for (let k = 0; k < 12; k++) ink.fill(200, (y + k) * w + 20, (y + k) * w + 180);
  const m = { ink, peak: new Uint8Array(13 * 40), w, h, cols: 13, rows: 40 };
  for (const n of [1, 2, 3, 4]) {
    const bands = splitBands(m, n);
    assert.equal(bands.length, n);
    assert.equal(bands[0][0], 0);
    assert.equal(bands[n - 1][1], h);
    bands.slice(1).forEach(([y], i) => assert.equal(y, bands[i][1]));
    for (const y of rows) assert.ok(bands.some(([a, b]) => a <= y && y + 12 <= b));
    const cut = cutBand(m, bands[n - 1]);
    assert.equal(cut.ink.length, cut.w * cut.h);
  }
});

test('Sağlama: kuruşu kuruşuna tutmalı; lot görünmüyorsa akla yatkınlık yeter', () => {
  const [p] = parseHub('XAUUSD (Sell) 01.02.27 13:20 01.02.27 14:52 $4,120.5 $4,135.61 0.03 -$0.24 $0 -$45.57').positions;
  assert.deepEqual([soundness(p), p.swap, p.fees], [3, 0, -0.24]);
  assert.equal(soundness({ ...p, swap: null }), 2, 'gider sütunu okunamadı');
  assert.equal(soundness({ ...p, exit: 4135.5 }), 0, 'sonu kesilmiş fiyat');
  // Sonu düşmüş fiyatı satırın öteki sayıları tamamlar; birden çok devamı uyuyorsa tamamlanmaz
  const cut = (line: string) => { const [x] = parseHub(line).positions; return [x.entry, x.exit]; };
  assert.deepEqual(cut('XAUUSD (Sell) 01.02.27 13:20 01.02.27 14:52 $4,120.5 $4,135.6 0.30 -$2.4 $0 -$455.7'), [4120.5, 4135.61]);
  assert.deepEqual(cut('USDJPY (Buy) 01.02.27 13:20 01.02.27 14:52 $160.5 $160.77 1 -$4 $0 +$168.29'), [160.5, 160.777]);
  assert.equal(soundness({ ...p, lots: null }), 1);
  // Fiyatları hem okumalar hem gerçek mumlar doğruluyorsa yanlış okunan kâr / zarar satırı düşürmez
  const off = { ...p, profit: -95.57 };
  assert.deepEqual([isConsistent(off), isConsistent({ ...off, priced: true, agreed: true }), isConsistent({ ...p, priced: false })], [false, true, false]);
});

test('Yuvarlak fiyat da fiyattır: 1.20000 → 1.21000, 41.200 → 41.900', () => {
  const [eur] = parseHub('EURUSD 01.02.27 03:10 01.02.27 04:35 $1.20000 $1.21000 0.3 -$2 $0 +$298').positions;
  assert.deepEqual([eur.type, eur.entry, eur.exit, eur.lots], ['LONG', 1.2, 1.21, 0.3]);
});

test('Gümüş, listede yoksa altın sanılmaz', () => {
  const { positions } = parseHub('XAGUSD 01.02.27 03:10 01.02.27 04:35 $41.200 $41.900 0.03 -$0.14 $0 -$105.14');
  assert.equal(toDrafts(positions, [], ['EURUSD', 'XAUUSD'])[0].trade.asset, 'XAGUSD');
  assert.ok(isConsistent(positions[0]));
  // Paritesi hiç anlaşılmayan satır sessizce kaybolmaz
  assert.equal(unknownPairs([{ ...positions[0], symbol: '', entry: 103.5, exit: 103.1 }]), 1);
});
