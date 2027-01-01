import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Trade } from '../src/types';
import { ideasOf } from '../src/lib/ideas';
import { likeness } from '../src/lib/samePosition';
import { fillPatch, needsLook, toDrafts, type ShotDraft } from '../src/lib/shotImport';
import { gather } from '../src/lib/shotLegs';
import { checkRow, priced } from '../src/lib/shotMatch';
import type { ShotLeg } from '../src/lib/shotMt5';
import { joinParts, piecesOf, split } from '../src/lib/shotParts';
import type { ShotPosition } from '../src/lib/shotText';
import { factsOf } from '../src/lib/shotTime';
import { from, gold, order, place, reopened, rs, state, upload, type Image } from './mt5';

/* Parça parça kapanan pozisyonun bütünü ile parçaları: hangi ekran hangi sırayla gelirse gelsin hiçbir kapanış iki kez sayılmaz. Sayılar uydurmadır */

const first = gold({ exit: 3610, profit: 40 });
const last = gold({ exit: 3620, profit: 80, closedAt: '2026-12-30T11:02:02' });
const total = gold({ lots: 0.08, exit: 3615, profit: 120, closedAt: last.closedAt });
const leg = (o: Partial<ShotLeg>): ShotLeg => ({ view: 'deals', symbol: 'XAUUSD', side: 'sell', dir: 'out', lots: 0.04, price: 3610, at: first.closedAt, profit: 40, swap: 0, fees: 0, stop: null, target: null, id: '2345112', order: '1313102', position: '1313101', by: null, level: null, place, ...o });
/** İşlemler dökümü: 0.08 giriş ve kapanışları */
const deals = (stop: number | null, ...outs: ShotPosition[]): Image => ({
  legs: [leg({ side: 'buy', dir: 'in', lots: outs.reduce((s, p) => s + p.lots!, 0), price: 3600, at: first.openedAt!, profit: 0, stop, id: '2345111', order: '1313101' }),
    ...outs.map((p, i) => leg({ lots: p.lots, price: p.exit, at: p.closedAt, profit: p.profit, swap: p.swap, fees: p.fees, id: String(2345112 + i), order: String(1313102 + i) }))],
});
const DEALS = deals(3590, first, last);
const cents = (n: number): number => Math.round(n * 100) / 100;
/** Sonuç, lot ve net tutar; tek kayıtta da parçalarında da aynı olmalıdır */
const sum = (list: readonly Trade[]) => [rs(list), cents(list.reduce((s, t) => s + t.fill!.lots!, 0)), cents(list.reduce((s, t) => s + (t.fill!.net ?? NaN), 0))];
const WHOLE = [[1.5], 0.08, 120];
const DOUBLED = [[1.7], 0.12, 200];
const asked = (drafts: readonly ShotDraft[]) => drafts.filter((d) => needsLook(d) && (!d.existing || fillPatch(d) || d.clash?.why === 'twice'));
const orders = <T,>(list: readonly T[]): T[][] => (list.length < 2 ? [[...list]] : list.flatMap((x, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest])));
/** Aynı görüntüler yeniden yüklenince ve uygulama yeniden açılınca bir şey değişmez */
const settled = (list: Trade[], images: Image[], name = '') => {
  for (const again of [images, [...images].reverse(), [...images, ...images]]) {
    const x = upload(reopened(list), again);
    assert.deepEqual([x.added, x.patched, state(x.list)], [0, 0, state(list)], `yeniden ${name}`);
  }
};
const box = (p: ShotPosition): ShotPosition => ({ ...p, box: true });

test('Aynı saniyede kapanan bütün ile son parçası ayrı görüntülerde birlikte seçilmez: büyüğü alınır, küçüğü sorulur', () => {
  const minute = (p: ShotPosition): ShotPosition => ({ ...p, closedAt: '2026-12-30T11:02:00' });
  const ways: [string, ShotPosition, ShotPosition][] = [
    ['düz', total, last], ['kutuda', box(total), box(last)], ['bütünün saniyesi yok', minute(total), last], ['parçanın saniyesi yok', total, minute(last)], ['bir saniye kaymış', { ...total, closedAt: '2026-12-30T11:02:01' }, last],
    // Parçaların hepsi aynı fiyattan kapanmış: çıkışları aynı, lotları ve tutarları başkadır
    ['aynı fiyattan', { ...total, exit: 3620, profit: 160 }, last],
  ];
  for (const [name, t, l] of ways) for (const images of [[[t], [l]], [[l], [t]], [[t], [l], [l], [t]]]) {
    const { list, drafts, added } = upload([], images);
    assert.deepEqual([added, list.map((x) => x.fill!.lots), list[0].fill!.net], [1, [0.08], t.profit], name);
    assert.deepEqual(asked(drafts).map((d) => [d.fill.lots, d.clash?.why, d.clash?.with.lots]), [[0.04, 'part', 0.08]], name);
    settled(list, images, name);
  }
  assert.deepEqual(sum(from([[total], [last]])), WHOLE);
  // Kullanıcı ayrı kapanış olduğunu biliyorsa seçer
  assert.deepEqual(sum(upload([], [[total], [last]], { all: true }).list), DOUBLED);
  // Yan yana duruyorlarsa ya da büyüğü önce kapanmışsa iki ayrı kapanıştır
  const early = { ...total, closedAt: '2026-12-30T10:30:30' };
  for (const images of [[[total, last]], [[last, total]], [[early], [last]], [[last], [early]]]) {
    const { list, drafts } = upload([], images);
    assert.deepEqual([sum(list), asked(drafts).length, list.length], [DOUBLED, 0, 1]);
  }
  // Numarası başka olan, aynı saniyede açılıp kapanmış giriş bütünün parçası değildir; aynı hesaptaysa bölünmüş risktir
  const other = { ...last, ticket: '1313109' };
  assert.deepEqual(upload([], [[total], [other]]).drafts.map((d) => d.clash), [null, null]);
  assert.deepEqual([rs(from([[total, other]])), from([[total, other]]).length], [[1.7], 2]);
});

