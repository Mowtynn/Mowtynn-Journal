import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { doubtsIn, ideasOf, ideaWith, partsOf, recordsOf } from '../src/lib/ideas';
import { applyGlobalFilters } from '../src/lib/tradeFilters';
import { normalizeTrade } from '../src/lib/tradeModel';
import { entryOf, type Entry } from './split';

const DAY = '02-09';
/** İki giriş: ilki 07:10'da, ikincisi 07:40'ta, birincisi açıkken */
const pair = (a: Partial<Entry> = {}, b: Partial<Entry> = {}) => [
  entryOf({ open: `${DAY}T07:10:21`, close: `${DAY}T11:30:05`, r: 3, ...a }),
  entryOf({ open: `${DAY}T07:40:33`, close: `${DAY}T12:15:40`, r: -1, ...b }),
];
const rs = (list: readonly Trade[]) => ideasOf(list).map((t) => t.rr);
const why = (list: readonly Trade[]) => Object.entries(doubtsIn(list, list)).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join();

test('Eşit bölünmüş risk: 40 dolar +3R ve 40 dolar -1R tek işlemdir, +1R; girişlerin kendi kaydı değişmez', () => {
  const list = pair();
  const before = structuredClone(list);
  const [idea, ...rest] = ideasOf(list);
  assert.deepEqual([rest.length, idea.rr, idea.status, idea.id, idea.createdAt, idea.entryNy], [0, 1, 'WIN', list[0].id, list[0].createdAt, list[0].entryNy]);
  assert.equal(idea.fill!.closedAt, list[1].fill!.closedAt, 'sonuç son giriş kapanınca bellidir');
  assert.deepEqual(partsOf(idea).map((p) => [p.trade, p.share]), [[list[0], 0.5], [list[1], 0.5]]);
  assert.deepEqual(recordsOf([idea]), list);
  assert.deepEqual(list, before);
  assert.deepEqual([partsOf(list[0]).length, ideaWith(list[1], list), why(list)], [1, idea, '']);
});

test('Eşit olmayan risk gerçek parasıyla ağırlıklanır; lot değil risk belirler', () => {
  // 60 dolar +2R, 20 dolar -1R: (120 - 20) / 80
  assert.deepEqual(rs(pair({ risk: 60, r: 2 }, { risk: 20 })), [1.3]);
  assert.deepEqual(rs(pair({ risk: 10, r: 5 }, { risk: 90 })), [-0.4]);
  // Aynı stopa bağlı, girişi iki kat uzak: lotlar farklı, riskler eşit
  const far = pair({ entry: 1.202, r: 3 }, { entry: 1.2 });
  assert.notEqual(far[0].fill!.lots, far[1].fill!.lots);
  assert.deepEqual(rs(far), [1]);
  // Üç giriş, son ikisi zarar
  assert.deepEqual(rs([...pair({ risk: 20, r: 4 }, { risk: 40 }), entryOf({ open: `${DAY}T08:00:00`, close: `${DAY}T09:00:10`, risk: 20, r: -1 })]), [0.3]);
});

test('Komisyon ve swap her girişte bir kez; yuvarlanmış R değil gerçek tutar toplanır', () => {
  const list = pair({ r: 2.96, costs: -1.2 }, { costs: -3.4 });
  assert.deepEqual(list.map((t) => t.rr), [2.9, -1.1]);
  assert.deepEqual(rs(list), [0.9], '(118.4 - 1.2 - 40 - 3.4) / 80');
  // Yuvarlanmış R'ler 0.9 ve 1 olurdu, ortalaması 1'e çıkardı; gerçek toplam 0.945
  assert.deepEqual(rs(pair({ r: 0.94 }, { r: 0.95 })), [0.9]);
});

