import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AccountCategory, Trade } from '../src/types';
import { afterLoss, oneADay, tradeDays } from '../src/lib/dayOrder';
import { ideasOf } from '../src/lib/ideas';
import { needsLook, scopedDrafts, toDrafts } from '../src/lib/shotImport';
import { acrossZones, gather } from '../src/lib/shotLegs';
import type { ShotLeg } from '../src/lib/shotMt5';
import type { ShotPosition } from '../src/lib/shotText';
import { from, gold, order, place, reopened, rs, state, upload, type Image } from './mt5';

/** İki hesapta aynı numarayı almış iki bağımsız işlem: emir yalnızca birini açmıştır, gün sırasında ikisi iki karardır. Sayılar uydurmadır */
const A = gold({});
const B = gold({ openedAt: '2026-12-30T12:11:21', closedAt: '2026-12-30T13:11:21', entry: 3600.7, exit: 3590.7, stop: 3590.7, profit: -40 });
/** A'nın açılış emri: ilk stopu kapanıştakinden uzaktadır */
const E = order(A, 3580);
const sheet = (...legs: ShotLeg[]): Image => ({ legs });
const at = (list: readonly Trade[], entry: number) => list.find((t) => t.fill!.entry === entry)!;
/** A ile B'nin sonucu ve ilk stopu */
const both = (list: readonly Trade[]) => [A, B].map((p) => { const t = at(list, p.entry); return [t.rr, t.fill!.first?.stop]; });
const RIGHT = [[1.5, 3580], [-1, undefined]];
const net = (list: readonly Trade[]) => Math.round(rs(list).reduce((s, r) => s + r, 0) * 10) / 10;
const other = (kind: AccountCategory): AccountCategory => (kind === 'PROP' ? 'DEMO' : 'PROP');

test('Bir emir tek pozisyon açar: hangi sırayla gelirse gelsin yalnızca A tamamlanır, aynı emir yeniden yüklenince B değişmez', () => {
  const ways: Image[][][] = [
    [[[A]], [[B]], [sheet(E)]], [[[B]], [[A]], [sheet(E)]], [[[A]], [sheet(E)], [[B]]], [[[A]], [[B], sheet(E)]], [[[B]], [[A], sheet(E)]],
    [[[A], [B], sheet(E)]], [[sheet(E), [B], [A]]], [[[A], [B]], [sheet(E)]], [[[B]], [sheet(E)], [[A]], [sheet(E)]], [[[B], sheet(E)], [[A], sheet(E)]],
  ];
  for (const [i, way] of ways.entries()) {
    const list = from(...way);
    assert.deepEqual([both(list), net(list), list.length], [RIGHT, 0.5, 2], `sıra ${i}`);
    for (const stored of [list, reopened(list), [...reopened(list)].reverse()]) {
      const again = upload(stored, [sheet(E)]);
      assert.deepEqual([again.patched, again.asked.length, state(again.list)], [0, 0, state(stored)], `yeniden, sıra ${i}`);
    }
  }
  // A hiç kayıtlı değilken de B'ye kendiliğinden bağlanmaz: saati de fiyatı da başkadır, sorulur
  const alone = upload(from([[B]]), [sheet(E)]);
  assert.deepEqual([alone.patched, alone.drafts.map((d) => d.clash?.why)], [0, ['order']]);
  // Kayıtların listedeki yeri sonucu değiştirmez
  const pair = from([[A]], [[B]]);
  for (const stored of [pair, [...pair].reverse()]) { const x = upload(stored, [sheet(E)]); assert.deepEqual([x.patched, both(x.list)], [1, RIGHT]); }
});

