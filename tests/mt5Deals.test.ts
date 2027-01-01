import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsLook, toDrafts } from '../src/lib/shotImport';
import { fromDeals, gather } from '../src/lib/shotLegs';
import { netOf } from '../src/lib/shotMoney';
import { parseShot } from '../src/lib/shotText';
import { voteShots } from '../src/lib/shotVote';

/**
 * Telefondaki İşlemler sekmesinin düzeni: gider "Masraflar" adıyla yazar, girişin ve çıkışın altında aynı "Pozisyon" numarası vardır. Okuyucu
 * Türkçe harfleri yalın yazar ("Islem"). Sayılar uydurmadır
 */
const NOW = Date.UTC(2027, 2, 20);
interface Row { side: 'buy' | 'sell'; dir: 'in' | 'out'; at: string; lots?: string; price: string; profit?: string; /** Satırın ayrıntısı kapalıysa yazmaz */ id?: string; order?: string; position?: string; fees?: string; note?: string }
const row = ({ side, dir, at, lots = '0.30', price, profit = '', id, order, position = order, fees = '-1.05', note }: Row): string => [
  `EURUSD, ${side}, ${dir} 2027.03.${at}`, `${lots} at ${price}${profit && ` ${profit}`}`,
  ...(id ? [`Islem: ${id} Swap: 0.00`, `Emir: ${order} Masraflar: ${fees}`, `Pozisyon: ${position}`, `ID: 77113400562${id}`] : []),
  ...(note ? [`Yorum: [${note}]`] : []),
].join('\n');
const page = (...rows: Row[]): string => rows.map(row).join('\n');
const read = (...pages: string[]) => gather(pages.map((t) => parseShot(t, NOW)));
const drafts = (...pages: string[]) => { const g = read(...pages); return toDrafts(g.positions, [], ['EURUSD'], g.orders); };
/** Her pozisyonun numarası, çıkış fiyatı ve kuşkulu olup olmadığı */
const pairs = (...pages: string[]) => read(...pages).positions.map((p) => [p.ticket, p.exit, !!p.unsure]).sort();
const counts = (...pages: string[]) => { const g = read(...pages); return [g.positions.length, g.open, g.orphans]; };

/* Aynı fiyattan açılmış iki short: ilki stopta, ikincisi hedefte kapandı. Tutarları ikisine de uyar, numaraları ayırır */
const A: Row = { side: 'sell', dir: 'in', at: '04 09:12:41', price: '1.10200', id: '40000102', order: '50000101' };
const B: Row = { side: 'sell', dir: 'in', at: '04 09:20:05', price: '1.10200', id: '40000112', order: '50000234' };
const A_OUT: Row = { side: 'buy', dir: 'out', at: '04 11:02:18', price: '1.10250', profit: '-15.00', id: '40000130', order: '50000129', position: '50000101', note: 'sl 1.10250' };
const B_OUT: Row = { side: 'buy', dir: 'out', at: '04 13:42:18', price: '1.10100', profit: '30.00', id: '40000140', order: '50000139', position: '50000234', note: 'tp 1.10100' };
/** Ayrıntısı kapalı satır */
const folded = ({ side, dir, at, lots, price, profit }: Row): Row => ({ side, dir, at, lots, price, profit });

test('İşlemler ekranı: "Masraflar" giderdir, sonuç Pozisyonlar ekranınınkiyle aynı çıkar', () => {
  const shot = parseShot(page(A, A_OUT), NOW);
  assert.deepEqual([shot.view, shot.lost.length], ['deals', 0]);
  assert.deepEqual(shot.legs!.map((l) => [l.dir, l.lots, l.price, l.profit, l.swap, l.fees, l.id, l.order, l.position, l.by, l.level]), [
    ['in', 0.3, 1.102, null, 0, -1.05, '40000102', '50000101', '50000101', null, null],
    ['out', 0.3, 1.1025, -15, 0, -1.05, '40000130', '50000129', '50000101', 'sl', 1.1025],
  ]);
  const positions = `EURUSD, sell 0.30 2027.03.04 11:02:18
1.10200 → 1.10250 -15.00
#50000101 Açılış: 2027.03.04 09:12:41
S/L: 1.10250 Swap: 0.00
T/P: 1.10100 Komisyon: -2.10`;
  // Beş pip stopta 2.10 dolar gider 0.14R eder: giderler okunmasa sonuç -1R çıkardı
  for (const pages of [[page(A, A_OUT)], [page(A_OUT, A)], [page(A), page(A_OUT)], [positions], [positions, page(A, A_OUT)]]) {
    const list = drafts(...pages);
    assert.deepEqual(list.map((d) => [d.r, d.fill.net, d.fill.gross, d.fill.stop, d.fill.ticket, needsLook(d)]), [[-1.1, -17.1, -15, 1.1025, '50000101', false]]);
  }
  assert.equal(netOf(read(page(A, A_OUT)).positions[0]), -17.1);
});

