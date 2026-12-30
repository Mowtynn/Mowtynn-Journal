import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { adverseMoves, directionReading, edgeSources, exitTest, leftSummary, pathOf, priceCoverage } from '../src/lib/market/insights';
import { leftOf } from '../src/lib/market/left';
import { AFTER_BARS, TARGETS, unsure } from '../src/lib/market/model';
import { RECORD_VERSION } from '../src/lib/market/query';
import type { MarketRecord } from '../src/lib/market/read';
import type { Candle } from '../src/lib/market/levels';
import { M5, packCandles } from '../src/lib/market/series';
import { asksPlan, leftRows, openSteps, planOf, stepsOf } from '../src/lib/market/steps';

/** 28 Aralık 2026 Pazartesi, New York saatiyle */
const at = (h: number, m = 0) => Date.UTC(2026, 11, 28, h + 5, m);
let n = 0;
const trade = (record: Partial<MarketRecord> | null, t: Partial<Trade> = {}): Trade => ({
  id: `t${n++}`, asset: 'EURUSD', type: 'SHORT', rr: 2, status: 'WIN', notes: '', screenshot: null, createdAt: at(4), entryNy: '04:00', ...t,
  ...(record ? { market: JSON.stringify({ v: RECORD_VERSION, key: '', next: 0, at: at(4), out: at(8), entry: 1, exit: 1, stop: 1, bars: packCandles([], 1e-5), ema: [1, 1], levels: [], asia: null, gaps: [], smt: null, reason: null, plan: null, dir: null, run: null, left: null, ...record }) } : {}),
});
const swept = { group: 'AS', side: 'high', at: at(2, 5) } as const;
const goal = { group: 'AS', side: 'low', price: 97 } as const;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('Kural Kontrolü: yalnızca ölçülen koşul sayılır, ölçülemeyen "uymadı" değildir', () => {
  const [entry, stop] = [100, 101];
  const show = (t: Trade) => stepsOf(t)!.map((s) => [s.label, s.ok, s.value]);
  const full = trade({ kind: 'Reversal', entry, stop, exit: 99.5, plan: { swept, goal } });
  assert.deepEqual(show(full), [['Sweep', true, 'Asia High 02:05'], ['Hedef', true, 'Referans Asia Low, 3R']]);
  assert.deepEqual([planOf(full), planOf({ ...full, onPlan: false }), openSteps(full)], [true, false, []], 'elle verilen cevap geçerlidir');
  // Süpürme yok ya da karşı uç alınmış: önceden belirlenmiş bölgede şart değildir, fiyat bunu bilmez
  const bare = trade({ entry, stop, exit: 99.5, plan: { swept: null, goal } }, { trend: 'Reversal' });
  assert.deepEqual([show(bare)[0], openSteps(bare), planOf(bare)], [['Sweep', null, 'Değerlendirilemedi (Yok)'], ['Sweep Yok'], undefined]);
  const spent = trade({ kind: 'Reversal', entry, stop, exit: 99.5, plan: { swept, goal: null } });
  assert.deepEqual([show(spent)[0], openSteps(spent), planOf(spent)], [['Sweep', null, 'Değerlendirilemedi (Asia High, Karşı Uç Alınmış)'], ['Karşı Uç Alınmış'], undefined]);
  // Elle Continuation yapılınca süpürme aranmaz; tipi bilinmeyende de
  assert.deepEqual([planOf({ ...bare, trend: 'Continuation' }), planOf({ ...bare, trend: undefined })], [true, true]);
  assert.equal(show({ ...full, trend: 'Continuation' }).length, 2, 'varsa yazılır');
  // Fiyatın hiçbir hali kendiliğinden "uymadı" üretmez
  for (const t of [full, bare, spent]) assert.ok(planOf(t) !== false && stepsOf(t)!.every((s) => s.ok !== (false as never)));
  assert.deepEqual([stepsOf(trade(null)), planOf(trade(null)), planOf(trade(null, { onPlan: true }))], [null, undefined, true]);
});

