import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Trade } from '../src/types';
import { cutBand, inkImage, readPlan, splitBands } from '../src/lib/shotImage';
import { isConsistent, mergeShots, parseAtlas, parseHub, parseShot, resultR, type ShotPosition } from '../src/lib/shotText';
import { fillPatch, guessR, toDrafts, unknownPairs } from '../src/lib/shotImport';
import { nyDateKey } from '../src/lib/tradingTime';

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
  assert.deepEqual(p[0], { zone: 'mt5', symbol: 'EURUSD', type: 'SHORT', lots: 1, entry: 1.20500, exit: 1.20570, stop: 1.20570, target: 1.20320, profit: -70, openedAt: '2026-03-03T15:12:05', closedAt: '2026-03-03T16:20:10', ticket: '10000001' });
  assert.equal(p[1].entry, 4120.5);
  assert.equal(p[1].stop, 4110.5);
  // Stop yazmıyorsa yandaki Swap değeri stop sanılmaz
  assert.equal(p[2].stop, null);
  assert.equal(p[2].target, null);
});

test('MT5: başlığı ya da fiyatı okunamayan pozisyon sayılır, ekranın kenarında yarım kalan sayılmaz', () => {
  const count = (text: string) => { const r = parseShot(text); return [r.positions.length, r.skipped]; };
  assert.deepEqual(count(TEXT), [3, 0]);
  assert.deepEqual(count(TEXT.replace('XAUUSD, buy 0.10', 'XAUUSD, bvy 0.10')), [2, 1]);
  assert.deepEqual(count(TEXT.replace('sell 1.00 2026.03.03 16:20:10', 'sell 1.00 2026.O3.O3 l6:2O:1O')), [2, 1]);
  assert.deepEqual(count(TEXT.replace('4 120.50 — 4 145.50 250.00', '4 l2O.SO — 4 l4S.SO')), [2, 1]);
  const [only] = [TEXT.split('\n').slice(0, 10).join('\n').replace('1.20500 = 1.20570', 'l.2OSOO = l.2OS7O')];
  assert.deepEqual(count(only), [0, 1]);
  assert.deepEqual(count(`${TEXT}\nEURUSD, sell 1.00 2026.03.05 16:20:10`), [3, 0]);
  assert.deepEqual(count(TEXT.split('\n').slice(6).join('\n')), [2, 0]);
});

test('Sonuç stoptan hesaplanır; stop yoksa ya da girişe çekilmişse hesaplanmaz', () => {
  const p = parseShot(TEXT).positions;
  assert.equal(resultR(p[0])!.toFixed(6), '-1.000000');
  assert.equal(resultR(p[1])!.toFixed(6), '2.500000');
  assert.equal(resultR(p[2]), null);
  assert.equal(resultR({ ...p[1], stop: p[1].entry }), null);
  assert.equal(resultR({ ...p[1], stop: p[1].entry + 5 }), null);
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
  assert.equal(eur.rr, -1);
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
  // Aynı gün, başka saatteki işlem ayrı sayılır
  assert.equal(toDrafts(parseShot(TEXT).positions, [{ ...typed, entryNy: '09:32' }], ['EURUSD']).find((d) => d.trade.asset === 'EURUSD')!.existing, null);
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
  zone: 'tr', symbol: entry > 1000 ? 'XAUUSD' : 'EURUSD', type: 'SHORT', lots: 0.5, entry, exit, stop: null, target: null, profit: null, openedAt: `2027-03-02T${open}:00`, closedAt: `2027-03-02T${close}:00`, ticket: null, ...o,
});

