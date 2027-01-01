import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AccountCategory, Trade } from '../src/types';
import { ideasOf } from '../src/lib/ideas';
import { fillPatch, needsLook, toDrafts } from '../src/lib/shotImport';
import { gather } from '../src/lib/shotLegs';
import { priced } from '../src/lib/shotMatch';
import type { ShotLeg } from '../src/lib/shotMt5';
import { parseTable } from '../src/lib/shotTable';
import { parseAtlas, parseShot, type ShotPosition } from '../src/lib/shotText';
import { instantOf, nightsBetween } from '../src/lib/shotTime';
import { voteShots } from '../src/lib/shotVote';
import { from, gold, order, place, reopened, rs, state, upload, type Image } from './mt5';

/* Eksik ya da çelişen kanıt kesin sonuç sayılmaz: sorulur, tam bilgi gelince kendiliğinden düzelir. Sayılar uydurmadır */

const net = (list: readonly Trade[]) => Math.round(rs(list).reduce((s, r) => s + r, 0) * 10) / 10;
/** Görünen satırlar: sonucu, neden sorulduğu */
const rows = (list: Trade[], images: Image[]) => upload(list, images).drafts.map((d) => [d.r, d.suspect]);
const flip = (p: ShotPosition): ShotPosition => { const at = (v: number | null) => v && Number((2 * p.entry - v).toFixed(5)); return { ...p, type: 'SHORT', exit: at(p.exit)!, stop: at(p.stop), target: at(p.target) }; };

/* ---------- 1. Eksik gider ---------- */

/** Brüt kârda, giderleriyle zararda; ikisi birlikte -0.7R */
const XAU = gold({ lots: 0.1, exit: 3600.3, stop: 3599.2, target: 3650, profit: 3, swap: -5.2, fees: -0.8, openedAt: '2026-12-29T10:01:01' });
const EUR = gold({ symbol: 'EURUSD', lots: 0.1, entry: 1.1, exit: 1.1002, stop: 1.0994, target: 1.105, profit: 2, swap: -3.2, fees: -0.4, ticket: '1313111', openedAt: '2026-12-28T10:01:01', closedAt: '2026-12-29T11:01:01' });
const BOTH = [[XAU, EUR], [flip(XAU), flip(EUR)]];
const without = (key: 'swap' | 'fees', list: readonly ShotPosition[]) => list.map((p) => ({ ...p, [key]: null }));

test('Bir gideri okunamayan satır kendiliğinden kaydedilmez; tam ekran gelince net tutar bir kez düşülür', () => {
  for (const full of BOTH) for (const key of ['fees', 'swap'] as const) {
    const part = without(key, full);
    const { list, asked, drafts } = upload([], [part]);
    assert.deepEqual([list, asked.length, drafts.map((d) => d.suspect)], [[], 2, ['cost', 'cost']], key);
    // Görünen gider sonuçtadır: swap tek başına kârı aşıyorsa satır zarar yazar
    assert.deepEqual(drafts.map((d) => d.r), key === 'fees' ? [-0.3, -0.2] : [0.3, 0.3]);
    const whole = from([full]);
    assert.deepEqual([net(whole), whole.map((t) => t.fill!.net)], [-0.7, [-3, -1.6]]);
    for (const images of [[part, full], [full, part]]) assert.deepEqual(state(from(images)), state(whole));
    // Sıfır yazan gider okunmuştur
    const free = full.map((p) => ({ ...p, swap: 0, fees: 0 }));
    assert.deepEqual([from([free]).map((t) => t.rr), rows([], [free])], [[0.4, 0.3], [[0.4, null], [0.3, null]]]);
  }
});

test('Eksik iki ekran birbirini tamamlar: aynı turda da, ayrı turlarda da, hangi sırayla gelirse gelsin', () => {
  for (const full of BOTH) {
    const whole = state(from([full]));
    for (const [one, two] of [['fees', 'swap'], ['swap', 'fees']] as const) {
      assert.deepEqual(state(from([without(one, full), without(two, full)])), whole);
      // İlk ekranda kullanıcı satırları seçmiş; uygulama kapanıp açılmış
      const first = reopened(upload([], [without(one, full)], { all: true }).list);
      assert.deepEqual(first.map((t) => [t.fill!.net, t.fill![two], t.fill![one]]), full.map((p) => [undefined, p[two]!, undefined]));
      const then = upload(first, [without(two, full)]);
      assert.deepEqual([then.patched, then.added, state(then.list)], [2, 0, whole], `${one} → ${two}`);
      // Aynı eksik ekran yeniden: değişiklik yok
      assert.deepEqual(upload(first, [without(one, full)]).patched, 0);
    }
    // Tam kayıt eksik ekranla geriye gitmez, sorulmaz da
    const done = from([full]);
    for (const key of ['fees', 'swap'] as const) assert.deepEqual([upload(done, [without(key, full)]).list, upload(done, [without(key, full)]).drafts.map(needsLook)], [done, [false, false]]);
  }
});

