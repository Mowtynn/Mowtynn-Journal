import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { fillPatch, needsLook, recordedHalf, shotId, toDrafts, type ShotDraft } from '../src/lib/shotImport';
import { fromDeals, gather, halfRows } from '../src/lib/shotLegs';
import { linesFrom } from '../src/lib/shotLines';
import { netOf } from '../src/lib/shotMoney';
import { parseDesk, parsePhone } from '../src/lib/shotMt5';
import type { ShotLine } from '../src/lib/shotBasics';
import { parseShot, type ShotResult } from '../src/lib/shotText';
import { voteShots } from '../src/lib/shotVote';
import { resultR } from './mt5';

/** Görüntülerden okunan yazılardan journal kaydına: sayılar, saatler ve numaralar uydurmadır. Görüntünün kendisinden başlayanlar: gorsel.test.ts */
const NOW = Date.UTC(2027, 2, 20);
const NAMES = ['EURUSD', 'GBPUSD', 'XAUUSD', 'NAS100', 'USDJPY'];
const read = (...texts: string[]) => gather(texts.map((t) => parseShot(t, NOW)));
const drafts = (texts: string[], trades: Trade[] = []) => { const g = read(...texts); return toDrafts(g.positions, trades, NAMES, g.orders); };
const saved = (d: ShotDraft, more: Partial<Trade> = {}): Trade => ({ rr: 0, status: 'BREAKEVEN', ...d.trade, id: shotId(d), fill: d.fill, notes: '', screenshot: null, ...more }) as Trade;
const facts = (list: ShotDraft[]) => list.map((d) => [shotId(d), d.trade.asset, d.trade.type, d.fill, d.r, d.suspect, d.twin]);

/* 1 lot long: 0.40 ve 0.60 lot iki satışla kapandı; ikincisi hedefte */
const DEALS = `EURUSD, sell, out 2027.03.02 14:22:31
0.60 at 1.10560 216.00
[tp 1.10560]
Deal 70000213 Swap: 0.00
Order 70000212 Charges: -1.50
EURUSD, sell, out 2027.03.02 11:40:08
0.40 at 1.10420 88.00
Deal 70000151 Swap: 0.00
Order 70000150 Charges: -1.00
EURUSD, buy, in 2027.03.02 10:05:12
1.00 at 1.10200
Deal 70000102 Swap: 0.00
Order 70000101 Charges: -2.50`;
const SUMMARY = `EURUSD, buy 1.00 2027.03.02 14:22:31
1.10200 → 1.10504 304.00
#70000101 Open: 2027.03.02 10:05:12
S/L: 1.10050 Swap: 0.00
T/P: 1.10560 Charges: -5.00`;

test('İşlemler sekmesi: 1 lot giriş, 0.40 ve 0.60 lot iki çıkış tek kapanmış long; özeti de seçilirse yine tek', () => {
  const g = read(DEALS);
  assert.deepEqual([g.positions.length, g.open, g.orphans], [1, 0, 0]);
  const [p] = g.positions;
  assert.deepEqual([p.type, p.lots, p.entry, p.exit, p.openedAt, p.closedAt, p.ticket, p.by, p.target], ['LONG', 1, 1.102, 1.10504, '2027-03-02T10:05:12', '2027-03-02T14:22:31', '70000101', 'tp', 1.1056]);
  assert.deepEqual([p.profit, p.swap, p.fees, netOf(p)], [304, 0, -5, 299]);
  for (const order of [[DEALS, SUMMARY], [SUMMARY, DEALS], [DEALS, SUMMARY, DEALS]]) {
    const list = drafts(order);
    assert.equal(list.length, 1);
    // Komisyon bir kez düşülür: 299 dolar, 150 dolarlık riske göre
    assert.deepEqual([list[0].r, list[0].fill.net, list[0].fill.lots, list[0].fill.stop, list[0].suspect], [2, 299, 1, 1.1005, null]);
  }
});

test('İlk parça tek başına kapanış değildir; girişi görünmeyen çıkış yeni işlem açmaz', () => {
  const lines = DEALS.split('\n');
  const half = read(lines.slice(5).join('\n'));
  assert.deepEqual([half.positions.length, half.open, half.orphans], [0, 1, 0]);
  const tail = read(lines.slice(0, 9).join('\n'));
  assert.deepEqual([tail.positions.length, tail.open, tail.orphans], [0, 0, 2]);
  // Aynı pozisyon Pozisyonlar sekmesinde de görünüyorsa eksik sayılmaz
  assert.deepEqual([read(lines.slice(0, 9).join('\n'), SUMMARY).orphans, drafts([lines.slice(0, 9).join('\n'), SUMMARY]).length], [0, 1]);
  assert.deepEqual([parsePhone(SUMMARY.replace('buy 1.00', 'buy 0.40 / 1.00')).positions.length, read(SUMMARY.replace('buy 1.00', 'buy 0.40 / 1.00')).open], [0, 1]);
});

test('Ters dönüş: açık lot kapanır, kalanı yeni pozisyondur; karşı pozisyonla kapama çıkıştır', () => {
  const flip = `EURUSD, buy, out 2027.03.03 12:10:00
0.50 at 1.10100 50.00
Deal 5000041 Swap: 0.00
Order 5000040 Charges: 0.00
EURUSD, sell, in/out 2027.03.03 10:20:30
1.50 at 1.10200 200.00
Deal 5000031 Swap: 0.00
Order 5000030 Charges: -3.00
EURUSD, buy, in 2027.03.03 09:00:05
1.00 at 1.10000
Deal 5000021 Swap: 0.00
Order 5000020 Charges: -2.00`;
  const { positions, open } = fromDeals(parseShot(flip, NOW).legs!);
  assert.equal(open.length, 0);
  assert.deepEqual(positions.map((p) => [p.type, p.lots, p.entry, p.exit, p.profit]), [['LONG', 1, 1.1, 1.102, 200], ['SHORT', 0.5, 1.102, 1.101, 50]]);
  // Komisyon bir kez yazılır
  assert.equal(positions.reduce((s, p) => s + p.fees!, 0), -5);
  const by = `XAUUSD, sell, out by 2027.03.03 12:00:00
0.10 at 4 201.00 10.00
Deal 6000041 Swap: 0.00
Order 6000040 Charges: 0.00
XAUUSD, buy, in 2027.03.03 10:00:00
0.10 at 4 200.00
Deal 6000021 Swap: 0.00
Order 6000020 Charges: -0.40`;
  assert.deepEqual(read(by).positions.map((p) => [p.type, p.entry, p.exit]), [['LONG', 4200, 4201]]);
});

