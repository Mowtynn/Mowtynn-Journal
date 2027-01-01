import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { ideasOf } from '../src/lib/ideas';
import { guessR, needsLook, signOf } from '../src/lib/shotImport';
import type { ShotLeg } from '../src/lib/shotMt5';
import type { ShotPosition } from '../src/lib/shotText';
import { from, gold, order, reopened, rs, state, upload } from './mt5';

/*
 * İki kural: sonuç, bilgiler birlikte de gelse ayrı ayrı da gelse net tutarın ilk riske oranıdır; numarası tutsa da anı, fiyatı ya da lotu
 * çelişen emir kayda sessizce bağlanmaz. Sayılar uydurma
 */

/* ---------- net zarar kazanca dönmez ---------- */

/** Fiyat kârda kapanmış, gece maliyeti ile komisyon tutarı zarara çevirmiş: pozisyon, emirdeki ilk stop, birlikte yüklenince çıkan sonuç */
const COSTLY: [ShotPosition, number, number, Trade['status']][] = [
  // -3 dolar / 8 dolar
  [gold({ exit: 3600.3, lots: 0.1, stop: 3599, profit: 3, swap: -5.2, fees: -0.8, ticket: '1313151', openedAt: '2026-12-29T13:15:22', closedAt: '2026-12-30T09:20:22' }), 3599.2, -0.4, 'LOSS'],
  // -1.60 dolar / 6 dolar
  [gold({ symbol: 'EURUSD', entry: 1.1, exit: 1.1002, lots: 0.1, stop: 1.0992, profit: 2, swap: -3.2, fees: -0.4, ticket: '1313161', openedAt: '2026-12-28T13:15:22', closedAt: '2026-12-31T09:20:22' }), 1.0994, -0.3, 'LOSS'],
  // Lot başına puan 1 dolar: -3 dolar / 40 dolar
  [gold({ symbol: 'NAS100', entry: 24500, exit: 24507, lots: 1, stop: 24480, profit: 7, swap: -10, ticket: '1313171', openedAt: '2026-12-29T13:15:22', closedAt: '2026-12-30T09:20:22' }), 24460, -0.1, 'BREAKEVEN'],
];
/** Aynı işlemin short hali */
const short = (p: ShotPosition): ShotPosition => ({ ...p, type: 'SHORT', exit: Number((2 * p.entry - p.exit).toFixed(5)), stop: p.stop && Number((2 * p.entry - p.stop).toFixed(5)) });
const facts = ([t, ...more]: readonly Trade[]) => [more.length, t.rr, t.status, t.fill!.net, t.fill!.first?.stop];

test('Masrafı fiyat kârından büyük işlem: ilk stop sonradan da gelse sonuç birlikte yüklenenle aynıdır, net zarar kazanca dönmez', () => {
  for (const [long, stop, r, status] of COSTLY) for (const [p, first] of [[long, stop], [short(long), Number((2 * long.entry - stop).toFixed(5))]] as const) {
    const name = `${p.symbol} ${p.type}`;
    const opened = { legs: [order(p, first)] };
    const net = p.profit! + p.swap! + p.fees!;
    const together = from([[p], opened]);
    assert.deepEqual(facts(together), [0, r, status, net, first], `${name} birlikte`);
    const later = upload(reopened(from([[p]])), [opened]);
    assert.deepEqual([facts(later.list), later.patched, later.asked.length], [facts(together), 1, 0], `${name} sonradan`);
    assert.deepEqual([state(later.list), rs(later.list), rs(reopened(later.list))], [state(together), [r], [r]], `${name} aynı kayıt, aynı grup sonucu`);
    // Aynı veriler yeniden, hangi sırayla olursa olsun: ne sonuç ne işlem sayısı oynar
    for (const again of [[[p], opened], [opened], [[p]], [opened, [p]]]) assert.deepEqual([upload(later.list, again).patched, upload(later.list, again).added, upload(later.list, again).list], [0, 0, later.list], name);
  }
});

