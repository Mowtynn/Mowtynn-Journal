import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AccountCategory, Trade } from '../src/types';
import { inCloseOrder } from '../src/lib/closeOrder';
import { afterLoss, oneADay, tradeDays } from '../src/lib/dayOrder';
import { accountsIn, doubtsIn, ideasOf, partsOf, recordsOf } from '../src/lib/ideas';
import { recentWindow } from '../src/lib/recentWindow';
import { byCreatedDesc, prepareShots, prepareTradeSave } from '../src/lib/recordStore';
import { fillPatch, guessR, needsLook, recordOf, toDrafts, type ShotDraft } from '../src/lib/shotImport';
import { acrossZones, gather } from '../src/lib/shotLegs';
import type { ShotLeg } from '../src/lib/shotMt5';
import type { ShotPosition } from '../src/lib/shotText';
import { isGuess, recordedR } from '../src/lib/stake';
import { handTyped, netROf, normalizeTrade, normalizeTrades } from '../src/lib/tradeModel';
import { prepareTradeExportRows } from '../src/utils/exportTrades';

/*
 * MT5 aktarımının kabul testleri: aynı hesabın görüntüleri ayrı ayrı günlerde, eksik ve ters sırayla gelir. Satırlar görüntü okuyucusunun
 * ürettiği biçimdedir, sayılar uydurmadır. Her test boş defterle başlar; `upload` bir yükleme turudur
 */
const place = { y: 0, h: 6, top: -3, bottom: 3 };
const gold = (o: Partial<ShotPosition>): ShotPosition => ({
  zone: 'mt5', symbol: 'XAUUSD', type: 'LONG', lots: 0.04, entry: 3600, exit: 3630, stop: 3590, target: null, profit: 120, swap: 0, fees: 0,
  openedAt: '2026-12-30T10:01:01', closedAt: '2026-12-30T11:01:01', ticket: '1313101', place, ...o,
});
const order = (p: ShotPosition, stop: number | null, target: number | null = null): ShotLeg => ({
  view: 'orders', symbol: p.symbol, side: p.type === 'LONG' ? 'buy' : 'sell', dir: null, lots: p.lots, price: p.entry, at: p.openedAt!, profit: null, swap: null, fees: null,
  stop, target, id: p.ticket, order: null, by: null, level: null, place,
});
/** 40 dolar riskle +120 dolar */
const A = gold({});
/** Aynı hesapta, A açıkken, aynı stopla: 40 dolar riskle -40 dolar */
const B = gold({ exit: 3590, profit: -40, ticket: '1313121', openedAt: '2026-12-30T10:21:01', closedAt: '2026-12-30T11:21:01' });
/** Başka hesabın işlemi, numarası A'nınkiyle aynı */
const C = gold({ entry: 3550, exit: 3570, stop: 3540, profit: 80, openedAt: '2026-12-14T10:01:01', closedAt: '2026-12-14T12:30:45' });
/** Stopu yazmayan, 40 sent gitmiş işlem: -4 dolar */
const T = gold({ lots: 0.1, exit: 3599.6, stop: null, profit: -4, ticket: '1313141', openedAt: '2026-12-30T14:10:11', closedAt: '2026-12-30T14:25:42' });