test('Aynı saniyede gerçekten ayrı gerçekleşen parçalar korunur', () => {
  // Bir emir iki fiyattan gerçekleşmiş: tutarları da kendi fiyatlarını söylüyor, biri ötekinin yanlış okunmuş hali değildir
  const slipped = { ...last, exit: 3621, profit: 84 };
  for (const images of [[[last], [slipped]], [[slipped], [last]], [[last, slipped]]]) {
    const { list, drafts } = upload([], images);
    assert.deepEqual([list.map((t) => [t.fill!.lots, t.fill!.exit, t.fill!.net]), asked(drafts).length], [[[0.08, 3620.5, 164]], 0]);
    settled(list, images);
  }
  // İlki kayıtlıyken öteki tek başına gelirse sessizce yutulmaz
  assert.deepEqual([upload(from([[last]]), [[slipped]]).asked.length, upload(from([[last]]), [[last], [slipped]]).added], [1, 1]);
  // Tutarı kendi fiyatını söylemiyorsa yanlış okumadır, bir kez sayılır
  assert.deepEqual(from([[last], [{ ...last, exit: 3670 }]]).map((t) => [t.fill!.lots, t.fill!.exit]), [[0.04, 3620]]);
  // Her şeyi aynı iki parça yan yana: ikisi de sayılır, görüntünün tekrarı büyütmez
  for (const images of [[[last, last]], [[last, last], [last, last]], [[last, last], [last]]]) assert.deepEqual(sum(from(images)), [[2], 0.08, 160]);
  settled(from([[last, last]]), [[last, last]]);
  // Parçaları ayrı görüntülerde duran pozisyon o görüntüleri aynı hesaba bağlar: yanlarındaki bölünmüş giriş tek karardır
  const entry = (ticket: string, minute: string, price: number, exit: number) => gold({ ticket, openedAt: `2026-12-31T10:${minute}:05`, closedAt: `2026-12-31T12:${minute}:05`, entry: price, exit, stop: 3640, profit: (exit - price) * 4 });
  const [x, y] = [entry('1400001', '00', 3650, 3680), entry('1400002', '05', 3652, 3690)];
  const ideas = (...images: Image[]) => ideasOf(upload([], images, { all: true }).list).length;
  assert.deepEqual([ideas([first, x], [last, y]), ideas([first, x], [last], [total, y]), ideas([first, last, x], [y])], [2, 2, 3]);
  // Bir gideri okunamayan ya da sayıları tutmayan parça kesin toplama girmez
  const unseen = upload([], [[{ ...first, fees: null }, last]]).drafts;
  assert.deepEqual([unseen.map((d) => [d.fill.lots, d.fill.net]), asked(unseen).length], [[[0.08, undefined]], 1]);
  assert.equal(joinParts([first, { ...last, profit: 200 }]).length, 2);
  for (const list of orders([{ ...total, shots: [0] }, { ...last, shots: [1] }])) assert.equal(joinParts(list).length, 2);
  // Kapanışlarının hepsi bilinen pozisyona başka satır eklenmez; sayıları tutmayan bütünün yerine parçalarının toplamı geçer
  assert.deepEqual(joinParts([{ ...total, parts: [first, last], complete: true }, gold({ lots: 0.02, closedAt: '2026-12-30T12:03:03', profit: 60 })]).map((p) => p.lots), [0.08, 0.02]);
  assert.deepEqual(joinParts([first, last, { ...total, profit: 300 }]).map((p) => [p.lots, p.profit]), [[0.08, 120], [0.08, 300]]);
});