test('Emirler sekmesi işlem değildir: bekleyen, iptal ve ret sayılmaz; giriş emri ilk stopu ve hedefi verir', () => {
  const orders = `EURUSD, buy 2027.03.02 10:05:12
1.00 / 1.00 at 1.10200 FILLED
2027.03.02 10:05:12
S / L: 1.10000
T / P: 1.10560 #70000101
EURUSD, buy limit 2027.03.02 09:40:00
1.00 / 0.00 at 1.10110 CANCELED
2027.03.02 08:15:00
S / L: 1.10010
T / P: 1.10560 #70000090
GBPUSD, sell limit 2027.03.02 09:10:00
0.50 / 0.00 at 1.30110 REJECTED
2027.03.02 09:10:00
S / L: —
T / P: — #70000080`;
  assert.deepEqual([read(orders).positions.length, drafts([orders]).length], [0, 0]);
  const [d] = drafts([orders, SUMMARY]);
  // Pozisyonda yazan stop kapanıştaki son hali, emirdeki ilk halidir: risk ilkinden
  assert.deepEqual([d.fill.first, d.fill.stop, d.r], [{ stop: 1.1, target: 1.1056 }, 1.1005, 1.5]);
  // Emir görüntüsü sonradan eklenince kayıtlı işlemin yalnızca eksiği tamamlanır
  const t = saved(drafts([SUMMARY])[0], { rr: 3.3, notes: 'elle' });
  const [late] = drafts([orders], [t]);
  assert.equal(late.existing?.id, t.id);
  assert.deepEqual(fillPatch(late), { id: t.id, fill: { ...t.fill, first: { stop: 1.1, target: 1.1056 } } });
});

test('Bir hanesi yanlış okunan numara ikinci işlem doğurmaz: aynı saniyenin iki emri çok uzak numara alamaz; yakınsa sorulur', () => {
  // Hesabın öteki işlemi iki görüntüde de var: aynı hesabın görüntüleridir
  const other = [DEALS, SUMMARY].map((t) => t.replace(/EURUSD/g, 'GBPUSD').replace(/2027\.03\.02/g, '2027.03.01').replace(/70000(\d+)/g, '69000$1').replace(/1\.10/g, '1.30'));
  const [deals, summary] = [`${DEALS}\n${other[0]}`, `${SUMMARY}\n${other[1]}`];
  const order = `EURUSD, buy 2027.03.02 10:05:12
1.00 / 1.00 at 1.10200 FILLED
2027.03.02 10:05:12
S / L: 1.10000
T / P: 1.10560 #70000101`;
  const misread = (no: string) => deals.replace('Order 70000101', `Order ${no}`);
  const euro = (list: ShotDraft[]) => list.filter((d) => d.trade.asset === 'EURUSD');
  for (const no of ['90000101', '7000101']) {
    // Hangi sırayla seçilirse seçilsin tek işlem; numarası Pozisyonlar'ın yazdığıdır
    for (const texts of [[misread(no), summary], [summary, misread(no)]]) {
      assert.deepEqual([drafts(texts).length, euro(drafts(texts)).map((d) => [d.fill.ticket, d.r, d.twin])], [2, [['70000101', 2, false]]]);
    }
    // Yanlış numarayla kaydedilmişse sonraki görüntü onu bulur ve tamamlar, ilk stopu emirden alır
    const kept = drafts([misread(no)]).map((d) => saved(d, { rr: 2 }));
    const again = drafts([summary], kept);
    assert.deepEqual([again.length, again.every((d) => d.existing)], [2, true]);
    assert.equal(drafts([order], kept)[0]?.existing?.fill?.ticket, no);
    // Hanesi eksik numara okunamamıştır, emir bağlanır. Bir hanesi başkaysa iki ayrı emir de olabilir: saniyesi, fiyatı ve lotu tutsa da sorulur
    const [d] = euro(drafts([misread(no), order]));
    assert.deepEqual([d.fill.first, d.odd?.ticket, needsLook(drafts([order], kept)[0])], no.length < 8 ? [{ stop: 1.1, target: 1.1056 }, undefined, false] : [undefined, '70000101', true]);
  }
  // Son hanelerdeki fark gerçekten iki emir olabilir: birleştirilmez, ikincisi seçili gelmez
  const close = euro(drafts([misread('70000107'), summary]));
  assert.deepEqual(close.map((d) => [d.fill.ticket, d.twin]).sort(), [['70000101', false], ['70000107', true]]);
  // İşlemin kendi numarası bir görüntüde yanlış okunursa çıkış iki kez sayılmaz
  const twice = drafts([deals, deals.replace('Deal 70000151', 'Deal 90000151')]);
  assert.deepEqual([twice.length, euro(twice).map((d) => [d.fill.lots, d.fill.net, d.suspect])], [2, [[1, 299, null]]]);
  // Fark son hanedeyse aynı anda kapanmış iki parça da olabilir: yarım lotluk ilk çıkış iki kez sayılıp işlemi kapatırsa işaretli gelir
  const halves = deals.replace('0.60 at 1.10560 216.00', '0.50 at 1.10560 180.00').replace('0.40 at 1.10420 88.00', '0.50 at 1.10420 110.00');
  assert.deepEqual(euro(drafts([halves, halves])).map((d) => [d.fill.exit, d.suspect]), [[1.1049, null]]);
  assert.deepEqual(euro(drafts([halves, halves.replace('Deal 70000151', 'Deal 70000157')])).map((d) => d.suspect), ['read']);
});