test('Seçili hesap türünün dışındaki kayıt kendiliğinden değişmez: tek emirle de pozisyonla birlikte de, iki yönde', () => {
  for (const kind of ['PROP', 'DEMO'] as const) {
    const a = upload([], [[A]], { kind }).list;
    // B öteki türde: emir A'nın türünde A'yı tamamlar, B'ye dokunmaz
    const two = upload(a, [[B]], { kind: other(kind), all: true }).list;
    assert.equal(two.length, 2);
    const own = upload(two, [sheet(E)], { kind });
    assert.deepEqual([own.patched, both(own.list), own.drafts.length], [1, RIGHT, 1], kind);
    for (const list of [a, two]) {
      // Öteki tür seçiliyken emir A'nındır ama A yalnızca istenirse değişir
      for (const images of [[sheet(E)], [[A], sheet(E)]] as Image[][]) {
        const far = upload(list, images, { kind: other(kind) });
        assert.deepEqual([far.patched, far.added, state(far.list)], [0, 0, state(list)], `${kind} ${list.length} ${images.length}`);
        assert.deepEqual(far.drafts.map((d) => [d.existing?.id, d.clash?.why, needsLook(d)]), [[a[0].id, 'pool', true]]);
        assert.deepEqual(both([...upload(list, images, { kind: other(kind), all: true }).list, ...two])[0], RIGHT[0]);
      }
    }
    // Yeni pozisyonla birlikte: emir kayıtlı A'nın, B kendi stopuyla eklenir
    const near = upload(a, [[B], sheet(E)], { kind: other(kind) });
    assert.deepEqual([near.added, near.patched, both(near.list)], [1, 0, [[3, undefined], [-1, undefined]]]);
    const same = upload(a, [[B], sheet(E)], { kind });
    assert.deepEqual([same.added, same.patched, both(same.list)], [1, 1, RIGHT]);
  }
});

test('Öteki hesap türünün kaydına çelişen ya da numarasız emir önerilmez; değişmeyen sorulmaz; iki türde de kayıtlıysa seçili türdeki tamamlanır', () => {
  const list = from([[A]]);
  const why = (trades: Trade[], kind: AccountCategory, ...images: Image[]) => upload(trades, images, { kind }).drafts.map((d) => [d.clash?.why, needsLook(d)]);
  const [odd, bare] = [sheet({ ...E, price: 3620 }), sheet({ ...E, id: null })];
  assert.deepEqual([why(list, 'PROP', odd), why(list, 'PROP', bare)], [[['order', true]], [[undefined, false]]]);
  assert.deepEqual([why(list, 'DEMO', odd), why(list, 'DEMO', bare)], [[], []]);
  const done = upload(list, [sheet(E)]).list;
  assert.deepEqual([why(done, 'DEMO', [A], sheet(E)), why(done, 'DEMO', [A], sheet(order(A, 3585)))], [[[undefined, false]], [['first', true]]]);
  // Aynı işlem iki türde de duruyor
  const copies = [...list, { ...upload([], [[A]], { kind: 'DEMO' }).list[0], id: 'demo' }];
  for (const kind of ['PROP', 'DEMO'] as const) for (const trades of [copies, [...copies].reverse()]) for (const images of [[sheet(E)], [[A], sheet(E)]] as Image[][]) {
    const after = upload(trades, images, { kind }).list;
    assert.deepEqual(['PROP', 'DEMO'].map((k) => after.find((t) => (t.id === 'demo') === (k === 'DEMO'))!.fill!.first?.stop), kind === 'PROP' ? [3580, undefined] : [undefined, 3580], `${kind} ${images.length}`);
    // Emirsiz de: satırın kendisi eksik lotu tamamlar
    const bare = upload(trades.map((t) => ({ ...t, fill: { ...t.fill!, lots: undefined } })), [[A]], { kind }).list;
    assert.deepEqual(bare.filter((t) => t.fill!.lots).map((t) => t.id === 'demo'), [kind === 'DEMO']);
  }
});