test('Çelişen gider sessizce yazılmaz: aynı turda da, kayıttakinden başka çıkınca da sorulur', () => {
  // Eksisi okunamamış swap: kaçıncı görüntüde olursa olsun gideri çok olan yazar, sorulur
  const other = { ...XAU, swap: 5.2 };
  for (const images of [[[XAU], [other]], [[other], [XAU]], [[other], [other], [XAU]], [[XAU], [XAU], [other]]]) assert.deepEqual(upload([], images).drafts.map((d) => [d.r, d.suspect, d.fill.net]), [[-0.4, 'cost', -3]]);
  // Seçilerek kaydedilen, aynı görüntüler ya da tekleri yeniden yüklenince değişmez, sorulmaz
  const chosen = upload([], [[XAU], [other]], { all: true }).list;
  for (const images of [[[XAU], [other]], [[other]], [[XAU], [other], [XAU], [other]]]) assert.deepEqual([upload(chosen, images).list, upload(chosen, images).drafts.map(needsLook)], [chosen, [false]]);
  // Kuruş farkı çelişki değildir; İşlemler'de her satır ayrı yuvarlanır, toplamı birkaç kuruş kayabilir
  assert.deepEqual(upload([], [[XAU], [{ ...XAU, swap: -5.21 }]]).drafts.map((d) => d.suspect), [null]);
  const [kept] = upload([], [without('fees', [XAU])], { all: true }).list;
  // Eksik kaydı tamamlayan görüntüler kendi aralarında çelişiyorsa
  assert.deepEqual([upload([kept], [[XAU], [other]]).patched, upload([kept], [[XAU], [other]]).drafts.map((d) => d.suspect)], [0, ['cost']]);
  const more = { ...XAU, swap: -6.8 };
  const asked = upload([kept], [[more]]);
  assert.deepEqual([asked.patched, asked.list, asked.drafts.map((d) => d.suspect)], [0, [kept], ['cost']]);
  assert.deepEqual(upload([kept], [[more]], { all: true }).list.map((t) => [t.rr, t.fill!.net, t.fill!.swap]), [[-0.6, -4.6, undefined]]);
  assert.deepEqual(upload([kept], [without('fees', [more])], { all: true }).list.map((t) => [t.rr, t.fill!.net, t.fill!.swap]), [[-0.5, undefined, -6.8]]);
  // Sonucu değiştirmeyen eksik (hedef) sorulmadan tamamlanır
  const [bare] = upload([], [without('fees', [{ ...XAU, target: null }])], { all: true }).list;
  const aimed = upload([bare], [without('fees', [XAU])]);
  assert.deepEqual([aimed.patched, aimed.list[0].rr, aimed.list[0].fill!.target], [1, -0.3, 3650]);
});

test('Ayrıntısı kapalı satır: fiyatın gittiği yer giderlerin geri alabileceğinden çoksa sonuç fiyattandır, azsa sorulur', () => {
  const blind = (p: ShotPosition) => ({ ...p, swap: null, fees: null });
  assert.deepEqual(rows([], [[blind(XAU), blind(EUR)]]), [[0.4, 'cost'], [0.3, 'cost']]);
  // Aynı gün kapanan: bir pip sorulur, üç pip sorulmaz. Gece taşınan için üç pip de azdır
  const pips = (n: number, openedAt: string) => blind({ ...EUR, exit: Number((1.1 + n / 10_000).toFixed(5)), profit: n, stop: 1.0998, openedAt });
  assert.deepEqual([1, 3].map((n) => rows([], [[pips(n, '2026-12-29T09:01:01')]])), [[[0.5, 'cost']], [[1.5, null]]]);
  assert.deepEqual([3, 9].map((n) => rows([], [[pips(n, '2026-12-28T20:01:01')]])), [[[1.5, 'cost']], [[4.5, null]]]);
  // Gece sunucunun gün dönümünde, New York 17:00'de işler: takvim gününde değil
  const nights = (open: string, close: string) => nightsBetween(instantOf(open, 'mt5')!, instantOf(close, 'mt5')!);
  assert.deepEqual([nights('2026-12-29T23:30:00', '2026-12-30T00:30:00'), nights('2026-12-29T06:30:00', '2026-12-29T08:00:00'), nights('2026-12-24T12:00:00', '2026-12-29T12:00:00')], [1, 0, 5]);
  // Zararı giderler kazanca çeviremez; gideri hiç yazmayan tabloda sonuç hep fiyattandır
  assert.deepEqual(rows([], [[blind({ ...XAU, exit: 3599.9, profit: -1 })]]), [[-0.1, null]]);
  assert.deepEqual(rows([], [[{ ...blind(XAU), zone: 'table', profit: null, priced: true }]]), [[0.4, null]]);
});