const TWO = `XAUUSD, sell 0.10 2027.03.04 11:15:40
4 204.12 → 4 190.10 140.20
#80000022 Open: 2027.03.04 09:31:05
S/L: 4 211.12 Swap: 0.00
T/P: 4 190.10 Charges: 0.00
XAUUSD, sell 0.10 2027.03.04 11:15:40
4 204.15 → 4 190.10 140.50
#80000021 Open: 2027.03.04 09:31:05
S/L: 4 211.12 Swap: 0.00
T/P: 4 190.10 Charges: 0.00`;

test('Aynı anda açılıp kapanan iki ayrı pozisyon iki kayıttır; ters sıra, tekrar ve yeniden deneme sayıyı ve kimlikleri değiştirmez', () => {
  const one = drafts([TWO]);
  assert.deepEqual([one.length, new Set(one.map(shotId)).size], [2, 2]);
  for (const texts of [[TWO, TWO], [SUMMARY, TWO], [TWO, SUMMARY, TWO]]) assert.deepEqual(facts(drafts(texts)), facts(drafts([...texts].reverse())));
  assert.deepEqual(facts(drafts([TWO, TWO])), facts(one));
  const trades = one.map((d) => saved(d));
  const again = drafts([TWO], trades);
  assert.deepEqual(again.map((d) => [d.existing?.id, fillPatch(d)]), one.map((d) => [shotId(d), null]));
  // Numarası görünmeyen, her şeyi aynı iki satır da iki işlemdir; aynı görüntünün tekrarı değildir
  const bare = 'XAUUSD, sell 0.10 2027.03.04 11:15:40\n4 204.12 → 4 190.10 140.20';
  assert.deepEqual([drafts([`${bare}\n${bare}`]).length, drafts([`${bare}\n${bare}`, `${bare}\n${bare}`]).length, drafts([bare, bare]).length], [2, 2, 1]);
});

/** Aynı paritede aynı yönde birlikte açık duran iki pozisyon, yalnızca İşlemler sekmesinden: [saat, lot, giriş] ve [saat, lot, çıkış, tutar] */
const pairOf = (symbol: string, ins: [string, string, string][], outs: [string, string, string, string][]) => [
  ...outs.map(([t, lots, price, profit], i) => `${symbol}, sell, out 2027.03.09 ${t}\n${lots} at ${price} ${profit}\nDeal ${91000100 + i} Swap: 0.00\nOrder ${91000050 + i} Charges: 0.00`),
  ...ins.map(([t, lots, price], i) => `${symbol}, buy, in 2027.03.09 ${t}\n${lots} at ${price}\nDeal ${91000011 + i} Swap: 0.00\nOrder ${91000001 + i} Charges: 0.00`),
].join('\n');

test('Birlikte açık iki pozisyonun çıkışları tutarından ayrılır; tutarın da ayıramadığı işaretlenir, sessizce karışmaz', () => {
  const show = (text: string) => drafts([text]).map((d) => [d.fill.ticket, d.fill.lots, d.fill.net, d.suspect]).sort();
  // Endekste de: 25000'den açılan önce kısmen, 25040'tan açılan sonra tamamen kapanır. Lotu tutan değil, tutarı tutan pozisyonundur
  const index = pairOf('US100.cash', [['10:00:03', '1.00', '25 000.00'], ['10:20:07', '0.40', '25 040.00']], [['13:00:00', '0.40', '25 120.00', '32.00'], ['12:00:00', '0.60', '25 100.00', '60.00'], ['11:00:00', '0.40', '25 100.00', '40.00']]);
  assert.deepEqual(show(index), [['91000001', 1, 100, null], ['91000002', 0.4, 32, null]]);
  // Girişleri aynı: hangi çıkış hangisinin, bu sekmede yazmaz. Kapanışları da aynıysa fark etmez
  const same = (second: [string, string, string, string]) => pairOf('EURUSD', [['10:00:03', '0.50', '1.16000'], ['10:00:09', '0.50', '1.16000']], [second, ['12:00:00', '0.50', '1.16200', '100.00']]);
  assert.deepEqual(show(same(['15:00:00', '0.50', '1.15900', '-50.00'])).map((x) => x[3]), ['read', 'read']);
  assert.deepEqual(show(same(['12:00:00', '0.50', '1.16200', '100.00'])), [['91000001', 0.5, 100, null], ['91000002', 0.5, 100, null]]);
  // Tek pozisyonun lotunu aşan çıkış ancak tutarı ortalama girişten çıkıyorsa netting hesabın tek pozisyonudur
  const both = (profit: string) => pairOf('EURUSD', [['10:00:03', '0.50', '1.16000'], ['11:00:00', '0.50', '1.16100']], [['14:00:00', '1.00', '1.16250', profit]]);
  assert.deepEqual([show(both('200.00')), show(both('180.00')).map((x) => x[3])], [[['91000001', 1, 200, null]], ['read']]);
  // Pozisyonlar sekmesi de seçildiyse eşlemeyi o yazar: ikisi de sağlamdır
  const row = (no: string, open: string, exit: string, at: string, profit: string) => `EURUSD, buy 0.50 2027.03.09 ${at}\n1.16000 → ${exit} ${profit}\n#${no} Open: 2027.03.09 ${open}\nS/L: 1.15900 Swap: 0.00\nT/P: — Charges: 0.00`;
  const listed = [row('91000001', '10:00:03', '1.15900', '15:00:00', '-50.00'), row('91000002', '10:00:09', '1.16200', '12:00:00', '100.00')].join('\n');
  for (const order of [[same(['15:00:00', '0.50', '1.15900', '-50.00']), listed], [listed, same(['15:00:00', '0.50', '1.15900', '-50.00'])]]) {
    assert.deepEqual(drafts(order).map((d) => [d.fill.ticket, d.r, d.suspect]).sort(), [['91000001', -1, null], ['91000002', 2, null]]);
  }
});

