import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { orderFit, type OrderFacts, type PositionFacts } from '../src/lib/samePosition';
import { fillPatch, needsLook, toDrafts } from '../src/lib/shotImport';
import { gather } from '../src/lib/shotLegs';
import { parseDesk, type ShotLeg } from '../src/lib/shotMt5';
import { plannedLevels } from '../src/lib/shotOpeners';
import { parseShot, type ShotPosition } from '../src/lib/shotText';
import { voteShots } from '../src/lib/shotVote';
import { from, gold, order, reopened, rs, state, upload } from './mt5';

/** Piyasa emri fiyatını yazmaz: "0.30 / 0.30 at market". Telefondaki Emirler sekmesinin düzeniyle; sayılar uydurmadır */
const NOW = Date.UTC(2027, 2, 20);
const read = (...texts: string[]) => gather(texts.map((t) => parseShot(t, NOW)));
const drafts = (texts: string[], trades: Trade[] = []) => { const g = read(...texts); return toDrafts(g.positions, trades, ['GBPUSD', 'XAUUSD'], g.orders); };
const row = (head: string, lots: string, id: string, [stop, target] = ['–', '–'], note = '') => `GBPUSD, ${head}
0.30 / 0.30 at ${lots} FILLED
#${id}
S/L: ${stop} ID: 77113400562421${id}
T/P: ${target}${note && `\nYorum: [${note}]`}`;
const orders = (levels?: [string, string], exit = '1.31440', note = 'sl 1.31440') => `Yerine getirilen: 2
İptal edilen: 0
Toplam: 2
${row('buy 2027.03.04 13:42:18', exit, '50000129', undefined, note)}
${row('sell 2027.03.04 09:12:41', 'market', '50000101', levels)}`;
const POSITION = `GBPUSD, sell 0.30 2027.03.04 13:42:18
1.31240 → 1.31448 -62.40
#50000101 Açılış: 2027.03.04 09:12:41
S/L: 1.31440 Swap: 0.00
T/P: 1.30640 Komisyon: -1.80`;

test('Emirler ekranı: fiyatı yazmayan piyasa emri okunur, okunamayan satır sayılmaz; borsa kimliği seviye ya da numara sanılmaz', () => {
  const shot = parseShot(orders(), NOW);
  assert.deepEqual([shot.view, shot.positions.length, shot.lost.length], ['orders', 0, 0]);
  const facts = (l: ShotLeg) => [l.symbol, l.side, l.price, l.lots, l.at, l.id, l.stop, l.target, l.by, l.level];
  assert.deepEqual(shot.legs!.map(facts), [
    ['GBPUSD', 'buy', 1.3144, 0.3, '2027-03-04T13:42:18', '50000129', null, null, 'sl', 1.3144],
    ['GBPUSD', 'sell', null, 0.3, '2027-03-04T09:12:41', '50000101', null, null, null, null],
  ]);
  const [, opening] = parseShot(orders(['1.31440', '1.30640']), NOW).legs!;
  assert.deepEqual(facts(opening), ['GBPUSD', 'sell', null, 0.3, '2027-03-04T09:12:41', '50000101', 1.3144, 1.3064, null, null]);
  // İptal edilen hiç lot almamıştır
  assert.equal(parseShot(orders().replace('0.30 / 0.30 at market FILLED', '0.30 / 0.00 at market CANCELED'), NOW).legs![1].lots, 0);
});

test('Piyasa emrinin yazısı: bir iki harfi yanlış okunsa da tanınır; yazı da fiyat da değilse satır okunamamıştır', () => {
  const opening = (text: string) => { const { legs, lost } = parseShot(orders().replace('at market', text), NOW); return [legs!.find((l) => l.side === 'sell')?.price, lost.length]; };
  for (const text of ['at market', 'atmarket', 'at rnarket', 'al markel', '@ Market', 'at marke', 'piyasadan']) assert.deepEqual(opening(text), [null, 0], text);
  assert.deepEqual(opening('at 1.31240'), [1.3124, 0]);
  for (const text of ['at', 'at m§t']) assert.deepEqual(opening(text), [undefined, 1], text);
  // Üç okumadan birinin çözemediği satır ötekilerden gelir
  const shots = ['at market', 'at m§t', 'at rnarket'].map((text) => parseShot(orders().replace('at market', text), NOW));
  const { result } = voteShots(shots);
  assert.deepEqual([result.lost.length, result.legs!.map((l) => l.price)], [0, [1.3144, null]]);
});