type Image = ShotPosition[] | { legs: ShotLeg[] };
interface Choice { kind?: AccountCategory; /** Kullanıcının listede yazdığı sonuç, numarasına göre */ typed?: Record<string, number>; /** İncelenecekler de seçilir */ all?: boolean }
let saves = 0;
/** İçe aktarma penceresinin yaptığı: görüntüler birleşir, satırlar kayıtlarla eşlenir, seçili gelenler kaydedilir */
function upload(list: Trade[], images: Image[], { kind = 'PROP', typed = {}, all = false }: Choice = {}) {
  const g = gather(images.map((x) => ({ positions: Array.isArray(x) ? x : [], lost: [], ...(Array.isArray(x) ? {} : { legs: x.legs, view: x.legs[0].view }) })));
  const drafts = toDrafts(g.positions, list, ['XAUUSD', 'EURUSD'], g.orders, kind);
  const on = (d: ShotDraft) => all || !needsLook(d);
  const fresh = drafts.filter((d) => !d.existing && !fillPatch(d));
  const patches = drafts.filter(on).flatMap((d) => fillPatch(d) ?? []);
  const hand = (d: ShotDraft): number | undefined => (d.r === null ? typed[d.fill.ticket ?? ''] : undefined);
  const records = fresh.filter(on).map((d) => recordOf(d, hand(d) ?? d.r ?? guessR(d) ?? 0, kind, hand(d) !== undefined));
  const next = [...list];
  for (const { trade } of prepareShots(list, records, patches, new Set(), ++saves * 1000).list) { const i = next.findIndex((t) => t.id === trade.id); if (i < 0) next.push(trade); else next[i] = trade; }
  return { list: next.sort(byCreatedDesc), drafts, added: records.length, patched: patches.length, asked: fresh.filter(needsLook) };
}
const from = (...rounds: Image[][]) => rounds.reduce<Trade[]>((list, images) => upload(list, images).list, []);
/** Uygulama kapanıp açılmış gibi: kayıt JSON'dan ve temizlikten geçer */
const reopened = (list: Trade[]) => normalizeTrades(JSON.parse(JSON.stringify(list)));
const rs = (list: readonly Trade[]) => ideasOf(list).map((t) => t.rr).sort((a, b) => b - a);
/** Kaydın kullanıcıyı ilgilendiren hali; hesap anahtarlarının sırası önemsizdir */
const state = (list: readonly Trade[]) => list.map((t) => JSON.stringify([t.id, t.rr, t.status, Object.entries({ ...t.fill, account: t.fill?.account?.split(' ').length ? 'var' : 'yok' }).sort()])).sort();

/* ---------- 1. Aynı numaralı başka işlem ---------- */

test('Aynı numaralı başka işlem kayıtlı sayılmaz: yeni satır kaybolmaz, kayıt değişmez', () => {
  const stored = from([[A]]);
  const { list, added, patched } = upload(stored, [[C]]);
  assert.deepEqual([added, patched, list.map((t) => [t.fill!.entry, t.rr])], [1, 0, [[3600, 3], [3550, 2]]]);
  assert.deepEqual(list.find((t) => t.fill!.entry === 3600), stored[0]);
  // İki ayrı görüntü tek turda; sırası önemsiz. Yeniden yüklenince hiçbiri eklenmez, değişmez
  for (const images of [[[A], [C]], [[C], [A]]]) {
    const both = from(images);
    assert.deepEqual(both.map((t) => [t.fill!.entry, t.rr]), [[3600, 3], [3550, 2]]);
    assert.deepEqual([upload(both, images).added, upload(both, images).patched, upload(both, [[C]]).added], [0, 0, 0]);
  }
  // Tek başına da birlikte de aktarılsa işlemin kimliği aynıdır: ikinci cihaz çoğaltmaz
  assert.deepEqual(from([[A], [C]]).map((t) => t.id).sort(), list.map((t) => t.id).sort());
  // İki hesap: ortak anahtar almazlar, tek işlem sayılmazlar
  for (const l of [list, from([[A], [C]])]) assert.equal(new Set(l.map((t) => t.fill!.account)).size, 2);
});

