import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { adverseMoves, directionReading, edgeSources, exitTest, leftSummary, leftVerdict, pathOf, priceCoverage } from '../src/lib/market/insights';
import { leftOf } from '../src/lib/market/left';
import { AFTER_BARS, TARGETS, unsure, type SweptLevel } from '../src/lib/market/model';
import { RECORD_VERSION } from '../src/lib/market/query';
import type { MarketRecord } from '../src/lib/market/read';
import type { Candle } from '../src/lib/market/levels';
import { M5, packCandles } from '../src/lib/market/series';
import { asksPlan, leftRows, openSteps, planOf, stepsOf, stepsSummary } from '../src/lib/market/steps';
import { measuredR, stopSource } from '../src/lib/market/stored';
import { at, bare, cut, ran, sold, trade, walked } from './priced';

const swept: SweptLevel[] = [{ group: 'AS', side: 'high', at: at(2, 5), open: true }];
const goal = { group: 'AS', side: 'low', price: 97 } as const;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('Kural Kontrolü: sweep yalnızca kesinse uydu; fiyatın bilmediği belirsizdir, Continuation’da aranmaz', () => {
  const [entry, stop] = [100, 101];
  const sweep = (plan: SweptLevel[], t: Partial<Trade> = {}) => { const s = stepsOf(trade({ kind: 'Reversal', entry, stop, exit: 99.5, plan: { swept: plan, goal } }, t))![0]; return [s.verdict, s.value]; };
  const [asia] = swept;
  assert.deepEqual(sweep(swept), ['ok', 'Asia High 02:05']);
  // Birden çok seviye alındıysa hangisinin sebep olduğu seçilmez, hepsi yazılır; karşı ucu alınmış olan yazılmaz
  assert.deepEqual(sweep([asia, { group: 'PD', side: 'high', at: at(3), open: true }]), ['ok', 'Asia High 02:05, PDH 03:00']);
  assert.deepEqual(sweep([{ ...asia, open: false }, { group: 'PD', side: 'high', at: at(3), open: true }]), ['ok', 'PDH 03:00']);
  // Süpürme yok ya da karşı uç alınmış: önceden belirlenmiş bölgede şart değildir, fiyat bunu bilmez
  assert.deepEqual([sweep([]), sweep([{ ...asia, open: false }])], [['open', 'Belirsiz (Sweep Yok)'], ['open', 'Belirsiz (Karşı Uç Alınmış)']]);
  assert.deepEqual([sweep([{ ...asia, doubt: 'edge' }]), sweep([{ ...asia, doubt: 'order' }])], [['open', 'Belirsiz (Asia High Sınırda)'], ['open', 'Belirsiz (Asia High Giriş Mumunda)']]);
  assert.deepEqual([sweep(swept, { trend: 'Continuation' }), sweep([], { trend: 'Continuation' })], [['none', 'Gerekli Değil'], ['none', 'Gerekli Değil']]);
  assert.deepEqual([stepsOf(trade(null)), planOf(trade(null)), planOf(trade(null, { onPlan: true }))], [null, undefined, true]);
});