test('Aynı fikrin pozisyonları tek işlemdir: iki hesap, sonradan ekleme; kapandıktan sonra açılan ayrıdır', () => {
  const list = [
    row('14:35', '16:20', 1.205, 1.2033), row('14:41', '16:24', 1.2051, 1.2034),
    row('16:30', '17:10', 1.2036, 1.2041), row('14:36', '16:20', 1.205, 1.2067, { type: 'LONG' }),
    row('10:00', '15:00', 4120.5, 4080.5), row('10:50', '15:01', 4115.5, 4080), row('12:00', '14:00', 4110, 4100),
  ];
  const d = toDrafts(list, [], ['EURUSD', 'XAUUSD']);
  assert.deepEqual(d.map((x) => [x.trade.asset, x.trade.type, x.fill.entry, x.count]), [
    ['EURUSD', 'SHORT', 1.2036, 1], ['EURUSD', 'SHORT', 1.205, 2], ['EURUSD', 'LONG', 1.205, 1], ['XAUUSD', 'SHORT', 4110, 1], ['XAUUSD', 'SHORT', 4120.5, 2],
  ]);
  // Stopu bilinen pozisyon öne geçer: sonuç elle yazılmaz
  const [one] = toDrafts([list[0], { ...list[1], stop: 1.2059 }], [], ['EURUSD']);
  assert.deepEqual([one.count, one.fill.entry, one.r], [2, 1.2051, 2.1]);
  // İlk hesaptan kaydedilmişse ikinci hesabın görüntüsünde yeni işlem çıkmaz; sonraki giriş çıkar
  const saved = { ...d[1].trade, id: 'a', fill: d[1].fill, rr: 2, notes: '', screenshot: null } as Trade;
  assert.deepEqual(toDrafts([list[1], list[2]], [saved], ['EURUSD']).map((x) => x.existing?.id ?? null), [null, 'a']);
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

test('Stop yazmayan satırda öneri: zarar -1R, yerinde kapanan 0, kazanç boş', () => {
  const guess = (p: ShotPosition) => guessR(toDrafts([p], [], ['EURUSD'])[0]);
  assert.equal(guess(row('14:35', '16:20', 1.203, 1.2041)), -1);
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
  const { positions: p, skipped } = parseAtlas(ATLAS, Date.UTC(2027, 1, 10));
  assert.equal(skipped, 0);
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
  assert.deepEqual(d.map((x) => [x.trade.asset, x.trade.entryNy, x.r]), [['XAUUSD', '10:41', 1.3], ['EURUSD', '07:26', 2], ['EURUSD', '05:27', -1]]);
});

test('The5ers tablosu: saat Türkiye, stop yok, sonuç elle yazılır; okunamayan parite fiyattan bulunur', () => {
  const { positions: p } = parseHub(`10.0k EURUSD 03.02.2714:35 —03.02.2716:20 —=—«-$ 1.20500 $1.20330 0.5 ~—--$2 $0 +$83
XAUUS0 01.02.27 13:20 01.02.27 14:52 $4,120.5 $4,135.5 0.03 -$0.22. $0 -$45.22`);
  assert.deepEqual(p.map((x) => [x.symbol, x.type, x.entry, x.exit, x.profit]), [['EURUSD', 'SHORT', 1.205, 1.2033, 83], ['', 'SHORT', 4120.5, 4135.5, -45.22]]);
  const d = toDrafts(p, [], ['EURUSD', 'XAUUSD']);
  assert.deepEqual(d.map((x) => [x.trade.asset, x.trade.entryNy, x.r]), [['EURUSD', '06:35', null], ['XAUUSD', '05:20', null]]);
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
    const im = inkImage(px, w, h, { scale, lo: 2, hi: 2 });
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
  for (const [w, h] of [[400, 900], [1080, 2400], [1920, 1200], [7680, 4320]]) assert.ok(readPlan(w, h).every((p) => p.scale >= 1 && p.scale <= 3));
});

test('İki okuma birleşir: kaçan satır ötekinden gelir, ayrı okunan saat işaretlenir', () => {
  const now = Date.UTC(2027, 1, 10);
  const all = parseAtlas(ATLAS, now);
  const missing = { positions: all.positions.slice(1), skipped: 1 };
  const m = mergeShots(missing, all);
  assert.equal(m.positions.length, 3);
  assert.equal(m.skipped, 0);
  const other = parseAtlas(ATLAS.replace('15:41:07', '15:14:07'), now);
  assert.deepEqual(mergeShots(all, other).positions.map(isConsistent), [false, false, true]);
  // Fiyatı bir okumada çok az farklı çıkan işlem iki kez listelenmez, işaretlenir
  const near = { positions: all.positions.map((p) => (p.entry === 4120.5 ? { ...p, entry: 4120.54, exit: 4070.51 } : p)), skipped: 0 };
  assert.deepEqual(mergeShots(all, near).positions.map(isConsistent), [false, false, true]);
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