test('Aynı numaralı başka işlemin emri kayıtlı işlemin stopuna ve sonucuna dokunmaz', () => {
  const stored = from([[A]]);
  const alone = upload(stored, [{ legs: [order(C, 3540)] }]);
  assert.deepEqual([alone.patched, alone.list], [0, stored]);
  // Pozisyonla aynı turda da: emir kendi pozisyonununkidir
  assert.deepEqual(from([[A], { legs: [order(C, 3540)] }])[0].fill!.first, undefined);
  const together = upload(stored, [[C], { legs: [order(C, 3540), order(A, 3590)] }]).list;
  assert.deepEqual(together.map((t) => [t.fill!.entry, t.rr, t.fill!.first]), [[3600, 3, { stop: 3590 }], [3550, 2, { stop: 3540 }]]);
  // Kendi emri tamamlar; açılış saatinden önce verilmiş bekleyen emir de (fiyatı ve lotu tutar)
  const waiting = { ...order(A, 3590), at: '2026-12-30T08:15:00' };
  assert.deepEqual(upload(stored, [{ legs: [waiting] }]).list[0].fill!.first, { stop: 3590 });
  assert.equal(upload(stored, [{ legs: [{ ...waiting, lots: 0.5 }] }]).patched, 0);
  // Numarası okunamayan emir: anı, fiyatı, lotu ve hesap türü birlikte tutmalı
  const bare = { ...order(A, 3590), id: null };
  assert.deepEqual([upload(stored, [{ legs: [bare] }]).patched, upload(stored, [{ legs: [{ ...bare, lots: 0.5 }] }]).patched, upload(stored, [{ legs: [bare] }], { kind: 'DEMO' }).patched], [1, 0, 0]);
});

test('Numarası aynı ama bilgilerinin bir kısmı çelişen satır sorulur: kaydedilmez, kaybolmaz, kayıt değişmez', () => {
  const stored = from([[A]]);
  const cases: [string, ShotPosition][] = [
    ['giriş fiyatı', { ...A, entry: 3550, profit: 320 }],
    ['günü', { ...A, openedAt: '2026-12-14T10:01:01', closedAt: '2026-12-14T11:01:01' }],
    ['açılış anı ve çıkışı', { ...A, openedAt: '2026-12-29T09:10:20', exit: 3620, profit: 80 }],
  ];
  for (const [name, p] of cases) {
    const { list, asked, patched, drafts } = upload(stored, [[p]]);
    assert.deepEqual([patched, list, asked.length, drafts[0].existing, drafts[0].clash?.with?.id], [0, stored, 1, null, stored[0].id], name);
    // Kullanıcı seçerse ayrı kayıttır
    assert.equal(upload(stored, [[p]], { all: true }).list.length, 2, name);
  }
  // Sağlaması tutmayan satır (aynı saniyede açılmış iki pozisyonun İşlemler'de karışan çıkışları) kayıtlı işlemin kendisidir: sorulmaz, tutarı yazılmaz
  const mixed: ShotPosition = { ...A, exit: 3590, profit: -40, closedAt: '2026-12-30T12:30:09', unsure: 'look', first: { stop: 3590, target: null } };
  const bare = from([[{ ...A, lots: null, swap: null, fees: null }]]);
  for (const list of [stored, bare]) {
    const { asked, added, drafts } = upload(list, [[mixed]]);
    assert.deepEqual([asked.length, added, drafts[0].existing?.id], [0, 0, list[0].id]);
    const { first, ...rest } = fillPatch(drafts[0])!.fill!;
    assert.deepEqual([first, { ...rest, account: undefined }], [{ stop: 3590 }, { ...list[0].fill, account: undefined }]);
  }
  // Yönü ya da paritesi başka olan aynı numara başka işlemdir
  assert.equal(upload(stored, [[{ ...A, type: 'SHORT', exit: 3570, stop: 3610 }]]).list.length, 2);
});

test('Dakika ve saniye, saat dilimi kayması ve tek hanesi yanlış okunmuş satır çelişki değildir', () => {
  const minutes = { ...A, openedAt: '2026-12-30T10:01:00', closedAt: '2026-12-30T11:01:00' };
  const exact = upload(from([[minutes]]), [[A]]);
  assert.deepEqual([exact.added, exact.asked.length, exact.list.length, exact.list[0].fill!.openedAt! % 60_000], [0, 0, 1, 1000]);
  assert.deepEqual(upload(from([[A]]), [[minutes]]).patched, 0);
  // Sunucu saati bir aktarımda fiyattan, ötekinde sabit farkla bulunmuş: iki an da aynı kadar kayar, fiyatlar aynı
  const shifted = { ...A, openedAt: '2026-12-30T11:01:01', closedAt: '2026-12-30T12:01:01' };
  assert.deepEqual([upload(from([[A]]), [[shifted]]).added, upload(from([[A]]), [[shifted]]).asked.length], [0, 0]);
  // Kapanışının ya da çıkışının bir hanesi yanlış okunmuş
  for (const p of [{ ...A, closedAt: '2026-12-30T11:07:01' }, { ...A, exit: 3680 }]) assert.deepEqual([upload(from([[A]]), [[p]]).added, upload(from([[A]]), [[p]]).asked.length], [0, 0]);
  // Örtüşen iki görüntüde girişi birinde yanlış okunmuş satır, sağlaması tutan haliyle bir kez alınır
  assert.deepEqual(from([[A], [{ ...A, entry: 3800 }]]).map((t) => t.fill!.entry), [3600]);
});

