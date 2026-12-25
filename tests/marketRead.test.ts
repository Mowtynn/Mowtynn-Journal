import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { levelsAt } from '../src/lib/market/history';
import { directionReading, targetTest } from '../src/lib/market/insights';
import { HOUR, MIN, type Candle, type ChartLevel } from '../src/lib/market/levels';
import { entryInstant, lacksPrices, queryOf, readMarketQuery } from '../src/lib/market/query';
import { readMarket, type LoadCandles, type MarketQuery, type MarketRecord } from '../src/lib/market/read';
import { alignByCarry, alignToSpot, continuous, fillShift, M5, packCandles, unpackCandles } from '../src/lib/market/series';
import { marketOf, MARKETS, PRICE_SYMBOLS } from '../src/lib/market/sources';
import { dueMarket, marketRecord, packMarket, reasonOf } from '../src/lib/market/stored';
import { entryTimestamp, getNyParts } from '../src/lib/tradingTime';

const DAY = 24 * HOUR;
/** New York saati (kış) → an */
const at = (month: number, day: number, h: number, m = 0) => Date.UTC(2026, month - 1, day, h + 5, m);

/* ---------- uydurma ama tutarlı bir piyasa: her anın tek bir gerçek fiyatı var, kaynaklar ondan türer ---------- */
const wave = (t: number) => { const h = t / HOUR; return Math.sin(h / 3.1) * 0.0011 + Math.sin(h / 17) * 0.0034 + Math.sin(h / 131) * 0.011 + Math.sin(h * 2.7) * 0.0004; };
const euro = (t: number) => 1.08 + wave(t);
const gold = (t: number) => 3600 * (1 + wave(t + 9 * HOUR) * 3);
const open = (t: number) => { const p = getNyParts(t)!; return !(p.weekday === 6 || (p.weekday === 5 && p.hour >= 17) || (p.weekday === 0 && p.hour < 17)); };
const candle = (t: number, size: number, price: (t: number) => number): Candle => {
  const n = size / M5;
  const at5 = Array.from({ length: n + 1 }, (_, i) => price(t + (i === n ? size - 1 : i * M5)));
  return { t, o: at5[0], h: Math.max(...at5), l: Math.min(...at5), c: at5[n] };
};
/** Sözleşmenin değiştiği an: önceki fiyatlar `before`, sonrakiler `after` kadar yukarıda */
const rolled = (price: (t: number) => number, when: number, before: number, after: number) => (t: number) => price(t) + (t < when ? before : after);
const ROLL = Date.UTC(2026, 11, 11, 8, 32);
const GOLD_ROLL = Date.UTC(2026, 10, 25, 8, 32);
const carry = (t: number) => (gold(t) * 0.04 * (Date.UTC(2026, t < GOLD_ROLL ? 11 : 13, 1) - t)) / (365 * DAY);
const FEED: Record<string, (t: number) => number> = {
  '6E=F': rolled(euro, ROLL, 0.0002, 0.0046),
  'EURUSD=X': (t) => Math.round((euro(t) + 0.00028) * 1e4) / 1e4,
  'DX-Y.NYB': (t) => 106 - wave(t) * 90,
  '6B=F': (t) => 1.31 + wave(t) * 0.8,
  'GBPUSD=X': (t) => 1.31 + wave(t) * 0.8,
  'GC=F': (t) => gold(t) + carry(t),
  'SI=F': (t) => 48 + wave(t) * 90,
};
const load: LoadCandles = async (symbol, step, from, to) => {
  const size = step === '5m' ? M5 : HOUR;
  const out: Candle[] = [];
  // Vadeli piyasa 17:00–18:00 arası kapalıdır
  for (let t = Math.ceil(from / size) * size; t < to; t += size) if (open(t) && !(symbol.endsWith('=F') && getNyParts(t)!.hour === 17)) out.push(candle(t, size, FEED[symbol]));
  return out;
};