test('Elle düzeltilen sonuç geçerlidir: risk ondan bulunur, tutar değişmez', () => {
  // İkinci girişin stopu genişletilmiş: 72 dolar kayıp, başlangıç riski 40 dolar, elle -1.8R yazılmış. (120 - 72) / 80
  const list = pair({}, { risk: 72, r: -1 });
  const fixed = [list[0], { ...list[1], rr: -1.8 }];
  assert.deepEqual(rs(fixed), [0.6]);
  // Tutar okunamadıysa kayıtlı R, ekrandaki riskle
  const { net: _n, ...bare } = list[1].fill!;
  assert.deepEqual(rs([list[0], { ...list[1], rr: -1.8, fill: bare }]), [Math.round(((120 - 1.8 * 72) / 112) * 10) / 10 || 0]);
  // Tutar yanlış okunmuş, sonuç fiyattan: risk olduğu gibi kalır
  assert.deepEqual(rs([list[0], { ...list[1], rr: -1, fill: { ...list[1].fill!, net: -7.2 } }]), [0.4]);
});

test('Aynı anda açık bağımsız pozisyonlar ayrı kalır: başka hesap, parite, yön, hesap türü, plan', () => {
  const alone = (b: Partial<Entry>, a: Partial<Entry> = {}) => { const list = pair(a, b); return [rs(list), why(list)]; };
  assert.deepEqual(alone({ account: 'öteki' }), [[3, -1], 'account 1']);
  assert.deepEqual(alone({ account: '' }), [[3, -1], 'account 1'], 'hesabı bilinmiyorsa birleşmez');
  assert.deepEqual(alone({ stop: 1.1965 }), [[3, -1], 'plan 1'], 'stopu başka');
  assert.deepEqual(alone({ stop: 1.202 }), [[3, -1], ''], 'ters yön');
  assert.deepEqual(alone({ trade: { asset: 'GBPUSD' } }), [[3, -1], '']);
  assert.deepEqual(alone({ trade: { prop: undefined, accountCategory: 'DEMO' } }), [[3, -1], '']);
  assert.deepEqual(alone({ fill: { stop: undefined } }), [[3, -1], 'stop 1'], 'başlangıç riski bilinmiyor');
  assert.deepEqual(alone({ fill: { lots: undefined } }), [[3, -1], 'lots 1']);
  assert.deepEqual(alone({ open: `${DAY}T11:30:06` }), [[3, -1], ''], 'ilki kapandıktan sonraki giriş ikinci işlemdir');
  // Eski kayıtta seçilmiş iki ayrı hesap: şüphe de yok
  assert.deepEqual(alone({ account: '', trade: { accountId: 'b' } }, { account: '', trade: { accountId: 'a' } }), [[3, -1], '']);
  assert.deepEqual(alone({ account: '', trade: { accountId: 'a' } }, { account: '', trade: { accountId: 'a' } }), [[1], '']);
});

test('Planın ortak ucu: stop birkaç puan oynasa da aynı; stopu başka ama aynı günün aynı hedefine giden giriş aynı işlem', () => {
  // 20 piplik riskte 1.8 pip oynar, 2.2 pip oynamaz
  assert.equal(rs(pair({}, { stop: 1.19818 })).length, 1);
  assert.equal(rs(pair({}, { stop: 1.19824 })).length, 2);
  // İkinci giriş kendi dar stopuyla durmuş, ilki hedefe gitmiş: +120 - 40, 80 dolar risk
  const target = 1.206;
  assert.deepEqual(rs(pair({ target }, { target, entry: 1.2005, stop: 1.1995 })), [1]);
  assert.equal(rs(pair({ target }, { target: 1.2075, entry: 1.2005, stop: 1.1995 })).length, 2);
  // Emirdeki ilk hedef, kapanıştakinden önce gelir; stopta da
  assert.equal(rs(pair({ target }, { target: 1.2075, entry: 1.2005, stop: 1.1995, fill: { first: { target } } })).length, 1);
  assert.equal(rs(pair({}, { stop: 1.1965, fill: { first: { stop: 1.198 } } })).length, 1);
  // Başka günde aynı hedef yeni karardır, aynı stop değildir
  const later = { open: '02-10T09:00:00', close: '02-10T12:00:00' };
  const held = { close: '02-10T11:00:00' };
  assert.equal(rs(pair({ target, ...held }, { target, entry: 1.2005, stop: 1.1995, ...later })).length, 2);
  assert.equal(rs(pair(held, later)).length, 1);
  // Girişin gerisinde kalan hedef hedef değildir
  assert.equal(rs(pair({ target: 1.1999 }, { target: 1.1999, stop: 1.1965 })).length, 2);
});