test('Masraflı işlemde elle yazılan ve kaynağı bilinmeyen sonuç durur', () => {
  for (const [p, first] of COSTLY) {
    const [auto] = from([[p]]);
    const { auto: _a, ...unknown } = auto.fill!;
    for (const t of [{ ...auto, rr: 0.7, status: 'WIN' }, { ...auto, fill: unknown }] as Trade[]) {
      const [kept] = upload([t], [{ legs: [order(p, first)] }]).list;
      assert.deepEqual([kept.rr, kept.status, kept.fill!.first], [t.rr, t.status, { stop: first }], p.symbol);
    }
  }
});

test('Farklı lot ve masraflarla bölünmüş giriş: ilk stoplar sonradan, tek tek gelse de işlemin sonucu birlikte yüklenenle aynıdır', () => {
  // 40 dolar riskle 120 - 9.40; 25 dolar riskle 2.50 - 11.10; stopları kapanıştan önce girişe yaklaştırılmış
  const one = gold({ swap: -7.2, fees: -2.2, stop: 3595 });
  const two = gold({ lots: 0.05, entry: 3595, exit: 3595.5, stop: 3593, profit: 2.5, swap: -9, fees: -2.1, ticket: '1313121', openedAt: '2026-12-30T10:21:01', closedAt: '2026-12-31T11:21:01' });
  const [a, b] = [{ legs: [order(one, 3590)] }, { legs: [order(two, 3590)] }];
  const whole = from([[one, two], a, b]);
  // (110.60 - 8.60) / (40 + 25)
  assert.deepEqual([whole.map((t) => t.rr).sort(), rs(whole)], [[-0.3, 2.8], [1.6]]);
  for (const rounds of [[[[one, two]], [a], [b]], [[[two]], [[one, two]], [b], [a]], [[[one]], [a], [[two, one]], [b]]]) {
    const list = reopened(from(...rounds));
    assert.deepEqual([state(list), rs(list), ideasOf(list).length], [state(whole), [1.6], 1]);
  }
});

test('Bölünmüş endeks işleminin sonucu da net tutarların toplamı bölü ilk risklerin toplamıdır, girişlerin yuvarlanmış R’sinden değil', () => {
  // Lot başına puan 1 dolar: -5.60 / 40 ve 103.60 / 120 dolar; yuvarlanmış -0.1R ile 0.9R’den 0.7R çıkardı
  const one = gold({ symbol: 'NAS100', lots: 1, entry: 24500, exit: 24504, stop: 24480, profit: 4, swap: -9.6, ticket: '1313181' });
  const two = gold({ symbol: 'NAS100', lots: 3, entry: 24500, exit: 24541, stop: 24480, profit: 123, swap: -19.4, ticket: '1313191', openedAt: '2026-12-30T10:21:01', closedAt: '2026-12-31T11:21:01' });
  const [a, b] = [{ legs: [order(one, 24460)] }, { legs: [order(two, 24460)] }];
  for (const rounds of [[[[one, two], a, b]], [[[one, two]], [a], [b]], [[[one, two]], [b, a]]]) {
    const list = reopened(from(...rounds));
    assert.deepEqual([list.map((t) => t.rr).sort(), rs(list)], [[-0.1, 0.9], [0.6]]);
  }
});

test('Tahmini 0R masrafı büyük işlemde de net tutarla düzelir', () => {
  // 40 sent zarar, üç gece taşınmış: -4 - 3 dolar, 4 dolar riskle
  const p = gold({ lots: 0.1, exit: 3599.6, stop: null, profit: -4, swap: -3, ticket: '1313141', openedAt: '2026-12-28T14:10:11', closedAt: '2026-12-30T14:25:42' });
  const guessed = from([[p]]);
  assert.deepEqual([guessed[0].rr, guessed[0].status], [0, 'BREAKEVEN']);
  const known = upload(guessed, [{ legs: [order(p, 3599.6)] }]).list;
  assert.deepEqual([facts(known), state(known)], [[0, -1.8, 'LOSS', -7, 3599.6], state(from([[p], { legs: [order(p, 3599.6)] }]))]);
});

/** Önceki sürümün kaydı: brüt tutar saklanmamış */
const before = (t: Trade): Trade => { const { gross: _g, ...fill } = t.fill!; return { ...t, fill }; };