test('Hedefin kaynağı ayrılır: emirdeki ilk TP, kapanıştaki TP, fiyattan bulunan referans; hüküm sonuca bakmaz', () => {
  const [entry, stop] = [100, 101];
  type Fill = NonNullable<Trade['fill']>;
  const make = (exit: number, more: Partial<Fill> = {}, t: Partial<Trade> = {}, price = 97) =>
    trade({ kind: 'Reversal', entry, stop, exit, plan: { swept, goal: { ...goal, price } } }, { fill: { entry, exit, stop, closedAt: at(8), ...more }, ...t });
  const aim = (t: Trade) => { const s = stepsOf(t)![1]; return [s.verdict, s.value, s.why]; };
  // Emirle verilen ilk TP ve ilk stop: hem uydu hem uymadı denebilir
  assert.deepEqual(aim(make(101, { first: { stop: 101, target: 97.5 } })), ['ok', 'İlk TP 2.5R', '']);
  assert.deepEqual(aim(make(97, { first: { stop: 101, target: 98.7 }, target: 97 })), ['bad', 'İlk TP 1.3R', 'İlk TP 2R Altında']);
  // Kapanıştaki TP ilk emir sanılmaz: uzak da yakın da olsa hüküm vermez, nedeni satırda yazar
  assert.deepEqual([aim(make(101, { target: 95 })), aim(make(98.7, { target: 98.7 }))], [['open', 'İlk TP Yazmıyor, Kapanışta 5R', 'İlk TP Yazmıyor'], ['open', 'İlk TP Yazmıyor, Kapanışta 1.3R', 'İlk TP Yazmıyor']]);
  // İkisinden biri eksikse de: 2R'yi ilk TP ile ilk stop birlikte doğrular
  assert.deepEqual([aim(make(101, { first: { target: 97.5 } })), aim(make(101, { first: { stop: 101 }, target: 97.5 }))], [['open', 'İlk Stop Yazmıyor, İlk TP 2.5R', 'İlk Stop Yazmıyor'], ['open', 'İlk TP Yazmıyor, Kapanışta 2.5R', 'İlk TP Yazmıyor']]);
  // TP yazmıyorsa referans yazılır, uzak da olsa hüküm değildir; 2R'den yakını, önceki gün, hafta ve ay yalnızca adaydır
  assert.deepEqual([aim(make(99.5)), aim(make(99.5, {}, {}, 98.4))], [['open', 'Referans Asia Low, 3R', 'TP Yazmıyor'], ['open', 'Referans Adayı Asia Low, 1.6R', 'TP Yazmıyor']]);
  const far = trade({ kind: 'Reversal', entry, stop, exit: 97.9, plan: { swept, goal: { group: 'PD', side: 'low', price: 97.9 } } });
  assert.deepEqual([aim(far), planOf(far)], [['open', 'Referans Adayı PDL, 2.1R', 'TP Yazmıyor'], undefined]);
  // Eski kayıttaki Target etiketi fiyat yazmaz: hükmü değiştirmez, kayıtta olduğu gibi kalır
  const old = make(99.5, {}, { target: 'Asia H/L' });
  assert.deepEqual([aim(old), old.target], [aim(make(99.5)), 'Asia H/L']);
  // Stopu platformda yazmayan işlemde referansın R'si de yazılmaz: stop sonuçtan bulunmuştur
  assert.deepEqual([aim(bare(make(97, {}, { rr: 3 }))), aim(bare(make(98.6, {}, { rr: 1.4 })))].map((x) => x.slice(0, 2)), [['open', 'Referans Asia Low'], ['open', 'Referans Asia Low']]);
  // Tam 2R yeter, 1.999R yetmez ve 2.0R diye yazılmaz
  const at2 = (target: number) => aim(make(99, { first: { stop: 101, target } })).slice(0, 2);
  assert.deepEqual([at2(98), at2(98.001), at2(98.03)], [['ok', 'İlk TP 2R'], ['bad', 'İlk TP 1.99R'], ['bad', 'İlk TP 1.97R']]);
  const euro = (target: number) => stepsOf(trade(null, { type: 'LONG', fill: { entry: 1.105, exit: 1.1, stop: 1.1025, target, closedAt: at(8), first: { stop: 1.1025, target } } }))![1].verdict;
  assert.deepEqual([euro(1.11), euro(1.10999)], ['ok', 'bad'], 'ondalık hatası eşiği bozmaz');
  // Kapanış ve kayıtlı sonuç değişince hüküm değişmez
  const facts = { first: { stop: 101, target: 97.5 } };
  for (const [exit, rr] of [[101, -1], [97.5, 2.5], [100, 0], [99.1, 7]]) assert.deepEqual(stepsOf(make(exit, facts, { rr })), stepsOf(make(101, facts)));
  // Fiyat kaydı hiç yoksa da planlanan hedef işlemin kendisinden bilinir
  const offline = trade(null, { trend: 'Continuation', fill: { entry, exit: 101, stop, first: { stop, target: 97 }, closedAt: at(8) } });
  assert.deepEqual([stepsOf(offline)!.map((s) => s.verdict), planOf(offline)], [['none', 'ok'], true]);
});

test('Başlıktaki özet ve plana uygunluk: belirsiz adım uymuş sayılmaz, ihlal hayırdır, aranmayan adım sayılmaz', () => {
  const [entry, stop] = [100, 101];
  const make = (target: number | undefined, more: Partial<Trade> = {}, list = swept) => trade({ kind: 'Reversal', entry, stop, exit: 99, plan: { swept: list, goal } }, { fill: { entry, exit: 99, stop, closedAt: at(8), ...(target ? { first: { stop, target } } : {}) }, ...more });
  const say = (t: Trade) => [stepsSummary(stepsOf(t)!), planOf(t), openSteps(t)];
  assert.deepEqual(say(make(97)), ['2 Uyumlu', true, []]);
  assert.deepEqual(say(make(undefined)), ['1 Uyumlu · 1 Belirsiz', undefined, ['TP Yazmıyor']]);
  assert.deepEqual(say(make(99, {}, [])), ['1 İhlal · 1 Belirsiz', false, []]);
  assert.deepEqual(say(make(97, { trend: 'Continuation' })), ['1 Uyumlu', true, []]);
  assert.deepEqual(say(make(undefined, {}, [])), ['2 Belirsiz', undefined, ['Sweep Yok', 'TP Yazmıyor']]);
  assert.equal(planOf({ ...make(99), onPlan: true }), true, 'elle verilen cevap geçerlidir');
  // Belirsiz adım yeni soru çıkarmaz; hiçbir şeyi bilinmeyen işlem haftada bir sorulur
  const later = at(20);
  assert.deepEqual([asksPlan({ ...make(undefined), entryNy: undefined }, later), asksPlan({ ...trade(null), entryNy: undefined }, later)], [false, true]);
});