test('Giderler sonuca bir kez girer: +100, komisyon -4, swap -1, risk 50 dolar → +95 dolar, +1.9R', () => {
  const mt5 = `EURUSD, buy 1.00 2027.03.02 18:20:05
1.10000 → 1.10100 100.00
#90000001 Open: 2027.03.02 09:15:10
S/L: 1.09950 Swap: -1.00
T/P: 1.10100 Charges: -4.00`;
  const [d] = drafts([mt5]);
  assert.deepEqual([d.r, d.fill.net], [1.9, 95]);
  // Panel aynı pozisyonu giderleri düşülmüş gösterir: ikinci görünüm maliyeti çoğaltmaz
  const [p] = parseShot(mt5, NOW).positions;
  const panel = { ...p, zone: 'utc' as const, profit: 95, swap: -1, fees: -4, openedAt: '2027-03-02T07:15:10', closedAt: '2027-03-02T16:20:05', ticket: null };
  const both = toDrafts(gather([{ positions: [p], lost: [] }]).positions.concat(), [], NAMES);
  assert.equal(both.length, 1);
  assert.deepEqual([netOf(panel), resultR(panel)!.toFixed(2)], [95, '1.90']);
  // Stop bilinmiyorsa tutardan R çıkmaz, satır kaybolmaz
  const bare = drafts([mt5.replace('S/L: 1.09950', 'S/L:')]);
  assert.deepEqual([bare[0].r, bare[0].fill.net, bare[0].fill.stop], [null, 95, undefined]);
});

test('Girişe çekilmiş stop ilk risk değildir: ilk stop emirden bilinir, bilinmiyorsa sonuç elle yazılır', () => {
  const moved = `GBPUSD, buy, in 2027.03.05 10:00:07
0.50 at 1.30350
Deal 100000102 Swap: 0.00
Order 100000101 Charges: 0.00
GBPUSD, sell, out 2027.03.05 12:30:45
0.50 at 1.30350 0.00
[sl 1.30350]
Deal 100000112 Swap: 0.00
Order 100000111 Charges: 0.00`;
  const [d] = drafts([moved]);
  assert.deepEqual([d.r, d.fill.by, d.fill.stop, d.fill.first], [null, 'sl', undefined, undefined]);
  const [known] = drafts([moved, 'GBPUSD, buy 2027.03.05 10:00:07\n0.50 / 0.50 at 1.30350 FILLED\n2027.03.05 10:00:07\nS / L: 1.30200\nT / P: 1.30800 #100000101']);
  assert.deepEqual([known.r, known.fill.first, known.fill.stop], [0, { stop: 1.302, target: 1.308 }, undefined]);
});

test('Kesik ya da çözülemeyen satır kayda dönüşmez, sağlam satırlar durur; net görüntü sonra gelince tek kayıt kalır', () => {
  const broken = TWO.replace('4 190.10 140.20', '4 l9O.1O l4O.2O');
  const first = read(broken);
  assert.equal(first.positions.length, 1);
  const trades = toDrafts(first.positions, [], NAMES).map((d) => saved(d));
  const list = drafts([broken, TWO], trades);
  assert.deepEqual(list.map((d) => !!d.existing).sort(), [false, true]);
  // Ondalığı kaybolmuş kâr / zarar ve ters işaret fark edilir
  for (const bad of [SUMMARY.replace('304.00', '30.40'), SUMMARY.replace('304.00', '-304.00'), SUMMARY.replace('1.10504', '1.10604')]) assert.equal(drafts([bad])[0].suspect, 'read');
});

test('Dakikası bilinen kayıt saniyesini sonradan alır; elle düzeltilen sonuç ve not durur', () => {
  const [d] = drafts([SUMMARY.replace('10:05:12', '10:05:00').replace('14:22:31', '14:22:00')]);
  const t = saved(d, { rr: 1.4, status: 'WIN', notes: 'kendi notum' });
  const [now] = drafts([SUMMARY], [t]);
  assert.equal(now.existing?.id, t.id);
  const patch = fillPatch(now)!;
  assert.deepEqual([patch.id, Object.keys(patch).sort(), new Date(patch.fill!.openedAt!).toISOString().slice(17, 19), new Date(patch.fill!.closedAt).toISOString().slice(17, 19)], [t.id, ['fill', 'id'], '12', '31']);
  // İlk emrin yalnızca stopu okunmuş kayda hedefi sonradan gelir, stopu değişmez
  const order = (tp: string) => `EURUSD, buy 2027.03.02 10:05:12\n1.00 / 1.00 at 1.10200 FILLED\n2027.03.02 10:05:12\nS / L: 1.10050\nT / P: ${tp} #70000101`;
  const half = saved(drafts([SUMMARY, order('—')])[0]);
  assert.deepEqual([half.fill!.first, fillPatch(drafts([order('1.10560')], [half])[0])!.fill!.first], [{ stop: 1.1005 }, { stop: 1.1005, target: 1.1056 }]);
  // Tersi: saniyesi bilinen kayıt dakikalık okumayla bozulmaz
  assert.equal(fillPatch(drafts([SUMMARY.replace('10:05:12', '10:05:00')], [saved(drafts([SUMMARY])[0])])[0]), null);
});

test('Bakiye, kredi, düzeltme ve toplam satırları işlem değildir', () => {
  const g = read(`Balance 2027.03.01 08:00:00
deposit 50 000.00
Credit 2027.03.01 08:00:00 100.00
Correction 2027.03.02 00:00:00 -3.20
${SUMMARY}
Profit 856.17
Swap -4.10
Commission -32.50
Balance 50 819.57`);
  assert.deepEqual([g.positions.length, g.open, g.orphans, g.positions[0].swap, g.positions[0].fees], [1, 0, 0, 0, -5]);
});