test('Önceki sürümde işareti dönmüş kayıt, pozisyonu yeniden yüklenince düzelir; ilk stop tek başına gelip sonuç söylenemiyorsa uydurulmaz, sorulur', () => {
  for (const [p, first, r, status] of COSTLY) {
    const opened = { legs: [order(p, first)] };
    const [right] = from([[p], opened]);
    const [early] = from([[p]]);
    // Uygulamanın yazdığı ters işaretli sonuç
    const turned = before({ ...right, rr: 0.4, status: 'WIN', fill: { ...right.fill!, auto: 0.4 } });
    for (const images of [[[p], opened], [[p]]]) {
      const healed = upload([turned], images);
      assert.deepEqual([facts(healed.list), healed.patched, upload(healed.list, images).patched], [[0, r, status, right.fill!.net, first], 1, 0], p.symbol);
    }
    // Aynı sayı elle yazılmışsa durur, brüt tutar için de güncelleme çıkmaz
    const { auto: _a, ...typed } = turned.fill!;
    assert.deepEqual([upload([{ ...turned, fill: typed }], [[p], opened]).list[0].rr, upload([{ ...turned, fill: typed }], [[p], opened]).patched], [0.4, 0]);
    // Sonucu doğru yazılmış kayda brüt tutar eklenir: ilk stop sonra gelince hesap ondan yapılır
    const filled = upload([before(early)], [[p]]);
    assert.deepEqual([filled.patched, filled.list[0].rr, filled.list[0].fill!.gross, upload(filled.list, [[p]]).patched], [1, early.rr, p.profit, 0]);
    assert.deepEqual(facts(upload(filled.list, [opened]).list), [0, r, status, right.fill!.net, first]);
    // Brüt tutarı bilinmeyen kayda ilk stop tek başına gelir: net zarar, fiyat kârda. Sonuç değişmez, satır seçili gelmez
    const old = before(early);
    const asked = upload([old], [opened]);
    assert.deepEqual([asked.patched, asked.list, asked.drafts.map((d) => [d.suspect, d.r])], [0, [old], [['net', null]]], p.symbol);
    // Kullanıcı seçerse yalnızca ilk stop eklenir; pozisyon da gelince sonuç doğru hesaplanır
    const chosen = upload([old], [opened], { all: true }).list;
    assert.deepEqual([chosen[0].rr, chosen[0].fill!.first], [old.rr, { stop: first }]);
    assert.deepEqual(facts(upload(chosen, [[p]]).list), [0, r, status, right.fill!.net, first]);
  }
});

test('Brüt tutarı saklanmamış kayıt, sonuç işaret değiştirmese de: giderler sonucu oynatıyorsa sorulur, oynatmıyorsa hesaplanır', () => {
  for (const [swap, rr, patched] of [[-4, 3, 1], [-60, 3, 0]] as const) {
    // 120 dolar kâr; ilk risk 80 dolar: fiyattan 1.5R, net tutardan 1.45R ya da 0.75R
    const p = gold({ swap });
    const opened = { legs: [order(p, 3580)] };
    const [t] = from([[p]]);
    const old = before({ ...t, rr, status: 'WIN', fill: { ...t.fill!, auto: rr } });
    const late = upload([old], [opened]);
    assert.deepEqual([late.patched, late.list[0].rr, late.drafts[0].suspect], [patched, patched ? 1.5 : 3, patched ? null : 'net']);
    assert.deepEqual(upload([old], [[p], opened]).list[0].rr, from([[p], opened])[0].rr);
  }
  // Endekste puanın karşılığı, gider yoksa net tutardan da çıkar
  for (const [swap, rr] of [[0, 1], [-20, 2]] as const) {
    const p = gold({ symbol: 'NAS100', entry: 24500, exit: 24540, lots: 1, stop: 24480, profit: 40, swap });
    const [t] = from([[p]]);
    const late = upload([before({ ...t, rr: 2, status: 'WIN', fill: { ...t.fill!, auto: 2 } })], [{ legs: [order(p, 24460)] }]);
    assert.deepEqual([late.list[0].rr, late.drafts[0].suspect], [rr, swap ? 'net' : null]);
  }
});

