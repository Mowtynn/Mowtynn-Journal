import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { adverseMoves, edgeSources, exitTest, leftSummary, pathOf } from '../src/lib/market/insights';
import { TARGETS } from '../src/lib/market/model';
import { RECORD_VERSION } from '../src/lib/market/query';
import type { MarketRecord } from '../src/lib/market/read';
import type { Candle } from '../src/lib/market/levels';
import { M5, packCandles } from '../src/lib/market/series';
import { leftRows, planOf, reasonText, stepsOf } from '../src/lib/market/steps';

/** 28 Aralık 2026 Pazartesi, New York saatiyle */
const at = (h: number, m = 0) => Date.UTC(2026, 11, 28, h + 5, m);
let n = 0;
const trade = (record: Partial<MarketRecord> | null, t: Partial<Trade> = {}): Trade => ({
  id: `t${n++}`, asset: 'EURUSD', type: 'SHORT', rr: 2, status: 'WIN', notes: '', screenshot: null, createdAt: at(4), entryNy: '04:00', ...t,
  ...(record ? { market: JSON.stringify({ v: RECORD_VERSION, key: '', next: 0, at: at(4), out: at(8), entry: 1, exit: 1, stop: 1, bars: packCandles([], 1e-5), ema: [1, 1], levels: [], asia: null, gaps: [], smt: null, reason: null, plan: null, dir: null, run: null, left: null, ...record }) } : {}),
});
const zone = (tf: '4H' | 'Daily' | 'Weekly') => ({ tf, from: 0, high: 2, low: 1, touchedAt: at(3) });
const swept = { group: 'AS', side: 'high', at: at(2, 5) } as const;
const goal = { group: 'AS', side: 'low', price: 1 } as const;
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('Kural Kontrolü: süpürme, giriş sebebi ve 5M onay; üçü de tamsa modele uygun', () => {
  const full = trade({ gaps: [zone('4H'), zone('Daily')], reason: '4H FVG', plan: { swept, goal, turn: at(3, 40) } });
  assert.deepEqual(stepsOf(full)!.map((s) => [s.label, s.ok, s.value]), [['Sweep', true, 'Asia High 02:05'], ['Giriş Sebebi', true, '4H FVG'], ['5M Onay', true, 'Var, 03:40']]);
  assert.equal(planOf(full), true);
  assert.equal(planOf({ ...full, onPlan: false }), false, 'elle verilen cevap geçerlidir');
  const bare = trade({ plan: { swept: null, goal: null, turn: null } });
  assert.deepEqual(stepsOf(bare)!.map((s) => [s.ok, s.value]), [[false, 'Yok'], [false, 'Yok'], [false, 'Yok']]);
  const late = trade({ reason: 'SMT Sweep', smt: { from: 0, fromPrice: 1, to: 1, toPrice: 1, against: 'DXY' }, plan: { swept, goal: null, turn: null }, left: { exit: null, entry: { r: 1, by: 'stop', at: at(4, 25) } } });
  assert.deepEqual(stepsOf(late)!.map((s) => [s.ok, s.value]), [[false, 'Asia High, Karşı Uç Alınmış'], [true, 'SMT Sweep, DXY'], [false, '04:25, Girişten Sonra']]);
  assert.equal(planOf(late), false);
  // Continuation işleminde süpürme aranmaz, varsa yazılır
  assert.deepEqual([stepsOf({ ...bare, trend: 'Continuation' })!.map((s) => s.key), stepsOf({ ...full, trend: 'Continuation' })!.length], [['reason', 'turn'], 3]);
  assert.equal(planOf({ ...late, trend: 'Continuation', market: late.market!.replace('"turn":null', `"turn":${at(3, 50)}`) }), true);
  // 5M onayı elle düzeltilir: bulunamadıysa saatsiz "Var", yanlış bulunduysa "Yok"; plana uygunluk da ona göre
  const turn = (t: Trade) => stepsOf(t)!.find((s) => s.key === 'turn')!;
  assert.deepEqual([turn({ ...late, confirmed: true }), turn({ ...full, confirmed: false })].map((s) => [s.ok, s.value]), [[true, 'Var'], [false, 'Yok']]);
  assert.deepEqual([turn({ ...full, confirmed: true }).value, turn({ ...late, confirmed: false }).value], ['Var, 03:40', 'Yok']);
  assert.equal(planOf({ ...full, confirmed: false }), false);
  // Fiyat kaydı yoksa bilinmez, haftalıkta sorulur
  assert.deepEqual([stepsOf(trade(null)), planOf(trade(null)), planOf(trade(null, { onPlan: true }))], [null, undefined, true]);
});

test('Giriş sebebinin yazısı: tek bölge ya da SMT’nin eşi; elle düzeltilen önce gelir', () => {
  assert.equal(reasonText(trade({ gaps: [zone('4H'), zone('Daily'), zone('Weekly')], reason: '4H FVG' })), '4H FVG');
  assert.equal(reasonText(trade({ gaps: [zone('Weekly')], reason: null })), '', 'içinde durulan bölge sebep değildir');
  assert.equal(reasonText(trade({ gaps: [zone('Weekly')], reason: 'Weekly FVG' })), 'Weekly FVG');
  assert.equal(reasonText(trade({ gaps: [zone('4H')], reason: '4H FVG' }, { reason: 'SMT Sweep' })), 'SMT Sweep');
  assert.equal(reasonText(trade(null, { level: 'FVG' })), '4H FVG', 'eski işaret');
  assert.equal(reasonText(trade({})), '');
});