test('Masada kalan R satırı: referans hedefe göre ne kalırdı, hedefte kapandıysa sonrası', () => {
  const show = (...a: Parameters<typeof sold>) => leftRows(sold(...a))!.map((x) => [x.label, x.amount, x.text]);
  assert.deepEqual(show(101.8, { exit: { r: -2.8, by: 'stop', at: at(9, 10) } }), [['Referans Hedefe Göre', '2.8R Korudun', 'Kapattıktan 70 dakika sonra stopa döndü. Fiyattan +1.8R yerine -1R olurdu.']]);
  assert.deepEqual(show(102, { exit: { r: 2.01, by: 'target', at: at(12) } }), [['Referans Hedefe Göre', '2R Masada', 'Kapattıktan 4 saat sonra hedefe gitti. Fiyattan +2R yerine +4R olurdu.']]);
  assert.deepEqual(show(102, { exit: { r: 0.02, by: 'time' } })[0].slice(1), ['Fark Yok', 'Kapattıktan sonra hafta kapanana kadar ne hedefe ne stopa gitti. Fiyattan +2R yerine +2R olurdu.']);
  const later = (best: number, hours: number, more: object) => show(104, { exit: null, later: { best, at: at(8 + hours), end: null, ...more } })[0];
  assert.deepEqual(later(5.2, 6, {}), ['Sonrası', 'En Çok 5.2R', "Kapattıktan 6 saat sonra 5.2R'ye kadar gitti, sonra stopa döndü."]);
  assert.deepEqual(later(6.1, 48, { end: 4.3 }), ['Sonrası', 'En Çok 6.1R', "Kapattıktan 2 gün sonra 6.1R'ye kadar gitti, haftayı 4.3R'de bitirdi."]);
  assert.deepEqual(later(4.2, 1, {}), ['Sonrası', 'İleri Gitmedi', 'Kapattıktan sonra daha ileri gitmedi, stopa döndü.']);
  assert.equal(later(5, 1, { end: 4.5, open: true })[2], "Kapattıktan 60 dakika sonra 5R'ye kadar gitti, haftası henüz kapanmadı.");
  assert.deepEqual(leftRows(sold(99, { exit: null })), [], 'stop oldu');
  assert.equal(leftRows(trade({ left: null })), null);
  // Yedinci sürümün onay satırları okunmaz
  assert.deepEqual(leftRows(sold(102, { exit: null, entry: { r: 1, by: 'none', model: 0 } } as never)), []);
});

test('Kayıtlı net R ile fiyattan çıkan R karışmaz; yuvarlama yalnızca yazıdadır', () => {
  // Kayıtta +1.7R yazıyor, fiyatlar +1.56R diyor: kıyasın iki yanı da fiyattandır, kayıt değişmez
  const t = sold(101.555, { exit: { r: -2.56, by: 'stop', at: at(9) } }, { rr: 1.7 });
  const v = leftOf(t)!;
  near(v.took, 1.555);
  assert.deepEqual([v.kept!.r, v.aim!.source, v.aim!.r, t.rr], [-1, 'ref', 4, 1.7]);
  near(leftRows(t)![0].r!, -2.555);
  assert.equal(leftRows(t)![0].amount, '2.6R Korudun');
  const s = leftSummary([t, sold(103, { exit: null }, { rr: 9 })])!;
  near(s.own, 1.555 + 3);
  near(s.held, -1 + 3);
});

/** `i`. mum baştan sona `low`-`high` arasını gezer */
const wide = (bars: Candle[], i: number, low: number, high: number): Candle[] => bars.map((b, k) => (k === i ? { ...b, l: Math.min(b.l, low), h: Math.max(b.h, high) } : b));