test('Yalnızca kayıtlı işlemler tamamlanırken hesap türü üst çubuktakidir; yeni işlem varsa pencerede seçilen', () => {
  // A Prop, son işlem B Demo: pencerenin önerdiği tür Demo'dur ama yalnızca emir yüklenince seçim görünmez
  const stored = upload(from([[A]]), [[B]], { kind: 'DEMO', all: true }).list;
  const view = (images: Image[], kind: AccountCategory, scope: AccountCategory | null, trades = stored) => {
    const g = gather(images.map((x) => (Array.isArray(x) ? { positions: x, lost: [] } : { positions: [], lost: [], view: 'orders' as const, legs: x.legs })));
    return scopedDrafts((k) => toDrafts(g.positions, trades, ['XAUUSD'], g.orders, k), kind, scope);
  };
  const rows = (...x: Parameters<typeof view>) => { const { drafts, within } = view(...x); return [within, drafts.map((d) => [d.fill.entry, needsLook(d)])]; };
  assert.deepEqual(rows([sheet(E)], 'DEMO', 'PROP'), ['PROP', [[3600, false]]]);
  assert.deepEqual(rows([[A], sheet(E)], 'DEMO', 'PROP'), ['PROP', [[3600, false]]]);
  assert.deepEqual([rows([sheet(E)], 'DEMO', 'DEMO'), rows([sheet(E)], 'PROP', 'DEMO'), rows([sheet(E)], 'DEMO', null)], [['DEMO', [[3600, true]]], ['DEMO', [[3600, true]]], ['DEMO', [[3600, true]]]]);
  const fresh = gold({ ticket: '1414501', openedAt: '2026-12-30T15:20:10', closedAt: '2026-12-30T16:20:10', entry: 3620, exit: 3650, stop: 3610 });
  assert.deepEqual(rows([[fresh], sheet(E)], 'DEMO', 'PROP'), ['DEMO', [[3620, false], [3600, true]]]);
  // Fiyatı kayıtlı olmayan, elle yazılmış işlem: pencerede Demo seçiliyken Prop'taki kayda dokunulmaz, satır yenidir; Demo'daki kayıt ise üst
  // çubuk Prop'tayken kendiliğinden değişmez
  const byHand = (kind: AccountCategory) => upload([], [[A]], { kind }).list.map((t) => ({ ...t, id: 'elle', fill: undefined }));
  assert.equal(view([[A]], 'DEMO', 'PROP', byHand('PROP')).within, 'DEMO');
  assert.deepEqual(view([[A]], 'DEMO', 'PROP', byHand('DEMO')).drafts.map((d) => [d.existing?.id, d.clash?.why]), [['elle', 'pool']]);
  assert.deepEqual([rows([[A]], 'DEMO', 'PROP', byHand('DEMO')), rows([[A]], 'DEMO', 'DEMO', byHand('DEMO'))], [['PROP', [[3600, true]]], ['DEMO', [[3600, false]]]]);
});

test('Hangisini açtığı belli olmayan emir kendiliğinden bağlanmaz, sorulur; kullanıcı birini seçerse yalnızca o değişir', () => {
  // Birinin saniyesi ve fiyatı tutuyor ama lotu emrinkinden büyük; ötekinin fiyatı ve lotu tutuyor ama iki saat sonra açılmış
  const big = gold({ lots: 0.05, profit: 150 });
  const late = gold({ openedAt: '2026-12-30T12:11:21', closedAt: '2026-12-30T13:11:21' });
  const stored = from([[big]], [[late]]);
  for (const list of [stored, [...stored].reverse()]) {
    const { patched, drafts, list: after } = upload(list, [sheet(E)]);
    assert.deepEqual([patched, drafts.map((d) => [d.clash?.why, needsLook(d)]), state(after)], [0, [['order', true], ['order', true]], state(list)]);
  }
  // Aynı turda: iki işlem de eklenir, emir yalnızca söylenir
  for (const images of [[[big], [late], sheet(E)], [sheet(E), [late], [big]]] as Image[][]) {
    const { added, drafts, list } = upload([], images);
    assert.deepEqual([added, drafts.map((d) => [!!d.odd, d.clash, d.fill.first]), list.map((t) => t.rr)], [2, [[true, null, undefined], [true, null, undefined]], [3, 3]]);
  }
  // Emrin stopunu (ve yazıyorsa hedefini) zaten taşıyan kayıt onundur: öteki için sorulmaz. Taşıyan iki kayıt varsa yine bilinmez
  const held = (first: { stop: number; target?: number }, trades = stored) => trades.map((t) => (t.fill!.lots === 0.04 ? { ...t, rr: 1.5, fill: { ...t.fill!, auto: 1.5, first } } : t));
  const asked = (trades: Trade[], leg: ShotLeg) => { const x = upload(trades, [sheet(leg)]); return [x.patched, x.drafts.filter(needsLook).length]; };
  assert.deepEqual([asked(held({ stop: 3580 }), E), asked(held({ stop: 3580, target: 3660 }), order(A, 3580, 3660)), asked(held({ stop: 3580, target: 3700 }), order(A, 3580, 3660))], [[0, 0], [0, 0], [0, 1]]);
  const third = upload(stored, [[gold({ openedAt: '2026-12-30T14:31:41', closedAt: '2026-12-30T15:11:21' })]], { all: true }).list;
  assert.deepEqual([third.length, asked(held({ stop: 3580 }, third), E)], [3, [0, 1]]);
  // Emrin anında açılmış ama fiyatı çelişen varken, sonra birebir fiyatından açılana da kendiliğinden bağlanmaz
  const waiting = { ...E, at: '2026-12-30T09:00:30' };
  const then = gold({ openedAt: '2026-12-30T09:00:30', closedAt: '2026-12-30T09:40:10', entry: 3604, profit: 104 });
  assert.deepEqual([asked(from([[A]]), waiting), asked(from([[A]], [[then]]), waiting)], [[1, 0], [0, 2]]);
});