test('Gideri eksik kaydedilmiş işlem: elle yazılan sonuç durur, ilk stop belirsiz sonucu kendiliğinden değiştirmez, bölünmüş giriş tam bilgiyle düzelir', () => {
  const part = without('fees', [XAU]);
  const opened = { legs: [order(XAU, 3598)] };
  const [kept] = upload([], [part], { all: true }).list;
  // Elle yazılan: giderler eklenir, sonuç değişmez
  const { auto: _a, ...fill } = kept.fill!;
  const typed = { ...kept, rr: 0.9, status: 'WIN', fill } as Trade;
  assert.deepEqual(upload([typed], [[XAU]]).list.map((t) => [t.rr, t.fill!.net]), [[0.9, -3]]);
  // İlk stop risk hesabını değiştirir ama komisyon hâlâ bilinmiyor: sorulur. Tam ekranla birlikte gelirse sorulmaz
  assert.deepEqual(upload([kept], [opened]).drafts.map((d) => [d.existing?.id, d.suspect]), [[kept.id, 'cost']]);
  const done = upload([kept], [[XAU], opened]);
  assert.deepEqual([done.patched, state(done.list)], [1, state(from([[XAU], opened]))]);
  // Riski iki girişe bölünmüş işlem
  const two = { ...XAU, ticket: '1313121', openedAt: '2026-12-29T10:05:41', lots: 0.2, profit: 6, swap: -10.4, fees: -1.6 };
  const split = upload([], [without('swap', [XAU, two])], { all: true }).list;
  const after = upload(split, [[XAU, two]]).list;
  assert.deepEqual([ideasOf(after).length, rs(after), state(after)], [1, [-0.4], state(from([[XAU, two]]))]);
});

/* ---------- 2. Çelişen emir ---------- */

const A = gold({});
/** Başka hesapta aynı numarayı almış, aynı fiyattan iki saat sonra açılmış işlem */
const B = gold({ openedAt: '2026-12-30T12:11:21', closedAt: '2026-12-30T13:11:21', exit: 3590, profit: -40 });
const E = order(A, 3580);
/** Sunucusunun saati fiyattan bir saat başka bulunmuş hali: satır aynı saati yazar, gerçek anları ileridedir */
const MOVED: ShotPosition = { ...A, priced: true, at: { open: Date.UTC(2026, 11, 30, 9, 1, 1), close: Date.UTC(2026, 11, 30, 10, 1, 1) } };
const G = gold({ symbol: 'GBPUSD', entry: 1.26, exit: 1.263, stop: 1.259, profit: 12 });
const sheet = (...legs: ShotLeg[]): Image => ({ legs });

test('Bilinen başka paritenin, kapanıştan sonra verilmiş ya da numarası başka emir kendiliğinden bağlanmaz', () => {
  const own = order(G, 1.258);
  const cases: [string, ShotLeg, boolean][] = [
    ['kendi emri', own, true], ['fiyatını yazmayan kendi emri', { ...own, price: null }, true], ['adında broker eki', { ...own, symbol: 'GBPUSD.r' }, true],
    ['başka parite', { ...own, symbol: 'EURUSD', price: null, stop: 1.099 }, false], ['kapanıştan sonra', { ...own, at: '2026-12-30T12:01:01' }, false], ['kapanıştan sonra, tam saat değil', { ...own, at: '2026-12-30T12:07:19' }, false],
    ['numarası uzak', { ...own, id: '2413101' }, false], ['numarası yakın', { ...own, id: '1313102' }, false], ['numarası uzak, fiyatı yazmıyor', { ...own, id: '2413101', price: null }, false],
  ];
  const stored = from([[G]]);
  for (const [name, leg, binds] of cases) {
    const want = binds ? [1.5, 1.258] : [3, undefined];
    for (const list of [upload(stored, [sheet(leg)]).list, from([[G], sheet(leg)]), from([sheet(leg), [G]])]) assert.deepEqual([list.length, list[0].rr, list[0].fill!.first?.stop], [1, ...want], name);
  }
  // Numarası başka ama her şeyi tutan emir: hangi numara olduğu yazar, istenirse bağlanır
  const far = { ...own, id: '2413101' };
  const [d] = upload(stored, [sheet(far)]).drafts;
  assert.deepEqual([needsLook(d), d.clash?.why, d.clash?.with.ticket], [true, 'order', '2413101']);
  assert.equal(upload(stored, [sheet(far)], { all: true }).list[0].rr, 1.5);
  assert.deepEqual([far, { ...far, stop: null }].map((leg) => upload([], [[G], sheet(leg)]).drafts.map((x) => x.odd?.ticket)), [['2413101'], [undefined]]);
  // Kapanışından sonraki emir, tam saat farkıyla sunucunun saati başka bulunmuş olabilir: sorulur, istenirse bekleyen emir sayılmadan yazılır. O da
  // olamayacak bir andaysa hiç önerilmez
  assert.deepEqual(upload(stored, [sheet({ ...own, at: '2026-12-30T12:01:01' })], { all: true }).list[0].fill!.first, { stop: 1.258 });
  assert.deepEqual(['2026-12-30T12:01:01', '2026-12-30T12:07:19'].map((at) => upload(stored, [sheet({ ...own, at })]).drafts.map((x) => x.clash?.why)), [['order'], []]);
  // Fiyatı o paritenin olamayacak ad yanlış okunmuştur: numarası, anı, fiyatı ve lotu tutuyorsa kendi emridir
  for (const list of [from([[A]], [sheet({ ...order(A, 3580), symbol: 'AUDUSD' })]), from([[A], sheet({ ...order(A, 3580), symbol: 'AUDUSD' })])]) assert.equal(list[0].rr, 1.5);
});

