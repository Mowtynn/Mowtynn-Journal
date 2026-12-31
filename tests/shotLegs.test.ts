import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { fillPatch, recordedHalf, shotId, toDrafts, type ShotDraft } from '../src/lib/shotImport';
import { fromDeals, gather, halfRows } from '../src/lib/shotLegs';
import { netOf, resultR } from '../src/lib/shotMoney';
import { parseDesk, parsePhone } from '../src/lib/shotMt5';
import type { ShotLine } from '../src/lib/shotBasics';
import { parseShot } from '../src/lib/shotText';
import { voteShots } from '../src/lib/shotVote';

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