test('Vadeli mumlar spota oturur: sözleşme mumun ortasında değişse de fiyat atlamaz, eksik saat spottan gelir', async () => {
  const [from, to] = [at(12, 9, 0), at(12, 12, 0)];
  const out = alignToSpot(await load('6E=F', '5m', from, to), await load('EURUSD=X', '5m', from, to), -0.00028);
  for (const b of out) for (const [k, v] of [['c', candle(b.t, M5, euro).c], ['h', candle(b.t, M5, euro).h]] as const) assert.ok(Math.abs(b[k] - v) < 0.00012, `${new Date(b.t).toISOString()} ${k}`);
  assert.ok(out.some((b) => getNyParts(b.t)!.hour === 17), '17:00–18:00 dolu');
  assert.deepEqual(alignToSpot([candle(from, M5, euro)], []), [candle(from, M5, euro)], 'spot gelmezse vadeli olduğu gibi kalır');
});

test('Altın: taşıma maliyeti düşülür, sözleşme değişimi bulunur; işlemin fiyatından yalnızca küçük sapma kalır', async () => {
  const [from, to] = [at(11, 20, 0), at(12, 4, 0)];
  for (const step of ['5m', '1h'] as const) {
    const size = step === '5m' ? M5 : HOUR;
    const out = alignByCarry(await load('GC=F', step, from, to), size, MARKETS.XAUUSD.carry!);
    const worst = Math.max(...out.map((b) => Math.abs(b.c - candle(b.t, size, gold).c)));
    assert.ok(worst < 1.5, `${step}: en büyük fark ${worst.toFixed(2)} dolar`);
  }
  const bars = [{ t: 0, o: 100, h: 101, l: 99, c: 100 }];
  assert.equal(fillShift(bars, [{ t: MIN, price: 100.4 }], 5), 0, 'fiyat zaten mumun içinde');
  assert.equal(fillShift(bars, [{ t: MIN, price: 103 }], 5), 2);
  assert.equal(fillShift(bars, [{ t: MIN, price: 130 }], 5), 0, 'saat ya da fiyat yanlış: dokunulmaz');
});

test('Mumlar arasında boşluk yok: açılış önceki kapanıştır, işlemsiz dakikalar düz mum; hafta sonu boşluğu kalır', () => {
  const b = (t: number, o: number, c: number): Candle => ({ t, o, h: Math.max(o, c) + 1, l: Math.min(o, c) - 1, c });
  const out = continuous([b(0, 10, 12), b(M5, 13, 14), b(4 * M5, 15, 11), b(4 * M5 + HOUR + M5, 20, 21), b(3 * DAY, 30, 31)]);
  assert.deepEqual(out.map((x) => [x.t / M5, x.o, x.c]), [[0, 10, 12], [1, 12, 14], [2, 14, 14], [3, 14, 14], [4, 14, 11], [17, 11, 21], [864, 30, 31]]);
});

test('Mumlar metne sığar ve aynen geri açılır (ara ve hafta sonu dahil)', () => {
  const bars = continuous([...Array.from({ length: 300 }, (_, i) => candle(at(12, 11, 9) + i * M5, M5, euro)).filter((b) => open(b.t)), candle(at(12, 13, 18), M5, euro)]);
  const tick = 1e-5;
  const packed = packCandles(bars, tick);
  const back = unpackCandles(packed);
  assert.equal(back.length, bars.length);
  back.forEach((b, i) => { assert.equal(b.t, bars[i].t); for (const k of ['o', 'h', 'l', 'c'] as const) assert.ok(Math.abs(b[k] - bars[i][k]) < tick, `${i} ${k}`); });
  assert.ok(packed.data.length < bars.length * 5, `${packed.data.length} harf`);
  assert.deepEqual(unpackCandles(packCandles([], tick)), []);
});