const NOW = Date.UTC(2028, 2, 10, 12);
const read = (text: string) => voteShots([parseShot(text, NOW)]).result;
const shown = (text: string): Image => { const r = read(text); return r.legs ? { legs: r.legs } : r.positions; };

test('Gerçekleşmeyen emir ilk stopu değiştirmez; bir kısmı gerçekleşen değiştirir', () => {
  const sheetOf = (lots: string, state: string) => shown(`XAUUSD, buy limit 2026.12.30 10:01:01\n${lots} at 3600.00 ${state}\n#1313101\nS/L: 3580.00`);
  const stored = from([[A]]);
  const cases: [string, string, boolean][] = [
    ['0.00 / 0.04', 'Rejected', false], ['0.04 / 0.04', 'Rejected', false], ['0.10 / 0.04', 'Rejected', false], ['0.04 / 0.00', 'Canceled', false], ['0.04 / 0.04', 'Canceled', false], ['0.04 / 0.00', 'Expired', false], ['0.04 / 0.04', 'Placed', false], ['0.00 / 0.04', '', false],
    ['0.04 / 0.04', 'Filled', true], ['0.10 / 0.04', 'Partial', true], ['0.10 / 0.04', 'Canceled', true],
    // Türkçe harfler, büyük küçük harf ve okuyucunun benzeriyle yazdıkları aynı durumdur
    ...['İptal edildi', 'iptal edildi', 'İPTAL EDİLDİ', 'IPTAL EDILDI', 'lptal edildi', 'Süresi doldu', 'süresi doldu', 'SÜRESİ DOLDU', 'Suresi doldu', 'Siiresi doldu', 'SURES/ DOLDU', 'Reddedildi', 'REDDEDİLDİ', 'EXPİRED', 'CANCELED', 'Cancelled', 'REJECTED', 'PLACED'].map((x): [string, string, boolean] => ['0.04 / 0.04', x, false]),
    ...['İptal edildi', 'Süresi doldu'].map((x): [string, string, boolean] => ['0.04 / 0.00', x, false]),
    ...['İptal edildi', 'SÜRESİ DOLDU', 'EXPİRED', 'PARTİAL', 'Kısmen gerçekleşti'].map((x): [string, string, boolean] => ['0.10 / 0.04', x, true]),
    ...['FİLLED', 'Gerçekleşti', 'GERÇEKLEŞTİ', 'Doldu'].map((x): [string, string, boolean] => ['0.04 / 0.04', x, true]),
  ];
  for (const [lots, state, filled] of cases) for (const list of [upload(stored, [sheetOf(lots, state)]).list, from([[A], sheetOf(lots, state)])]) assert.deepEqual([list[0].rr, list[0].fill!.first?.stop], filled ? [1.5, 3580] : [3, undefined], `${lots} ${state}`);
  // Masaüstü listesi
  const desk = (lots: string, state: string) => read(`2027.03.02 15:10:00 EURUSD 10000001 sell ${lots} 1.20500 1.20560 1.20320 2027.03.02 15:10:00 ${state}`).legs!.map((l) => l.lots);
  assert.deepEqual([desk('1 / 1', 'filled'), desk('1 / 1', 'rejected'), desk('1 / 0', 'canceled'), desk('1 / 0.4', 'canceled')], [[1], [0], [0], [0.4]]);
  assert.deepEqual(['İptal edildi', 'SÜRESİ DOLDU', 'Siiresi doldu', 'EXPİRED', 'Gerçekleşti'].map((x) => desk('1 / 1', x)), [[0], [0], [0], [0], [1]]);
  // Tek lot yazan listede gerçekleştiğini durumu söyler
  assert.deepEqual(['filled', 'FİLLED', 'Gerçekleşti', 'Kısmen gerçekleşti', 'Süresi doldu', 'İptal edildi', 'rejected'].map((x) => desk('1', x)), [[1], [1], [1], [0], [0], [0], [0]]);
});

const both = (list: readonly Trade[]) => [A, B].map((p) => { const t = list.find((x) => x.fill!.exit === p.exit); return t && [t.rr, t.fill!.first?.stop]; });
const RIGHT = [[1.5, 3580], [-1, undefined]];