test('Prop ile Demo: numara da saat de iki hesap türünü birbirine bağlamaz', () => {
  const demo = upload([], [[A]], { kind: 'DEMO' }).list;
  const { list } = upload(demo, [[C], { legs: [order(C, 3540)] }], { kind: 'PROP' });
  assert.deepEqual(list.map((t) => [t.accountCategory ?? 'PROP', t.fill!.entry, t.rr]), [['DEMO', 3600, 3], ['PROP', 3550, 2]]);
  assert.deepEqual(list.find((t) => t.accountCategory === 'DEMO'), demo[0]);
  // Aynı anda açık, aynı yönde, aynı stopla: ayrı hesap türü ayrı işlemdir
  assert.deepEqual(rs(upload(demo, [[B]], { kind: 'PROP', all: true }).list), [3, -1]);
  // Demoda elle girilmiş, saati tutan işlem Prop görüntüsüyle tamamlanmaz; Demo görüntüsüyle tamamlanır
  const { fill: _f, ...typed } = demo[0];
  const hand = [{ ...typed, id: 'elle', rr: 2.5 }] as Trade[];
  const prop = upload(hand, [[A]], { kind: 'PROP' });
  assert.deepEqual([prop.patched, prop.added, prop.asked.map((d) => d.clash?.why), prop.list], [0, 0, ['pool'], hand]);
  assert.deepEqual(upload(hand, [[A]], { kind: 'PROP', all: true }).list.map((t) => [t.accountCategory ?? 'PROP', t.rr]).sort(), [['DEMO', 2.5], ['PROP', 3]]);
  assert.deepEqual([upload(hand, [[A]], { kind: 'DEMO' }).patched, upload(hand, [[A]], { kind: 'DEMO' }).list[0].rr], [1, 2.5]);
  // Numarası yazmayan iki satır, iki hesapta aynı dakikada aynı fiyatlarla: başka türdeyse sorulur, aynı türdeyse aynı işlemdir. Numara tutuyorsa zaten odur
  const bare = { ...A, ticket: null };
  assert.deepEqual([upload(from([[bare]]), [[bare]], { kind: 'DEMO' }).asked.map((d) => d.clash?.why), upload(from([[bare]]), [[bare]]).asked.length], [['pool'], 0]);
  assert.deepEqual([upload(demo, [[A]]).added, upload(demo, [[A]]).asked.length, upload(demo, [[A]]).list], [0, 0, demo]);
});

/* ---------- 2. Sonradan gelen hesap, lot ve net tutar ---------- */

const WANTED = [1];
test('A, sonra B, sonra ikisini gösteren görüntü: hesapları bağlanır, tek işlem +1R; sıra ve yeniden açma sonucu değiştirmez', () => {
  assert.deepEqual(rs(from([[A, B]])), WANTED);
  for (const [one, two] of [[A, B], [B, A]]) {
    const apart = from([[one]], [[two]]);
    assert.deepEqual([rs(apart), doubtsIn(apart, apart).account], [[3, -1], 1]);
    const { list, patched, added } = upload(reopened(apart), [[B, A]]);
    assert.deepEqual([patched, added, list.length, rs(list), rs(reopened(list)), netROf(ideasOf(list))], [2, 0, 2, WANTED, WANTED, 1]);
    // İki ham giriş kendi sonucuyla durur
    assert.deepEqual(list.map((t) => [t.fill!.ticket, t.rr, t.fill!.net]).sort(), [['1313101', 3, 120], ['1313121', -1, -40]]);
    // Aynı görüntüler yeniden: değişiklik yok
    for (const again of [[[A, B]], [[A]], [[B]], [[A], [B, A]]]) assert.deepEqual([upload(list, again).patched, upload(list, again).added, upload(list, again).list], [0, 0, list]);
  }
});

