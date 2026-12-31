import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Trade } from '../src/types';
import { DirectionCard } from '../src/components/deepAnalysis/DirectionCard';
import { ExitCard } from '../src/components/deepAnalysis/ExitCard';
import { LeftCard } from '../src/components/deepAnalysis/LeftCard';
import { afterStop } from '../src/lib/market/afterStop';
import { directionReading, edgeSources, exitTest, leftSummary, leftTotal, leftVerdict } from '../src/lib/market/insights';
import { foundAim, leftOf, referenceAim } from '../src/lib/market/left';
import type { ChartLevel } from '../src/lib/market/levels';
import type { MarketRecord } from '../src/lib/market/read';
import { packCandles } from '../src/lib/market/series';
import { leftRows } from '../src/lib/market/leftText';
import { marketRecord } from '../src/lib/market/stored';
import { netROf } from '../src/lib/tradeModel';
import { prepareTradeExportRows } from '../src/utils/exportTrades';
import { at, trade, walked } from './priced';

/**
 * Referans ve aday: ilk TP, geçerli 3M referansı (Asia ya da CRT ucu, en az 2R), yalnızca aday olan seviye ve gerçek çıkış ayrıdır. Kararı tek
 * yer verir (lib/market/left), bütün hesaplar onu kullanır. İşlemler, fiyatlar ve günler uydurma.
 */
interface Deal { short?: boolean; /** Fiyattan bulunan seviye ve uzaklığı (R) */ goal?: [ChartLevel['group'], number]; exit: number; left?: MarketRecord['left']; tp?: number; first?: { stop?: number; target?: number }; /** Girişten sonraki yol (R); üçüncü mumda kapanır */ path?: number[]; rr?: number; dir?: boolean }
const OUT = at(4, 12);
const deal = ({ short = false, goal, exit, left = { exit: null }, tp, first, path = [0.1, exit], rr = exit, dir = false }: Deal): Trade => {
  const p = (r: number) => 100 + (short ? -r : r);
  const level = (r?: number) => (r === undefined ? {} : { target: p(r) });
  return trade({
    out: OUT, entry: 100, stop: p(-1), exit: p(exit), bars: packCandles(walked(path.map(p)), 0.001), left, dir: { ok: dir, rand: 0.5 },
    plan: { goal: goal ? { group: goal[0], side: short ? 'low' : 'high', price: p(goal[1]) } : null }, run: { best: Math.max(0, ...path), end: null, rand: [0, 0, 0, 0, 0, 0] },
  }, {
    type: short ? 'SHORT' : 'LONG', rr, status: rr > 0.1 ? 'WIN' : rr < -0.1 ? 'LOSS' : 'BREAKEVEN', trend: 'Reversal',
    fill: { entry: 100, exit: p(exit), stop: p(-1), ...level(tp), openedAt: at(4), closedAt: OUT, ...(first ? { first: { ...(first.stop === undefined ? {} : { stop: p(first.stop) }), ...level(first.target) } } : {}) },
  });
};
const STOP = [0.2, -1.05];
/** Geçerli CRT ucu 2.6R, 1.6R'de elle kapanmış, fiyat sonra stopa dönmüş: 2.6R korundu. İlk TP'si bilinmiyor */
const guarded = deal({ goal: ['CRT', 2.6], exit: 1.6, rr: 1.7, left: { exit: { r: -2.6, by: 'stop', at: at(4, 20) } }, path: [1, 1.6, 1, -1.1] });
/** Tek seviyesi önceki günün ucu (2.4R): breakeven kapanmış, fiyat sonra stopa dönmüş. Eski sürüm adaya göre 1R korunmuş yazardı */
const flat = deal({ goal: ['PD', 2.4], exit: 0, left: { exit: { r: -1, by: 'stop', at: at(4, 20) } }, path: [0.1, 0, -1.1] });
/** Kendi TP'sinde (1.2R) kapanmış, geçerli Asia ucu 3.1R'ye sonra gidilmiş: 1.9R masada */
const short = deal({ short: true, goal: ['AS', 3.1], exit: 1.2, tp: 1.2, rr: 1.4, left: { exit: { r: 1.9, by: 'target', at: at(6) } }, path: [0.5, 1.2, 2, 3.2] });
const month = deal({ goal: ['PM', 6.3], exit: -1, path: STOP });
const day = deal({ short: true, goal: ['PD', 4.7], exit: -1, path: STOP });
const asia = deal({ goal: ['AS', 3.6], exit: -1, tp: 3.4, path: STOP });
const crt = deal({ goal: ['CRT', 2.9], exit: -1, path: STOP });
const ALL = [guarded, flat, short, month, day, asia, crt];
const VALID = [guarded, short, asia, crt];
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
const lines = <P extends object>(card: ComponentType<P>, props: P): string[] =>
  renderToStaticMarkup(createElement(card, props)).replace(/<\/(p|li|dt|dd|h3|tr|div|button)>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s*\n\s*/g, '\n').replace(/[^\S\n]+/g, ' ').split('\n').map((x) => x.trim()).filter(Boolean);