test('İki satırın tutarları da kendi lotunu ve çıkışını söylüyorsa biri ötekinin yanlış okunmuş hali değildir', () => {
  const like = (a: ShotPosition, b: ShotPosition) => [likeness(factsOf(a)!, factsOf(b)!), likeness(factsOf(b)!, factsOf(a)!)];
  const even = { ...total, exit: 3620, profit: 160 };
  for (const [p, want] of [[{ ...last, exit: 3621, profit: 84 }, 'part'], [even, 'part'], [{ ...last, exit: 3670 }, 'same'], [{ ...last, exit: 3670, profit: 90 }, 'same'], [{ ...last, exit: 3621, profit: null }, 'same'], [{ ...even, profit: 80 }, 'same'], [last, 'same']] as const) assert.deepEqual(like(last, p), [want, want]);
  // Endekste bir puanın karşılığı bilinmez: iki katı lot yanlış okunmuş da olabilir
  const index = (lots: number, profit: number) => gold({ symbol: 'NAS100', lots, entry: 21_000, exit: 21_050, stop: 20_950, profit });
  assert.deepEqual([like(index(1, 50), index(2, 100)), like(index(1, 50), index(3, 150))], [['same', 'same'], ['part', 'part']]);
});

test('Bütünü de parçalarının hepsi de görünen pozisyon bir kez sayılır, sorulmaz', () => {
  const uneven = [gold({ lots: 0.03, exit: 3610, profit: 30 }), gold({ lots: 0.05, exit: 3618, profit: 90, closedAt: last.closedAt })];
  for (const [parts, r] of [[[first, last], 1.5], [uneven, 1.5]] as const) for (const images of orders([...parts.map((p) => [p]), [total]])) {
    const { list, drafts } = upload([], images);
    assert.deepEqual([sum(list), list.length, asked(drafts).length], [[[r], 0.08, 120], 1, 0]);
    settled(list, images);
  }
  // Sayıları tutmayan bütün, tutan parçaların önüne geçmez
  assert.deepEqual(sum(from([[first], [last], [{ ...total, profit: 300 }]])), WHOLE);
  // Çıkışları ayrı parçaların tam ortalaması yan yana dursa da bütündür
  for (const list of orders([first, last, total])) assert.deepEqual([sum(from([list])), asked(upload([], [list]).drafts).length], [WHOLE, 0]);
  // Ortalama çıkış o dakikanın fiyatı olmayabilir; parçalarınınki tutuyorsa bütün sorulmaz. Yalnızca son parçası görünüyorsa ikisi de sorulur
  const at = (ok: boolean) => (p: ShotPosition): ShotPosition => ({ ...p, priced: ok });
  const seen = [[at(false)(total)], [at(true)(first)], [at(true)(last)]];
  for (const images of orders(seen)) assert.deepEqual([sum(upload([], images).list), asked(upload([], images).drafts).length], [WHOLE, 0]);
  assert.deepEqual([upload([], [seen[0], seen[2]]).added, asked(upload([], [seen[0], seen[2]]).drafts).length], [0, 2]);
  // Hepsi aynı fiyattansa büyük satır ayrı bir parça da olabilir: toplanmaz ama sessizce de atılmaz
  const flat = [{ ...first, exit: 3620, profit: 80 }, last, { ...total, exit: 3620, profit: 160 }];
  for (const images of orders(flat.map((p) => [p]))) { const { list, drafts } = upload([], images); assert.deepEqual([sum(list)[1], asked(drafts).length > 0], [0.08, true]); }
});

test('Açılış emrinin lotu bütününündür: piyasa emri, parçaları ve bütünü birlikte ya da ayrı ayrı görünse de pozisyonundur', () => {
  const market: Image = { legs: [{ ...order(total, 3580), price: null }] };
  const slipped = { ...last, exit: 3621, profit: 84 };
  for (const [parts, r] of [[[first, last, total], 0.8], [[first, last], 0.8], [[total, last], 0.8], [[last, slipped], 1]] as const) for (const images of orders([...parts.map((p) => [p]), market])) {
    const { list, drafts } = upload([], images);
    assert.deepEqual([rs(list), list.map((t) => t.fill!.first), drafts.filter((d) => !needsLook(d)).map((d) => d.odd)], [[r], [{ stop: 3580 }], [null]]);
  }
  // Parçaları ayrı ayrı kayıtlı olan ve iki kez kayıtlı olan da
  for (const list of [from([[first]], [[first, last]]), upload([], [[total], [last]], { all: true }).list]) assert.ok(upload(list, [market]).list.every((t) => t.fill!.first?.stop === 3580));
  // Aynı saniyenin lotları ayrı iki parçası: toplamları emrin lotuysa emir ikisinindir
  const uneven = [{ ...last, lots: 0.03, profit: 60 }, { ...last, lots: 0.05, exit: 3621, profit: 105 }];
  assert.deepEqual(upload([], [...uneven.map((p) => [p]), market], { all: true }).list.map((t) => t.fill!.first), [{ stop: 3580 }, { stop: 3580 }]);
  // Lotu ne bütününki ne parçalarının toplamı olan emir bağlanmaz: bir parçanınki kadar olması yetmez
  for (const lots of [0.09, 0.04]) for (const price of lots === 0.04 ? [null, 3600] : [null]) {
    const odd: Image = { legs: [{ ...order(total, 3580), price, lots }] };
    assert.deepEqual(upload([], [[first], [last], odd]).list.map((t) => [t.rr, t.fill!.first]), [[1.5, undefined]], `${lots} ${price}`);
  }
});