test('Okunamayan numara ve açılış: emir en çok bilgisi tutanındır, ayırt edilemiyorsa kimseye bağlanmaz ve an yazmaz', () => {
  const read = (trades: Trade[], ...images: Image[]) => { const x = upload(trades, images); return [x.patched, x.drafts.map((d) => [d.fill.exit, d.fill.first?.stop, !!d.fill.openedAt, !!d.odd]).sort()]; };
  // Aynı saniyede, aynı fiyattan kayıtlı iki pozisyon; birinin numarası okunamamış
  const twins = upload(from([[A]]), [[gold({ ticket: null, exit: 3610, closedAt: '2026-12-30T12:30:30', profit: 40 })]], { all: true }).list;
  assert.deepEqual([twins.length, read(twins, sheet(E))], [2, [1, [[3630, 3580, true, false]]]]);
  // Her şeyi aynı iki satırın numarası yok: emir ikisini birden açmış olamaz, birleşen satıra stopu yazılmaz
  const blank = gold({ ticket: null });
  assert.deepEqual(read([], [blank, { ...blank, place: { ...place, y: 12 } }], sheet({ ...E, id: null })), [0, [[3630, undefined, true, false]]]);
  // Numarası okunamayan emir, satırı da kaydı da görünen pozisyonundur
  assert.deepEqual(read(from([[A]]), [A], sheet({ ...E, id: null })), [1, [[3630, 3580, true, false]]]);
  // Alt satırı kesik pozisyonun açılışı emrindendir; iki emir de uyuyorsa yazılmaz
  const cut = gold({ ticket: null, openedAt: null });
  const again = { ...E, id: null, at: '2026-12-30T10:30:10' };
  assert.deepEqual([read([], [cut], sheet(E)), read([], [cut], sheet({ ...E, id: null }, again))], [[0, [[3630, 3580, true, false]]], [0, [[3630, undefined, false, false]]]]);
  // Açılışı yazmayan aynı numara, fiyatı daha yakın olsa da açılışı tutanın yerine geçmez; emir kayıtlı işlemin çıkarsa satır emirden aldığı
  // anı geri verir
  const undated = gold({ openedAt: null, exit: 3620, closedAt: '2026-12-31T09:00:10', profit: 80 });
  const slid = gold({ entry: 3600.2, profit: 119.2 });
  assert.deepEqual([read([], [slid, undated], sheet(E)), read([], [undated], sheet(E))], [[0, [[3620, undefined, false, false], [3630, 3580, true, false]]], [0, [[3620, 3580, true, false]]]]);
  assert.deepEqual(read(from([[A]]), [undated], sheet(E)), [1, [[3620, undefined, false, false], [3630, 3580, true, false]]]);
  // Kapanış emri kimseyi açmamıştır: fiyatı ve lotu başka bir pozisyonun girişini tutsa da
  const exit: ShotLeg = { ...order(A, null), side: 'sell', price: 3630, at: A.closedAt, id: null, by: 'tp', level: 3630 };
  const short = gold({ type: 'SHORT', ticket: null, openedAt: null, entry: 3630, exit: 3615, stop: 3640, closedAt: '2026-12-30T14:20:40', profit: 60 });
  assert.deepEqual(read([], [A, short], sheet(exit)), [0, [[3615, undefined, false, false], [3630, undefined, true, false]]]);
});