test('Sayılar ve adlar: binlik boşluk, Unicode eksi, broker eki, 19 haneli numara; gece yarısı ve yaz saati', () => {
  const [d] = drafts([`XAUUSD.r, buy 0.20 2027.03.16 02:10:09
4 199.50 → 4 189.25 −205.00
#1234567890123456789 Open: 2027.03.15 23:58:41
S/L: 4 189.25 Swap: −1.20
T/P: 4 230.00 Charges: 0.00`]);
  assert.deepEqual([d.trade.asset, d.fill.symbol, d.fill.ticket, d.fill.net], ['XAUUSD', 'XAUUSD.r', '1234567890123456789', -206.2]);
  // MT5 sunucusu New York'un 7 saat ilerisindedir, Amerika'nın yaz saatinde de: 23:58 sunucu 16:58 New York, 23:58 Türkiye
  assert.deepEqual([d.trade.entryNy, new Date(d.fill.openedAt!).toISOString(), new Date(d.fill.closedAt).toISOString()], ['16:58', '2027-03-15T20:58:41.000Z', '2027-03-15T23:10:09.000Z']);
  const [winter] = drafts([SUMMARY]);
  assert.deepEqual([winter.trade.entryNy, new Date(winter.fill.openedAt!).toISOString()], ['03:05', '2027-03-02T08:05:12.000Z']);
});

/* Prop panelinin kapalı işlemler tablosu: iki görüntü, 14'er satır, ortadaki 10'u ortak. Tutarlar dokümandaki anonim dizi */
const PNL = [83, -32.12, -20.34, 64.8, 105.5, -44.92, -29.1, 134.12, 84.85, 82.26, 152.84, -36.66, -101.24, -3.76, -10.4, 142.98, 123.16, -93];
/** Fiyat farkı tutar + ücrettir: satırların sayıları birbirini kuruşu kuruşuna tutar */
const PANEL = PNL.map((net, i) => {
  const gross = Math.ceil(net) + 2;
  const long = i % 2 === 0;
  const entry = 1.1 + i * 0.0007;
  const day = String(18 - i).padStart(2, '0');
  return `EURUSD (${long ? 'Buy' : 'Sell'}) ${day}.03.27 08:1${i % 10} ${day}.03.27 11:3${i % 10} $${entry.toFixed(5)} $${(entry + (long ? 1 : -1) * gross * 1e-5).toFixed(5)} 1 -$${(gross - net).toFixed(2)} $0 ${net < 0 ? '-' : '+'}$${Math.abs(net).toFixed(2)}`;
});
const sum = (list: readonly { profit: number | null }[]) => Math.round(list.reduce((s, p) => s + p.profit!, 0) * 100) / 100;

test('Örtüşen iki panel tablosu: 14 + 14 satır, 18 ayrı işlem, 9 kazanç 9 kayıp, +601.97 dolar; ters sırada aynı', () => {
  const [a, b] = [PANEL.slice(0, 14).join('\n'), PANEL.slice(4).join('\n')];
  assert.deepEqual([parseShot(a, NOW).positions.length, parseShot(b, NOW).positions.length], [14, 14]);
  for (const g of [read(a, b), read(b, a), read(b, a, b)]) {
    assert.equal(g.positions.length, 18);
    assert.deepEqual([g.positions.filter((p) => p.profit! > 0).length, g.positions.filter((p) => p.profit! < 0).length, sum(g.positions)], [9, 9, 601.97]);
    // Panel giderleri düşülmüş yazar: ikinci kez düşülmez
    assert.deepEqual([...new Set(g.positions.map((p) => netOf(p) === p.profit))], [true]);
  }
});

test('Masaüstü satırı: fiyatın içindeki "20.." ile eksi komisyon tarih sanılmaz; yorumdaki seviye kâr / zarar sütununa geçmez', () => {
  const rows = (...lines: string[]) => parseDesk(lines.join('\n')).legs.map((l) => [l.symbol, l.side, l.dir, l.price, l.fees, l.swap, l.profit, l.by]);
  assert.deepEqual(rows('2027.03.04 10:05:12 GBPUSD 70000301 70000300 sell in 0.50 1.32091 -1.75 0.00 0.00 0.00', '2027.03.04 12:22:31 EURUSD 70000312 70000311 buy out 0.50 1.12035 -1.75 0.00 0.00 150.00'), [
    ['GBPUSD', 'sell', 'in', 1.32091, -1.75, 0, null, null], ['EURUSD', 'buy', 'out', 1.12035, -1.75, 0, 150, null],
  ]);
  // Yorumun "l" harfi başka okunabilir, ayracı da
  for (const note of ['[sl 24014.6]', '[s] 24014.6]', '[s| 24014.6]', '(sl 24014.6', 'sl 24014.6']) {
    assert.deepEqual(rows(`2027.03.04 14:22:31 NAS100 70000332 70000331 buy out 0.10 24014.6 0.00 0.00 0.00 -58.70 ${note}`)[0].slice(4, 7), [0, 0, -58.7], note);
  }
});

test('Kârı iki okumada ayrı çıkan işlem satırı yeniden okunur, çözülmezse işaretli kalır', () => {
  const other = DEALS.replace('216.00', '276.00');
  const [a, b] = [DEALS, other].map((t) => parseShot(t, NOW));
  const tie = voteShots([a, b]);
  assert.deepEqual([tie.open.length, tie.result.legs!.filter((l) => l.unsure).length], [1, 1]);
  assert.equal(toDrafts(gather([tie.result]).positions, [], NAMES)[0].suspect !== null, true);
  const third = voteShots([a, b, a]);
  assert.deepEqual([third.open.length, third.result.legs![0].profit, third.result.legs!.some((l) => l.unsure)], [0, 216, false]);
});