test('Hesabı zaten bilinen kayıt yeniden güncellenmez: anahtar yalnızca yeni bir bağ kurulurken eklenir', () => {
  const other = (n: number, more: Partial<ShotPosition> = {}) => gold({ entry: 3600 + n, exit: 3630 + n, stop: 3590 + n, ticket: `13132${n}0`, openedAt: `2026-12-2${n}T10:01:01`, closedAt: `2026-12-2${n}T11:01:01`, ...more });
  const [a, b, c, d, e] = [1, 2, 3, 4, 5].map((n) => other(n));
  // a ile b bir hesapta, c ayrı görülmüş; b ile c'yi gösteren görüntü ikisini bağlar. a'nın b'den bağlı olduğu bilinir
  const apart = from([[a, b]], [[c]]);
  const linked = upload(apart, [[b, c, d]]);
  assert.deepEqual([linked.added, linked.patched], [1, 2]);
  const all = upload(linked.list, [[a, b, c, d, e]]);
  assert.deepEqual([all.added, all.patched], [1, 0]);
  assert.equal(new Set(all.list.map(accountsIn(all.list))).size, 1);
});

test('Bağlanan işlemi her ekran bir kez sayar: Net R, işlem sayısı, günün sırası, listeler', () => {
  const late = upload(from([[A]], [[B]]), [[A, B]]).list;
  const [idea] = ideasOf(late);
  assert.deepEqual([ideasOf(late).length, idea.rr, idea.status, partsOf(idea).map((p) => p.share), recordsOf([idea]).length], [1, 1, 'WIN', [0.5, 0.5], 2]);
  const [days, ids] = [tradeDays(ideasOf(late)), new Set([idea.id])];
  const one = oneADay(days, ids);
  assert.deepEqual([one.days, one.multi, one.all.n, one.all.netR, one.first.netR, afterLoss(days, ids).days], [1, 0, 1, 1, 1, 0]);
  const recent = recentWindow(inCloseOrder(ideasOf(late)));
  assert.deepEqual([recent.n, recent.points.length], [1, 0]);
  const rows = prepareTradeExportRows(ideasOf(late));
  assert.deepEqual([rows.length, rows.map((x) => x['İşlemin Sonucu (R)'])], [2, [1, '-']]);
  // Tek görüntüden aktarılanla aynı defter
  assert.deepEqual(state(late), state(from([[A, B]])));
});

test('Lotu ve net tutarı ilk görüntüde okunamayan işlem ikincisinde tamamlanır; eski kayıt yalnızca birlikte görülünce bağlanır', () => {
  const blind = (p: ShotPosition) => ({ ...p, lots: null, swap: null, fees: null });
  const first = from([[blind(A), blind(B)]]);
  assert.deepEqual([first.map((t) => [t.fill!.lots, t.fill!.net]), rs(first)], [[[undefined, undefined], [undefined, undefined]], [3, -1]]);
  const { list, patched } = upload(first, [[A, B]]);
  assert.deepEqual([patched, list.map((t) => [t.fill!.lots, t.fill!.net]), rs(list), upload(list, [[A, B]]).patched], [2, [[0.04, -40], [0.04, 120]], WANTED, 0]);
  // Hesap anahtarı olmayan eski kayıtlar: ayrı ayrı yüklenince bağlanmaz, aynı görüntüde görülünce bağlanır
  const old = from([[A, B]]).map((t) => { const { account: _a, ...fill } = t.fill!; return { ...t, fill } as Trade; });
  assert.deepEqual(rs(old), [3, -1]);
  assert.deepEqual(rs(upload(upload(old, [[A]]).list, [[B]]).list), [3, -1]);
  assert.deepEqual(rs(upload(old, [[A, B]]).list), WANTED);
});