test('Giderlerini de yazan panelde giderler kârı aştıysa satır sağlamdır ve sonuç zarardır', () => {
  const p = gold({ zone: 'utc', lots: 0.1, exit: 3600.3, stop: 3599.2, profit: -5.5, swap: -7.8, fees: -0.7 });
  assert.deepEqual(upload([], [[p]]).drafts.map((d) => [d.r, d.suspect, d.fill.gross]), [[-0.7, null, 3]]);
  // Giderleri okunamadıysa neyin çeliştiği bilinmez
  assert.deepEqual(upload([], [[{ ...p, swap: undefined, fees: undefined }]]).drafts.map((d) => [d.r, d.suspect, d.fill.gross]), [[null, 'read', undefined]]);
});

test('Net tutarı fiyatın ters yönünde olan ve kaç R ettiği bilinmeyen yeni satır: ters işaretli sonuç yazılmaz, İncelenecek’e düşer', () => {
  const [[costly]] = COSTLY;
  const rows: [string, ShotPosition][] = [
    ['lotu yanlış okunmuş', { ...costly, lots: 1 }],
    ['lotu görünmüyor', { ...costly, lots: null }],
    ['karşılığı bilinmeyen parite', { ...costly, symbol: 'GER40', entry: 24000, exit: 24003, stop: 23990 }],
    ['endeks, girişte kapanmış', gold({ symbol: 'NAS100', entry: 24500, exit: 24500, lots: 1, stop: 24480, profit: 0, swap: -10 })],
    // Beş sentten puanın karşılığı çıkmaz; zarar fiyat farkından değil giderden
    ['endeks, girişin dibinde kapanmış', gold({ symbol: 'NAS100', entry: 24500, exit: 24499.9, lots: 0.5, stop: 24480, profit: -0.05, swap: -4 })],
    // 10 dolar risk, 150 dolar masraf: 16R'lik zarar inandırıcı değil
    ['masrafı riskin on beş katı', gold({ lots: 0.1, exit: 3599, stop: 3599, profit: -10, swap: -150 })],
  ];
  for (const [name, p] of rows) {
    const { added, asked, drafts } = upload([], [[p]]);
    assert.deepEqual([added, asked.length, drafts[0].r, guessR(drafts[0]), signOf(drafts[0]), drafts[0].fill.stop], [0, 1, null, null, -1, p.stop], name);
  }
  // Aynı yöndeyse fiyatın oranı geçerlidir, giderler brütteki payları kadar düşülür; biri okunamadıysa kesin değildir. Gideri olmayan, yerinde
  // kapanan işlem 0R’dir
  const read = (p: ShotPosition) => upload([], [[p]]).drafts.map((d) => [d.r, d.suspect])[0];
  // Aynı numaranın başka bir kapanışı da olabilir: kayıtlının yanlış okunmuş hali sayılıp kaybolmaz
  const index = gold({ symbol: 'NAS100', entry: 24500, exit: 24540, lots: 1, stop: 24480, profit: 40 });
  const flat = upload(from([[index]]), [[{ ...index, exit: 24500, profit: 0, swap: -10, closedAt: '2026-12-31T09:20:22' }]]);
  assert.deepEqual([flat.patched, flat.added, flat.asked.map((d) => [d.suspect, d.clash?.why])], [0, 0, [['net', 'unsure']]]);
  const dax = { ...A, symbol: 'GER40', entry: 24000, exit: 24030, stop: 23990, swap: -12 };
  assert.deepEqual([read(dax), read({ ...dax, swap: null }), read({ ...A, lots: null, swap: -12 })], [[2.7, null], [3, 'cost'], [2.7, null]]);
  assert.deepEqual(state(from([[dax]], [{ legs: [order(dax, 23980)] }])), state(from([[dax], { legs: [order(dax, 23980)] }])));
  for (const exit of [24500, 24500.04, 24499.96]) assert.deepEqual(read(gold({ symbol: 'NAS100', entry: 24500, exit, lots: 0.1, stop: 24480, profit: 0 })), [0, null]);
});