test('iPhone kutusunun gölgeli başlığı: adı yanlış okunursa listedeki satırın kendisidir; numarası üstteki satıra yazılmaz', () => {
  const list = `EURUSD sell, out 216.00
0.60 at 1.10560 2027.03.02 14:22:31
EURUSD buy, in
0.60 at 1.10200 2027.03.02 10:05:12`;
  const box = (head: string) => `${list}\n${head} #70000213\nEuro vs US Dollar\n0.60 at 1.10560 216.00\n2027.03.02 14:22:31 Swap: -\nOrder: 70000212 Charges: -1.50\n[tp 1.10560] Fee: -`;
  for (const head of ['EURUSD sell, out', 'GUN sell, out', 'EUR@SD sell, out']) {
    const g = read(box(head));
    // Girişin gideri görünmüyor: toplam gider bilinmez
    assert.deepEqual([g.positions.length, g.orphans, g.positions[0].symbol, g.positions[0].fees, g.positions[0].by], [1, 0, 'EURUSD', null, 'tp'], head);
  }
  // Liste satırı başka görüntüdeyse de adı ve platformdaki yazılışı ondan gelir
  const [open, ls] = [box('GUN sell, out').split('\n').slice(4).join('\n'), list.replace(/EURUSD/g, 'EURUSD.r')];
  for (const order of [[open, ls], [ls, open]]) assert.deepEqual(read(...order).positions.map((p) => [p.symbol, p.raw, p.unsure]), [['EURUSD.R', 'EURUSD.r', undefined]]);
  // Başlığı hiç çözülemeyen kutu okunamamış sayılır; numarası ve gideri üstteki girişin değildir
  const blind = parseShot(box('EU?U5D se?, 0ut'), NOW);
  assert.deepEqual([blind.lost.length, blind.legs!.length, blind.legs!.map((l) => l.id ?? l.order), blind.legs!.map((l) => l.fees)], [1, 2, [null, null], [null, null]]);
  assert.deepEqual(parsePhone('NAS10@buy, in 2027.03.02 10:05:12\n0.10 at 24374.2').legs.map((l) => [l.symbol, l.side, l.price]), [['NAS100', 'buy', 24374.2]]);
  // Karşı pozisyonla kapamanın yorumu kutu başlığı değildir; altındaki numara ve giderler satırındır. Adı ile sayısı bitişik okunabilir
  const by = parseShot(`EURUSD, sell, out by 2027.03.02 14:22:31
0.60@1.10560 216.00
close #70000211 by #70000212
Deal 70000214 Swap: -0.40
Order 70000215 Charges: -1.50`, NOW);
  assert.deepEqual([by.lost.length, by.legs!.map((l) => [l.lots, l.price, l.id, l.order, l.swap, l.fees])], [0, [[0.6, 1.1056, '70000214', '70000215', -0.4, -1.5]]]);
});

test('iPhone’da açılan kutu: numarası okunamasa da saatlerinden ve etiketlerinden, bir okuma tanımasa da ötekinden kutudur; ikinci işlem olmaz', () => {
  const list = 'GBPUSD.r buy 0.20 119.00\n1.31964 → 1.32559 2027.03.02 23:16:39\nEURUSD.r sell 0.10 41.40\n1.09833 → 1.09419 2027.03.01 02:18:25';
  const opened = (no: string) => `${list}\nGBPUSD.r buy 0.20 ${no}\nBritish Pound vs US Dollar\n1.31964 → 1.32559 119.00\n2027.03.02 07:09:24 → 2027.03.02 23:16:39\nS/L: 1.31726 Swap: -\nT/P: 1.32559 Charges: -0.50`;
  const seen = (r: ShotResult) => toDrafts(gather([r]).positions, [], NAMES).map((d) => [d.trade.asset, d.fill.entry, d.fill.stop, d.r, d.suspect]);
  const right = [['GBPUSD', 1.31964, 1.31726, 2.5, null], ['EURUSD', 1.09833, undefined, null, null]];
  for (const no of ['#70000321', '4%7OO0O321', '']) assert.deepEqual(seen(parseShot(opened(no), NOW)), right, no);
  // Oylamada: çoğunluk kutuyu tanımasa da
  const read = parseShot(opened('#70000321'), NOW);
  const plain = { ...read, positions: read.positions.map(({ box: _, ...p }) => p) };
  assert.deepEqual([seen(voteShots([plain, plain, read]).result), seen(plain).length], [right, 3]);
  // İşlemler sekmesinde kutunun tek saati vardır: etiketlerinden tanınır, çıkış iki kez sayılmaz
  const deals = 'EURUSD sell, out 216.00\n0.60 at 1.10560 2027.03.02 14:22:31\nEURUSD buy, in\n0.60 at 1.10200 2027.03.02 10:05:12\nEURUSD sell, out 7OO0O213\nEuro vs US Dollar\n0.60 at 1.10560 216.00\n2027.03.02 14:22:31 Swap: -\nOrder: 70000212 Charges: -1.50';
  const g = gather([parseShot(deals, NOW)]);
  assert.deepEqual([g.positions.length, g.orphans, g.positions[0].lots, g.positions[0].profit], [1, 0, 0.6, 216]);
});

