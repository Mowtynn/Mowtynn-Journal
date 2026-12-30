import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { adverseMoves, edgeSources, exitTest, leftSummary, pathOf } from '../src/lib/market/insights';
import { TARGETS } from '../src/lib/market/model';
import { RECORD_VERSION } from '../src/lib/market/query';
import type { MarketRecord } from '../src/lib/market/read';
import type { Candle } from '../src/lib/market/levels';
import { M5, packCandles } from '../src/lib/market/series';
import { leftRows, missedSteps, planOf, stepsOf } from '../src/lib/market/steps';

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

test('Kural Kontrolü: süpürme ve en az 2R hedef; Continuation’da ve tipi bilinmeyende süpürme aranmaz', () => {
  const [entry, stop] = [100, 101];
  const show = (t: Trade) => stepsOf(t)!.map((s) => [s.label, s.ok, s.value]);
  const full = trade({ kind: 'Reversal', entry, stop, exit: 99.5, plan: { swept, goal } });
  assert.deepEqual(show(full), [['Sweep', true, 'Asia High 02:05'], ['Hedef', true, 'Asia Low, 3R']]);
  assert.equal(planOf(full), true);
  assert.equal(planOf({ ...full, onPlan: false }), false, 'elle verilen cevap geçerlidir');
  // Yakın hedef; 1.95R yazıda 2R'dir
  const near = trade({ kind: 'Reversal', entry, stop, exit: 99.5, plan: { swept, goal: { ...goal, price: 98.4 } } });
  assert.deepEqual([show(near)[1], planOf(near), missedSteps(near)], [['Hedef', false, 'Asia Low, 1.6R'], false, ['Hedef 2R Altında']]);
  assert.equal(planOf(trade({ kind: 'Reversal', entry, stop, exit: 99.5, plan: { swept, goal: { ...goal, price: 98.05 } } })), true);
  // Daha uzaktaki TP geçer; işlem sürerken yaklaştırılmış TP uymadı saydırmaz
  const tp = (t: Trade, target: number) => ({ ...t, fill: { entry, exit: 98, stop, target, closedAt: at(8) } });
  assert.deepEqual([show(tp(near, 97.5))[1], show(tp(full, 99))[1]], [['Hedef', true, '2.5R'], ['Hedef', true, 'Asia Low, 3R']]);
  assert.deepEqual(show(trade({ ...JSON.parse(near.market!), exit: 97.4 }))[1], ['Hedef', true, '2.6R'], 'karşı ucun ötesinde kapandıysa hedefi daha uzaktaydı');
  // Karşı uç alınmış; süpürme yok
  const spent = trade({ kind: 'Reversal', entry, stop, exit: 99.5, plan: { swept, goal: null } });
  assert.deepEqual([show(spent), missedSteps(spent)], [[['Sweep', false, 'Asia High, Karşı Uç Alınmış']], ['Karşı Uç Alınmış']]);
  const bare = trade({ entry, stop, exit: 99.5, plan: { swept: null, goal } }, { trend: 'Reversal' });
  assert.deepEqual([show(bare)[0], missedSteps(bare)], [['Sweep', false, 'Yok'], ['Sweep Yok']]);
  // Elle Continuation yapılınca süpürme aranmaz; tipi bilinmeyende de
  assert.deepEqual([planOf({ ...bare, trend: 'Continuation' }), planOf({ ...bare, trend: undefined })], [true, true]);
  assert.equal(show({ ...full, trend: 'Continuation' }).length, 2, 'varsa yazılır');
  // Hiçbir adımı ölçülemeyen işlem kendiliğinden uymuş sayılmaz; stopun yeri kural değildir
  const blank = trade({ entry, stop: null, exit: 99.5, plan: { swept: null, goal } });
  assert.deepEqual([stepsOf(blank), planOf(blank)], [[], undefined]);
  assert.deepEqual([stepsOf(trade(null)), planOf(trade(null)), planOf(trade(null, { onPlan: true }))], [null, undefined, true]);
});

/** 04:00'te 100'den long, stop 99; 08:00'de `exit`'te kapatıldı */
const sold = (exit: number, left: MarketRecord['left'], t: Partial<Trade> = {}) => trade({ entry: 100, stop: 99, exit, left, plan: { swept: null, goal: { group: 'AS', side: 'high', price: 104 } } }, { type: 'LONG', rr: exit - 100, ...t });