test('Rastgele lot, masraf, yön ve puan karşılığı: birlikte, ayrı ayrı ve ters sırayla aynı kayıt; sonuç net tutar bölü ilk risktir', () => {
  let seed = 20270101;
  const rnd = () => { seed = (Math.imul(seed ^ (seed >>> 15), 2246822519) + 3266489917) >>> 0; return seed / 4294967296; };
  const pick = <X,>(list: readonly X[]): X => list[Math.floor(rnd() * list.length)];
  const flipped = { later: 0, zero: 0 };
  for (let i = 0; i < 400; i++) {
    const [symbol, entry, unit, digits, least, most] = pick([['XAUUSD', 3600, 100, 2, 1, 20], ['EURUSD', 1.1, 100_000, 5, 0.0004, 0.003], ['GBPUSD', 1.3, 100_000, 5, 0.0004, 0.003], ['NAS100', 24500, pick([0.1, 1, 10, 20]), 2, 12, 150]] as const);
    const [sign, lots, at] = [pick([1, -1]), pick([0.04, 0.1, 0.35, 1, 2.5]), (v: number) => Number(v.toFixed(digits))];
    const risk = least + rnd() * (most - least);
    // İlk stop ve kapanıştaki stop; çıkış çoğu zaman girişe yakın, masraf riskin üç katına kadar
    const [first, stop, exit] = [at(entry - sign * risk), at(entry - sign * risk * (0.6 + rnd())), at(entry + sign * risk * (rnd() < 0.6 ? (rnd() - 0.5) * 0.8 : rnd() * 5 - 1))];
    const [profit, paid] = [(exit - entry) * sign * unit * lots, pick([0, 0.3, 1, 3]) * rnd() * risk * unit * lots].map((v) => Math.round(v * 100) / 100);
    const p = gold({ symbol, type: sign > 0 ? 'LONG' : 'SHORT', lots, entry, exit, stop, profit, swap: -paid, fees: 0, ticket: `${2_000_000 + i * 20}` });
    const opened = { legs: [order(p, first)] };
    const net = Math.round((profit - paid) * 100) / 100;
    const truth = net / (Math.abs(entry - first) * unit * lots);
    const together = upload([], [[p], opened], { all: true }).list;
    const alone = upload([], [[p]], { all: true }).list;
    const later = upload(alone, [opened]).list;
    assert.deepEqual(state(upload(reopened(alone), [opened, [p]]).list), state(together), `${i} ${symbol}`);
    assert.deepEqual(state(later), state(together), `${i} ${symbol} ${lots} lot, ${entry}→${exit}, ilk ${first}, net ${net}`);
    // Endekste birkaç sentlik tutardan puanın karşılığı çıkmayabilir: o zaman sonuç uydurulmaz
    const r = together[0].fill!.auto;
    if (r === undefined) { assert.ok(symbol === 'NAS100' && Math.abs(profit) < 0.15 + 0.2 * unit * lots, `${i} ${symbol} ${profit}`); flipped.zero++; continue; }
    assert.ok(Math.abs(r - truth) <= 0.0501 + Math.abs(truth) * 0.02, `${i} ${symbol}: ${r} ≠ ${truth}`);
    if (profit * net < 0) flipped.later++;
  }
  assert.ok(flipped.later > 40 && flipped.zero < 10, JSON.stringify(flipped));
});

/* ---------- çelişen emir ---------- */

/** 40 dolar riskle +120 dolar; kendi emri 3580 stopla */
const A = gold({});
const right = order(A, 3580);
/** Numarası ve saniyesi aynı, fiyatı ve lotu başka */
const wrong: ShotLeg = { ...order(A, 3540), price: 3550, lots: 0.09 };
/** Fiyatı aynı, sekiz hafta önce verilmiş */
const old: ShotLeg = { ...order(A, 3570), at: '2026-11-03T17:22:14' };
const alone = (...legs: ShotLeg[]) => [{ legs }];
/** Birbirinden ayrı ekranlar, verilen sırayla */
const apart = (...legs: ShotLeg[]) => legs.map((l) => ({ legs: [l] }));

test('Aynı numara ve saniyedeki emrin fiyatı ya da lotu çelişiyorsa ilk stop sessizce bağlanmaz; doğru emir tek başına gelince bağlanır', () => {
  const stored = from([[A]]);
  const odd = upload(stored, alone(wrong));
  assert.deepEqual([odd.patched, odd.list], [0, stored]);
  const good = upload(odd.list, alone(right));
  assert.deepEqual([good.patched, facts(good.list)], [1, [0, 1.5, 'WIN', 120, 3580]]);
  // Yalnızca fiyatı ya da yalnızca lotu çelişen de öyledir: emir, kendinden büyük pozisyon açamaz
  for (const leg of [{ ...right, price: 3550 }, { ...right, lots: 0.01 }]) assert.deepEqual(upload(stored, alone(leg)).list, stored);
  // Kayıttan sonra yanlış emir gelirse bilinen ilk stop durur
  assert.deepEqual(upload(good.list, alone(wrong)).list, good.list);
});