test('Stop girişe çekilse de emirdeki ilk stop riski korur', () => {
  // İlk giriş kârdayken stopu girişe çekilmiş: ekranda stopun son hali yazar
  const list = pair({ fill: { stop: 1.2005, first: { stop: 1.198 } } });
  assert.deepEqual(rs(list), [1]);
  assert.deepEqual(rs(pair({ fill: { stop: 1.2005 } })), [3, -1]);
});

test('Parça parça kapanmış pozisyonun ayrı kayıtları lotla ağırlıklanır; hesabı bilinmese de numarası aynıdır', () => {
  const fill = { ticket: '7001', openedAt: Date.parse(`2027-${DAY}T07:10:21Z`) };
  const list = [
    entryOf({ open: `${DAY}T07:10:21`, close: `${DAY}T09:00:05`, risk: 30, r: 2, account: '', fill }),
    entryOf({ open: `${DAY}T07:10:21`, close: `${DAY}T11:30:05`, risk: 10, r: 4, account: '', fill }),
  ];
  assert.deepEqual(rs(list), [2.5]);
});

test('Hesap: birlikte görülen iki anahtar aynı hesaptır; görülmediyse bilinmez', () => {
  const list = pair({ account: 'a1' }, { account: 'c3' });
  assert.equal(rs(list).length, 2);
  const link = entryOf({ open: '02-11T07:00:00', close: '02-11T08:00:00', r: 1, account: 'c3 b2 a1' });
  assert.deepEqual(rs([...list, link]), [1, 1]);
  assert.equal(rs([...list, { ...link, fill: { ...link.fill!, account: 'c3 b2' } }]).length, 3);
});

test('Endekste lotun dolar karşılığı bilinmez: riskler lot × uzaklıkla, sonuç kayıtlı R ile', () => {
  const index = (o: Partial<Entry>, lots: number, r: number) => entryOf({ open: `${DAY}T14:35:10`, close: `${DAY}T17:00:00`, entry: 27_000, stop: 26_960, r, ...o, trade: { asset: 'US100.cash', rr: r }, fill: { lots, net: r * 999 } });
  assert.deepEqual(rs([index({}, 1, 3), index({ open: `${DAY}T14:50:10` }, 3, -1)]), [0]);
  assert.deepEqual(rs([index({}, 1, 3), index({ open: `${DAY}T14:50:10`, trade: { asset: 'NAS100' } }, 1, -1)]), [1]);
});

test('Kayıtların veriliş sırası sonucu değiştirmez; girişleri değişmeyen işlem aynı nesne kalır', () => {
  const list = [...pair(), entryOf({ open: `${DAY}T13:00:00`, close: `${DAY}T14:00:00`, r: 2 }), entryOf({ open: '02-12T13:00:00', close: '02-12T14:00:00', r: -1 })];
  const [idea] = ideasOf(list);
  for (const order of [[3, 2, 1, 0], [1, 3, 0, 2]]) {
    const mixed = order.map((i) => list[i]);
    assert.deepEqual(new Set(ideasOf(mixed)), new Set(ideasOf(list)));
    assert.equal(ideaWith(list[1], mixed), idea);
  }
  const edited = list.map((t, i) => (i === 1 ? { ...t, notes: 'yeni' } : t));
  assert.notEqual(ideasOf(edited)[0], idea);
  assert.equal(ideasOf(edited)[1], list[2]);
  // Girişlerden biri silinince öteki yine kendi kaydıdır
  assert.equal(ideasOf(list.slice(1))[0], list[1]);
});

test('Süzgeçler işleme uygulanır: kazançlar seçiliyken +3R değil işlemin kendisi görünür', () => {
  const list = pair().map((t) => normalizeTrade(structuredClone(t)));
  const only = (status: string) => applyGlobalFilters(ideasOf(list), { activeAccountCategory: 'PROP', globalDateLimit: 'all', globalSelectedAssets: [], globalSelectedSessions: [], globalSelectedStatuses: [status], globalSelectedTypes: [], globalSelectedTrendTypes: [] });
  assert.deepEqual([only('WIN').map((t) => t.rr), only('LOSS').length, recordsOf(only('WIN')).length], [[1], 0, 2]);
});