test('On seviye indikatörün kurallarıyla: Asia, CRT, önceki gün / hafta / ay; dokunulunca alınır', () => {
  const flat = (t: number, h = 10.2, l = 9.8): Candle => ({ t, o: 10, h, l, c: 10 });
  const marks = new Map<number, Candle>([
    [at(11, 12, 9), flat(at(11, 12, 9), 20)], [at(11, 16, 9), flat(at(11, 16, 9), 10.2, 1)], // önceki ay
    [at(12, 2, 9), flat(at(12, 2, 9), 14)], [at(12, 3, 9), flat(at(12, 3, 9), 10.2, 6)], // önceki hafta
    [at(12, 7, 9), flat(at(12, 7, 9), 13)], [at(12, 7, 10), flat(at(12, 7, 10), 10.2, 7)], // önceki gün (pazartesi)
    [at(12, 7, 21), flat(at(12, 7, 21), 11)], [at(12, 7, 23), flat(at(12, 7, 23), 10.2, 9)], // Asia
    [at(12, 8, 2), flat(at(12, 8, 2), 11.5)], [at(12, 8, 3), flat(at(12, 8, 3), 10.2, 8.5)], [at(12, 8, 4), flat(at(12, 8, 4), 11.6)], // CRT; Asia'yı da alır
    [at(12, 8, 9), flat(at(12, 8, 9), 13.2)], // CRT High ve PDH alınır
  ]);
  const bars: Candle[] = [];
  for (let t = at(11, 2, 0); t < at(12, 8, 16); t += HOUR) if (open(t)) bars.push(marks.get(t) ?? flat(t));
  const { levels, asia } = levelsAt(bars, at(12, 8, 6), at(12, 8, 16));
  const show = (l: ChartLevel) => [l.group, l.side, l.price, l.from, l.takenAt];
  assert.deepEqual(levels.map(show), [
    ['AS', 'high', 11, at(12, 7, 20), at(12, 8, 2)], ['AS', 'low', 9, at(12, 7, 20), at(12, 8, 3)],
    ['CRT', 'high', 11.6, at(12, 8, 4), at(12, 8, 9)], ['CRT', 'low', 8.5, at(12, 8, 3), null],
    ['PD', 'high', 13, at(12, 7, 9), at(12, 8, 9)], ['PD', 'low', 7, at(12, 7, 10), null],
    ['PW', 'high', 14, at(12, 2, 9), null], ['PW', 'low', 6, at(12, 3, 9), null],
    ['PM', 'high', 20, at(11, 12, 9), null], ['PM', 'low', 1, at(11, 16, 9), null],
  ]);
  assert.deepEqual(asia, { from: at(12, 7, 20), to: at(12, 8, 0), high: 11, low: 9 });
  assert.deepEqual([levels[0].until, levels[2].until], [at(12, 8, 17), at(12, 8, 13)]);
  // Pazartesinin önceki günü cumadır; Asia bitmeden Asia seviyesi yoktur
  const monday = levelsAt(bars, at(12, 6, 19), at(12, 6, 21)).levels;
  assert.deepEqual(monday.map((l) => l.group), ['PD', 'PD', 'PW', 'PW', 'PM', 'PM']);
});

const query: MarketQuery = { asset: 'EURUSD', side: 'SHORT', at: at(12, 9, 7, 24), out: at(12, 9, 11, 10), entry: euro(at(12, 9, 7, 24)), exit: euro(at(12, 9, 11, 10)), r: 1 };