test('Pozisyonla birlikte yüklenen çelişen emir de bağlanmaz; iki aday arasından doğrusu, sıraları ne olursa olsun seçilir', () => {
  for (const images of [[[A], ...alone(wrong)], [...alone(wrong), [A]]]) assert.deepEqual(facts(from(images)), [0, 3, 'WIN', 120, undefined]);
  const stored = from([[A]]);
  const done = state(from([[A], ...alone(right)]));
  for (const legs of [[wrong, right], [right, wrong], [old, right], [right, old], [wrong, old, right], [right, old, wrong]]) for (const images of [alone(...legs), apart(...legs)]) {
    assert.deepEqual(state(upload(stored, images).list), done);
    assert.deepEqual([state(from([[A], ...images])), state(from([...images, [A]]))], [done, done]);
  }
});

test('Aynı numaralı iki uygun aday: biri her bakımdan daha yakın değilse ve stopları başkaysa hiçbiri bağlanmaz, sorulur', () => {
  const stored = from([[A]]);
  const pairs: [string, ShotLeg, ShotLeg][] = [
    ['yalnızca stopları başka', right, { ...right, stop: 3585 }],
    ['biri fiyatıyla, öteki lotuyla yakın', { ...right, lots: 0.1, stop: 3585 }, { ...right, price: 3600.4 }],
  ];
  for (const [name, a, b] of pairs) for (const legs of [[a, b], [b, a]]) for (const images of [alone(...legs), apart(...legs)]) {
    const late = upload(stored, images);
    assert.deepEqual([late.list, late.drafts.map((d) => d.clash?.why)], [stored, ['order']], name);
    const fresh = upload([], [[A], ...images]);
    assert.deepEqual([facts(fresh.list), fresh.drafts[0].odd !== null], [[0, 3, 'WIN', 120, undefined], true], name);
  }
  // Her bakımdan yakın olan varsa odur; stopları aynıysa hangisi olduğu fark etmez
  for (const legs of [[right, { ...right, lots: 0.1, stop: 3585 }], [right, { ...right, price: 3600.4, stop: 3585 }], [right, { ...right, lots: 0.1 }]]) {
    assert.deepEqual(facts(upload(stored, alone(...legs)).list), [0, 1.5, 'WIN', 120, 3580]);
    assert.deepEqual(facts(upload(stored, alone(...[...legs].reverse())).list), [0, 1.5, 'WIN', 120, 3580]);
  }
});

test('İki ekran ilk stopu başka söylüyorsa hiçbiri yazılmaz; biri kuşkulu okunmuşsa öteki geçerlidir', () => {
  for (const stop of [3575, 3585]) {
    const blurred: ShotLeg = { ...right, stop, unsure: true };
    for (const legs of [[right, blurred], [blurred, right]]) {
      assert.deepEqual(facts(from([[A], ...apart(...legs)])), [0, 1.5, 'WIN', 120, 3580]);
      assert.deepEqual(facts(upload(from([[A]]), apart(...legs)).list), [0, 1.5, 'WIN', 120, 3580]);
    }
  }
  // İşlemler sekmesindeki giriş de stopu yazar
  const deal = (o: Partial<ShotLeg>): ShotLeg => ({ ...right, view: 'deals', dir: 'in', id: '1313102', order: A.ticket, ...o });
  const deals = (stop: number) => ({ legs: [deal({ stop }), deal({ side: 'sell', dir: 'out', price: A.exit, at: A.closedAt, profit: 120, swap: 0, fees: 0, stop: null, id: '1313109', order: '1313108' })] });
  for (const [stop, expected, odd] of [[3580, [0, 1.5, 'WIN', 120, 3580], false], [3585, [0, 3, 'WIN', 120, undefined], true]] as const) {
    for (const images of [[[A], deals(stop), ...alone(right)], [...alone(right), deals(stop), [A]]]) {
      const { list, drafts } = upload([], images);
      assert.deepEqual([facts(list), drafts.length, !!drafts[0].odd], [expected, 1, odd], `${stop}`);
    }
  }
});