test('Masada kalan R satırı: hedeften önce kapandıysa ne kadar kaldı, hedefte kapandıysa sonrası', () => {
  const show = (...a: Parameters<typeof sold>) => leftRows(sold(...a))!.map((x) => [x.label, x.amount, x.text]);
  assert.deepEqual(show(101.8, { exit: { r: -2.8, by: 'stop', at: at(9, 10) } }), [['Erken Kapama', '2.8R Korudun', 'Kapattıktan 70 dakika sonra stopa döndü.']]);
  assert.deepEqual(show(102, { exit: { r: 2.01, by: 'target', at: at(12) } }), [['Erken Kapama', '2R Masada', 'Kapattıktan 4 saat sonra hedefe gitti.']]);
  assert.deepEqual(show(102, { exit: { r: 0.02, by: 'time' } }), [['Erken Kapama', 'Fark Yok', 'Kapattıktan sonra hafta kapanana kadar ne hedefe ne stopa gitti.']]);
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

test('Masada kalan R toplamı: iki yan ayrı; hepsi hedefe kadar tutulsaydı kalacak toplam', () => {
  const list = [
    sold(102, { exit: { r: 2, by: 'target' } }),
    sold(101, { exit: { r: -2, by: 'stop' } }),
    sold(101, { exit: { r: 6, by: 'target' } }),
    sold(99, { exit: null }),
    sold(104, { exit: null, later: { best: 6, at: at(9), end: null } }),
    sold(103, { exit: null, wait: true }), // sonu yaşanmadı
    trade({ left: { exit: null, later: { best: 6, at: at(9), end: null } } }), // hedefi bilinmiyor
    trade({}), trade(null),
  ];
  const s = leftSummary(list)!;
  assert.deepEqual([s.n, s.early, s.lost.r, s.won.r], [5, 3, 8, 2]);
  assert.deepEqual(s.lost.trades.map((t) => t.id), [list[2].id, list[0].id], 'büyükten küçüğe');
  assert.deepEqual([s.own, s.held], [2 + 1 + 1 - 1 + 4, 4 - 1 + 7 - 1 + 4]);
  assert.equal(leftSummary([trade({}), trade(null)]), null);
});

test('İşlem başı kazancın kaynağı: piyasanın gidişi, seçilen an ve yön, çıkışlar', () => {
  const list = [
    trade({ run: { best: 4, end: null, rand: [0, 0, 0.1, 0, 0] } }, { rr: 3 }),
    trade({ run: { best: 0.5, end: null, rand: [0, 0, -0.1, 0, 0] } }, { rr: -1, status: 'LOSS' }),
    trade({ run: { best: 1.5, end: 0.4, rand: [0, 0, 0.3, 0, 0] } }, { rr: 1 }),
    trade({ run: { best: 3, end: null } }, { rr: 9 }),
  ];
  const s = edgeSources(list)!;
  assert.equal(s.n, 3, 'rastgele kıyası olmayan sayılmaz');
  near(s.drift, 0.1);
  near(s.pick, (2 - 1 + 0.4) / 3 - 0.1);
  near(s.exits, 1 - (2 - 1 + 0.4) / 3);
  near(s.drift + s.pick + s.exits, s.total);
  assert.equal(edgeSources([list[3]]), null);
});

test('Kazananların ters gidişi: ortanca ve %80', () => {
  const list = [0.9, 0.1, 0.5, 0.3, 1.2].map((worst) => trade({ run: { best: 3, end: null, worst } })).concat(trade({ run: { best: 0, end: null, worst: 1 } }, { rr: -1 }), trade({ run: { best: 3, end: null } }));
  assert.deepEqual(adverseMoves(list), { worst: [0.1, 0.3, 0.5, 0.9, 1], median: 0.5, most: 0.9 });
  assert.equal(adverseMoves([trade(null)]), null);
});

/** 04:00'te 100'den girilen işlemin saklanan mumları: dakikası dakikasına bilinen yol, sonra gün boyu son fiyat */
const walked = (prices: number[]): Candle[] => {
  const all = [100, ...prices, ...Array.from({ length: 320 }, () => prices[prices.length - 1])];
  return all.map((c, i) => ({ t: at(4) + i * M5, o: i ? all[i - 1] : c, h: Math.max(i ? all[i - 1] : c, c), l: Math.min(i ? all[i - 1] : c, c), c }));
};
const ran = (prices: number[], goal: number | null, r: number, more: Partial<MarketRecord> = {}): Trade => trade({
  out: null, entry: 100, stop: 99, bars: packCandles(walked(prices), 0.01), plan: { swept: null, goal: goal === null ? null : { group: 'AS', side: 'high', price: goal } },
  run: { best: 0, end: null, rand: [0, 0, 0, 0, 0, 0.3], managed: { be: [0, 0, 0, 0, 0, 0.1], half: [0, 0, 0, 0, 0, 0.2] } }, ...more,
}, { type: 'LONG', asset: 'XAUUSD', rr: r, status: r > 0 ? 'WIN' : 'LOSS' });

test('Çıkış testi saklanan mumlarda oynatılır: karşı uç, breakeven ve yarısını kapatma; kurtardığı ve götürdüğü', () => {
  const list = [
    ran([101.4, 100, 104], 104, 4), // 1R'den girişe döner, sonra hedefe
    ran([101.2, 98.5], 103, -1), // 1R'yi görür, stop olur
    ran([98.8], 102.5, -1), // doğrudan stop
    ran([102.5, 101.5], 105, 1.5, { run: { best: 2.5, end: 1.5, rand: [0, 0, 0, 0, 0, 0.3], managed: { be: [0, 0, 0, 0, 0, 0.1], half: [0, 0, 0, 0, 0, 0.2] } } }), // girişe hiç dönmez, hedefe varmadan hafta kapanır
  ];
  assert.deepEqual(pathOf(list[0]), { best: 4, end: null, back: 1.4 });
  assert.deepEqual(pathOf(list[3]), { best: 2.5, end: 1.5, back: null });
  assert.equal(pathOf(ran([102.5, 101.5], 105, 1.5)), null, 'sonu yaşanmadı');
  const avg = (rule: 'hold' | 'be' | 'half') => exitTest(list, rule)!.rows.map((x) => [x.target, x.wins, Math.round(x.netR * 100) / 100]);
  assert.deepEqual(avg('hold'), [[1, 3, 2], [1.5, 2, 1], [2, 2, 2], [2.5, 2, 3], [3, 2, 2.5], [null, 2, 3.5]]);
  assert.deepEqual(avg('be'), [[1, 3, 2], [1.5, 1, 0.5], [2, 1, 1], [2.5, 1, 1.5], [3, 1, 0.5], [null, 1, 0.5]]);
  assert.deepEqual(avg('half'), [[1, 3, 2], [1.5, 3, 1.25], [2, 3, 1.5], [2.5, 3, 1.75], [3, 3, 1.25], [null, 3, 1.25]]);
  const hold = exitTest(list, 'hold')!;
  assert.deepEqual([hold.n, hold.own, hold.change, hold.rows[5].random, exitTest(list, 'be')!.rows[5].random], [4, { wins: 2, netR: 3.5 }, null, 0.3, 0.1]);
  assert.deepEqual(exitTest(list, 'be')!.change, { saved: { n: 1, r: 1 }, lost: { n: 1, r: 4 } });
  assert.deepEqual(exitTest(list, 'half')!.change, { saved: { n: 1, r: 1.5 }, lost: { n: 2, r: 3.75 } });
  // Satırlar aynı işlemlerdir: karşı ucu bilinmeyen girmez; hiçbirinde bilinmiyorsa o satır yoktur
  assert.equal(exitTest([...list, ran([103], null, 2)], 'hold')!.n, 4);
  assert.deepEqual(exitTest([ran([103], null, 2)], 'hold')!.rows.map((x) => x.target), [...TARGETS]);
  // Mumları kısa saklanmış eski kayıt: stop yerinde ölçülmüş yolla, öteki kurallarda yok
  const old = { ...list[0], market: list[0].market!.replace(`"v":${RECORD_VERSION}`, '"v":3').replace('"best":0,"end":null', '"best":2.2,"end":0.5') };
  assert.equal(pathOf(old), null);
  assert.deepEqual(exitTest([old], 'hold')!.rows.map((x) => x.netR), [1, 1.5, 2, 0.5, 0.5, 0.5]);
  assert.equal(exitTest([old], 'be'), null);
  assert.equal(exitTest([trade({}), trade(null)], 'hold'), null);
});