test('Hedefin kaynağı ayrılır: platformdaki TP, fiyattan bulunan referans, gerçek çıkış; eski etiket kullanılmaz', () => {
  const [entry, stop] = [100, 101];
  const make = (price: number, exit: number, tp?: number, t: Partial<Trade> = {}) =>
    trade({ kind: 'Reversal', entry, stop, exit, plan: { swept, goal: { ...goal, price } } }, tp ? { fill: { entry, exit, stop, target: tp, closedAt: at(8) }, ...t } : t);
  const aim = (t: Trade) => { const s = stepsOf(t)![1]; return [s.ok, s.value]; };
  assert.deepEqual(aim(make(97, 99.5)), [true, 'Referans Asia Low, 3R']);
  assert.deepEqual(aim(make(98.05, 99.5)), [true, 'Referans Asia Low, 2R'], '1.95R yazıda 2R');
  assert.deepEqual(aim(make(98.4, 99.5)), [null, 'Değerlendirilemedi (Referans 1.6R)'], 'karşı uç yakınsa sonraki likidite hedeflenmiş olabilir');
  assert.deepEqual(aim(make(98.4, 99.5, 97.5)), [true, 'TP 2.5R']);
  assert.deepEqual(aim(make(97, 99.5, 99)), [null, 'Değerlendirilemedi (TP 1R)'], 'TP yazıyorsa referans onun yerine geçmez; yaklaştırılmış olabilir');
  assert.deepEqual([aim(make(98.4, 97.4)), aim(make(98.4, 97.4, 99))], [[true, 'Çıkış 2.6R'], [true, 'Çıkış 2.6R']]);
  // Eski kayıttaki Target etiketi fiyat yazmaz: sonucu değiştirmez, kayıtta olduğu gibi kalır
  const old = make(97, 99.5, undefined, { target: 'Asia H/L' });
  assert.deepEqual([aim(old), old.target], [aim(make(97, 99.5)), 'Asia H/L']);
  // Stopu bilinmeyen işlemde ölçü yoktur; başka söyleyecek sözü de yoksa haftada bir sorulan odur
  const blank = trade({ entry, stop: null, exit: 99.5, plan: { swept: null, goal } });
  assert.deepEqual([aim({ ...blank, trend: 'Reversal' }), openSteps(blank)], [[null, 'Değerlendirilemedi (Stop Yok)'], []]);
  const later = at(20);
  assert.deepEqual([asksPlan({ ...blank, entryNy: undefined }, later), asksPlan({ ...make(98.4, 99.5), entryNy: undefined }, later)], [true, false], 'değerlendirilemeyen adım yeni soru çıkarmaz');
});

/** 04:00'te 100'den long, stop 99; 08:00'de `exit`'te kapatıldı. Referans hedef 104 */
const sold = (exit: number, left: MarketRecord['left'], t: Partial<Trade> = {}, more: Partial<MarketRecord> = {}) => trade({ entry: 100, stop: 99, exit, left, plan: { swept: null, goal: { group: 'AS', side: 'high', price: 104 } }, ...more }, { type: 'LONG', rr: exit - 100, ...t });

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

/** 04:00'te 100'den girilen işlemin saklanan mumları: dakikası dakikasına bilinen yol, sonra gün boyu son fiyat */
const walked = (prices: number[]): Candle[] => {
  const all = [100, ...prices, ...Array.from({ length: 320 }, () => prices[prices.length - 1])];
  return all.map((c, i) => ({ t: at(4) + i * M5, o: i ? all[i - 1] : c, h: Math.max(i ? all[i - 1] : c, c), l: Math.min(i ? all[i - 1] : c, c), c }));
};
/** `i`. mum baştan sona `low`-`high` arasını gezer */
const wide = (bars: Candle[], i: number, low: number, high: number): Candle[] => bars.map((b, k) => (k === i ? { ...b, l: Math.min(b.l, low), h: Math.max(b.h, high) } : b));

test('TP’ye varmadan elle kapatılan işlem TP’siyle kıyaslanır; TP’de kapanan referansla', () => {
  // 04:00'te 100'den long, 101'de elle kapatılmış; TP 103, fiyat sonra 103.5'e gider
  const bars = packCandles(walked([100.5, 101, 101, 102, 103.5, 98]), 0.01);
  const out = at(4, 12);
  const sell = (exit: number, target?: number) => trade(
    { out, entry: 100, stop: 99, exit, bars, left: { exit: { r: 104 - 100 - (exit - 100), by: 'target', at: at(6) } }, plan: { swept: null, goal: { group: 'AS', side: 'high', price: 104 } } },
    { type: 'LONG', rr: exit - 100, fill: { entry: 100, exit, stop: 99, ...(target ? { target } : {}), closedAt: out } },
  );
  const early = leftOf(sell(101, 103))!;
  assert.deepEqual([early.aim!.source, early.aim!.r, early.kept], ['tp', 3, { r: 3, by: 'target', at: at(4, 25) }]);
  assert.deepEqual(leftRows(sell(101, 103))!.map((x) => [x.label, x.amount]), [["TP'ye Göre", '2R Masada']]);
  assert.deepEqual([leftOf(sell(101, 101))!.aim!.source, leftOf(sell(101))!.aim!.source], ['ref', 'ref']);
  const s = leftSummary([sell(101, 103), sell(101)])!;
  assert.deepEqual([s.n, s.early, s.broker, s.own, s.held], [2, 2, 1, 2, 7]);
});