test('TP’ye varmadan elle kapatılan işlem TP’siyle kıyaslanır; TP’de kapanan referansla', () => {
  // 04:00'te 100'den long, 101'de elle kapatılmış; TP 103, fiyat sonra 103.5'e gider
  const bars = packCandles(walked([100.5, 101, 101, 102, 103.5, 98]), 0.01);
  const out = at(4, 12);
  const sell = (exit: number, target?: number) => trade(
    { out, entry: 100, stop: 99, exit, bars, left: { exit: { r: 104 - 100 - (exit - 100), by: 'target', at: at(6) } }, plan: { swept: [], goal: { group: 'AS', side: 'high', price: 104 } } },
    { type: 'LONG', rr: exit - 100, fill: { entry: 100, exit, stop: 99, ...(target ? { target } : {}), closedAt: out } },
  );
  const early = leftOf(sell(101, 103))!;
  assert.deepEqual([early.aim!.source, early.aim!.r, early.kept], ['tp', 3, { r: 3, by: 'target', at: at(4, 25) }]);
  assert.deepEqual(leftRows(sell(101, 103))!.map((x) => [x.label, x.amount]), [["TP'ye Göre", '2R Masada']]);
  assert.deepEqual([leftOf(sell(101, 101))!.aim!.source, leftOf(sell(101))!.aim!.source], ['ref', 'ref']);
  const s = leftSummary([sell(101, 103), sell(101)])!;
  assert.deepEqual([s.n, s.early, s.broker, s.own, s.held], [2, 2, 1, 2, 7]);
  // Cümle neyle kıyaslandığını söyler; kendi TP'sinde kapanan işleme "erken kapattın" denmez
  const said = (...list: Trade[]) => leftVerdict(leftSummary(list)!);
  assert.equal(said(sell(101, 103)), "TP'ye varmadan kapattığın işlemi TP'ye kadar açık tutsaydın toplam sonuç 2R daha yüksek olurdu.");
  assert.equal(said(sell(101, 101)), 'Referans hedeften önce kapanan işlemi hedefe kadar açık tutsaydın toplam sonuç 3R daha yüksek olurdu.');
  assert.equal(said(sell(101, 103), sell(101)), 'Hedefinden önce kapanan işlemleri hedeflerine kadar açık tutsaydın toplam sonuç 5R daha yüksek olurdu.');
});

test('Hedef ve stop aynı mumda görüldüyse sonuç belirsizdir, hiçbir yana sayılmaz', () => {
  // 08:00'den sonraki ilk mum hem stopu (99) hem referansı (104) görür
  const start = walked(Array.from({ length: 50 }, () => 101));
  const [k, out] = [49, at(8)];
  assert.equal(start[k].t, at(8, 5));
  const both = (high: number) => trade(
    { out, entry: 100, stop: 99, exit: 101, bars: packCandles(wide(start, k, 98.9, high), 0.01), left: { exit: { r: -2, by: 'stop', at: at(8, 5) } }, plan: { swept: [], goal: { group: 'AS', side: 'high', price: 104 } } },
    { type: 'LONG', rr: 1 },
  );
  assert.deepEqual(leftRows(both(104.2)), [{ key: 'exit', label: 'Referans Hedefe Göre', r: null, amount: 'Belirsiz', text: 'Hedef ve stop aynı mumda görüldü, hangisinin önce geldiği bilinmiyor.' }]);
  assert.equal(leftRows(both(103.8))![0].amount, '2R Korudun', 'hedef o mumda görülmediyse stop önce gelmiştir');
  const s = leftSummary([both(104.2), both(103.8)])!;
  assert.deepEqual([s.n, s.skipped.unsure, s.own, s.held], [1, 1, 1, -1]);
  const none = leftSummary([both(104.2)])!;
  assert.deepEqual([none.n, leftVerdict(none)], [0, 'Bu grupta ölçülebilen işlem yok.']);
});

test('Masada kalan R toplamı: iki yan ayrı; hepsi hedefe kadar tutulsaydı kalacak toplam', () => {
  const list = [
    sold(102, { exit: { r: 2, by: 'target' } }),
    sold(101, { exit: { r: -2, by: 'stop' } }),
    sold(101, { exit: { r: 3, by: 'target' } }),
    sold(99, { exit: null }),
    sold(104, { exit: null, later: { best: 6, at: at(9), end: null } }),
    sold(103, { exit: null, wait: true }), // sonu yaşanmadı
    trade({ entry: 100, stop: 99, exit: 101, left: { exit: null, later: { best: 6, at: at(9), end: null } } }, { type: 'LONG' }), // hedefi bilinmiyor
    bare(sold(102, { exit: { r: 2, by: 'target' } })), // stopu platformda yazmıyor
    trade(null),
  ];
  const s = leftSummary(list)!;
  assert.deepEqual([s.n, s.early, s.broker, s.lost.r, s.won.r], [5, 3, 0, 5, 2]);
  assert.deepEqual([s.stopped, s.reached, s.near, s.skipped], [1, 1, 0, { stop: 1, goal: { far: 0, near: 0, none: 1 }, wait: 1, unsure: 0 }]);
  assert.deepEqual(s.lost.trades.map((t) => t.id), [list[2].id, list[0].id], 'büyükten küçüğe');
  assert.deepEqual([s.own, s.held], [2 + 1 + 1 - 1 + 4, 4 - 1 + 4 - 1 + 4]);
  assert.equal(leftSummary([trade(null)]), null, 'fiyatı bilinen işlem yoksa kart da yoktur');
});