test('Giderin ve numaranın adı yanlış okunsa da tanınır; bir okumada eksik kalanı ötekiler tamamlar', () => {
  const text = page(A, A_OUT);
  for (const [from, to] of [['Masraflar', 'Masrafiar'], ['Masraflar', 'Masratlar'], ['Pozisyon', 'Poztsyon'], ['Pozisyon', 'Position']]) {
    assert.deepEqual(parseShot(text.replaceAll(from, to), NOW).legs!.map((l) => [l.fees, l.position]), [[-1.05, '50000101'], [-1.05, '50000101']], to);
  }
  // Ortasındaki hanesi okunamamış numara eksiktir, alınmaz
  for (const torn of ['5000/0101', '500001 01']) assert.deepEqual(parseShot(text.replaceAll('Pozisyon: 50000101', `Pozisyon: ${torn}`), NOW).legs!.map((l) => l.position), [null, null], torn);
  const { result } = voteShots([text.replace(/Pozisyon.*/g, '~~~'), text, text].map((t) => parseShot(t, NOW)));
  assert.deepEqual(result.legs!.map((l) => l.position), ['50000101', '50000101']);
});

test('Aynı fiyattan açılmış iki pozisyonun kapanışlarını numara ayırır; numara görünmüyorsa sorulur', () => {
  const want = [['50000101', 1.1025, false], ['50000234', 1.101, false]];
  for (const pages of [[page(A, B, A_OUT, B_OUT)], [page(B_OUT, A_OUT, B, A)], [page(A, A_OUT), page(B, B_OUT)], [page(A, B), page(A_OUT, B_OUT)]]) assert.deepEqual(pairs(...pages), want);
  // Kapanış sırası numaralarınkinin tersi
  assert.deepEqual(pairs(page(A, B, { ...A_OUT, position: '50000234' }, { ...B_OUT, position: '50000101' })), [['50000101', 1.101, false], ['50000234', 1.1025, false]]);
  assert.deepEqual(pairs(page(...[A, B, A_OUT, B_OUT].map(folded))).map(([, , look]) => look), [true, true]);
});

test('Girişi görünmeyen kapanış başka pozisyona yazılmaz, tutarı uysa da', () => {
  assert.deepEqual(counts(page(A, B_OUT)), [0, 1, 1]);
  assert.deepEqual(counts(page(A, B_OUT, A_OUT)), [1, 0, 1]);
  assert.deepEqual(pairs(page(A, B_OUT, A_OUT)), [['50000101', 1.1025, false]]);
  // Eksik parça, o sırada başka bir işlem açık olsa da söylenir; aynı pozisyonun satırı Pozisyonlar ekranında varsa eksik değildir
  const early: Row = { ...B_OUT, at: '04 10:40:00' };
  assert.deepEqual([counts(page(A, early, A_OUT)), counts(page(A, B, A_OUT))], [[1, 0, 1], [1, 1, 0]]);
  const listed = 'EURUSD, sell 0.30 2027.03.04 11:02:18\n1.10200 → 1.10250 -15.00\n#50000101 Open: 2027.03.04 09:12:41\nS/L: 1.10250 Swap: 0.00\nT/P: 1.10100 Charges: -2.10';
  assert.deepEqual([counts(listed, page(A_OUT)), counts(listed, page(A)), counts(listed, page(early))], [[1, 0, 0], [1, 0, 0], [1, 0, 1]]);
});

test('Bir kısmının ayrıntısı kapalıysa numarası yazanın yeri ayrılır, kalanı ötekinindir', () => {
  // İlk kapanan satırın numarası görünmüyor; sonrakinin numarası birinci pozisyonu söylüyor
  assert.deepEqual(pairs(page(A, B, folded(A_OUT), { ...B_OUT, position: '50000101' })), [['50000101', 1.101, false], ['50000234', 1.1025, false]]);
  // İlk parçası numarasıyla, kalanı ayrıntısı kapalı kapanan pozisyon
  const parts: Row[] = [{ ...A_OUT, lots: '0.10', profit: '-5.00' }, { ...folded(A_OUT), at: '04 11:30:00', lots: '0.20', profit: '-10.00' }];
  assert.deepEqual([counts(page(A, ...parts)), pairs(page(A, ...parts))], [[1, 0, 0], [['50000101', 1.1025, false]]]);
  // Girişin ayrıntısı kapalı: pozisyonun numarasını kapanış söyler
  assert.deepEqual(pairs(page(folded(A), A_OUT)), [['50000101', 1.1025, false]]);
});