test('Stopsuz açılan işlem: Emirler yeni işlem açmaz, satır sormaz; kapatan stop yorumdan da bilinir, ilk stop sanılmaz', () => {
  assert.equal(drafts([orders()]).length, 0);
  for (const texts of [[POSITION], [POSITION, orders()], [orders(), POSITION]]) {
    const list = drafts(texts);
    assert.equal(list.length, 1);
    const [d] = list;
    assert.deepEqual([d.r, d.fill.stop, d.fill.first, d.odd, needsLook(d)], [-1.1, 1.3144, undefined, null, false]);
    assert.equal(d.fill.by, texts.length > 1 ? 'sl' : undefined);
  }
  // Ayrıntısı kapalı satırda stop görünmez: kapatan emrin yorumu söyler
  const folded = POSITION.split('\n').slice(0, 2).join('\n');
  assert.deepEqual(drafts([folded]).map((d) => [d.r, d.fill.stop]), [[null, undefined]]);
  assert.deepEqual(drafts([folded, orders()]).map((d) => [d.r, d.fill.stop, d.fill.by]), [[-1, 1.3144, 'sl']]);
});

test('Stopuyla verilen piyasa emri ilk stopu taşır: kapanışta kâra çekilmiş stop risk sayılmaz', () => {
  const moved = POSITION.replace('1.31448 -62.40', '1.31000 72.00').replace('S/L: 1.31440', 'S/L: 1.31000');
  const closing = orders(['1.31440', '1.30640'], '1.31000', 'sl 1.31000');
  assert.equal(drafts([moved])[0].r, null);
  for (const texts of [[moved, closing], [closing, moved]]) assert.deepEqual(drafts(texts).map((d) => [d.r, d.fill.first, d.clash, needsLook(d)]), [[1.2, { stop: 1.3144, target: 1.3064 }, null, false]]);
  // Emirler görüntüsü sonradan gelince kayıtlı işlemin eksiği tamamlanır
  const [d] = drafts([moved]);
  const t = { ...d.trade, id: 'a', rr: 1.2, status: 'WIN', notes: 'not', fill: d.fill } as Trade;
  const [late] = drafts([closing], [t]);
  assert.deepEqual([late.existing?.id, fillPatch(late)?.fill?.first], ['a', { stop: 1.3144, target: 1.3064 }]);
});

/** Kapanışta stopu girişin kâr tarafında duran altın işlemi ve onu açan piyasa emri */
const held = gold({ stop: 3605 });
const market = (p: ShotPosition, stop: number | null, more: Partial<ShotLeg> = {}): ShotLeg => ({ ...order(p, stop), price: null, ...more });

test('Piyasa emrinin fiyatı yoktur: anı pozisyonun açılışı, lotu onunki olmalıdır; numara tek başına yetmez', () => {
  const at = Date.UTC(2027, 0, 5, 10, 1, 1);
  const p: PositionFacts = { asset: 'XAUUSD', type: 'LONG', entry: 3600, exit: 3630, openedAt: at, closedAt: at + 3_600_000, ticket: '1313101', lots: 0.04 };
  const fit = (more: Partial<OrderFacts>, other: Partial<PositionFacts> = {}) => orderFit({ asset: 'XAUUSD', type: 'LONG', at, price: null, lots: 0.04, ticket: '1313101', ...more }, { ...p, ...other });
  const cases: [Partial<OrderFacts>, ReturnType<typeof fit>, Partial<PositionFacts>?][] = [
    [{}, 'same'],
    // Fiyatı sınanamadığından lotu da tutmalıdır; tutmayan aynı numara sorulur
    [{ lots: 0.1 }, 'unsure'], [{ lots: 0.02 }, 'unsure'],
    // Piyasa emri beklemez: başka andaki aynı numara kanıt değildir
    [{ at: at - 1_800_000 }, 'unsure'], [{ at: at - 1_800_000, lots: 0.02 }, 'other'], [{ at: null }, 'unsure'],
    // Numarası görünmüyorsa saniyesi ve lotu birlikte tutmalıdır
    [{ ticket: null }, 'same'], [{ ticket: null, lots: 0.02 }, 'other'], [{ ticket: null, at: at - 2000 }, 'other'],
    [{ ticket: null }, 'other', { lots: null }], [{ ticket: null }, 'other', { openedAt: at - 1000 }], [{ ticket: null }, 'other', { openedAt: null }],
    // Numarası başkaysa, yakın da olsa uzak da, başka emirdir; öteki her şeyi tutuyorsa biri yanlış okunmuş olabilir, sorulur
    [{ ticket: '1313102' }, 'unsure'], [{ ticket: '2413101' }, 'unsure'], [{ ticket: '2413101', lots: 0.02 }, 'other'], [{ ticket: '2413101', at: at - 1000 }, 'other'], [{ type: 'SHORT' }, 'other'],
    // Hanesi eksik numara okunamamıştır: saniyesi ve lotu söyler
    [{ ticket: '131311' }, 'same'], [{ ticket: '131301', lots: 0.02 }, 'other'], [{ ticket: '131401' }, 'unsure'],
    // Bilinen başka parite hiç eşlenmez. Adı okunamamışsa numarası, anı ve lotu tutan sorulur: fiyatı da yazmıyor
    [{ asset: 'XAGUSD' }, 'other'], [{ asset: 'XAGUSD', misnamed: true }, 'unsure'], [{ asset: 'XAUUS0' }, 'unsure'], [{ asset: 'XAUUS0', lots: 0.1 }, 'other'], [{ asset: 'XAUUS0', ticket: null }, 'other'], [{ asset: 'XAUUSD.r' }, 'same'],
  ];
  for (const [o, want, other] of cases) assert.equal(fit(o, other), want, JSON.stringify([o, other]));
});