test('Parça parça kayıtlı pozisyonun parçalarını aynı emir açmıştır; bekleyen ve kısmen gerçekleşen emir başka saatte olabilir', () => {
  const part = (exit: number, closedAt: string): ShotPosition => gold({ lots: 0.02, exit, closedAt, profit: (exit - 3600) * 2 });
  const parts = upload(from([[part(3630, '2026-12-30T11:01:01')]]), [[part(3620, '2026-12-30T11:31:40')]], { all: true }).list;
  assert.equal(parts.length, 2);
  for (const list of [parts, upload(parts, [[B]], { all: true }).list]) {
    const { patched, list: done } = upload(list, [sheet(E)]);
    assert.deepEqual([patched, done.filter((t) => t.fill!.entry === 3600).map((t) => t.fill!.first?.stop), at(done, 3600.7)?.fill?.first], [2, [3580, 3580], undefined]);
  }
  // Gerçekleştiği an okunamamış bekleyen emir: fiyatı birebir tutan, ikisi de tutuyorsa verildikten sonra ilk açılan onundur
  for (const leg of [{ ...E, at: '2026-12-30T08:15:00' }, { ...E, lots: 0.1 }]) for (const list of [from([[A]]), from([[A]], [[B]])]) {
    const { patched, list: done } = upload(list, [sheet(leg)]);
    assert.deepEqual([patched, at(done, 3600).fill!.first?.stop, at(done, 3600.7)?.fill?.first], [1, 3580, undefined], JSON.stringify(leg));
  }
  // Emir verildikten sonra A'dan önce açılan da varsa: birebir fiyatındansa onundur, fiyatı oynamışsa ikisi de sorulur
  for (const [early, want] of [[gold({ openedAt: '2026-12-30T09:05:05', closedAt: '2026-12-30T09:35:05' }), [1, 0, ['09:35']]], [{ ...B, openedAt: '2026-12-30T09:05:05', closedAt: '2026-12-30T09:35:05' }, [0, 2, []]]] as const) {
    const list = upload(from([[A]]), [[early]], { all: true }).list;
    for (const trades of [list, [...list].reverse()]) {
      const { patched, drafts, list: done } = upload(trades, [sheet({ ...E, at: '2026-12-30T08:15:00' })]);
      assert.deepEqual([patched, drafts.filter(needsLook).length, done.filter((t) => t.fill!.first).map((t) => new Date(t.fill!.closedAt + 7_200_000).toISOString().slice(11, 16))], want);
    }
  }
});

test('Stopsuz verilmiş emir de pozisyonunu açar: öteki hesabın aynı numaralı emri onun yerine geçmez', () => {
  const own = order(A, null);
  const foreign: ShotLeg = { ...order(A, 3585), at: '2026-12-30T08:11:21', price: 3600.5 };
  for (const legs of [[own, foreign], [foreign, own]]) {
    assert.deepEqual(upload([], [[A], sheet(...legs)]).drafts.map((d) => [d.fill.first, d.odd]), [[undefined, null]]);
    assert.deepEqual([upload(from([[A]]), [sheet(...legs)]).patched, upload(from([[A]]), [sheet(...legs)]).drafts], [0, []]);
  }
});

test('Panelde de görünen MT5 satırı emrini yitirmez; yalnızca panelde görünen pozisyonun emri başka kayda gitmez', () => {
  // Panelin saati UTC, sunucununki iki saat ileridedir; panel numara yazmaz
  const panel: ShotPosition = { ...A, zone: 'utc', ticket: null, openedAt: '2026-12-30T08:01:01', closedAt: '2026-12-30T09:01:01', shots: [1] };
  const shot = { positions: [], lost: [], view: 'orders' as const, legs: [E] };
  const drafts = (mt5: ShotPosition[], trades: Trade[] = []) => { const g = gather([{ positions: mt5, lost: [] }, shot]); return toDrafts(acrossZones([g.positions, [panel]]), trades, ['XAUUSD'], g.orders, 'PROP'); };
  assert.deepEqual(drafts([A]).map((d) => [d.fill.first, d.fill.ticket]), [[{ stop: 3580 }, '1313101']]);
  const numbered = { ...panel, ticket: A.ticket };
  const g = gather([shot]);
  assert.deepEqual(toDrafts([numbered], from([[B]]), ['XAUUSD'], g.orders, 'PROP').map((d) => [d.fill.entry, d.fill.first]), [[3600, undefined]]);
});