const leftCard = (list: Trade[]) => lines(LeftCard, { data: leftSummary(list)!, all: list.length, onOpen: () => {} });

test('Masada Kalan R: aday paya da paydaya da girmez, geçerli Asia ve CRT referansı ilk TP bilinmese de girer', () => {
  const s = leftSummary(ALL)!;
  assert.deepEqual([s.n, s.early, s.lost.trades, s.won.trades, s.skipped.goal], [4, 2, [short], [guarded], { far: 3, near: 0, none: 0 }]);
  near(s.lost.r, 1.9);
  near(s.won.r, 2.6);
  // Alternatif eksi gerçek, yuvarlanmadan: masada kalan eksi korunan
  near(s.diff, -0.7);
  near(s.held - s.own, s.diff);
  assert.equal(leftVerdict(s), 'Referans hedeften önce kapanan işlemleri hedefe kadar açık tutsaydın toplam sonuç 0.7R daha düşük olurdu.');
  // Adaylar listede hiç olmasaydı da aynı sonuç: yalnızca neden sayılmadıkları yazar
  assert.deepEqual({ ...leftSummary(VALID)!, skipped: s.skipped }, s);
  // Karşı test: gerçek TP yok, referans geçerli. Hesaba girer, neye göre ölçüldüğü yazar
  assert.deepEqual([leftOf(guarded)!.aim!.source, leftOf(guarded)!.aim!.name], ['ref', 'CRT High']);
});

test('Aday tek başına: ölçülmüş sıfır değil "—"; işlem penceresi, liste ve dışa aktarım da aynı kararı verir', () => {
  const s = leftSummary([flat])!;
  assert.deepEqual([s.n, s.won.r, s.lost.r, s.diff, leftVerdict(s)], [0, 0, 0, 0, 'Bu grupta ölçülebilen işlem yok.']);
  const card = leftCard([flat]);
  assert.deepEqual([card[1], ...card.slice(3)], ['0/1 İşlem', '— Masada Kaldı', '— Korudun', 'Bu grupta ölçülebilen işlem yok.', 'Sayılmayan: 1 işlemin yalnızca aday hedefi var (uzun vadeli yön girişte doğrulanamıyor).']);
  assert.deepEqual([foundAim(marketRecord(flat)!)!.lack, leftRows(flat), leftOf(flat)!.aim], ['far', [], null]);
  const row = (t: Trade) => (prepareTradeExportRows([t, guarded])[0] as Record<string, unknown>)['Masada Kalan (R)'];
  assert.deepEqual([row(flat), row(guarded), row(short)], ['-', -2.6, 1.9]);
  // Sunucu artık kapanıştan sonrasını yazar: hedefe bakmayan bilgi görünür, korunan R yine yoktur
  const after = { ...flat, market: flat.market!.replace(/"left":\{.*?\}\}/, '"left":{"exit":null,"later":{"best":0,"at":1,"end":null}}') };
  assert.deepEqual([leftRows(after)!.map((x) => [x.label, x.amount]), leftSummary([after])!.n], [[['Sonrası', 'İleri Gitmedi']], 0]);
  // Adaya sonradan varılması onu referans yapmaz
  const lucky = deal({ goal: ['PW', 2.5], exit: 1, left: { exit: { r: 1.5, by: 'target', at: at(5) } }, path: [0.5, 1, 2, 2.6] });
  assert.deepEqual([leftSummary([lucky])!.n, afterStop([lucky])], [0, null]);
});