test('Hedef ve stop aynı mumda görüldüyse sonuç belirsizdir, hiçbir yana sayılmaz', () => {
  // 08:00'den sonraki ilk mum hem stopu (99) hem referansı (104) görür
  const start = walked(Array.from({ length: 50 }, () => 101));
  const [k, out] = [49, at(8)];
  assert.equal(start[k].t, at(8, 5));
  const both = (high: number) => trade(
    { out, entry: 100, stop: 99, exit: 101, bars: packCandles(wide(start, k, 98.9, high), 0.01), left: { exit: { r: -2, by: 'stop', at: at(8, 5) } }, plan: { swept: null, goal: { group: 'AS', side: 'high', price: 104 } } },
    { type: 'LONG', rr: 1 },
  );
  assert.deepEqual(leftRows(both(104.2)), [{ key: 'exit', label: 'Referans Hedefe Göre', r: null, amount: 'Belirsiz', text: 'Hedef ve stop aynı mumda görüldü, hangisinin önce geldiği bilinmiyor.' }]);
  assert.equal(leftRows(both(103.8))![0].amount, '2R Korudun', 'hedef o mumda görülmediyse stop önce gelmiştir');
  const s = leftSummary([both(104.2), both(103.8)])!;
  assert.deepEqual([s.n, s.unsure, s.own, s.held], [1, 1, 1, -1]);
  assert.equal(leftSummary([both(104.2)]), null);
});

test('Masada kalan R toplamı: iki yan ayrı; hepsi hedefe kadar tutulsaydı kalacak toplam', () => {
  const list = [
    sold(102, { exit: { r: 2, by: 'target' } }),
    sold(101, { exit: { r: -2, by: 'stop' } }),
    sold(101, { exit: { r: 3, by: 'target' } }),
    sold(99, { exit: null }),
    sold(104, { exit: null, later: { best: 6, at: at(9), end: null } }),
    sold(103, { exit: null, wait: true }), // sonu yaşanmadı
    trade({ entry: 100, stop: 99, exit: 101, left: { exit: null, later: { best: 6, at: at(9), end: null } } }), // hedefi bilinmiyor
    trade({}), trade(null),
  ];
  const s = leftSummary(list)!;
  assert.deepEqual([s.n, s.early, s.broker, s.unsure, s.lost.r, s.won.r], [5, 3, 0, 0, 5, 2]);
  assert.deepEqual(s.lost.trades.map((t) => t.id), [list[2].id, list[0].id], 'büyükten küçüğe');
  assert.deepEqual([s.own, s.held], [2 + 1 + 1 - 1 + 4, 4 - 1 + 4 - 1 + 4]);
  assert.equal(leftSummary([trade({}), trade(null)]), null);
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
  const list = [0.9, 0.1, 0.5, 0.3, 1.2].map((worst) => trade({ run: { best: 3, end: null, worst } })).concat(trade({ run: { best: 0, end: null, worst: 1 } }, { rr: -1 }), trade({ run: { best: 3, end: null } }), trade(null));
  assert.deepEqual(adverseMoves(list), { worst: [0.1, 0.3, 0.5, 0.9, 1], all: 7, median: 0.5, most: 0.9 });
  assert.equal(adverseMoves([trade(null)]), null);
});

const ran = (prices: number[], goal: number | null, r: number, more: Partial<MarketRecord> = {}, bars = walked(prices)): Trade => trade({
  out: null, entry: 100, stop: 99, exit: 100 + r, bars: packCandles(bars, 0.01), plan: { swept: null, goal: goal === null ? null : { group: 'AS', side: 'high', price: goal } },
  run: { best: 0, end: null, rand: [0, 0, 0, 0, 0, 0.3], managed: { be: [0, 0, 0, 0, 0, 0.1], half: [0, 0, 0, 0, 0, 0.2] } }, ...more,
}, { type: 'LONG', asset: 'XAUUSD', rr: r, status: r > 0 ? 'WIN' : 'LOSS' });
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
  const avg = (rule: 'hold' | 'be' | 'half') => exitTest(list, rule)!.rows.map((x) => [x.target, x.wins, two(x.netR)]);
  assert.deepEqual(avg('hold'), [[1, 3, 2], [1.5, 2, 1], [2, 2, 2], [2.5, 2, 3], [3, 2, 2.5], [null, 2, 3.5]]);
  assert.deepEqual(avg('be'), [[1, 3, 2], [1.5, 1, 0.5], [2, 1, 1], [2.5, 1, 1.5], [3, 1, 0.5], [null, 1, 0.5]]);
  assert.deepEqual(avg('half'), [[1, 3, 2], [1.5, 3, 1.25], [2, 3, 1.5], [2.5, 3, 1.75], [3, 3, 1.25], [null, 3, 1.25]]);
  const hold = exitTest(list, 'hold')!;
  assert.deepEqual([hold.n, hold.unsure, hold.own, hold.change], [4, 0, { wins: 2, netR: 3.5 }, null]);
  near(hold.rows[5].random!, 0.3);
  near(exitTest(list, 'be')!.rows[5].random!, 0.1);
  const change = (rule: 'be' | 'half') => { const c = exitTest(list, rule)!.change!; return [c.saved.n, two(c.saved.r), c.lost.n, two(c.lost.r)]; };
  assert.deepEqual([change('be'), change('half')], [[1, 1, 1, 4], [1, 1.5, 2, 3.75]]);
  // Mumları kısa saklanmış eski kayıt: stop yerinde ölçülmüş yolla, öteki kurallarda yok
  const old = { ...list[0], market: list[0].market!.replace(`"v":${RECORD_VERSION}`, '"v":3').replace('"best":0,"end":null', '"best":2.2,"end":0.5') };
  assert.equal(pathOf(old), null);
  assert.deepEqual(exitTest([old], 'hold')!.rows.map((x) => x.netR), [1, 1.5, 2, 0.5, 0.5, 0.5]);
  assert.equal(exitTest([old], 'be'), null);
  assert.equal(exitTest([trade({}), trade(null)], 'hold'), null);
});