test('Giderleri sonradan okunan işlem: net tutar yazılır, uygulamanın hesapladığı sonuç bir kez giderleriyle düzelir', () => {
  const paid = { ...A, swap: -1.5, fees: -3.3 };
  const first = from([[{ ...paid, swap: null, fees: null }]]);
  assert.deepEqual([first[0].rr, first[0].fill!.net], [3, undefined]);
  const { list } = upload(first, [[paid]]);
  // 115.20 / 40
  assert.deepEqual([list[0].rr, list[0].fill!.net, state(list)], [2.9, 115.2, state(from([[paid]]))]);
  assert.equal(upload(list, [[paid]]).patched, 0);
});

test('0.4 + 0.6 lotluk kısmi çıkış tek işlemdir: örtüşen görüntülerde, ayrı turlarda, tabloda; hiçbir parçası kaybolmaz, iki kez sayılmaz', () => {
  const deal = (o: Partial<ShotLeg>): ShotLeg => ({ view: 'deals', symbol: 'XAUUSD', side: 'sell', dir: 'out', lots: 1, price: 3600, at: '2026-12-29T10:01:01', profit: 0, swap: 0, fees: 0, stop: null, target: null, id: null, order: null, by: null, level: null, place, ...o });
  const enter = deal({ side: 'buy', dir: 'in', id: '9001', order: '1313200' });
  const part1 = deal({ lots: 0.4, price: 3620, at: '2026-12-29T10:40:30', profit: 800, id: '9002', order: '1313210' });
  const part2 = deal({ lots: 0.6, price: 3630, at: '2026-12-29T11:05:12', profit: 1800, id: '9003', order: '1313211' });
  const opening = { legs: [order(gold({ lots: 1, ticket: '1313200', openedAt: enter.at }), 3590)] };
  // 2600 dolar / 1000 dolar
  const whole = from([{ legs: [part1, enter] }, { legs: [part2, part1] }, opening]);
  assert.deepEqual(whole.map((t) => [t.rr, t.fill!.lots, t.fill!.net, t.fill!.closedAt]), [[2.6, 1, 2600, Date.UTC(2026, 11, 29, 9, 5, 12)]]);
  assert.deepEqual(upload(whole, [{ legs: [part2, part1, enter] }, opening]).list, whole);
  // Her parçasını ayrı satırda yazan tablo: satırlar aynı ya da ayrı görüntülerde
  const [one, two] = [
    gold({ zone: 'table', ticket: '1313200', openedAt: enter.at, closedAt: part1.at, lots: 0.4, exit: 3620, profit: 800 }),
    gold({ zone: 'table', ticket: '1313200', openedAt: enter.at, closedAt: part2.at, lots: 0.6, exit: 3630, profit: 1800 }),
  ];
  for (const images of [[[one], [two]], [[two], [one]], [[one, two]]]) assert.deepEqual(from(images).map((t) => [t.rr, t.fill!.lots, t.fill!.closedAt]), [[2.6, 1, Date.UTC(2026, 11, 29, 9, 5, 12)]]);
  // Ayrı turlarda: kayıtlı parça kendi satırında duruyorsa öteki eklenir. İkisi tek pozisyondur, yeniden yüklenince değişmez
  const half = from([[one]]);
  for (const images of [[[one, two]], [[one], [two]]]) {
    const { list, added, patched } = upload(half, images);
    assert.deepEqual([added, patched, list.length, rs(list), list.find((t) => t.id === half[0].id)], [1, 0, 2, [2.6], half[0]]);
    const again = upload(list, [[one, two]]);
    assert.deepEqual([again.added, again.asked.length, again.list.length, rs(again.list)], [0, 0, 2, [2.6]]);
    assert.deepEqual([upload(again.list, [[one, two]]).list, upload(again.list, [[two]]).list, upload(again.list, [[two]]).asked.length], [again.list, again.list, 0]);
  }
  // Tek başına gelen satır, kayıtlı bütünün parçası da olabilir: sorulur
  for (const stored of [half, from([[one, two]])]) {
    const lone = upload(stored, [[stored === half ? two : one]]);
    assert.deepEqual([lone.list, lone.asked.map((d) => [d.clash?.why, d.clash?.with.id])], [stored, [['part', stored[0].id]]]);
  }
  // Aynı pozisyonu bütün olarak yazan MT5 ile parça parça yazan tablo birlikte: tablonun satırları ayrıca sayılmaz, hesabı aynıdır
  const mt5 = gold({ ticket: '1313200', openedAt: enter.at, closedAt: part2.at, lots: 1, exit: 3626, profit: 2600, shots: [0] });
  const parts = [one, two].map((p) => ({ ...p, zone: 'tr' as const, openedAt: '2026-12-29T11:01:01', closedAt: p.closedAt.replace('T10', 'T11').replace('T11:05', 'T12:05'), shots: [1] }));
  assert.deepEqual(acrossZones([[mt5], parts]).map((p) => [p.lots, p.exit, p.profit, p.shots]), [[1, 3626, 2600, [0, 1]]]);
});