test('Bütün ile parçası ayrı turlarda gelirse de toplanmaz; parçaları ayrı ayrı kayıtlı bütün yeniden eklenmez', () => {
  for (const [stored, image, lots] of [[total, last, 0.08], [last, total, 0.04]] as const) {
    const list = from([[stored]]);
    const x = upload(list, [[image]]);
    assert.deepEqual([x.added, x.patched, x.asked.map((d) => [d.clash?.why, d.clash?.with.lots, d.clash?.with.id])], [0, 0, [['part', lots, list[0].id]]]);
    for (const images of [[[total], [last]], [[last], [total]]]) assert.deepEqual([upload(list, images).added, upload(list, images).asked.length, sum(upload(list, images).list)], [0, 1, sum(list)]);
  }
  // Önce biri, sonra ikisi yan yana: öteki kapanış kendi kaydıdır. Bütünü görününce toplamları tutar, sorulmaz
  const split = from([[first]], [[first, last]]);
  assert.deepEqual([split.length, sum(split)], [2, WHOLE]);
  for (const images of [[[total]], [[total], [last]], [[first], [total], [last]], [[first, last], [total]], [DEALS, [total]]]) {
    const x = upload(split, images);
    assert.deepEqual([x.added, asked(x.drafts).length, sum(x.list), x.list.length], [0, 0, WHOLE, 2]);
  }
  // Kayıtların sırası önemsizdir; son kapanışın kaydı gösterilir, elle girilmiş benzer bir işleme de bakılmaz. Öteki hesap türündekiler sayılmaz
  const manual = { ...split[0], id: 'elle', fill: undefined, rr: 1.5, entryNy: '09:00' } as Trade;
  for (const list of [split, [...split].reverse()]) {
    const [d] = upload([...list, manual], [[total]]).drafts;
    assert.deepEqual([d.existing?.fill?.exit, d.similar, d.inParts, d.r], [3620, null, true, 1.5]);
  }
  const demo = from([[first]], [[first, last]]).map((t) => ({ ...t, prop: undefined, accountCategory: 'DEMO' as const }));
  assert.equal(upload(demo, [[total]]).asked.length, 1);
  // Fiyat kaynağı ortalama çıkışı bulamasa da bütün, kayıtlı parçasının yanlış okunmuş hali sayılmaz; sayıları tutmuyorsa sayılır
  const stored = from([[last]]);
  assert.deepEqual([{ priced: false }, { profit: 300 }].map((o) => upload(stored, [[{ ...total, ...o }]]).drafts.map((d) => [d.clash?.why, d.existing?.id])), [[['part', undefined]], [[undefined, stored[0].id]]]);
  // Her şeyi aynı iki kapanıştan tutarı da tutan kaydındır
  const twins = [last, { ...last, fees: -1 }];
  const kept = twins.map((p, i) => ({ ...from([[p]])[0], id: `k${i}` }));
  for (const list of [kept, [...kept].reverse()]) for (const p of twins) assert.equal(upload(list, [[p]]).drafts[0].existing?.fill?.net, 80 + p.fees!);
  // Paritenin eki bir görüntüde okunmamış: satırlar birleşmez ama öteki kapanış kopya da sayılmaz
  const suffixed = upload(from([[first]]), [[first], [{ ...last, symbol: 'XAUUSD.r' }]]);
  assert.deepEqual([suffixed.added, asked(suffixed.drafts).length, sum(suffixed.list)], [1, 0, WHOLE]);
  // Toplamı tutmuyorsa ya da hepsi aynı fiyattansa söylenemez
  assert.equal(upload(split, [[{ ...total, lots: 0.09, exit: 3615.56, profit: 140.04 }]]).asked.length, 1);
  const flat = from([[{ ...first, exit: 3620, profit: 80 }]], [[{ ...first, exit: 3620, profit: 80 }, last]]);
  assert.equal(upload(flat, [[{ ...total, exit: 3620, profit: 160 }]]).asked.length, 1);
});