test('İşlemin kaydı: grafik, seviyeler, devamı yaşandıkça tamamlanır', async () => {
  const early = (await readMarket(query, load, at(12, 9, 14, 30)))!;
  const bars = unpackCandles(early.bars);
  assert.equal(early.levels.length, 10);
  assert.equal(bars[0].t, at(12, 8, 12), 'önceki günün öğleni');
  assert.ok(bars.every((b, i) => !i || b.o === bars[i - 1].c), 'boşluksuz');
  assert.ok(bars.every((b) => Math.abs(b.c - candle(b.t, M5, euro).c) < 0.00015));
  assert.equal(early.dir, null, '12 saat henüz geçmedi');
  assert.equal(early.next, query.at + 26 * HOUR);
  const later = (await readMarket(query, load, at(12, 11, 9)))!;
  assert.equal(later.dir!.ok, euro(query.at + 12 * HOUR + 5 * MIN) < query.entry!);
  assert.ok(later.dir!.rand > 0 && later.dir!.rand < 1);
  assert.equal(later.next, query.at + 11 * DAY, 'rastgele oranın öteki on günü');
  assert.equal((await readMarket(query, load, query.at + 12 * DAY))!.next, 0);
  // Stop yazmayan ekranda stop sonuçtan bulunur: 1R'lik kazançta stop, çıkış kadar uzakta
  const risk = Math.abs(query.exit! - query.entry!);
  const signed = query.exit! < query.entry! ? 1 : -1;
  const known = (await readMarket({ ...query, r: signed * 2 }, load, at(12, 11, 9)))!;
  assert.ok(Math.abs(known.stop! - (query.entry! + risk / 2)) < 2e-5);
  // Rastgele girip aynı uzaklıkta stop olanların oranı: uydurma piyasanın gerçek fiyatından ayrıca sayılınca da aynı
  const hours: Candle[] = [];
  for (let t = query.at - 10 * DAY; t < at(12, 11, 9); t += HOUR) { const h = Math.ceil(t / HOUR) * HOUR; if (open(h)) hours.push(candle(h, HOUR, euro)); }
  const hit = hours.slice(0, -12).map((b, k) => ({ stopped: Math.max(...hours.slice(k + 1, k + 13).map((x) => x.h)) >= b.c + risk / 2, right: hours[k + 12].c < b.c })).filter((x) => x.stopped);
  assert.ok(hit.length > 30);
  assert.ok(Math.abs(known.dir!.stopped! - hit.filter((x) => x.right).length / hit.length) < 0.04, `${known.dir!.stopped} ${hit.filter((x) => x.right).length / hit.length}`);
  assert.equal(later.dir!.stopped !== undefined, later.stop !== null);
  assert.equal(await readMarket({ ...query, asset: 'AAPL' }, load, at(12, 11, 9)), null);
  assert.equal(await readMarket({ ...query, at: at(12, 12, 12) }, load, at(12, 14, 9)), null, 'cumartesi mum yok');
});

test('Fiyatsız işlemde stop dönüşün ucundadır ve yalnızca sonuçla tutuyorsa kabul edilir', async () => {
  const bare = { asset: 'EURUSD', side: 'SHORT' as const, at: query.at };
  const now = at(12, 11, 9);
  const lost = (await readMarket({ ...bare, r: -1 }, load, now))!;
  const won = (await readMarket({ ...bare, r: 1.5 }, load, now))!;
  assert.ok(lost.est && won.est);
  // İkisi birden doğru olamaz: fiyat ya önce stopa ya önce hedefe gitti
  assert.equal([lost, won].filter((r) => r.stop !== null).length, 1);
  const hit = lost.stop !== null ? lost : won;
  assert.ok(hit.stop! > hit.entry && hit.exit !== null && hit.out! > query.at);
  assert.equal((await readMarket({ ...bare, r: -0.4 }, load, now))!.stop, null, 'erken kapatılan kayıpta tahmin yok');
});