/** 04:00'te 100'den long, stop 99; `exit`'te kapatıldı */
const sold = (exit: number, left: MarketRecord['left'], turn: number | null = null, t: Partial<Trade> = {}) => trade({ entry: 100, stop: 99, exit, left, plan: { swept: null, goal: null, turn } }, { type: 'LONG', rr: exit - 100, ...t });

test('Masada kalan R satırları: gerçek sonuca göre ne kadar, ne olurdu', () => {
  const show = (...a: Parameters<typeof sold>) => leftRows(sold(...a))!.map((x) => [x.label, x.amount, x.text]);
  assert.deepEqual(show(101.8, { exit: { r: -2.8, by: 'stop', at: at(9, 10) }, entry: { r: -1.8, by: 'small', at: at(5, 23), model: 0 } }), [
    ['Erken Kapama', '2.8R Korudun', 'Kapattıktan 70 dakika sonra stopa döndü.'],
    ['Erken Giriş', '1.8R Kazandırdı', 'Onay girişten 83 dakika sonra geldi, orada hedefe 2R yoktu.'],
  ]);
  assert.deepEqual(show(101, { exit: { r: 2.01, by: 'target', at: at(12) }, entry: { r: 0.5, by: 'own', at: at(4, 25), model: 4 } }), [
    ['Erken Kapama', '2R Masada', 'Kapattıktan 4 saat sonra hedefe gitti.'],
    ['Erken Giriş', '0.5R Kaybettirdi', 'Onay girişten 25 dakika sonra geldi, orada girip aynı yerde kapatsan 1.5R olurdu.'],
  ]);
  assert.deepEqual(show(99, { exit: null, entry: { r: 4.5, by: 'target', at: at(6), model: 3.5 } }), [['Erken Giriş', '4.5R Kaybettirdi', 'Onay girişten 2 saat sonra geldi, orada girsen hedefe giderdi.']]);
  assert.deepEqual(show(99, { exit: { r: 0.02, by: 'time' }, entry: { r: 1, by: 'none', model: 0 } }).map((x) => x.slice(1)), [['Fark Yok', 'Kapattıktan sonra hafta kapanana kadar ne hedefe ne stopa gitti.'], ['1R Kaybettirdi', 'Onay gelmedi, beklesen işlem açılmazdı.']]);
  assert.deepEqual(leftRows(sold(101, { exit: null, entry: null })), []);
  assert.equal(leftRows(trade({ left: null })), null);
});

test('Erken ve geç giriş: girişten önce onay varsa geç, yoksa erken; elle düzeltmek satırı da değiştirir', () => {
  const left: MarketRecord['left'] = { exit: null, entry: { r: 1, by: 'none', model: 0 }, late: { r: -1.6, by: 'stop', at: at(3, 8), model: -1 } };
  const keys = (t: Trade) => leftRows(t)!.map((x) => x.key);
  const [found, none] = [sold(100.6, left, at(3, 8)), sold(100.6, { ...left, late: null })];
  assert.deepEqual([keys(found), keys(none)], [['late'], ['entry']]);
  assert.deepEqual([keys({ ...found, confirmed: false }), keys({ ...none, confirmed: true })], [['entry'], []]);
  assert.deepEqual([leftRows(found)![0].amount, leftRows(found)![0].text], ['1.6R Kazandırdı', 'Onay girişten 52 dakika önce geldi, orada girsen stop olurdun.']);
});

test('Masada kalan R toplamı: iki yan ayrı; onayda girilip hedefe tutulsaydı kalacak toplam', () => {
  const list = [
    sold(102, { exit: { r: 2, by: 'target' }, entry: { r: -2, by: 'small', model: 0 } }), // erken girdi, erken kapattı: modelde açılmazdı
    sold(101, { exit: { r: -2, by: 'stop' }, entry: null }, at(4)), // onayda girdi, tutsa stop
    sold(101, { exit: { r: 6, by: 'target' }, entry: null }, at(4)), // onayda girdi, tutsa 7R
    sold(99, { exit: null, entry: { r: 0, by: 'stop', model: -1 } }), // beklese de stop
    sold(103, { exit: null, entry: null, late: { r: 1.25, by: 'target', model: 4.25 } }, at(3)),
    sold(99, { exit: null, entry: null, late: { r: 0, by: 'stop', model: -1 } }, at(3)),
    sold(104, { exit: null, entry: null, wait: true }), // sonu yaşanmadı
    trade({}), trade(null),
  ];
  const s = leftSummary(list)!;
  assert.deepEqual([s.n, s.sides.exit.n, s.sides.entry.n, s.sides.late.n], [6, 3, 2, 2]);
  assert.deepEqual([s.sides.exit.lost.r, s.sides.exit.won.r, s.sides.entry.lost.r, s.sides.entry.won.r, s.sides.late.lost.r, s.sides.late.won.r], [8, 2, 0, 2, 1.25, 0]);
  assert.deepEqual(s.sides.exit.lost.trades.map((t) => t.id), [list[2].id, list[0].id], 'büyükten küçüğe');
  assert.equal(s.own, 2 + 1 + 1 - 1 + 3 - 1);
  assert.equal(s.model, 0 - 1 + 7 - 1 + 4.25 - 1);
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
  out: null, entry: 100, stop: 99, bars: packCandles(walked(prices), 0.01), plan: { swept: null, goal: goal === null ? null : { group: 'AS', side: 'high', price: goal }, turn: null },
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