test('İşlemler dökümü eksik kapanışı ekler: kayıtlı parça yeniden sayılmaz, ilk stopu pozisyonunkidir', () => {
  for (const [one, rest] of [[last, 3610], [first, 3620]] as const) for (const images of [[DEALS], [DEALS, [one]], [[total], DEALS], [[last], DEALS, [total]]]) {
    const list = from([[one]]);
    const x = upload(list, images);
    assert.deepEqual([x.added, asked(x.drafts).length, sum(x.list), x.list.length, ideasOf(x.list).length], [1, 0, WHOLE, 2, 1]);
    assert.deepEqual(x.list.find((t) => t.id !== list[0].id)!.fill!.exit, rest);
    settled(x.list, images);
  }
  // Telefonda İşlemler stop yazmaz: kayıtlı parçasınınki geçerlidir, emirden bilinen ilk stop da
  const bare = deals(null, first, last);
  assert.deepEqual(upload(from([[last]]), [bare]).list.map((t) => [t.rr, t.fill!.stop]).sort(), [[1, 3590], [2, 3590]]);
  const wider = from([[last]], [{ legs: [order(total, 3580)] }]);
  assert.deepEqual([rs(wider), upload(wider, [bare]).list.map((t) => [t.rr, t.fill!.first]).sort()], [[1], [[0.5, { stop: 3580 }], [1, { stop: 3580 }]]]);
  const half = from([[last]], [bare]);
  assert.deepEqual(upload(half, [bare, { legs: [order(total, 3580)] }]).list.map((t) => t.fill!.first), [{ stop: 3580 }, { stop: 3580 }]);
  // Dökümün ilk stopu varken öteki parçanınki geçmez; iki kaydın bilinen ilk stopları da birbirine yazılmaz, sorulmaz
  assert.deepEqual(upload(wider, [DEALS]).list.map((t) => t.fill!.first?.stop).sort(), [3580, 3590]);
  const own = [...wider, ...from([[first]], [{ legs: [order(total, 3585)] }])];
  assert.deepEqual([upload(own, [bare]).list.map((t) => t.fill!.first?.stop).sort(), asked(upload(own, [bare]).drafts).length], [[3580, 3585], 0]);
  // Stopu ve hedefi bütünün satırı da söyler
  const plain = from([[{ ...last, stop: null }]]);
  assert.deepEqual(upload(plain, [bare, [{ ...total, target: 3650 }]]).list.find((t) => t.fill!.exit === 3610)!.fill, { ...upload(plain, [bare, [{ ...total, target: 3650 }]]).list.find((t) => t.fill!.exit === 3610)!.fill, stop: 3590, target: 3650 });
  // Kapanış nedeni her kapanışın kendisinindir. Girişin ötesine taşınmış stop ilk stop değildir: öteki parçanınki geçerlidir
  const moved = { ...last, exit: 3605, profit: 20, stop: 3605 };
  const ended = { legs: (deals(null, first, moved) as { legs: ShotLeg[] }).legs.map((l, i): ShotLeg => (i ? { ...l, by: i === 1 ? 'tp' : 'sl', level: l.price } : l)) };
  const closing = (list: Trade[]) => upload(list, [ended]).list.map((t) => [t.fill!.exit, t.fill!.by, t.fill!.stop, t.rr]).sort();
  assert.deepEqual([closing(from([[first]])), rs(upload(from([[first]]), [ended]).list)], [[[3605, 'sl', 3590, 0.5], [3610, 'tp', 3590, 1]], [0.8]]);
  assert.deepEqual(closing(upload([], [[moved]], { all: true }).list).map((x) => x[1]), ['sl', 'tp']);
  const short = (p: ShotPosition): ShotPosition => ({ ...p, type: 'SHORT', exit: 7200 - p.exit, stop: 7200 - p.stop! });
  const sold = { legs: ended.legs.map((l): ShotLeg => ({ ...l, side: l.dir === 'in' ? 'sell' : 'buy', price: 7200 - l.price!, level: l.level && 7200 - l.level })) };
  assert.deepEqual(upload(from([[short(first)]]), [sold]).list.map((t) => [t.rr, t.fill!.stop]).sort(), [[0.5, 3610], [1, 3610]]);
  // Kapanışın kendi yazdığı stop durur
  const tight = { ...last, stop: 3596 };
  assert.deepEqual(upload(from([[tight]]), [[first, tight]]).list.map((t) => t.fill!.stop).sort(), [3590, 3596]);
  // Giriş işleminin gideri ilk kapanışındır
  const charged = { legs: (DEALS as { legs: ShotLeg[] }).legs.map((l) => (l.dir === 'in' ? { ...l, fees: -0.5 } : l)) };
  assert.deepEqual([last, first].map((p) => upload(from([[p]]), [charged]).list.map((t) => t.fill!.net).sort()), [[39.5, 80], [40, 80]]);
  // Numarasını ve açılışını yazmayan kayıt (satırın ayrıntısı kapalıydı) da kapanışından tanınır
  const shut = { ...last, ticket: null, openedAt: null };
  const closed = upload([], [[shut]], { all: true }).list;
  assert.deepEqual([upload(closed, [DEALS]).added, sum(upload(closed, [DEALS]).list)], [1, WHOLE]);
  // Aynı saniyede açılmış ama numarasının bir hanesi yanlış okunmuş kayıt da
  const misread = from([[{ ...last, ticket: '9313101' }]]);
  assert.deepEqual([upload(misread, [DEALS]).added, cents(upload(misread, [DEALS]).list.reduce((s, t) => s + t.fill!.lots!, 0))], [1, 0.08]);
  // Yönü, girişi, numarası, açılışı ya da paritesi başka olan kayıt aynı anda, aynı fiyattan kapanmış da olsa onun parçası değildir
  const strangers = [{ ...shut, type: 'SHORT' as const, profit: -80, stop: 3650 }, { ...shut, entry: 3650, profit: -120 }, { ...shut, ticket: '1999999' }, { ...shut, openedAt: '2026-12-30T08:00:08' }].map((p) => upload([], [[p]], { all: true }).list[0]);
  for (const t of [...strangers, { ...closed[0], asset: 'EURUSD' }]) assert.deepEqual(upload([t], [DEALS]).list.filter((x) => x.id !== t.id).map((x) => x.fill!.lots), [0.08]);
  // Öteki hesap türündeki parça bölünmez, sorulur
  const demo = upload([], [[last]], { kind: 'DEMO' }).list;
  assert.deepEqual([upload(demo, [DEALS]).added, asked(upload(demo, [DEALS]).drafts).map((d) => [d.fill.lots, d.clash?.why])], [0, [[0.08, 'part']]]);
  // Bir emrin aynı saniyedeki iki işlemi tek satırda yazıldıysa da onun içindedir
  const pieces = [{ ...last, lots: 0.01, profit: 20 }, { ...last, lots: 0.03, profit: 60 }];
  for (const images of [[[last], deals(3590, first, ...pieces)], [deals(3590, first, ...pieces), [last]]]) assert.deepEqual([sum(from(images)), asked(upload([], images).drafts).length], [WHOLE, 0]);
  // Dökümün üçüncü bir kapanış söylediği pozisyonda ikisi de gerçekten ayrıdır
  const three = deals(3590, total, last);
  for (const rounds of [[[[total], [last], three]], [[[total], [last]], [three]], [[[last]], [three]]]) assert.deepEqual(sum(from(...rounds)), DOUBLED);
});