test('Stop, platformdaki kapanıştan önce değmiş sayılmaz; stop olan işlemde o an değmiştir', async () => {
  // Fiyatın önce işleme karşı en az 6 pip, sonra işlem yönünde en az 15 pip gittiği bir an
  const steps = Array.from({ length: 72 }, (_, k) => k * M5);
  const from = Array.from({ length: 500 }, (_, k) => at(12, 7, 20) + k * M5).find((t) => {
    const path = steps.map((d) => euro(t + d) - euro(t)), top = path.indexOf(Math.max(...path));
    return path[top] > 6e-4 && Math.min(...path.slice(top)) < -15e-4;
  })!;
  const path = steps.map((d) => euro(from + d) - euro(from)), top = path.indexOf(Math.max(...path)), low = path.indexOf(Math.min(...path));
  const entry = euro(from), base = { asset: 'EURUSD', side: 'SHORT' as const, at: from, entry };
  const ask = async (q: Partial<MarketQuery>) => (await readMarket({ ...base, r: 1, ...q }, load, at(12, 11, 9)))!.run!;
  // Kaynağa göre fiyat stopu bir pip geçmiş ama işlem kazançla kapanmış
  const stop = entry + path[top] - 1e-4;
  const won = await ask({ stop, exit: euro(from + low * M5), out: from + low * M5, r: 2 });
  assert.ok(won.best >= (-path[low] / (stop - entry)) * 0.97, `${won.best}`);
  assert.equal((await ask({ stop })).end, null, 'kapanış bilinmiyorsa stop değdiği yerdedir');
  // Kaynağa göre fiyat stopa bir pip kala dönmüş ama işlem stop olmuş
  const lost = await ask({ stop: entry + path[top] + 1e-4, exit: entry + path[top] + 1e-4, out: from + top * M5, r: -1 });
  assert.equal(lost.end, null);
  assert.ok(lost.best < 0.5);
});

const trade = (o: Partial<Trade>): Trade => ({ id: 'a', asset: 'EURUSD', type: 'SHORT', rr: -1, status: 'LOSS', notes: '', screenshot: null, createdAt: entryTimestamp('2026-12-09', '07:24')!, ...o });

test('İşlem → fiyat sorusu: Türkiye günü ile New York saati gerçek ana çevrilir; saati olmayan sorulmaz', () => {
  assert.equal(entryInstant(trade({ entryNy: '07:24' })), at(12, 9, 7, 24));
  // Türkiye'de 10 Aralık sabahı, New York'ta 9 Aralık gecesi
  assert.equal(entryInstant(trade({ entryNy: '23:45', createdAt: entryTimestamp('2026-12-10', '23:45')! })), at(12, 9, 23, 45));
  assert.equal(queryOf(trade({})), null);
  assert.equal(queryOf(trade({ entryNy: '07:24', asset: 'AAPL' })), null);
  const fill = { entry: 1.07, exit: 1.071, stop: 1.071, openedAt: at(12, 9, 7, 24) + 23_000, closedAt: at(12, 9, 9) };
  assert.deepEqual(queryOf(trade({ entryNy: '07:24', fill })), { asset: 'EURUSD', side: 'SHORT', at: fill.openedAt, r: -1, out: fill.closedAt, entry: 1.07, exit: 1.071, stop: 1.071 });
  assert.ok(lacksPrices(trade({}), at(12, 20, 0)) && !lacksPrices(trade({}), at(12, 20, 0) + 60 * DAY) && !lacksPrices(trade({ entryNy: '07:24' }), at(12, 20, 0)));
  assert.equal(marketOf('eur/usd')?.name, 'EURUSD');
  assert.equal(marketOf('XAUUSD.r')?.name, 'XAUUSD');
  assert.equal(marketOf('US100')?.name, 'NAS100');
  assert.ok(PRICE_SYMBOLS.has('6E=F') && !PRICE_SYMBOLS.has('AAPL'));
});

test('Sunucuya gelen soru denetlenir', () => {
  const now = at(12, 20, 0);
  const ok = { asset: 'EURUSD', side: 'SHORT', at: at(12, 9, 7), r: -1 };
  assert.deepEqual(readMarketQuery(ok, now), ok);
  assert.deepEqual(readMarketQuery({ ...ok, out: at(12, 9, 8), entry: 1.07, exit: 1.071, stop: null, fazla: 1 }, now), { ...ok, out: at(12, 9, 8), entry: 1.07, exit: 1.071 });
  for (const bad of [null, 'x', {}, { ...ok, side: 'BUY' }, { ...ok, asset: 'X'.repeat(30) }, { ...ok, at: now + HOUR }, { ...ok, at: now - 70 * DAY }, { ...ok, r: NaN }, { ...ok, entry: -1 }, { ...ok, out: at(12, 9, 6) }]) assert.equal(readMarketQuery(bad, now), null);
});