test('İşlem başı kazancın kaynağı: rastgele giriş, giriş farkı ve çıkışlar aynı işlemlerden, fiyattan', () => {
  const made = (exit: number, run: MarketRecord['run'], rr = exit - 100) => trade({ entry: 100, stop: 99, exit, run }, { type: 'LONG', rr });
  const list = [
    made(103, { best: 4, end: null, rand: [0, 0, 0.1, 0, 0] }, 2.7), // kayıtlı net R kullanılmaz
    made(99, { best: 0.5, end: null, rand: [0, 0, -0.1, 0, 0] }),
    made(101, { best: 1.5, end: 0.4, rand: [0, 0, 0.3, 0, 0] }),
    made(109, { best: 3, end: null }),
  ];
  const s = edgeSources(list)!;
  assert.equal(s.n, 3, 'rastgele kıyası olmayan hiçbir yana girmez');
  near(s.drift, 0.1);
  near(s.pick, (2 - 1 + 0.4) / 3 - 0.1);
  near(s.exits, 1 - (2 - 1 + 0.4) / 3);
  near(s.drift + s.pick + s.exits, s.total);
  assert.equal(edgeSources([list[3]]), null);
});

test('Kazananların ters gidişi: ortanca ve %80; kapsam bütün kazananlardır', () => {
  const list = [0.9, 0.1, 0.5, 0.3, 1.2].map((worst) => trade({ run: { best: 3, end: null, worst } })).concat(trade({ run: { best: 0, end: null, worst: 1 } }, { rr: -1 }), trade({ run: { best: 3, end: null } }), bare(trade({ run: { best: 3, end: null, worst: 0.2 } })), trade(null));
  assert.deepEqual(adverseMoves(list), { worst: [0.1, 0.3, 0.5, 0.9, 1], all: 8, median: 0.5, most: 0.9 });
  assert.equal(adverseMoves([trade(null)]), null);
});

const neat = (t: Trade) => { const p = pathOf(t); const two = (v: number | null) => v && Math.round(v * 100) / 100; return p && { best: two(p.best), end: two(p.end), back: two(p.back) }; };

test('Çıkış testi saklanan mumlarda oynatılır: karşı uç, breakeven ve yarısını kapatma; kurtardığı ve götürdüğü', () => {
  const list = [
    ran([101.4, 100, 104], 104, 4), // 1R'den girişe döner, sonra hedefe
    ran([101.2, 98.5], 103, -1), // 1R'yi görür, stop olur
    ran([98.8], 102.5, -1), // doğrudan stop
    ran([102.5, 101.5], 105, 1.5, { run: { best: 2.5, end: 1.5, rand: [0, 0, 0, 0, 0, 0.3], managed: { be: [0, 0, 0, 0, 0, 0.1], half: [0, 0, 0, 0, 0, 0.2] } } }), // girişe hiç dönmez, hedefe varmadan hafta kapanır
  ];
  assert.deepEqual(neat(list[0]), { best: 4, end: null, back: 1.4 });
  assert.deepEqual(neat(list[3]), { best: 2.5, end: 1.5, back: null });
  assert.equal(pathOf(ran([102.5, 101.5], 105, 1.5)), null, 'sonu yaşanmadı');
  const two = (v: number) => Math.round(v * 100) / 100;
  const { fixed, ref, same } = exitTest(list)!;
  assert.deepEqual([...fixed!.rows, ...ref!.rows].map((x) => [x.target, x.wins, two(x.netR)]), [[1, 3, 2], [1.5, 2, 1], [2, 2, 2], [2.5, 2, 3], [3, 2, 2.5], [null, 2, 3.5]]);
  assert.deepEqual([fixed!.n, fixed!.unsure, fixed!.own, ref!.n, ref!.own, same], [4, 0, { wins: 2, netR: 3.5 }, 4, { wins: 2, netR: 3.5 }, true]);
  near(ref!.rows[0].random!, 0.3);
  // Mumları kısa saklanmış eski kayıt: sunucunun ölçtüğü yolla
  const old = { ...list[0], market: list[0].market!.replace(`"v":${RECORD_VERSION}`, '"v":3').replace('"best":0,"end":null', '"best":2.2,"end":0.5') };
  assert.equal(pathOf(old), null);
  assert.deepEqual([...exitTest([old])!.fixed!.rows, ...exitTest([old])!.ref!.rows].map((x) => x.netR), [1, 1.5, 2, 0.5, 0.5, 0.5]);
  assert.equal(exitTest([trade({}), trade(null)]), null);
});