test('İki kez kayıtlı kapanış dökümle anlaşılır: kendiliğinden değişmez, seçilirse yalnızca kalanı yazar', () => {
  const note = { notes: 'not', screenshot: 'data:image/png;base64,AAAA', reason: '4H FVG' } as Partial<Trade>;
  const doubled = upload([], [[total], [last]], { all: true }).list.map((t) => ({ ...t, ...note }));
  assert.deepEqual(sum(doubled), DOUBLED);
  for (const list of [doubled, [...doubled].reverse(), reopened(doubled)]) for (const images of [[DEALS], [DEALS, [total], [last]], [[first], [total], [last]]]) {
    const x = upload(list, images);
    const twice = x.drafts.filter((d) => d.clash?.why === 'twice');
    assert.deepEqual([x.added, sum(x.list), twice.map((d) => [d.existing?.fill?.lots, d.clash?.with.lots, d.clash?.whole, needsLook(d), fillPatch(d)?.rr])], [0, DOUBLED, [[0.08, 0.04, undefined, true, 1]]]);
    const fixed = upload(list, images, { all: true }).list;
    assert.deepEqual([sum(fixed), fixed.length, ideasOf(fixed).length, fixed.map((t) => t.fill!.exit).sort(), new Set(fixed.map((t) => t.id))], [WHOLE, 2, 1, [3610, 3620], new Set(list.map((t) => t.id))]);
    for (const t of fixed) assert.deepEqual([t.notes, t.screenshot, t.reason, t.fill!.auto], ['not', note.screenshot, '4H FVG', t.rr]);
    settled(fixed, images);
    settled(upload(fixed, [DEALS]).list, [[total], [last], [first], DEALS]);
  }
  // Yalnızca parçaları görünüyorsa aynı fiyattan bir kapanış daha olabilir: iki kez sayıldığı söylenmez, eksik görünen kapanış sorulur
  assert.deepEqual(asked(upload(doubled, [[first, last]]).drafts).map((d) => [d.clash?.why, d.fill.exit, d.clash?.with.lots]), [['part', 3610, 0.08]]);
  // Giderler: düzeltilen kaydın tutarı, toplamdan öteki kaydınki düşülmüş halidir; biri bilinmiyorsa dökümünki
  const costs = (p: ShotPosition, fees: number | null): ShotPosition => ({ ...p, fees });
  const paid = (list: Trade[], image: Image) => sum(upload(list, [image], { all: true }).list);
  assert.deepEqual(paid(upload([], [[costs(total, -1.2)], [costs(last, -0.5)]], { all: true }).list, DEALS), [[1.5], 0.08, 118.8]);
  const unseen = upload([], [[{ ...costs(total, null), swap: -1 }], [last]], { all: true }).list;
  assert.deepEqual(paid(unseen, deals(3590, costs(first, -0.6), last)), [[1.5], 0.08, 119.4]);
  // Kalan kapanışın gideri bütününkinden başkadır, çelişki değildir
  assert.deepEqual(upload(unseen, [deals(3590, costs(first, -0.6), last)]).drafts.filter((d) => d.clash?.why === 'twice').map((d) => d.suspect), [null]);
});