/* ---------- günlük karşılaştırma ---------- */

/** Ana toplam, karar sayısı, gerçekleşen, yalnız ilk işlem ve ilk zarardan sonrakinin kattığı */
const day = (list: readonly Trade[]) => {
  const [days, ids] = [tradeDays(ideasOf(list)), new Set(list.map((t) => t.id))];
  const [one, after] = [oneADay(days, ids), afterLoss(days, ids)];
  return [net(list), one.days, one.unclear, one.all.n, one.all.netR, one.first.netR, after.n, after.netR];
};
const lost = gold({ exit: 3590, profit: -40 });

test('Günlük karşılaştırma: aynı numaralı iki bağımsız işlem iki karardır', () => {
  const won = { ...B, exit: 3620.7, profit: 80 };
  for (const [second, want] of [[won, [1, 1, 0, 2, 1, -1, 1, 2]], [B, [-2, 1, 0, 2, -2, -1, 1, -1]]] as const) {
    for (const way of [[[[lost]], [[second]]], [[[second]], [[lost]]], [[[lost], [second]]]] as Image[][][]) {
      const list = reopened(from(...way));
      const account = (key: string | undefined) => list.map((t, i) => ({ ...t, fill: { ...t.fill!, account: key && `${key}${i}` } }));
      // Hesap anahtarları aktarımdan, açıkça başka ya da hiç yok
      for (const trades of [list, account('h'), account(undefined), [...list].reverse()]) assert.deepEqual(day(trades), want);
    }
  }
});

test('Günlük karşılaştırma: kopya ve parçalı kapanış yine bir kez sayılır', () => {
  const [t] = from([[lost]]);
  const copy = (id: string, fill: object, more: Partial<Trade> = {}): Trade => ({ ...t, id, ...more, fill: { ...t.fill!, ...fill } });
  const one = (list: Trade[]) => tradeDays(list).map((d) => d.positions.length);
  // Aynı kaydın yeniden aktarılmış hali, başka hesaptaki kopyası (numarası aynı ya da başka), saniyesi bilinmeyen, girişi ya da saat dilimi
  // başka okunmuş hali
  for (const x of [copy('b', {}), copy('b', { account: 'x' }), copy('b', { account: 'x', ticket: '1414222' }), copy('b', { openedAt: Math.floor(t.fill!.openedAt! / 60_000) * 60_000 }),
    copy('b', { entry: 3608, exit: 3585 }), copy('b', { openedAt: t.fill!.openedAt! + 3_600_000, closedAt: t.fill!.closedAt + 3_600_000 })]) assert.deepEqual(one([t, x]), [1]);
  // Parçalı kapanış: numarası ve açılışı aynı, kapanışları başka
  assert.deepEqual(one([copy('a', { lots: 0.02 }), copy('b', { lots: 0.02, exit: 3585, closedAt: t.fill!.closedAt + 1_800_000 })]), [1]);
  // Açılışı ekranda yazmayan parçalar: günü ve sırası elle yazılan giriş saatindendir
  const typed = (id: string, fill: object, entryNy = '03:01') => copy(id, { openedAt: undefined, lots: 0.02, ...fill }, { entryNy });
  const later = { exit: 3585, closedAt: t.fill!.closedAt + 1_800_000 };
  assert.deepEqual([one([typed('a', {}), typed('b', later)]), one([t, typed('b', later)]), one([typed('a', {}), typed('b', later, '05:11')])], [[1], [1], [2]]);
  // Numarası aynı, açılışı ve kapanışı başka: iki karar
  assert.deepEqual(one([t, copy('b', { openedAt: t.fill!.openedAt! + 7_200_000, closedAt: t.fill!.closedAt + 7_200_500, entry: 3600.7, exit: 3590.7 })]), [2]);
});