test('Aynı numara, aynı açılış ayrıcalığı yalnızca aynı pozisyonundur: girişi başka olan kayıt kendiliğinden birleşmez', () => {
  const [a] = from([[A]]);
  const other = { ...a, id: 'öteki', rr: -1, fill: { ...a.fill!, entry: 3550, stop: 3540, exit: 3540, net: -40, account: 'başka' } } as Trade;
  assert.deepEqual([ideasOf([a, other]).length, doubtsIn([a, other], [a, other]).account], [2, 1]);
});

/* ---------- 3. Sonucun kaynağı ---------- */

test('Stopu bilinmeyen işlemin 0R’si tahmindir: ilk stop sonradan gelince -1R olur, iki görüntü birlikte gelince de', () => {
  const guessed = from([[T]]);
  assert.deepEqual([guessed[0].rr, guessed[0].status, guessed[0].fill!.auto, isGuess(guessed[0])], [0, 'BREAKEVEN', 0, true]);
  const known = upload(reopened(guessed), [{ legs: [order(T, 3599.6)] }]);
  assert.deepEqual([known.patched, known.list[0].rr, known.list[0].status, known.list[0].fill!.first, known.list[0].fill!.stop, isGuess(known.list[0])], [1, -1, 'LOSS', { stop: 3599.6 }, undefined, false]);
  assert.deepEqual(state(known.list), state(from([[T], { legs: [order(T, 3599.6)] }])));
  assert.equal(upload(known.list, [[T], { legs: [order(T, 3599.6)] }]).patched, 0);
  // Kullanıcı 0 yazdıysa (öneriyle aynı sayı) sonuç onundur
  const typed = upload([], [[T]], { typed: { 1313141: 0 } }).list;
  const kept = upload(typed, [{ legs: [order(T, 3599.6)] }]).list[0];
  assert.deepEqual([typed[0].fill!.auto, isGuess(typed[0]), kept.rr, kept.status, kept.fill!.first], [undefined, false, 0, 'BREAKEVEN', { stop: 3599.6 }]);
});

test('İlk stop sonradan gelince otomatik +3R +1.5R olur; aynı sayı elle yazıldıysa ya da kaynağı bilinmiyorsa durur', () => {
  const opened = [{ legs: [order(A, 3580)] }];
  const [auto] = from([[A]]);
  assert.deepEqual([auto.rr, auto.fill!.auto], [3, 3]);
  const fixed = upload([auto], opened).list[0];
  assert.deepEqual([fixed.rr, fixed.status, fixed.fill!.first, fixed.fill!.stop], [1.5, 'WIN', { stop: 3580 }, 3590]);
  // Formda dokunulmuş sonuç, değeri aynı kalsa da elle yazılmıştır (AddTradeForm kaynağı siler)
  const same = { ...auto, fill: handTyped(auto.fill!) };
  // Sürüm öncesi kayıtta kaynak yazmaz: sessizce değişmez. İkisinde de yalnızca ilk stop eklenir
  assert.deepEqual([upload([same], opened).list[0].rr, upload([same], opened).list[0].fill!.first], [3, { stop: 3580 }]);
  // Elle girilmiş işlem fiyatlarını sonradan alsa da sonucu elle yazılmıştır
  const { fill: _f, ...plain } = auto;
  const completed = upload([{ ...plain, id: 'elle' } as Trade], [[A]]).list;
  assert.deepEqual([completed.length, completed[0].rr, completed[0].fill!.auto, upload(completed, opened).list[0].rr], [1, 3, undefined, 3]);
});