test('Bekleyen sanılıp başka işleme bağlanan emir, kendi pozisyonu görülünce onundur: öteki işlemin ilk stopu kalkar', () => {
  const early = from([[B]], [sheet(E)]);
  // B tek başınayken emrin bekleyen bir emir olmadığı bilinemez
  assert.deepEqual(both(early), [undefined, [-0.5, 3580]]);
  for (const list of [early, reopened(early)]) for (const images of [[[A]], [[A], sheet(E)], [sheet(E), [A]], [[A], [B]], [[B], sheet(E), [A]]] as Image[][]) {
    const { list: done, added, patched, drafts } = upload(list, images);
    assert.deepEqual([added, patched, both(done), net(done), drafts.find((d) => d.existing)?.unlent], [1, 1, RIGHT, 0.5, true], JSON.stringify(images.length));
    for (const again of [[sheet(E)], [[A]], [[B]], [[A], [B], sheet(E)]] as Image[][]) assert.deepEqual([upload(reopened(done), again).patched, state(upload(reopened(done), again).list)], [0, state(done)]);
  }
  // Numarası okunamasa da tam o anda, o fiyattan ve lotla açılan odur
  for (const images of [[[{ ...A, ticket: null }]], [[{ ...A, ticket: null }], sheet(E)]] as Image[][]) assert.deepEqual(both(upload(early, images).list), RIGHT);
  // Elle yazılan sonuç durur, yalnızca ilk stop kalkar
  const typed = early.map((t) => { const { auto: _a, ...fill } = t.fill!; return { ...t, rr: -0.8, fill } as Trade; });
  assert.deepEqual(both(upload(typed, [[A]]).list), [[1.5, 3580], [-0.8, undefined]]);
  // B öteki hesap türündeyse kendiliğinden değişmez, sorulur
  const demo = upload(upload([], [[B]], { kind: 'DEMO' }).list, [sheet(E)], { kind: 'DEMO' }).list;
  const prop = upload(demo, [[A]], { kind: 'PROP' as AccountCategory });
  assert.deepEqual([both(prop.list), prop.drafts.filter((d) => d.existing).map((d) => d.clash?.why)], [[[1.5, 3580], [-0.5, 3580]], ['pool']]);
});

test('Gerçek bekleyen emir kaydında kalır; işlemin anını tutan kendi emri sonradan gelirse onun yerine geçer', () => {
  const waiting: ShotLeg = { ...E, at: '2026-12-30T08:15:09' };
  const held = from([[A]], [sheet(waiting)]);
  assert.deepEqual([held[0].rr, held[0].fill!.first], [1.5, { stop: 3580, at: Date.UTC(2026, 11, 30, 6, 15, 9) }]);
  // Başka anda açılmış aynı numaralı işlem emri almaz, aynı dakikada açılsa da; fiyatı ya da lotu başka olan da
  const far = gold({ openedAt: '2026-12-30T09:05:05', closedAt: '2026-12-30T09:35:05' });
  for (const p of [far, { ...far, openedAt: '2026-12-30T08:15:41' }, { ...far, openedAt: '2026-12-30T08:15:09', entry: 3612, exit: 3642, stop: 3602 }, { ...far, openedAt: '2026-12-30T08:15:09', lots: 0.07, profit: 210 }]) {
    const { list } = upload(held, [[p]], { all: true });
    assert.deepEqual(list.find((t) => t.id === held[0].id)!.fill!.first?.stop, 3580);
  }
  // Kendi emri okununca bekleyeninki kalkar, sorulmaz; kendi emri stopsuzsa ilk stop yine bilinmez, risk kapanıştaki stoptandır
  for (const [levels, rr, first] of [[[3585, null], 2, { stop: 3585 }], [[null, 3650], 3, { target: 3650 }], [[null, null], 3, undefined]] as [[number | null, number | null], number, object | undefined][]) {
    const mine = sheet(order(A, ...levels));
    for (const images of [[mine], [[A], mine], [mine, [A]]] as Image[][]) {
      const own = upload(held, images);
      assert.deepEqual([own.patched, own.list.length, own.list[0].rr, own.list[0].fill!.first], [1, 1, rr, first]);
      assert.equal(upload(reopened(own.list), images).patched, 0);
    }
  }
  // Lotu çelişen ya da yine önceden verilmiş görünen emir bekleyeninkinin yerine kendiliğinden geçmez
  for (const [odd, why] of [[{ ...order(A, 3585), lots: 0.02 }, []], [{ ...waiting, stop: 3570 }, ['first']]] as const) {
    const { patched, list, drafts } = upload(held, [sheet(odd)]);
    assert.deepEqual([patched, list, drafts.map((d) => d.clash?.why)], [0, held, why]);
  }
  // Aynı stopu söyleyen kendi emri kesinleştirir: sonradan görülen işlem onu geri alamaz
  const sure = upload(held, [sheet(E)]).list;
  assert.deepEqual([sure[0].fill!.first, upload(sure, [[{ ...far, openedAt: '2026-12-30T08:15:09' }]], { all: true }).list.find((t) => t.id === held[0].id)!.fill!.first], [{ stop: 3580 }, { stop: 3580 }]);
});