test('İki kez kayıtlı ama güvenle düzeltilemeyen kayıt değiştirilmez, yalnızca söylenir', () => {
  const doubled = upload([], [[total], [last]], { all: true }).list;
  const typed = (lots: number, rr: number) => doubled.map((t) => (t.fill!.lots === lots ? { ...t, rr, fill: { ...t.fill!, auto: undefined } } : t));
  // Bütünün sonucu elle yazılmış: ona dokunulmaz
  const whole = upload(typed(0.08, 1.4), [DEALS], { all: true });
  assert.deepEqual([whole.drafts.filter((d) => d.clash?.why === 'twice').map((d) => [fillPatch(d), needsLook(d)]), whole.list.find((t) => t.fill!.lots === 0.08)?.rr], [[[null, true]], 1.4]);
  // Parçanınki elle yazılmış: o kalır, bütününki düzelir
  const part = upload(typed(0.04, 2.3), [DEALS], { all: true }).list;
  assert.deepEqual(part.map((t) => [t.rr, t.fill!.exit]).sort(), [[1, 3610], [2.3, 3620]]);
  // Parçalarının hepsi ayrıca kayıtlı: kalan kapanışı yoktur
  const three = [...doubled, ...from([[first]])];
  const x = upload(three, [DEALS], { all: true });
  assert.deepEqual([x.drafts.filter((d) => d.clash?.why === 'twice').map((d) => [d.existing?.fill?.lots, d.clash?.whole, fillPatch(d)]), x.added], [[[0.08, true, null]], 0]);
  // Prop ile Demo toplanmaz: biri bütünü, öteki parçayı yazsa da iki kez sayılmıyordur
  const pools = [...from([[total]]), ...upload([], [[last]], { kind: 'DEMO' }).list];
  for (const kind of ['PROP', 'DEMO'] as const) assert.ok(upload(pools, [DEALS], { kind }).drafts.every((d) => d.clash?.why !== 'twice'));
  const { positions } = gather([{ positions: [], lost: [], ...(DEALS as { legs: ShotLeg[] }), view: 'deals' }]);
  assert.ok(toDrafts(positions, pools, ['XAUUSD']).every((d) => d.clash?.why !== 'twice'));
  // Son kapanışı gerçek fiyatla tutmayan pozisyon bölünmez, sorulur
  assert.deepEqual([positions[0], { ...positions[0], priced: false }].map((p) => split(p, 'XAUUSD', from([[last]]), () => true).length), [2, 1]);
  // Kapanışların hepsi aynı fiyattansa yalnızca döküm kesindir: yan yana iki satır, büyüğün ayrı bir parça olmadığını göstermez
  const even = { ...first, exit: 3620, profit: 80 };
  const same = upload([], [[{ ...total, exit: 3620, profit: 160 }], [last]], { all: true }).list;
  const flagged = (image: Image) => upload(same, [image]).drafts.filter((d) => d.clash?.why === 'twice').length;
  assert.deepEqual([flagged(deals(3590, even, last)), flagged([even, last])], [1, 0]);
});

test('Üç parçada kapanan pozisyon: kayıtların yazdığı kapanışlar toplamlarından bulunur', () => {
  const third = gold({ lots: 0.02, exit: 3650, profit: 100, closedAt: '2026-12-30T12:03:03' });
  const all = deals(3590, first, last, third);
  const WANT = [[2.2], 0.1, 220];
  for (const images of [[[first, last]], [[last, third]], [[first], [third]], [[third]]]) {
    const x = upload(from(images), [all]);
    assert.deepEqual([x.added, asked(x.drafts).length, sum(x.list)], [1, 0, WANT]);
    settled(x.list, [all]);
  }
  // İç içe olmayan, ortak kapanışlı iki kayıt: birinden ötekinin tutarı düşülmez
  const crossed = [...from([[first, last]]), ...from([[last, third]])];
  assert.deepEqual([sum(crossed)[1], sum(upload(crossed, [all], { all: true }).list)], [0.14, WANT]);
  // İç içe üç kayıt: her biri kalan kapanışına iner, tutarları bir kez düşülür
  const nested = [...upload([], [[first, last]], { all: true }).list, ...from([[first]]), ...from([[gold({ lots: 0.1, exit: 3622, profit: 220, fees: -1, closedAt: third.closedAt })]])];
  const fixed = upload(nested, [all], { all: true }).list;
  assert.deepEqual([fixed.map((t) => [t.fill!.lots, t.fill!.exit, t.fill!.net]).sort(), sum(fixed)], [[[0.02, 3650, 99], [0.04, 3610, 40], [0.04, 3620, 80]], [[2.2], 0.1, 219]]);
  // Hangi kapanışları yazdığı bulunamayan kayıt varsa eksik görünen kapanışlar eklenmez, sorulur; ötekinin kaydı yine kendi satırını alır
  const odd = [...from([[gold({ lots: 0.05, exit: 3612, profit: 60 })]]), ...from([[last]])];
  assert.deepEqual([upload(odd, [all]).added, upload(odd, [all]).asked.map((d) => [d.fill.lots, d.fill.net]), upload(odd, [all]).drafts.length], [0, [[0.06, 140]], 2]);
  // Görünmeyen kapanışı görünene benzeyen iki kayıt çelişmez: yan yana üç satır bütün değildir
  const even = [gold({ exit: 3620, profit: 80 }), last, third, gold({ lots: 0.02, exit: 3660, profit: 120, closedAt: third.closedAt })];
  const pairs = [...from([[even[0], third]]), ...from([[even[1], even[3]]])];
  assert.deepEqual(upload(pairs, [even.slice(1)]).drafts.filter((d) => d.clash?.why === 'twice'), []);
});