test('Gerçek TP ölçüsü adaydan bağımsızdır', () => {
  // Tek seviyesi aday, TP 3R: 1R'de elle kapanmış, fiyat sonra TP'ye gitmiş
  const early = deal({ goal: ['PD', 4], exit: 1, tp: 3, left: { exit: { r: 3, by: 'target', at: at(5) } }, path: [0.5, 1, 2, 3.2] });
  const s = leftSummary([early])!;
  assert.deepEqual([s.n, s.broker, leftOf(early)!.aim!.source], [1, 1, 'tp']);
  near(s.lost.r, 2);
  // TP'sinde kapanan ve stop olan işlem de TP'siyle bilinir: erken çıkış değildir
  const [done, lost] = [deal({ goal: ['PD', 4], exit: 3, tp: 3, left: { exit: { r: 1, by: 'target', at: at(5) } }, path: [1, 3, 4.1] }), deal({ goal: ['PM', 6], exit: -1, tp: 3, path: STOP })];
  const both = leftSummary([done, lost])!;
  assert.deepEqual([both.n, both.early, both.reached, both.stopped, both.diff], [2, 0, 1, 1, 0]);
  // Saklanan mumlar TP'nin sonuna yetmiyorsa sonuç uydurulmaz
  const cut = { ...early, market: early.market!.replace(/"data":"[^"]*"/, '"data":""') };
  assert.deepEqual([leftSummary([cut])!.n, leftSummary([cut])!.skipped.goal.far], [0, 1]);
});

test('Çıkış Testi: sabit hedefler bütün ölçülebilen işlemlerden, referans satırı yalnızca geçerli referanstan; her birinin gerçek çıkışı kendi işlemlerinden', () => {
  const { fixed, ref, same, lacks } = exitTest(ALL)!;
  assert.deepEqual([fixed!.n, ref!.n, same, lacks], [7, 4, false, { far: 3, near: 0, none: 0 }]);
  near(fixed!.own.netR, 1.6 + 0 + 1.2 - 4);
  near(ref!.own.netR, 1.6 + 1.2 - 2);
  near(ref!.rows[0].netR, -1 + 3.1 - 2);
  assert.deepEqual(exitTest(VALID)!.ref, ref, 'adayların çıkması referans satırını değiştirmez');
  assert.equal(exitTest(VALID)!.same, true);
  const only = exitTest([flat])!;
  assert.deepEqual([only.fixed!.n, only.fixed!.rows.length, only.ref], [1, 5, null]);
  // 2R kıyası hedefe bakmaz
  assert.equal(edgeSources(ALL)!.n, 7);
  // Ekranda: örneklem aynıysa gerçek çıkış bir kez; ayrıysa her birinin altında kendi çıkışı; hiç yoksa "—"
  const card = (list: Trade[]) => lines(ExitCard, { data: exitTest(list)!, all: list.length });
  const own = (list: Trade[]) => card(list).filter((x) => x.startsWith('Senin Çıkışın')).length;
  assert.deepEqual([own(VALID), own(ALL), own([flat])], [1, 2, 1]);
  assert.ok(card(ALL).includes('Geçerli Referansı Olan 4 İşlem'));
  assert.match(card(ALL).join(' '), /Referans satırına girmeyen: 3 işlemin yalnızca aday hedefi var \(uzun vadeli yön girişte doğrulanamıyor\)\./);
  assert.ok(card([flat]).includes('Referans Hedef — —'));
  assert.doesNotMatch(card(VALID).join(' '), /girmeyen|Geçerli Referansı/);
});

test('Stop Sonrası Hedef: adayın elenmesi stop sayısını, kapanıştaki TP kendi TP oranını değiştirmez', () => {
  const s = afterStop(ALL)!;
  // `asia`nın TP'si yalnızca kapanışta yazıyor: ilk TP sayılmaz, oran yoktur
  assert.deepEqual([s.stops, s.tp, s.noTp, s.ref, s.lacks], [4, { hit: 0, total: 0 }, 4, { hit: 0, total: 2 }, { far: 2, near: 0, none: 0 }]);
  // Emirdeki ilk TP'si okunmuş olanda sayılır; kapanışta başka yere taşınmış olması onu değiştirmez
  const planned = deal({ goal: ['AS', 3.6], exit: -1, tp: 9, first: { stop: -1, target: 0.1 }, path: [...STOP, 0.3] });
  assert.deepEqual([afterStop([...ALL, planned])!.tp, afterStop([...ALL, planned])!.noTp], [{ hit: 1, total: 1 }, 4]);
  assert.deepEqual([afterStop(VALID)!.stops, afterStop(VALID)!.ref, afterStop(VALID)!.tp], [2, s.ref, s.tp]);
  const alone = afterStop([month])!;
  assert.deepEqual([alone.stops, alone.ref], [1, { hit: 0, total: 0 }]);
  const text = (list: Trade[]) => lines(DirectionCard, { data: directionReading(list), all: list.length, adverse: null, after: afterStop(list) }).join(' ');
  assert.match(text(ALL), /Stop Sonrası Hedef 4 Stop Kendi TP'ne Varan — Referans Hedefe Varan %0 0\/2/);
  assert.match(text(ALL), /4 stopun emirdeki ilk TP'si bilinmiyor\. Referansta sayılmayan: 2 stopun yalnızca aday hedefi var \(uzun vadeli yön girişte doğrulanamıyor\)\./);
  assert.match(text([month]), /Referans Hedefe Varan —/);
});

test('Referans şartı: Asia ya da CRT ucu ve tam 2R; bir eksiği yetmez, short aynası aynıdır', () => {
  const lack = (goal: Deal['goal'], mirror = false) => { const f = foundAim(marketRecord(deal({ goal, exit: 0.5, short: mirror }))!); return f && (f.lack ?? 'geçerli'); };
  assert.deepEqual([lack(['AS', 2]), lack(['CRT', 2]), lack(['AS', 1.999]), lack(['CRT', 1.9]), lack(['PD', 2]), lack(['PW', 9]), lack(['PM', 3]), lack(undefined)], ['geçerli', 'geçerli', 'near', 'near', 'far', 'far', 'far', null]);
  assert.deepEqual([lack(['AS', 2], true), lack(['AS', 1.999], true), lack(['PD', 2], true)], ['geçerli', 'near', 'far']);
  // 2R'den yakın karşı uç da adaydır; nedeni ayrı yazar
  const close = deal({ goal: ['AS', 1.9], exit: 0.5, left: { exit: { r: 1.4, by: 'target', at: at(5) } }, path: [0.2, 0.5, 2] });
  assert.equal(referenceAim(marketRecord(close)!), null);
  assert.deepEqual([foundAim(marketRecord(close)!)!.name, foundAim(marketRecord(close)!)!.lack], ['Asia High', 'near']);
  assert.match(leftCard([close]).join(' '), /Sayılmayan: 1 işlemin karşı ucu 2R'den yakın\./);
});

test('Liste başlığı ana karttaki farkı yazar; kayıtlı toplam başka bir büyüklüktür', () => {
  const s = leftSummary(ALL)!;
  assert.deepEqual([leftTotal(s.won.trades, 'won'), leftTotal(s.lost.trades, 'lost')], ['2.6R Korudun', '1.9R Masada Kaldı']);
  const card = leftCard(ALL);
  assert.ok(card.includes('1.9R Masada Kaldı, 1 İşlem') && card.includes('2.6R Korudun, 1 İşlem'), card.join('\n'));
  // Aynı işlemin üç ayrı sayısı: kayıtlı +1.4R, fiyattan +1.2R, referansa göre 1.9R
  assert.deepEqual([netROf(s.lost.trades), Math.round(leftOf(short)!.took * 10) / 10, Math.round(leftRows(short)![0].r! * 10) / 10], [1.4, 1.2, 1.9]);
});