test('Sunucu saati fiyattan başka bulunduysa emirler de o kadar kayar', () => {
  const drafts = (leg: ShotLeg) => toDrafts([MOVED], [], ['XAUUSD'], gather([{ positions: [], lost: [], view: 'orders', legs: [leg] }]).orders, 'PROP').map((d) => [d.r, d.fill.openedAt, d.fill.first]);
  assert.deepEqual(drafts(E), [[1.5, MOVED.at!.open, { stop: 3580 }]]);
  assert.deepEqual(drafts({ ...E, at: '2026-12-30T11:01:01' }), [[3, MOVED.at!.open, undefined]]);
  // Açılışı kesik satır, açılışını emirden gerçek anıyla alır
  const cut = toDrafts([{ ...MOVED, openedAt: null, ticket: null, at: { open: MOVED.at!.close, close: MOVED.at!.close } }], [], ['XAUUSD'], gather([{ positions: [], lost: [], view: 'orders', legs: [E] }]).orders, 'PROP');
  assert.deepEqual(cut.map((d) => d.fill.openedAt), [MOVED.at!.open]);
});

/* ---------- 3. Tarih ---------- */

test('Takvimde olmayan gün başka güne kaydırılmaz; kapanışından sonra açılmış görünen işlem kendiliğinden kaydedilmez', () => {
  const text = (close: string, open: string) => `XAUUSD, buy 0.04 120.00\n3600.00 → 3630.00 ${close}\n${open} #1313101\nS/L: 3590.00\nSwap: 0.00\nCommission: 0.00`;
  const good = upload([], [shown(text('2026.12.30 11:01:01', '2026.12.30 10:01:01'))]);
  assert.deepEqual([good.added, good.list[0].rr, good.list[0].fill!.openedAt], [1, 3, Date.UTC(2026, 11, 30, 8, 1, 1)]);
  // Kapanışı açılışından önce
  for (const [close, open] of [['2026.12.30 09:01:01', '2026.12.30 10:01:01'], ['2026.12.30 11:01:01', '2026.12.31 11:01:01']]) {
    const { added, drafts } = upload([], [shown(text(close, open))]);
    assert.deepEqual([added, drafts.map((d) => [d.suspect, d.trade.entryNy, d.fill.openedAt])], [0, [['time', undefined, undefined]]], close);
  }
  // Android düzeni: fiyat hizmeti iki saati de doğrulasa önceki güne kaydırılmaz, sorulur
  const [back] = read('XAUUSD, buy 0.04 2026.12.30 09:01:01\n3 600.00 → 3 630.00 120.00\n#1313101 Açılış: 2026.12.30 10:01:01\nS/L: 3 590.00 Swap: 0.00\nT/P: — Komisyon: 0.00').positions;
  const seen = priced([back], { rows: [{ open: [0, 0], close: [0, 0], at: { open: null, close: null } }], moved: false });
  for (const rows of [[back], seen]) assert.deepEqual([rows[0].openedAt, upload([], [rows]).drafts.map((d) => [d.suspect, d.trade.entryNy])], ['2026-12-30T10:01:01', [['time', undefined]]]);
  // Kapanış günü yok: satır okunamamıştır. Açılış günü yok: giriş saati bilinmez
  assert.deepEqual([read(text('2027.02.30 11:01:01', '2027.02.30 10:01:01')).positions.length, read(text('2027.02.30 11:01:01', '2027.02.30 10:01:01')).lost.length], [0, 1]);
  const open = upload([], [shown(text('2027.03.02 11:01:01', '2027.02.29 10:01:01'))]);
  assert.deepEqual([open.added, open.drafts.map((d) => d.trade.entryNy)], [0, [undefined]]);
  // Artık yıl, gece taşınan pozisyon ve saniyesi yazmayan kapanış geçerlidir
  for (const [close, start] of [['2028.02.29 11:01:01', '2028.02.29 10:01:01'], ['2026.12.30 11:01:01', '2026.12.28 22:59:58'], ['2026.12.30 10:01', '2026.12.30 10:01:31']]) assert.equal(upload([], [shown(text(close, start))]).added, 1, close);
  // Öteki platformların tabloları
  const hub = (day: string) => parseShot(`XAUUSD (Sell) ${day} 13:20 ${day} 14:52 $4,120.5 $4,135.61 0.03 -$0.24 $0 -$45.57`, Date.UTC(2027, 2, 10)).positions.length;
  assert.deepEqual([hub('28.02.27'), hub('30.02.27')], [1, 0]);
  const atlas = (open: string, close: string) => { const r = parseAtlas(`Sell 0.5 1.20500 1.20596 ${open} · 15:10:00 UTC ${close} · 16:40:00 UTC — -$2.50 $0.00 $0.00 -$50.50\n1.20596`, Date.UTC(2027, 2, 10)); return [r.positions.map((p) => [p.openedAt, p.unsure]), r.lost.length]; };
  assert.deepEqual([atlas('Feb 25', 'Feb 25'), atlas('Feb 30', 'Feb 30'), atlas('Feb 30', 'Mar 2')], [[[['2027-02-25T15:10:00', undefined]], 0], [[], 1], [[['2027-03-02T15:10:00', 'price']], 0]]);
  const table = (day: string) => { const r = parseTable(`EURUSD Buy 1.08510 1.08790 ${day} 14:20:45 ${day} 15:20:45`, Date.UTC(2027, 2, 10)); return [r.rows.length, r.lost.length]; };
  assert.deepEqual([table('2027-02-28'), table('2027-02-30')], [[1, 0], [0, 1]]);
});