test('Rakamı kesik satır listeye girmez; tamamı başka görüntüdeyse susar, hiçbirinde yoksa söylenir', () => {
  const text = `EURUSD, sell 1.00 2027.03.02 14:22:31
1.10560 → 1.10200 360.00
XAUUSD, buy 0.10 2027.03.02 11:40:08
4188.40 → 4180.90 -75.00
GBPUSD, sell 0.50 2027.03.02 10:05:12
1.30350 → 1.29910 220.00
EURUSD, buy 1.00 2027.03.01 16:01:09
1.10200 → 1.10504 304.00`.split('\n');
  /** `short`: rakamları bu boyda görünen satırlar */
  const lines = (list: string[], short: Record<number, number> = {}): ShotLine[] => list.map((t, i) => ({ text: t, y: i * 40 + 20, h: 18, top: i * 40 + 11, bottom: i * 40 + 29, digits: short[i] ?? (i % 2 ? 18 : 17) }));
  const at = (r: ReturnType<typeof parseShot>) => r.positions.map((p) => p.closedAt.slice(8, 13));
  const whole = parseShot(lines(text), NOW);
  assert.deepEqual([at(whole), whole.cut], [['02T14', '02T11', '02T10', '01T16'], undefined]);
  // Altı ya da üstü kesik: son satırın fiyatı, ilk satırın başlığı. Bir piksellik oynama kesik sayılmaz
  const low = parseShot(lines([...text.slice(0, 7), text[7].replace('1.10504', '1.10502')], { 7: 15 }), NOW);
  assert.deepEqual([at(low), low.cut!.length], [['02T14', '02T11', '02T10'], 1]);
  assert.deepEqual([at(parseShot(lines(text, { 0: 14 }), NOW)), at(parseShot(lines(text, { 7: 17 }), NOW)).length], [['02T11', '02T10', '01T16'], 4]);
  const edge = lines(text);
  edge[7].edge = true;
  assert.equal(parseShot(edge, NOW).positions.length, 3);
  // Ortadaki satır kesik olamaz; Android'de girişle çıkış ayrı puntoyla yazılır, kendi türüyle kıyaslanır
  assert.equal(at(parseShot(lines(text, { 3: 14 }), NOW)).length, 4);
  const deals = ['01', '02', '03', '04'].flatMap((d) => [`EURUSD, sell, out 2027.03.${d} 14:22:31`, '1.00 at 1.10560 36.00', `EURUSD, buy, in 2027.03.${d} 10:05:12`, '1.00 at 1.10200']);
  const fonts = (last: number) => parseShot(lines(deals, Object.fromEntries(deals.map((_, i) => [i, i === 15 ? last : i % 4 === 3 ? 16 : i % 4 === 1 ? 19 : 17]))), NOW);
  assert.deepEqual([fonts(16).legs!.length, fonts(16).cut, fonts(13).legs!.length, fonts(13).cut!.length], [8, undefined, 7, 1]);
  // Okumaların yarısı kesik görüyorsa kesiktir
  for (const list of [[low, low], [low, whole]]) { const { result } = voteShots(list); assert.deepEqual([result.cut?.length, result.positions.length], [1, 3]); }
  assert.equal(voteShots([low, whole, whole]).result.positions.length, 4);
  // Prop panelinde resmin kenarına değen satır alınmaz, okunamamış sayılır
  const panel = lines(PANEL.slice(0, 6));
  panel[5].edge = true;
  assert.deepEqual([parseShot(panel, NOW).positions.length, parseShot(panel, NOW).lost.length], [5, 1]);
  // Yanlış okunan "1.10502" ikinci işlem olmaz, tam hali varsa eksik de sayılmaz
  assert.equal(toDrafts(gather([low, whole]).positions, [], NAMES).length, 4);
  const halves = (...reads: (typeof low)[]) => halfRows(reads).map((r) => r.length);
  assert.deepEqual([halves(low), halves(low, whole), halves(low, low)], [[1], [0, 0], [1, 0]]);
  // Kayıtlı işlemin satırıysa da eksik değildir
  const [half] = halfRows([low])[0];
  const kept = toDrafts(whole.positions, [], NAMES).map((d) => saved(d));
  assert.deepEqual([recordedHalf(half, kept), recordedHalf({ ...half, prices: [1.102, 1.10504] }, kept), recordedHalf({ ...half, prices: [] }, kept)], [false, true, false]);
});

test('Satır başındaki tek rakamın kutusu boy ölçüsüne girmez: altın listesinde en üstteki sağlam satır kesik sayılmaz', () => {
  // "4 190.10" fiyatında binlik "4" ayrı kelimedir, okuyucu kutusunu olduğundan uzun verebilir
  const word = (text: string, top: number, h: number) => ({ text, bbox: { x0: 0, y0: top, x1: 10, y1: top + h } });
  const row = (y: number, words: [string, number][]) => ({ words: words.map(([t, h]) => word(t, y, h)) });
  const deal = (y: number, name: string, side: string, clock: string, price: [string, number][]) => [
    row(y, [[`${name},`, 18], [`${side},`, 18], ['out', 18], ['2027.03.10', 18], [clock, 18]]), row(y + 34, [['0.10', 20], ['at', 20], ...price, ['140.20', 18]]),
  ];
  const lines = [
    ...deal(100, 'EURUSD', 'buy', '13:44:02', [['1.09500', 20]]),
    ...[1, 2, 3].flatMap((k) => deal(100 + k * 90, 'XAUUSD', 'buy', `11:15:4${k}`, [['4', 30], ['190.10', 20]])),
  ];
  const text = linesFrom([{ paragraphs: [{ lines }] }], 1, 0, () => null);
  assert.deepEqual(text.map((l) => l.digits), lines.map((_, i) => (i % 2 ? 20 : 18)));
  const found = parsePhone(text);
  assert.deepEqual([found.legs.length, found.cut.length, found.legs[0].symbol], [4, 0, 'EURUSD']);
  // Gerçekten kısalan rakam yine kesiktir
  const cut = parsePhone(text.map((l, i) => (i === 1 ? { ...l, digits: 15 } : l)));
  assert.deepEqual([cut.legs.length, cut.cut.length], [3, 1]);
});

test('Sayının içinde okunamamış rakam: "-§22.00" eksi 22 değildir, "1.10§50" 1.10 değildir; satır yakından okunur, çoğunluk söyler', () => {
  const deals = (amount: string, price = '24 769.7') => `NAS100, sell, out 2027.03.11 22:10:20
2.00 at ${price} ${amount}
NAS100, buy, in 2027.03.11 21:02:11
2.00 at 24 795.8`;
  const vote = (texts: string[]) => voteShots(texts.map((t) => parseShot(t, NOW)));
  const out = (texts: string[]) => { const { result, open } = vote(texts); const [leg] = result.legs!; return [leg.profit, !!leg.unsure, open.length]; };
  for (const bad of ['-§22.00', '-$22.00', '-S22.00', '§22.00', '-52§.00']) assert.deepEqual(out([deals(bad), deals(bad)]), [null, true, 1], bad);
  assert.deepEqual(out([deals('-§22.00'), deals('-§22.00'), deals('-522.00'), deals('-522.00')]), [-522, false, 0]);
  assert.deepEqual(out([deals('-522.00'), deals('- 522.00')]), [-522, false, 0]);
  // Fiyatın içindeyse satır okunmuş sayılmaz
  for (const price of ['§4 769.7', '24 7§9.7']) assert.equal(parsePhone(deals('-522.00', price)).legs.length, 1, price);
  // Pozisyonun stopunda: yanlış stop yazılmaz, satır yakından okunur; hiç okunamadıysa işaretli kalır
  const torn = SUMMARY.replace('S/L: 1.10050', 'S/L: 1.10§50');
  const seen = (texts: string[]) => { const { result, open } = vote(texts); const [p] = result.positions; return [p.stop, p.unsure ?? null, open.length]; };
  assert.deepEqual([seen([torn, torn]), seen([torn, torn, SUMMARY, SUMMARY]), seen([SUMMARY, SUMMARY])], [[null, 'price', 1], [1.1005, null, 0], [1.1005, null, 0]]);
  assert.equal(drafts([torn])[0].suspect, 'read');
  // "S/L:" yerine okunan "S1L:" sayı değil etikettir
  assert.deepEqual(seen([SUMMARY, SUMMARY].map((t) => t.replace('S/L:', 'S1L:'))), [1.1005, null, 0]);
  // Tutarı hiç yazmayan MT5 satırı da yakından okunur
  assert.equal(vote([SUMMARY, SUMMARY].map((t) => t.replace(' 304.00', ''))).open.length, 1);
});