test('Numarası okunamayan emir iki işleme de uyuyorsa hiçbirine bağlanmaz; yalnızca birine uyuyorsa onundur', () => {
  const twin = { ...A, ticket: '1313103' };
  const nameless: ShotLeg = { ...right, id: null };
  const stored = from([[A, twin]]);
  assert.equal(stored.length, 2);
  assert.deepEqual(upload(stored, alone(nameless)).drafts, []);
  for (const d of upload([], [[A, twin], ...alone(nameless)]).drafts) assert.deepEqual([d.fill.first, d.odd], [undefined, null]);
  assert.deepEqual(facts(upload(from([[A]]), alone(nameless)).list), [0, 1.5, 'WIN', 120, 3580]);
  assert.deepEqual(facts(from([[A], ...alone(nameless)])), [0, 1.5, 'WIN', 120, 3580]);
  // Fiyatı ya da lotu çelişen numarasız emir hiçbir şey söylemez
  for (const leg of [{ ...nameless, price: 3550 }, { ...nameless, lots: 0.09 }]) assert.deepEqual(upload(from([[A]]), alone(leg)).drafts, []);
});

test('İlk stopu bilinen işlemde çelişen emir ne sorulur ne söylenir', () => {
  const done = from([[A], ...alone(right)]);
  assert.deepEqual(upload(done, alone(wrong)).drafts, []);
  const [d] = upload(done, [[A], ...alone(wrong)]).drafts;
  assert.deepEqual([d.existing?.id, d.odd, needsLook(d)], [done[0].id, null, false]);
});

test('Başka bir işlemi açtığı belli olan emir, aynı numaralı öteki işlem için sorulmaz', () => {
  // İki hesapta aynı numara, aynı gün, aynı lot: fiyatları başka
  const other = gold({ entry: 3612, exit: 3642, stop: 3602, openedAt: '2026-12-30T15:20:30', closedAt: '2026-12-30T16:20:30' });
  const stored = from([[A]], [[other]]);
  assert.equal(stored.length, 2);
  const { list, drafts } = upload(stored, alone(right));
  assert.deepEqual([drafts.length, drafts[0].clash, list.map((t) => t.rr).sort()], [1, null, [1.5, 3]]);
  const [x, y] = upload([], [[A, other], ...alone(right)]).drafts;
  assert.deepEqual([x.odd, y.odd, x.fill.first, y.fill.first], [null, null, undefined, { stop: 3580 }]);
});

test('Kapanış emri de fiyatı ve lotu tutuyorsa pozisyonundur: çelişenin stopu alınmaz', () => {
  // Stop sütunu okunamamış, stopta kapanmış pozisyon
  const p = gold({ exit: 3590, stop: null, profit: -40, closedAt: '2026-12-30T12:30:15' });
  const shut = (o: Partial<ShotLeg>): ShotLeg => ({ ...order(p, null), side: 'sell', at: p.closedAt, price: 3590, by: 'sl', level: 3590, id: '1313109', ...o });
  const read = (leg: ShotLeg) => { const [d] = upload([], [[p], ...alone(leg)]).drafts; return [d.r, d.fill.stop, d.fill.by]; };
  assert.deepEqual(read(shut({})), [-1, 3590, 'sl']);
  // Haberde stop birkaç dolar kayar
  assert.deepEqual(read(shut({ price: 3594, level: 3594 })), [-1.7, 3594, 'sl']);
  for (const leg of [shut({ price: 3550, level: 3550 }), shut({ lots: 0.09, level: 3570 })]) assert.deepEqual(read(leg), [null, undefined, undefined]);
});