test('Gerçek çıkış, rastgele giriş ve başka hedefler aynı işlemlerdir: bir yanı eksik işlem hepsinden düşer', () => {
  const list = [ran([101.4, 100, 104], 104, 4), ran([98.8], 102.5, -1)];
  const without = (t: Trade, rand: number[]) => ({ ...t, market: t.market!.replace(/"rand":\[[^\]]*\]/, `"rand":${JSON.stringify(rand)}`) });
  const missing = without(ran([101.2, 98.5], 103, -1), []);
  const t = exitTest([...list, missing, ran([103], null, 2)], 'hold')!; // biri rastgele kıyassız, biri karşı uçsuz
  assert.deepEqual([t.n, t.own], [2, { wins: 1, netR: 3 }]);
  assert.deepEqual(t.rows.map((x) => x.wins), [1, 1, 1, 1, 1, 1]);
  // Kayıtlı sonuç başka yazsa da kıyas fiyattandır
  assert.deepEqual(exitTest(list.map((x) => ({ ...x, rr: 7 })), 'hold')!.own, { wins: 1, netR: 3 });
  // Hiçbirinde rastgele kıyas yoksa çizgisi de yoktur; karşı ucu hiç bilinmiyorsa o satır yoktur
  assert.deepEqual(exitTest([missing], 'hold')!.rows.map((x) => x.random), [null, null, null, null, null, null]);
  assert.deepEqual(exitTest([ran([103], null, 2)], 'hold')!.rows.map((x) => x.target), [...TARGETS]);
});

test('Çıkış testinde hedefi ve stopu aynı mumda gören işlem sayılmaz', () => {
  // İkinci mum 98.9 ile 102.2 arasını gezer: 1R, 1.5R ve 2R hedefler stopla aynı mumdadır
  const vague = ran([100.2], 103, -1, {}, wide(walked([100.2, 98.8]), 2, 98.9, 102.2));
  const p = pathOf(vague)!;
  assert.deepEqual([[1, 1.5, 2, 2.5].map((x) => unsure(p, x)), Math.round(p.stopHigh! * 10) / 10], [[true, true, true, false], 2.2]);
  const t = exitTest([vague, ran([101.4, 100, 104], 104, 4)], 'hold')!;
  assert.deepEqual([t.n, t.unsure, t.own.netR], [1, 1, 4]);
  assert.equal(exitTest([vague], 'hold'), null);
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

test('Kapsam: fiyatı bilinen ve bilinmeyen işlemler, kayıtlı net R ve yönleriyle; kapsam değişince payda da değişir', () => {
  const [known, bare] = [[trade({}, { rr: 2 }), trade({}, { type: 'LONG', rr: -1 })], [trade(null, { rr: 4.5 }), trade(null, { rr: 1.9 }), trade(null, { rr: -1 })]];
  assert.deepEqual(priceCoverage([...known, ...bare]), { known: 2, all: 5, knownR: 1, outR: 5.4, outLong: 0, outShort: 3 });
  assert.deepEqual(priceCoverage([...known, bare[0], trade({}, { rr: 1.9 }), bare[2]]), { known: 3, all: 5, knownR: 2.9, outR: 3.5, outLong: 0, outShort: 2 });
  assert.deepEqual(priceCoverage([]), { known: 0, all: 0, knownR: 0, outR: 0, outLong: 0, outShort: 0 });
});