test('Gerçek çıkış, rastgele giriş ve hedef satırı aynı işlemlerdir: bir yanı eksik işlem o örneklemden düşer', () => {
  const list = [ran([101.4, 100, 104], 104, 4), ran([98.8], 102.5, -1)];
  const without = (t: Trade, rand: number[]) => ({ ...t, market: t.market!.replace(/"rand":\[[^\]]*\]/, `"rand":${JSON.stringify(rand)}`) });
  const missing = without(ran([101.2, 98.5], 103, -1), []);
  const t = exitTest([...list, missing, ran([103], null, 2)])!; // biri rastgele kıyassız, birinin hedefi bilinmiyor
  assert.deepEqual([t.fixed!.n, t.fixed!.own, t.ref!.n, t.ref!.own, t.same], [3, { wins: 2, netR: 5 }, 2, { wins: 1, netR: 3 }, false]);
  assert.deepEqual([t.fixed!.rows.map((x) => x.wins), t.ref!.rows.map((x) => x.wins)], [[2, 2, 2, 2, 2], [1]]);
  // Kayıtlı sonuç başka yazsa da kıyas fiyattandır
  assert.deepEqual(exitTest(list.map((x) => ({ ...x, rr: 7 })))!.ref!.own, { wins: 1, netR: 3 });
  // Hiçbirinde rastgele kıyas yoksa çizgisi de yoktur; hedefi hiç bilinmiyorsa referans satırı yoktur, sabit hedefler durur
  assert.deepEqual([...exitTest([missing])!.fixed!.rows, ...exitTest([missing])!.ref!.rows].map((x) => x.random), [null, null, null, null, null, null]);
  const blind = exitTest([ran([103], null, 2)])!;
  assert.deepEqual([blind.fixed!.rows.map((x) => x.target), blind.ref, blind.lacks], [[...TARGETS], null, { far: 0, near: 0, none: 1 }]);
});

test('Çıkış testinde hedefi ve stopu aynı mumda gören işlem sayılmaz', () => {
  // İkinci mum 98.9 ile 102.2 arasını gezer: 1R, 1.5R ve 2R hedefler stopla aynı mumdadır
  const vague = ran([100.2], 103, -1, {}, wide(walked([100.2, 98.8]), 2, 98.9, 102.2));
  const p = pathOf(vague)!;
  assert.deepEqual([[1, 1.5, 2, 2.5].map((x) => unsure(p, x)), Math.round(p.stopHigh! * 10) / 10], [[true, true, true, false], 2.2]);
  const t = exitTest([vague, ran([101.4, 100, 104], 104, 4)])!;
  assert.deepEqual([t.fixed!.n, t.fixed!.unsure, t.fixed!.own.netR], [1, 1, 4]);
  // Referansı (3R) o mumda görülmedi: kendi örnekleminde sırası bellidir
  assert.deepEqual([t.ref!.n, t.ref!.unsure, t.ref!.own.netR, exitTest([vague])!.fixed], [2, 0, 3, null]);
  assert.equal(edgeSources([vague]), null, '2R kıyası da belirsizdir');
  // Girişe çekilmiş stop da stoptur: 1R'den sonra girişe dönülen mumda 2R görüldüyse sıra bilinmez
  const back = pathOf(ran([101.2, 101], 103, 0, {}, wide(walked([101.2, 101, 98]), 2, 99.9, 102.1)))!;
  assert.deepEqual([unsure(back, 2, 'be'), unsure(back, 2, 'hold'), unsure(back, 2.5, 'be')], [true, false, false]);
});

test('Yön okuması: isabet ile kapsam ayrı; stop ancak 12. saatten önce değdiyse yorumlanır', () => {
  const bars = packCandles(walked([98.8, 101]), 0.01);
  const lost = (ok: boolean, out: number, more: object = { stopped: 0.4 }, t: Partial<Trade> = {}) => trade({ entry: 100, stop: 99, exit: 99, out, bars, dir: { ok, rand: 0.5, ...more } }, { type: 'LONG', rr: -1, status: 'LOSS', ...t });
  const mark = at(4) + AFTER_BARS * M5;
  const list = [
    lost(true, at(4, 5)), lost(false, at(9)),
    lost(true, mark + M5), // stop ölçümden sonra: "stoptan sonra fiyat lehte" denemez
    lost(true, at(5), {}), // rastgele kıyası yok: kıyaslanan sayıya girmez
    trade({ entry: 100, stop: 101, exit: 97, dir: { ok: true, rand: 0.7 } }), trade(null), trade(null, { type: 'LONG', rr: -1, status: 'LOSS' }),
  ];
  const d = directionReading(list);
  assert.deepEqual([d.long.right, d.long.total, d.long.all, d.short.right, d.short.total, d.short.all], [3, 4, 5, 1, 1, 2]);
  assert.deepEqual(d.stops, { ahead: 1, behind: 1, all: 5, random: 0.4 });
  // Hiçbirinde kıyas yoksa yalnızca görülen yazar
  assert.deepEqual(directionReading([list[3]]).stops, { ahead: 1, behind: 0, all: 1, random: null });
});