test('Masaüstü satırında okunamamış rakam: yandaki sütun kâr / zarar sanılmaz, yarım fiyat ve stop yazılmaz', () => {
  const row = (amount: string, entry = '1.10200', stop = '1.10050', exit = '1.10504') => `2027.03.02 10:05:12 EURUSD 70000101 buy 1.00 ${entry} ${stop} 1.10560 2027.03.02 14:22:31 ${exit} -5.00 0.00 ${amount}
2027.03.03 10:05:12 EURUSD 70000201 sell 1.00 1.10200 1.10350 1.09800 2027.03.03 14:22:31 1.10000 -5.00 0.00 200.00`;
  const first = (text: string) => { const { positions, lost } = parseDesk(text); const p = positions.find((x) => x.ticket === '70000101'); return p ? [p.entry, p.exit, p.stop, p.profit, p.fees, p.unsure ?? null] : lost.length; };
  assert.deepEqual(first(row('304.00')), [1.102, 1.10504, 1.1005, 304, -5, null]);
  for (const bad of ['§04.00', '-§04.00', '3§4.00']) assert.deepEqual(first(row(bad)), [1.102, 1.10504, 1.1005, null, null, 'look'], bad);
  assert.deepEqual([first(row('304.00', '§.10200')), first(row('304.00', '1.10200', '1.10050', '1.§0504'))], [1, 1]);
  assert.deepEqual(first(row('304.00', '1.10200', '1.1§050')), [1.102, 1.10504, null, 304, -5, 'look']);
});

test('Açılan kutunun altında başlığı kesik satır: komşusunun yakın okuması onu tam göstermez, ikinci kayda dönüşmez', () => {
  const text = (title: string) => `EURUSD sell 0.50 -586.00\n1.25015 → 1.26187 2027.03.10 10:55:56\nXAUUSD ${title}\n4 115.37 → 4 102.05 2027.03.11 08:13:06`;
  const [whole, half] = [parseShot(text('sell 1.50 1 998.00'), NOW), parseShot(text('sell 1.9'), NOW)];
  const [gold] = half.positions.filter((x) => x.symbol === 'XAUUSD');
  // İki tam okuma satırı kesik görür; yalnızca komşu satırın çevresine bakan üç yakın okuma göremez
  const seen: ShotResult = { ...half, positions: half.positions.filter((x) => x !== gold), cut: [{ place: gold.place, view: 'positions', symbol: 'XAUUSD', buy: false, at: [gold.closedAt], prices: [gold.entry, gold.exit] }] };
  const near: ShotResult = { ...half, positions: [gold], near: true };
  const { result } = voteShots([seen, seen, near, near, near]);
  assert.deepEqual([result.positions.map((x) => x.symbol), result.cut?.length, 'near' in result], [['EURUSD'], 1, false]);
  // Tam okumaların çoğu satırı tam görüyorsa satır durur
  assert.equal(voteShots([half, half, near]).result.positions.length, 2);
  assert.equal(gather([whole, result]).positions.length, 2);
});

test('Aynı satırın kâr / zararı okunamamış, lotu yanlış hali ikinci pozisyon değildir; gerçekten iki pozisyon iki kalır', () => {
  const row = (lots: string, amount: string) => `XAUUSD, sell ${lots} 2027.03.11 08:13:06\n4 115.37 → 4 102.05 ${amount}`;
  const lotsOf = (...texts: string[]) => read(...texts).positions.map((x) => [x.lots, x.profit]).sort((a, b) => a[0]! - b[0]!);
  for (const order of [[row('1.50', '1 998.00'), row('1.90', '')], [row('1.90', ''), row('1.50', '1 998.00')]]) assert.deepEqual(lotsOf(...order), [[1.5, 1998]]);
  // Aynı saniyede aynı fiyattan kapanan 1.50 ve 1.90 lot iki pozisyondur; birinin tutarı bir görüntüde okunamasa da
  const both = `${row('1.50', '1 998.00')}\n${row('1.90', '2 530.80')}`;
  const worn = `${row('1.90', '')}\n${row('1.50', '1 998.00')}`;
  for (const order of [[both, both], [both, worn], [worn, both]]) assert.deepEqual(lotsOf(...order), [[1.5, 1998], [1.9, 2530.8]]);
  // Tutarı hiç okunamamış satır güvenilir sayılmaz: lotu da yönü de sınanamaz
  assert.deepEqual([drafts([row('1.90', '')])[0].suspect, drafts([row('1.50', '1 998.00')])[0].suspect], ['read', null]);
});

test('Endekste birkaç puan giden, parça parça kapanmış işlem: yuvarlanmış çıkış tutarı bozmaz, yanlış tutar yine fark edilir', () => {
  const row = (exit: string, amount: string) => drafts([`NAS100, buy 1.00 2027.03.11 17:20:05\n24 289.0 → ${exit} ${amount}`])[0].suspect;
  // Puanı 10 dolar: ortalama çıkış 24 289.43, ekranda 24 289.4
  assert.deepEqual([row('24 289.4', '4.30'), row('24 289.4', '4.00'), row('24 315.1', '261.00')], [null, null, null]);
  assert.deepEqual([row('24 315.1', '31.00'), row('24 315.1', '-261.00'), row('24 289.4', '6.00')], ['read', 'read', 'read']);
});