test('İki hesapta aynı numara çıkabilir: numara tutar ile birlikte tutmalıdır', () => {
  // Öteki hesabın girişi iki pip yukarıda, kırk dakika önce; kapanışı bu hesabınkinden önce
  const other: Row[] = [{ ...A, at: '04 08:30:10', price: '1.10220', id: '900102', order: '50000101' }, { ...A_OUT, at: '04 10:15:44', price: '1.10120', profit: '30.00', id: '900130', order: '900129', note: 'tp 1.10120' }];
  for (const pages of [[page(A, A_OUT), page(...other)], [page(...other), page(A, A_OUT)]]) {
    assert.deepEqual(read(...pages).positions.map((p) => [p.entry, p.exit, p.lots, !!p.unsure]).sort(), [[1.102, 1.1025, 0.3, false], [1.1022, 1.1012, 0.3, false]]);
  }
  // Öteki hesabın girişi görünmüyor: kapanışı bu hesabın aynı numaralı pozisyonunu kapatmaz
  assert.deepEqual(pairs(page(A, A_OUT), page(other[1])), [['50000101', 1.1025, false]]);
});

test('Yanlış okunan pozisyon numarası: tek hanesi başkaysa ve tutarı tutuyorsa eşlenir ama işaretlenir; iki hanesi başkaysa başka pozisyondur', () => {
  assert.deepEqual(pairs(page(A, { ...A_OUT, position: '50000107' })), [['50000101', 1.1025, true]]);
  // Hanesi eksik ya da fazla numara başka bir pozisyonunki olamaz: sunucunun numaraları aynı uzunluktadır
  for (const position of ['50000', '5000010', '500900101', '0000101']) assert.deepEqual(pairs(page(A, { ...A_OUT, position })), [['50000101', 1.1025, false]], position);
  assert.deepEqual(counts(page(A, { ...A_OUT, position: '50000177' })), [0, 1, 1]);
  assert.deepEqual(counts(page(A, { ...A_OUT, position: '50000107', profit: '-16.50' })), [0, 1, 1]);
  // Girişte emrin numarası yanlış okunduysa pozisyonunki ile kapanıştaki tutar
  assert.deepEqual(pairs(page({ ...A, order: '50000191', position: '50000101' }, A_OUT)), [['50000101', 1.1025, false]]);
});

test('Birkaç parçada gerçekleşen emir tek pozisyondur', () => {
  const part = (r: Row, lots: string, id: string, more: Partial<Row> = {}): Row => ({ ...r, lots, id, ...more });
  const ins = [part(A, '0.60', '40000102'), part(A, '0.40', '40000103', { price: '1.10201' })];
  const outs = [part(A_OUT, '0.40', '40000130', { profit: '-19.84' }), part(A_OUT, '0.60', '40000131', { profit: '-29.76' })];
  const { positions, open, orphans } = fromDeals(parseShot(page(...ins, ...outs), NOW).legs!);
  assert.deepEqual([positions.map((p) => [p.ticket, p.lots, p.entry, p.exit, p.profit, p.fees, !!p.unsure]), open.length, orphans.length], [[['50000101', 1, 1.102004, 1.1025, -49.6, -4.2, false]], 0, 0]);
});

test('Aynı anda açılıp kapanan iki giriş iki ayrı sayfada görünse de iki işlemdir, kuşkulu değildir', () => {
  // Aynı saniye, lot ve fiyat; işlem numaraları okunamamış: emrin ve pozisyonun numarası ayırır
  const twin = [A, A_OUT, { ...A, order: '50002468' }, { ...A_OUT, order: '50002779', position: '50002468' }].map((r) => row(r).replace(/Islem: \d+/, 'I5l~m'));
  assert.deepEqual(pairs(twin.slice(0, 2).join('\n'), twin.slice(2).join('\n')), [['50000101', 1.1025, false], ['50002468', 1.1025, false]]);
  // Ortak stop
  const second: Row = { ...A_OUT, id: '40000131', order: '50000130', position: '50000234' };
  assert.deepEqual(pairs(page(A, B, A_OUT), page(A, B, second)), [['50000101', 1.1025, false], ['50000234', 1.1025, false]]);
  // Yalnızca işlem numarası başkaysa aynı satırın yanlış okunmuş hali de olabilir
  assert.equal(read(page(A, A_OUT), page(A, { ...A_OUT, id: '40000131' })).positions.every((p) => p.unsure), true);
});