test('Girişle aynı fiyatta ama haftalar önce verilmiş emir kendiliğinden bağlanmaz', () => {
  const stored = from([[A]]);
  const { list, patched } = upload(stored, alone(old));
  assert.deepEqual([patched, list, facts(from([[A], ...alone(old)]))], [0, stored, [0, 3, 'WIN', 120, undefined]]);
  // Açılışı ekranda kesik pozisyona da bağlanmaz: gününü değiştirirdi. Bir hafta içindeki kendi emri açılışı tamamlar
  const cut = { ...A, openedAt: null };
  assert.equal(upload([], [[cut], ...alone(old)]).drafts[0].fill.openedAt, undefined);
  assert.deepEqual(facts(from([[cut], ...alone(right)])), [0, 1.5, 'WIN', 120, 3580]);
});

test('Çelişen emir incelemeye düşer, ne çeliştiğini söyler; kullanıcı seçerse bağlanır. Pozisyonla birlikteyse satırın kendisi yine eklenir', () => {
  const stored = from([[A]]);
  const [d] = upload(stored, alone(wrong)).drafts;
  assert.deepEqual([needsLook(d), d.existing?.id, d.clash?.why, d.clash?.with.entry, d.clash?.with.lots, d.clash?.with.stop], [true, stored[0].id, 'order', 3550, 0.09, 3540]);
  assert.deepEqual(upload(stored, alone(old)).drafts.map((x) => [x.clash?.why, x.clash?.with.createdAt !== stored[0].createdAt]), [['order', true]]);
  assert.deepEqual(facts(upload(stored, alone(old), { all: true }).list), [0, 1, 'WIN', 120, 3570]);
  const [row] = upload([], [[A], ...alone(wrong)]).drafts;
  assert.deepEqual([needsLook(row), row.clash, row.odd?.entry, row.odd?.lots], [false, null, 3550, 0.09]);
});

test('Kayıttaki ilk stop emirdekinden başkaysa sorulur: seçilmedikçe değişmez, seçilince sonuç yeniden hesaplanır', () => {
  // Önceki sürümde yanlış emrin stopu bağlanmış
  const [t] = from([[A]]);
  const bound: Trade = { ...t, rr: 0.5, fill: { ...t.fill!, auto: 0.5, first: { stop: 3540 } } };
  for (const images of [alone(right), [[A], ...alone(right)], apart(wrong, right)]) {
    const asked = upload([bound], images);
    assert.deepEqual([asked.patched, asked.list, asked.drafts.map((d) => [d.clash?.why, d.clash?.with.stop])], [0, [bound], [['first', 3540]]]);
    assert.deepEqual(facts(upload([bound], images, { all: true }).list), [0, 1.5, 'WIN', 120, 3580]);
  }
});

test('Bekleyen emir, dakikası bilinen saat, kayan fiyat, kısmen gerçekleşen ve parçası kayıtlı emir yine kendiliğinden bağlanır', () => {
  const minute = { ...A, openedAt: '2026-12-30T10:01:00', closedAt: '2026-12-30T11:01:00' };
  const cases: [string, ShotPosition, ShotLeg][] = [
    ['bekleyen', A, { ...right, at: '2026-12-30T07:40:12' }],
    ['dakika', minute, right],
    ['dakika, emir', A, { ...right, at: '2026-12-30T10:01:00' }],
    ['kayan fiyat', { ...A, entry: 3600.5, profit: 118 }, right],
    ['kısmen gerçekleşen', A, { ...right, lots: 0.1 }],
  ];
  for (const [name, p, leg] of cases) {
    // Pozisyondan önce verilmiş emrin anı da saklanır: aynı numarayla o anda açılmış başka pozisyon çıkarsa stop onundur
    const first = { stop: 3580, ...(name === 'bekleyen' ? { at: Date.UTC(2026, 11, 30, 5, 40, 12) } : {}) };
    assert.deepEqual([upload(from([[p]]), alone(leg)).list[0].fill!.first, from([[p], ...alone(leg)])[0].fill!.first], [first, first], name);
  }
});

test('Prop seçiliyken Demo kaydı, Demo seçiliyken Prop kaydı çelişen emirle değişmez', () => {
  for (const [own, other] of [['PROP', 'DEMO'], ['DEMO', 'PROP']] as const) {
    const stored = upload([], [[A]], { kind: own }).list;
    for (const leg of [wrong, old]) for (const kind of [own, other]) assert.deepEqual(upload(stored, alone(leg), { kind }).list, stored);
  }
});