test('Kapsam: kayıtlı R ile fiyattan R ayrı ölçülerdir; stopu yazmayan işlem fiyattan toplama girmez, kayıtlı toplam değişmez', () => {
  // Kayıtta +2.5R, fiyatlar +1.4R diyor: ikisi de olduğu gibi kalır
  const apart = trade({ entry: 200, stop: 210, exit: 186 }, { rr: 2.5 });
  const [won, lost] = [trade({}, { rr: 2 }), trade({ entry: 100, stop: 99, exit: 98.98 }, { type: 'LONG', rr: -1 })];
  const out = [trade(null, { rr: 4.4 }), trade(null, { rr: 1.8 }), trade(null, { type: 'LONG', rr: -1 })];
  assert.deepEqual(priceCoverage([apart, out[0]]), { known: 1, all: 2, knownR: 2.5, outR: 4.4, outLong: 0, outShort: 1, sure: 1, priceR: 1.4, sureR: 2.5 });
  const all = priceCoverage([apart, won, lost, ...out]);
  assert.deepEqual(all, { known: 3, all: 6, knownR: 3.5, outR: 5.2, outLong: 1, outShort: 2, sure: 3, priceR: 1.4 + 2 - 1.02, sureR: 3.5 });
  // Aynı işlemin stopu platformda yazmasaydı: kapsam ve kayıtlı toplam aynı, fiyattan toplamın paydası küçük
  assert.deepEqual(priceCoverage([apart, bare(won), lost, ...out]), { ...all, sure: 2, priceR: 0.38, sureR: 1.5 });
  assert.deepEqual(priceCoverage([]), { known: 0, all: 0, knownR: 0, outR: 0, outLong: 0, outShort: 0, sure: 0, priceR: 0, sureR: 0 });
});

test('Stopun kaynağı: yalnızca platformda yazan ve kaydın hesaplandığı stop kesindir', () => {
  const t = trade({ entry: 100, stop: 99, exit: 102 }, { type: 'LONG' });
  assert.deepEqual([stopSource(t), measuredR(t)], ['platform', 2]);
  // Platform stop yazmamış: kayıttaki stop sonuçtan geriye hesaplanmıştır, ölçülen R kayıtlı sonucun kendisi olurdu
  assert.deepEqual([stopSource(bare(t)), measuredR(bare(t))], ['result', null]);
  // Girişin öteki yanına çekilmiş stop başlangıç riski değildir; kayıt başka bir stopla hesaplanmışsa da
  for (const stop of [100, 100.4, 98.5]) assert.equal(measuredR({ ...t, fill: { ...t.fill!, stop } }), null, `${stop}`);
  assert.equal(stopSource({ ...t, fill: { ...t.fill!, stop: 99.001 } }), 'platform', 'kayıttaki yuvarlama');
  // Fiyatı hiç yazmayan işlem: giriş dakikadan, stop fiyatın ucundan tahmin
  const typed = trade({ entry: 100, stop: 99, exit: 102, est: true }, { type: 'LONG', fill: undefined });
  assert.deepEqual([stopSource(typed), measuredR(typed), stopSource(trade({ stop: null })), stopSource(trade(null))], ['price', null, null, null]);
});

test('Stopu platformda yazmayan işlem R ölçen hiçbir analize girmez ve payda küçülür; yön okuması stopa bakmaz', () => {
  const ways = { run: { best: 0, end: null, worst: 0.3, rand: [0, 0, 0.2, 0, 0, 0.3], managed: { be: [0, 0, 0, 0, 0, 0.1], half: [0, 0, 0, 0, 0, 0.2] } }, dir: { ok: true, rand: 0.5 } };
  const [a, b] = [ran([101.4, 100, 104], 104, 4, ways), ran([102.5, 101, 98], 103, 2, ways)];
  const count = (list: Trade[]) => [exitTest(list)?.fixed?.n ?? 0, edgeSources(list)?.n ?? 0, adverseMoves(list)?.worst.length ?? 0, leftSummary(list)!.n + leftSummary(list)!.skipped.goal.none, directionReading(list).long.total];
  assert.deepEqual([count([a, b]), count([a, bare(b)]), count([bare(a), bare(b)])], [[2, 2, 2, 2, 2], [1, 1, 1, 1, 2], [0, 0, 0, 0, 2]]);
  assert.deepEqual([adverseMoves([a, bare(b)])!.all, leftSummary([a, bare(b)])!.skipped.stop], [2, 1], 'sayılmayan işlem kapsamda görünür');
  // Stop olan işlemde de: ne zaman değdiği, stopun kendisi bilinmiyorsa yorumlanmaz
  const lost = trade({ entry: 100, stop: 99, exit: 99, out: at(4, 5), bars: packCandles(walked([98.8, 101]), 0.01), dir: { ok: true, rand: 0.5, stopped: 0.4 } }, { type: 'LONG', rr: -1, status: 'LOSS' });
  assert.deepEqual([directionReading([lost]).stops, directionReading([bare(lost)]).stops], [{ ahead: 1, behind: 0, all: 1, random: 0.4 }, { ahead: 0, behind: 0, all: 1, random: null }]);
});