test('Piyasa emri hangi sırayla gelirse gelsin sonuç aynıdır; çelişen emir kaydı değiştirmez, sorulur', () => {
  const opener = market(held, 3580);
  const want = state(from([[held], { legs: [opener] }]));
  for (const rounds of [[[{ legs: [opener] }, [held]]], [[[held], { legs: [opener] }], [[held], { legs: [opener] }]]]) assert.deepEqual(state(from(...rounds)), want);
  assert.deepEqual(rs(from([[held], { legs: [opener] }])), [1.5]);
  // Sonucu elle yazılan işleme emri sonradan gelir; uygulama kapanıp açılsa da aynı
  const typed = upload([], [[held]], { typed: { 1313101: 1.5 }, all: true }).list;
  for (const list of [typed, reopened(typed)]) {
    const late = upload(list, [{ legs: [opener] }]);
    assert.deepEqual([late.patched, late.list[0].fill?.first?.stop, late.list[0].rr], [1, 3580, 1.5]);
    for (const odd of [market(held, 3580, { lots: 0.02 }), market(held, 3580, { lots: 0.09 }), market(held, 3580, { at: '2026-12-30T09:31:01' })]) {
      const asked = upload(list, [{ legs: [odd] }]);
      assert.deepEqual([asked.patched, asked.drafts.map((d) => d.clash?.why), asked.list[0].fill?.first], [0, ['order'], undefined]);
    }
  }
});

test('Seviyesi olmayan ya da yanlış okunan piyasa emri bir şey söylemez ve sorulmaz', () => {
  for (const opener of [market(held, null), market(held, 360), market(held, 3612)]) {
    const g = gather([{ positions: [held], lost: [] }, { positions: [], lost: [], legs: [opener], view: 'orders' }]);
    assert.deepEqual([g.positions[0].first, g.positions[0].odd], [undefined, undefined], String(opener.stop));
    assert.deepEqual(upload(from([[held]]), [{ legs: [opener] }]).drafts, []);
  }
  assert.equal(plannedLevels('LONG', 3600, { stop: 360, target: 36000 }), null);
});

test('Masaüstü Emirler satırı: fiyat sütununda "market" yazar, ardındaki iki sayı stop ve hedeftir', () => {
  const desk = (figures: string) => { const { legs, lost } = parseDesk(`2027.03.04 09:12:41 50000101 GBPUSD sell 0.30 / 0.30 ${figures} 2027.03.04 09:12:41 filled`); return [...legs.map((l) => [l.view, l.price, l.lots, l.id, l.stop, l.target]), lost.length]; };
  assert.deepEqual(desk('market 1.31440 1.30640'), [['orders', null, 0.3, '50000101', 1.3144, 1.3064], 0]);
  // Tek sayının stop mu hedef mi olduğu bilinmez
  assert.deepEqual(desk('market 1.31440'), [['orders', null, 0.3, '50000101', null, null], 0]);
  assert.deepEqual(desk('market'), [['orders', null, 0.3, '50000101', null, null], 0]);
  assert.deepEqual(desk('1.31240 1.31440 1.30640'), [['orders', 1.3124, 0.3, '50000101', 1.3144, 1.3064], 0]);
});