test('Kapanışların toplamı: lot, ağırlıklı çıkış ve son an birlikte tutar; ayrı duranlar ve tutarı tutanlar önce gelir', () => {
  const [a, b, c] = [{ closedAt: 61_000, exit: 3610, lots: 0.04, net: 40 }, { closedAt: 122_000, exit: 3620, lots: 0.04, net: 80 }, { closedAt: 122_000, exit: 3620, lots: 0.04, net: 79 }];
  const whole = { closedAt: 122_000, exit: 3615, lots: 0.08 };
  assert.deepEqual([piecesOf(whole, [a, b]), piecesOf({ ...whole, lots: 0.09 }, [a, b]), piecesOf({ ...whole, exit: 3616 }, [a, b]), piecesOf({ ...whole, closedAt: 61_000 }, [a, b])], [[a, b], null, null, null]);
  assert.deepEqual([piecesOf({ ...whole, net: 119 }, [a, b, c]), piecesOf({ ...whole, net: 120 }, [a, c, b]), piecesOf({ ...whole, net: 120 }, [a, b, c], new Map([[b, 1]]))], [[a, c], [a, b], [a, c]]);
  const same = { closedAt: 61_000, exit: 3610, lots: 0.08 };
  assert.deepEqual([piecesOf({ ...whole, lots: null }, [a, b]), piecesOf({ ...whole, exit: 3610, lots: 0.04 }, [a, { ...b, lots: null }]), piecesOf({ ...a, net: null }, [{ ...b, lots: null }, a])], [null, null, [a]]);
  assert.deepEqual([12, 13].map((length) => piecesOf(same, Array.from({ length }, () => a))?.length), [2, undefined]);
});

test('Parça parça kapanan pozisyonun ortalama çıkışı değil, son kapanışı gerçek fiyatla sınanır', () => {
  const [p] = upload([], [DEALS]).drafts;
  assert.equal(p.fill.exit, 3615);
  const part = (x: ShotPosition): ShotPosition => ({ ...x, place });
  const row: ShotPosition = { ...total, parts: [part(first), part(last)], complete: true };
  assert.deepEqual([checkRow(row).exits, checkRow(total).exits], [[3620], [3615]]);
  const check = (close: [number, number] | null, moved = false) => priced([row], { moved, rows: [{ open: [0, 0], close, at: { open: 1_000_000, close: 5_000_000 } }] })[0];
  assert.deepEqual([check([0, 0]).priced, check([0, 0]).exit, check([0, 0]).parts!.map((x) => [x.priced, x.exit, x.at]), check(null).priced], [true, 3615, [[true, 3610, undefined], [true, 3620, undefined]], false]);
  // Tek kapanışlı pozisyonun ayrıca sınanacak kapanışı yoktur
  assert.deepEqual([[first], [first, last]].map((outs) => gather([{ positions: [], lost: [], legs: (deals(null, ...outs) as { legs: ShotLeg[] }).legs, view: 'deals' }]).positions.map((x) => x.parts?.length)), [[undefined], [2]]);
  // Saati fiyattan başka bulunan sunucuda kapanışların hepsi aynı kadar kayar
  assert.deepEqual(check([0, 0], true).parts!.map((x) => x.at), [{ open: 1_000_000, close: 5_000_000 - 61_000 }, { open: 1_000_000, close: 5_000_000 }]);
  const hour = (x: ShotPosition): ShotPosition => { const f = factsOf(x)!; return { ...x, at: { open: f.openedAt! + 3_600_000, close: f.closedAt + 3_600_000 } }; };
  const late = upload(from([[hour(last)]]), [[hour(total)], [hour(first)], [hour(last)]]);
  assert.deepEqual([late.added, sum(late.list), late.list.map((t) => t.fill!.closedAt).sort()], [1, WHOLE, [first, last].map((x) => factsOf(x)!.closedAt + 3_600_000)]);
});