/* ---------- 4. Kısmi kapanış ---------- */

const first = gold({ exit: 3610, profit: 40 });
const second = gold({ exit: 3620, profit: 80, closedAt: '2026-12-30T11:02:02' });
const deal = (o: Partial<ShotLeg>): ShotLeg => ({ view: 'deals', symbol: 'XAUUSD', side: 'sell', dir: 'out', lots: 0.04, price: 3610, at: A.closedAt, profit: 40, swap: 0, fees: 0, stop: null, target: null, id: '2345112', order: '1313102', position: '1313101', by: null, level: null, place, ...o });
const LEGS = [deal({ side: 'buy', dir: 'in', lots: 0.08, price: 3600, at: A.openedAt!, profit: 0, stop: 3590, id: '2345111', order: '1313101' }), deal({}), deal({ price: 3620, at: second.closedAt, profit: 80, id: '2345113', order: '1313103' })];
const DEALS = sheet(...LEGS);
/** Tek karar, lot, çıkış, net */
const whole = (list: readonly Trade[]) => [rs(list), list.map((t) => [t.fill!.lots, t.fill!.exit, t.fill!.net])];
const WHOLE = [[1.5], [[0.08, 3615, 120]]];

test('Aynı pozisyonun iki ayrı kapanışı kaybolmaz ve iki kez sayılmaz: aynı ekranda, ayrı görüntülerde, kutuda, İşlemler dökümüyle', () => {
  const box = (p: ShotPosition): ShotPosition => ({ ...p, box: true });
  const ways: Image[][] = [
    [[first, second]], [[second, first]], [[first], [second]], [[second], [first]], [[box(first), box(second)]], [[box(second), box(first)]], [DEALS],
    [[first], [second], DEALS], [DEALS, [first, second]], [[first], DEALS], [DEALS, [second]], [[first, second], [first, second]], [[first], [second], [second], [first]],
  ];
  for (const [i, images] of ways.entries()) {
    const list = from(images);
    assert.deepEqual(whole(list), WHOLE, `yol ${i}`);
    assert.deepEqual([upload(reopened(list), images).patched, upload(reopened(list), images).added], [0, 0], `yeniden, yol ${i}`);
  }
  // İşlemler'in her satırı kuruşa ayrı yuvarlanır: toplamının birkaç kuruş kayması gider çelişkisi değildir
  const all = gold({ lots: 0.08, exit: 3615, profit: 120, fees: -1.25, closedAt: second.closedAt });
  const split = (last: number) => sheet(...LEGS.map((l, i) => ({ ...l, fees: [-0.63, -0.32, last][i] })));
  assert.deepEqual([-0.32, -0.45].map((last) => upload([], [[all], split(last)]).drafts.map((d) => [d.suspect, d.fill.net])), [[[null, 118.75]], [['cost', 118.6]]]);
  // Her kapanış o andaki stopu yazar: başlangıçtakine en yakını ilk kapananınki. İşlemler kapanış stopunu yazmazsa da ondan alınır
  const moved = { ...second, stop: 3596, target: 3640 };
  for (const images of [[[first, moved]], [[moved], [first]], [sheet(...LEGS.map((l) => ({ ...l, stop: null }))), [moved], [first]]]) assert.deepEqual(from(images).map((t) => [t.rr, t.fill!.stop, t.fill!.target]), [[1.5, 3590, 3640]]);
  // Emir fiyatını yazmasa da bütünün lotunu yazar: parçaları ayrı ayrı görünen ya da kayıtlı pozisyonundur. Toplamları tutmuyorsa sorulur
  const opener = (lots: number) => sheet({ ...order(gold({ lots }), 3585), price: null });
  for (const images of [[[first, second], opener(0.08)], [[second], opener(0.08), [first]]]) assert.deepEqual(from(images).map((t) => [t.rr, t.fill!.lots, t.fill!.first]), [[1, 0.08, { stop: 3585 }]]);
  // Birkaç saniye arayla, aynı fiyattan iki kapanış yan yana
  assert.deepEqual(from([[first, { ...first, closedAt: '2026-12-30T11:01:06' }], opener(0.08)]).map((t) => [t.rr, t.fill!.lots]), [[0.7, 0.08]]);
  const apart = upload(from([[first]]), [[second], [first]]).list;
  assert.deepEqual([apart.length, rs(upload(apart, [opener(0.08)]).list), upload(apart, [opener(0.09)]).patched], [2, [1], 0]);
  // Kaydı kendi satırıyla (saati fiyattan başka bulunmuş olsa da), başka hesabın aynı numaralı işlemi onunla toplanmaz
  assert.deepEqual(rs(upload(from([[first, second]]), [[first, second], opener(0.08)]).list), [1]);
  assert.deepEqual(upload(from([[MOVED]]), [[A], sheet(E)]).list.map((t) => [t.rr, t.fill!.first]), [[1.5, { stop: 3580 }]]);
  assert.deepEqual(both(from([[A], [B], sheet({ ...E, price: null })])), RIGHT);
  // İşlemler'in kapanışlarından hiçbirini (an, fiyat, lot) tutmayan satır onun parçası değildir: ne birlikte sayılır ne sessizce atılır
  for (const odd of [{ exit: 3612, profit: 48 }, { closedAt: '2026-12-30T11:05:05' }, { lots: 0.03, profit: 30 }]) assert.deepEqual(upload([], [DEALS, [{ ...first, ...odd }]]).drafts.map(needsLook), [true]);
  // Kâr / zararı okunamayan satırla sayıları tutmayan satır bir şeyi kanıtlamaz: ikisinden biri sessizce atılmaz
  for (const images of [[[first], [{ ...second, profit: null }]], [[{ ...second, profit: null }], [first]]]) assert.deepEqual(upload([], images).drafts.map(needsLook), [true]);
  // Aynı fiyattan ikinci kapanış: saatinin birden çok hanesi başkadır. Tek hanesi başkaysa aynı satırın yanlış okunmuş halidir
  const later = (closedAt: string) => ({ ...first, closedAt: `2026-12-30T${closedAt}` });
  for (const at of ['11:02:02', '12:31:01', '11:02:10']) for (const images of [[[first], [later(at)]], [[later(at)], [first]], [[first, later(at)]]]) assert.deepEqual(whole(from(images)), [[1], [[0.08, 3610, 80]]], at);
  for (const at of ['11:01:07', '11:01:31', '11:07:01', '14:01:01']) for (const images of [[[first], [later(at)]], [[later(at)], [first]]]) assert.deepEqual(whole(from(images)), [[1], [[0.04, 3610, 40]]], at);
  assert.deepEqual([later('11:02:02'), later('11:07:01')].map((p) => upload(from([[first]]), [[p]]).asked.length), [1, 0]);
  // Saniyesi yazmayan kapanış dakikasıyla karşılaştırılır
  assert.deepEqual(['11:23:00', '11:24:00'].map((at) => whole(from([[later('11:03:07')], [later(at)]]))[1]), [[[0.04, 3610, 40]], [[0.08, 3610, 80]]]);
  // Sayıları tutmayan hali yanlış okumadır: tutan geçerlidir
  assert.deepEqual(whole(from([[first], [{ ...first, exit: 3670, closedAt: '2026-12-30T11:07:01' }]])), [[1], [[0.04, 3610, 40]]]);
});