test('Masada kalan R cümlesi: işaret ve tutar tam hassas farkın aynı yuvarlamasından; eksi sıfır ve uydurma sonuç yok', () => {
  const say = (...list: Trade[]) => { const s = leftSummary(list)!; return [Math.round(s.diff * 1e6) / 1e6, leftVerdict(s)]; };
  const one = 'Referans hedeften önce kapanan işlemi hedefe kadar açık tutsaydın toplam sonuç';
  const many = 'Referans hedeften önce kapanan işlemleri hedefe kadar açık tutsaydın toplam sonuç';
  assert.deepEqual(say(cut(103.62, 'target', 0.38)), [0.38, `${one} 0.4R daha yüksek olurdu.`]);
  assert.deepEqual(say(cut(102, 'time', -0.42)), [-0.42, `${one} 0.4R daha düşük olurdu.`]);
  assert.deepEqual(say(cut(102, 'time', 0)), [0, `${one} değişmezdi.`]);
  // Yazıda sıfır görünen fark: tutarı da işareti de yazılmaz
  assert.deepEqual([say(cut(102, 'time', 0.04)), say(cut(102, 'time', -0.04))], [[0.04, `${one} değişmezdi.`], [-0.04, `${one} değişmezdi.`]]);
  // İki zıt katkı: erken çıkış vardır, farkı yoktur
  assert.deepEqual(say(cut(101.5, 'target', 2.5), cut(101.5, 'stop', -2.5)), [0, `${many} değişmezdi: masada kalan ile korunan birbirini götürüyor.`]);
  // Tek tek yuvarlansa 0 + 0 + 0 = 0 olurdu: ara sonuç yuvarlanmaz
  assert.deepEqual(say(...[1, 2, 3].map(() => cut(102, 'time', 0.04))), [0.12, `${many} 0.1R daha yüksek olurdu.`]);
  // Toplam sonuç eksiyken de cümle doğrudur
  const red = [cut(99.4, 'time', 0.3), sold(99, { exit: null }), sold(99, { exit: null })];
  assert.deepEqual([leftSummary(red)!.own, leftSummary(red)!.held, say(...red)[1]], [-2.6, -2.3, `${one} 0.3R daha yüksek olurdu.`]);
  // Kıyasın iki yanı aynı işlemler: fark satırların toplamıdır
  const s = leftSummary([cut(103.62, 'target', 0.38), cut(101, 'stop', -2), sold(104, { exit: null }), sold(99, { exit: null })])!;
  near(s.held - s.own, s.diff);
  near(s.lost.r - s.won.r, s.diff);
});

test('Erken çıkış yoksa hedefe ulaşıldığı söylenmez; ölçülemeyen örneklem, erken çıkışsız grup ve birbirini götüren farklar ayrı durumlardır', () => {
  const stops = [1, 2, 3].map(() => sold(99, { exit: null }));
  const s = leftSummary([...stops, trade(null, { type: 'LONG', rr: -1 })])!;
  assert.deepEqual([s.n, s.early, s.stopped, s.reached, s.near, leftVerdict(s)], [3, 0, 3, 0, 0, 'Bu grupta ölçülebilen erken çıkış yok.']);
  // Çıkış fiyatı hedefte ya da ötesindeyse oraya stoptan önce varılmıştır; hemen önünde kapanana hedefe vardı denmez
  const near2 = leftSummary([sold(104.6, { exit: null }), sold(104, { exit: null }), sold(103.93, { exit: null })])!;
  assert.deepEqual([near2.early, near2.reached, near2.near], [0, 2, 1]);
  const blank = leftSummary([bare(cut(103.62, 'target', 0.38))])!;
  assert.deepEqual([blank.n, blank.skipped.stop, leftVerdict(blank)], [0, 1, 'Bu grupta ölçülebilen işlem yok.'], 'tahmini stopla fark üretilmez');
});

test('İki kartın kapsamı ayrıdır: masada kalan yalnızca erken çıkışı değiştirir, çıkış testi her işlemi kurala göre yeniden kapatır', () => {
  // Referansı (103.4) geçip 104.1'de kapanan işlem: masada kalan R'de gerçek çıkışında kalır, çıkış testinde karşı uçta kapanır
  const past = ran([101, 102, 103.6, 104.2, 102], 103.4, 4.1, { left: { exit: null, later: { best: 4.2, at: at(4, 20), end: 2 } }, out: at(4, 20) });
  const left = leftSummary([past])!;
  assert.deepEqual([left.early, left.reached, left.own, left.held], [0, 1, 4.1, 4.1]);
  const test = exitTest([past])!;
  near(test.ref!.rows[0].netR, 3.4);
  near(test.ref!.own.netR, 4.1);
});