const record = (o: Partial<MarketRecord>): MarketRecord => ({ v: 1, next: 0, at: 0, out: null, entry: 1, exit: null, stop: null, bars: packCandles([], 1e-5), ema: [1, 1], levels: [], asia: null, gap: null, smt: null, reason: null, dir: null, run: null, ...o });
const stored = (o: Partial<MarketRecord>, t: Partial<Trade> = {}) => { const x = trade({ entryNy: '07:24', ...t }); return { ...x, market: packMarket(queryOf(x)!, record(o)) }; };

test('Kayıt bir kez hesaplanır; işlem düzenlenince ya da devamı yaşanınca yenilenir', () => {
  const now = at(12, 10, 0);
  assert.ok(dueMarket(trade({ entryNy: '07:24' }), now));
  const t = stored({ next: at(12, 10, 9) });
  assert.equal(dueMarket(t, now), null);
  assert.ok(dueMarket(t, at(12, 10, 10)), 'devamı yaşandı');
  assert.ok(dueMarket({ ...t, rr: 2 }, now), 'sonuç değişti');
  assert.ok(dueMarket({ ...t, entryNy: '07:40' }, now), 'saat değişti');
  assert.ok(dueMarket({ ...t, market: '{bozuk' }, now));
  assert.equal(dueMarket(trade({ entryNy: '07:24' }), now + 70 * DAY), null, 'fiyat artık alınamaz');
  assert.equal(marketRecord({ market: '{"v":9}' }), null);
});

test('Giriş sebebi: elle düzeltilen, fiyattan bulunan, eski işaret; sırayla', () => {
  assert.equal(reasonOf(stored({ reason: '4H FVG' })), '4H FVG');
  assert.equal(reasonOf({ ...stored({ reason: '4H FVG' }), reason: 'SMT Sweep' }), 'SMT Sweep');
  assert.equal(reasonOf(trade({ confirmationTags: ['SMT Sweep'], level: 'FVG' })), 'SMT Sweep');
  assert.equal(reasonOf(trade({ level: 'FVG', poiTimeframe: '4H' })), '4H FVG');
  assert.equal(reasonOf(trade({ level: 'FVG', poiTimeframe: '1H' })), null);
  assert.equal(reasonOf(trade({})), null);
});

test('Yön okuması ve hedef testi', () => {
  const list = [
    stored({ dir: { ok: true, rand: 0.6 }, run: { best: 2.2, end: null } }, { rr: 2, status: 'WIN' }),
    stored({ dir: { ok: true, rand: 0.5, stopped: 0.2 }, run: { best: 1.2, end: null } }),
    stored({ dir: { ok: false, rand: 0.7 }, run: { best: 0.3, end: 0.1 } }, { rr: -0.6 }),
    stored({ dir: { ok: false, rand: 0.4, stopped: 0.3 } }, { type: 'LONG' }),
    trade({}),
  ];
  const d = directionReading(list);
  assert.deepEqual([d.short.right, d.short.total, Math.round(d.short.random * 100)], [2, 3, 60]);
  assert.deepEqual([d.long.right, d.long.total, d.stops], [0, 1, { early: 1, wrong: 2, random: 0.25 }]);
  assert.equal(directionReading(list.slice(2, 3)).stops.random, null);
  const t = targetTest(list)!;
  assert.deepEqual(t.rows.map((r) => [r.target, r.wins, Math.round(r.netR * 10) / 10]), [[1, 3, 2.1], [1.5, 2, 0.6], [2, 2, 1.1], [2.5, 1, -1.9], [3, 1, -1.9]]);
  assert.deepEqual(t.own, { n: 3, wins: 1, netR: 0.4 });
  assert.equal(targetTest([trade({})]), null);
});