test('Sonraki kapanış daha büyükse bütünü de olabilir: toplanmaz, küçüğü sorulur; yan yana görünüyorlarsa iki parçadır', () => {
  const all = gold({ lots: 0.08, exit: 3615, profit: 120, closedAt: second.closedAt });
  for (const images of [[[first], [all]], [[all], [first]]]) {
    const { list, drafts } = upload([], images);
    assert.deepEqual([whole(list), drafts.filter(needsLook).map((d) => [d.fill.lots, d.clash?.why, d.clash?.with.lots])], [WHOLE, [[0.04, 'part', 0.08]]]);
  }
  assert.deepEqual(upload([], [[first, all]]).drafts.map((d) => d.fill.lots), [0.12]);
  // Kayıtlı parçanın yanında duran öteki kapanış eklenir, ikisi tek karardır; tek başına gelirse sorulur
  const half = from([[first]]);
  for (const images of [[[second]], [without('fees', [second])]]) assert.deepEqual([upload(half, images).added, upload(half, images).patched, upload(half, images).asked.length], [0, 0, 1]);
  for (const images of [[[first, second]], [[first], [second]]]) {
    const { list, added, patched } = upload(half, images);
    assert.deepEqual([added, patched, list.length, ideasOf(list).length, rs(list)], [1, 0, 2, 1, [1.5]]);
  }
  assert.ok(upload(half, [[first], [all]]).drafts.some((d) => needsLook(d) && !fillPatch(d)));
});