test('Elle değiştirilen sonuç artık uygulamanın değildir; başka alan değişince kaynağı durur', () => {
  const [auto] = from([[A]]);
  const save = (data: Partial<Trade>) => normalizeTrade(prepareTradeSave([auto], { ...data, id: auto.id }, 1, () => 'yeni').trade);
  const later = (t: Trade) => upload([t], [{ legs: [order(A, 3580)] }]).list[0].rr;
  assert.deepEqual([later(save({ rr: 2.8, status: 'WIN' })), later(save({ rr: 3, notes: 'haber' })), later(save({ rr: 3, fill: handTyped(auto.fill!) }))], [2.8, 1.5, 3]);
});

test('Günü elle değiştirilmiş kayıt yeniden aktarılınca çoğalmaz ve görüntüdeki gününe dönmez', () => {
  const [stored] = from([[A]]);
  const moved = normalizeTrade(prepareTradeSave([stored], { id: stored.id, createdAt: stored.createdAt - 86_400_000 }, 1, () => 'yeni').trade);
  assert.equal(moved.fill, undefined);
  const again = upload([moved], [[A]]);
  assert.deepEqual([again.added, again.asked.length, again.patched, again.list], [0, 0, 0, [moved]]);
});

test('Sonradan düzelen sonuç aktarımdakiyle aynı kuraldandır: endekste gece maliyeti girer, lotla tutmayan tutar girmez', () => {
  // 64 puan riskle girilmiş, stop yarıya çekilmiş ve orada kapanmış: 43.16 dolar zarar, üç gecede 13.59 dolar swap. 56.75 / 86.33
  const index = gold({ symbol: 'NAS100', lots: 1.35, entry: 25370.15, exit: 25338.18, stop: 25338.18, profit: -43.16, swap: -13.59, ticket: '1313151' });
  const known = [{ legs: [order(index, 25306.2)] }];
  const [early] = from([[index]]);
  assert.deepEqual([early.rr, upload([early], known).list[0].rr, from([[index], ...known])[0].rr], [-1.3, -0.7, -0.7]);
  // Lotu yanlış okunmuş: 120 dolar 0.4 lotla 0.3R ederdi, fiyat 3R söylüyor
  const [t] = from([[A]]);
  assert.deepEqual([recordedR({ ...t, fill: { ...t.fill!, lots: 0.4 } }), recordedR({ ...t, fill: { ...t.fill!, net: 112 } })], [3, 2.8]);
});

test('İlk stop, kapanıştaki stop ve TP karışmaz: sonradan konmuş TP ilk TP sayılmaz, genişletilmiş stop ilkinin yerine geçmez', () => {
  // 10 puan riskle girilmiş, stop 18 puana açılmış ve orada kapanmış; TP yalnızca kapanışta yazıyor
  const wide = gold({ exit: 3582, stop: 3582, target: 3640, profit: -72 });
  const [t] = upload(from([[wide]]), [{ legs: [order(wide, 3590)] }]).list;
  assert.deepEqual([t.rr, t.fill!.first, t.fill!.stop, t.fill!.target], [-1.8, { stop: 3590 }, 3582, 3640]);
  // Bilinen ilk stop, pozisyonu yeniden gösteren görüntüyle kapanıştakine dönmez
  assert.deepEqual(upload([t], [[wide]]).list, [t]);
});
