import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { levelsAt, weekClose } from '../src/lib/market/history';
import { directionReading, exitTest, pathOf, type ExitGroup, type ExitTest } from '../src/lib/market/insights';
import { HOUR, MIN, type Candle, type ChartLevel } from '../src/lib/market/levels';
import { entryInstant, lacksPrices, queryOf, readMarketQuery, RECORD_VERSION } from '../src/lib/market/query';
import { askedRange, contractsFor, readMarket, type LoadCandles, type MarketQuery, type MarketRecord } from '../src/lib/market/read';
import { daily, fourHour } from '../src/lib/market/history';
import { alignByCarry, alignToSpot, continuous, fillShift, fitted, M5, packCandles, rollsIn, unpackCandles, withoutStrays } from '../src/lib/market/series';
import { marketOf, MARKETS } from '../src/lib/market/sources';
import { dueMarket, marketRecord, packMarket, trendOf } from '../src/lib/market/stored';
import { normalizeTrade } from '../src/lib/tradeModel';
import { entryTimestamp, getNyParts } from '../src/lib/tradingTime';
import { leftOf } from '../src/lib/market/left';
import { at, candle, DAY, euro, gold, load, open, wave } from './feed';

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
  // Haber mumu da beklenen atlama kadar yürüyebilir: değişimin anını yeni sözleşmenin kendi mumları söyler
  const { XAUUSD } = MARKETS;
  const news = Date.UTC(2026, 10, 25, 15, 30);
  const own = (await load('GC=F', '5m', from, to)).map((b) => (b.t === news ? { ...b, o: b.c * (1 - 0.0068), l: b.c * (1 - 0.0068) } : b));
  const contracts = await contractsFor(XAUUSD, load, '5m', from, to, at(12, 20, 0));
  assert.deepEqual([...contracts.keys()], ['GCG27.CMX']);
  const off = (bars: { t: number; c: number }[]) => Math.max(...bars.map((b) => Math.abs(b.c - candle(b.t, M5, gold).c)));
  assert.ok(off(fitted(XAUUSD, own, null, M5)) > 20, 'mumlardan tahminle yanlış gün seçilir');
  assert.ok(off(fitted(XAUUSD, own, null, M5, contracts)) < 1.5);
  // Aralık değişimden sonra başlıyor ya da önce bitiyorsa da doğru sözleşme alınır
  for (const [a, b] of [[at(11, 26, 0), at(11, 30, 12)], [at(11, 20, 0), at(11, 24, 12)]]) {
    const part = own.filter((x) => x.t >= a && x.t < b);
    assert.ok(off(fitted(XAUUSD, part, null, M5, await contractsFor(XAUUSD, load, '5m', a, b, at(12, 20, 0)))) < 1.5);
  }
  assert.deepEqual([rollsIn(XAUUSD, at(12, 3, 0), at(12, 9, 0), at(12, 20, 0)), rollsIn(MARKETS.EURUSD, from, to, to)], [[], []]);
  assert.deepEqual(rollsIn(MARKETS.NAS100, at(12, 10, 0), at(12, 20, 0), at(12, 20, 0)).map((r) => r.symbol), ['NQH27.CME']);
  assert.deepEqual(rollsIn(XAUUSD, from, to, at(12, 20, 0) + 60 * DAY), [], 'süresi dolan sözleşme sorulmaz');
  const bars = [{ t: 0, o: 100, h: 101, l: 99, c: 100 }];
  assert.equal(fillShift(bars, [{ t: MIN, price: 100.4 }], 5), 0, 'fiyat zaten mumun içinde');
  assert.equal(fillShift(bars, [{ t: MIN, price: 103 }], 5), 2);
  assert.equal(fillShift(bars, [{ t: MIN, price: 130 }], 5), 0, 'saat ya da fiyat yanlış: dokunulmaz');
});

test('Karışan fiyat ayıklanır: akış kopunca eski fiyatla açılan mum düzelir; ani hareket, hafta sonu boşluğu ve haber fitili kalır', async () => {
  const clean = await load('GC=F', '5m', at(12, 9, 0), at(12, 11, 0));
  assert.deepEqual(withoutStrays(clean, M5), clean, 'temiz seri aynen kalır');
  const k = 150;
  const [b, n] = clean.slice(k, k + 2);
  const stray = { ...b, o: b.o - 60, l: b.o - 60 };
  // Bir mum eksik, dönen ilk mum 60 dolar aşağıda açılmış
  const cut = clean.map((x, i) => (i === k ? stray : x)).filter((_, i) => i !== k - 1);
  const fixed = withoutStrays(cut, M5)[k - 1];
  assert.equal(fixed.o, clean[k - 2].c);
  assert.ok(fixed.l >= Math.min(clean[k - 2].l, n.l, b.c) && Math.abs(fixed.h - Math.max(b.h, fixed.o)) < 0.01 && fixed.c === b.c);
  // Kopukluk yoksa aynı fitil gerçektir
  const flash = clean.map((x, i) => (i === k ? stray : x));
  assert.deepEqual(withoutStrays(flash, M5), flash);
  // Kapanıştan ve hafta sonundan sonra uzakta açılıp dönmek de öyle
  const weekend = clean.map((x, i) => (i < k ? x : { ...(i === k ? stray : x), t: x.t + 2 * DAY }));
  assert.deepEqual(withoutStrays(weekend, M5), weekend);
  // Saatlikte kopukluk görünmez: yalnızca çok uzun fitil kesilir
  const hours = await load('GC=F', '1h', at(12, 7, 0), at(12, 11, 0));
  const usual = hours.slice(26, 75).map((x) => x.h - x.l).sort((x, y) => x - y)[24];
  const wick = (times: number) => hours.map((x, i) => (i === 50 ? { ...x, h: Math.max(hours[49].h, x.h, hours[51].h) + times * usual } : x));
  assert.deepEqual(withoutStrays(wick(5), HOUR), wick(5));
  assert.ok(withoutStrays(wick(9), HOUR)[50].h <= Math.max(hours[49].h, hours[50].h, hours[51].h));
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
  assert.equal(early.next, at(12, 9, 17, 30), 'devamı yaşanana kadar üç saatte bir');
  const later = (await readMarket(query, load, at(12, 11, 9)))!;
  assert.equal(later.dir!.ok, euro(query.at + 12 * HOUR + 5 * MIN) < query.entry!);
  assert.ok(later.dir!.rand > 0 && later.dir!.rand < 1);
  assert.ok(later.next > at(12, 11, 9) && later.next < at(12, 12, 0), 'saklanan mumlar tamamlanınca');
  assert.equal((await readMarket(query, load, at(12, 11, 13)))!.next, query.at + 11 * DAY, 'rastgele oranın öteki on günü');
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

test('Rastgele girişlerin hedeflerdeki ortalaması ve en çok ters gidiş, gerçek fiyattan ayrıca sayılınca da aynı', async () => {
  const q = { ...query, stop: query.entry! + 0.0012 };
  const run = (await readMarket(q, load, at(12, 24, 9)))!.run!;
  // Beş sabit hedef; altıncısı yalnızca geçerli referansı olan işlemde: bu işlemin tek seviyesi PML, yani aday
  assert.equal(run.rand!.length, 5);
  const bars: Candle[] = [];
  for (let t = Math.ceil((q.at - 10 * DAY) / M5) * M5; t < q.at + 11 * DAY; t += M5) if (open(t)) bars.push(candle(t, M5, euro));
  // Haftası biten girişler, hedefe ya da stopa kadar, en geç cuma 16:00'ya kadar tutulur; cuma öğleden sonra girilmez
  const starts = bars.flatMap((b, i) => (i % 6 === 0 && b.t <= q.at + 10 * DAY && weekClose(b.t) <= bars[bars.length - 1].t && weekClose(b.t) - b.t >= 4 * HOUR ? [i] : []));
  const average = (rule: (gain: (p: number) => number, b: Candle) => number | null) => starts.map((i) => {
    const e = bars[i].c, close = weekClose(bars[i].t);
    for (let k = i + 1; ; k++) {
      if (bars[k].t >= close) return (e - bars[k - 1].c) / 0.0012;
      const r = rule((p) => (e - p) / 0.0012, bars[k]);
      if (r !== null) return r;
    }
  }).reduce((x, y) => x + y, 0) / starts.length;
  const two = average((gain, b) => (gain(b.h) <= -1 ? -1 : gain(b.l) >= 2 ? 2 : null));
  assert.ok(Math.abs(run.rand![2] - two) < 0.06, `${run.rand![2]} ${two}`);
  const inside = bars.filter((b) => b.t > q.at && b.t + M5 <= q.out!);
  assert.ok(Math.abs(run.worst! - Math.max(0, ...inside.map((b) => (b.h - q.entry!) / 0.0012))) < 0.15);
});

test('Rastgele girişin iki ölçüsü de önceki ve sonraki 10 günden; hedefe kadar tutulanlarda haftası kapanmamış girişler yoktur', async () => {
  /** Dalgalı bir yol; `bend` ona eklenen fiyat. Yönün oranı (saatte bir, 12 saat sonrası) ve 2R hedefin ortalaması (yarım saatte bir) */
  const read = async (when: number, bend: (t: number) => number = () => 0) => {
    const price = (t: number) => 100_000 * (1 + wave(t)) + bend(t);
    const feed: LoadCandles = async (_, step, from, to) => {
      const [size, out] = [step === '5m' ? M5 : HOUR, [] as Candle[]];
      for (let t = Math.ceil(from / size) * size; t < to; t += size) if (open(t)) out.push(candle(t, size, price));
      return out;
    };
    const [entry, exit] = [price(when), price(when + HOUR)];
    const m = (await readMarket({ asset: 'BTCUSD', side: 'LONG', at: when, out: when + HOUR, entry, exit, stop: entry - 300, r: (exit - entry) / 300 }, feed, when + 12 * DAY))!;
    return { share: m.dir!.rand, held: m.run!.rand![2] };
  };
  const falls = (until: number) => (t: number) => (Math.max(0, until - t) / DAY) * 4000;
  const climbs = (since: number) => (t: number) => (Math.max(0, t - since) / DAY) * 4000;
  const [monday, wednesday] = [at(12, 7, 4), at(12, 9, 4)];
  for (const when of [monday, wednesday]) {
    const plain = await read(when);
    assert.deepEqual(await read(when, falls(when - 10 * DAY)), plain, 'on günden öncesi ikisine de girmez');
    const before = await read(when, falls(when - 4 * DAY));
    assert.ok(before.share < plain.share - 0.05 && before.held < plain.held - 0.05, 'on günün içi ikisine de girer');
    // İşlemin haftası kapandıktan sonraki günler
    const next = await read(when, climbs(weekClose(when)));
    assert.ok(next.share > plain.share + 0.05, 'yön sonraki haftayı da sayar');
    // Pazartesinin on günü bir sonraki haftanın ortasında biter; o haftanın kapanışı kayıtta yoktur
    if (when === monday) assert.equal(next.held, plain.held);
    else assert.ok(next.held > plain.held + 0.05);
  }
});

test('Uçtan uca: süpürülen seviye, işlem tipi, hedef ve masada kalan R', async () => {
  const q: MarketQuery = { asset: 'BTCUSD', side: 'SHORT', at: at(12, 9, 3, 45), out: at(12, 9, 6), entry: 95_975, exit: 95_500, stop: 96_325, r: 1.4 };
  const m = (await readMarket(q, load, at(12, 11, 9)))!;
  const taken = (g: string, side: string) => m.levels.find((l) => l.group === g && l.side === side)!.takenAt;
  assert.deepEqual([taken('AS', 'high'), taken('PD', 'high'), m.plan], [at(12, 9, 2, 5), at(12, 9, 2, 30), { goal: { group: 'AS', side: 'low', price: 95_000 } }]);
  assert.equal(m.kind, 'Reversal');
  assert.ok(m.tip! >= 96_300 && m.tip! < 96_330, `${m.tip}`);
  // Aynı düşüş Daily mumlarda da boşluk bırakır: sebep değilen 4H'dir
  assert.deepEqual([m.gaps.map((g) => g.tf), m.gaps[0].touchedAt, m.reason], [['4H'], at(12, 9, 3, 10), '4H FVG']);
  // 1.36R’de kapattı, fiyat 2.79R’deki Asia Low’a indi: 1.43R masada
  assert.deepEqual([m.left!.exit!.r, m.left!.exit!.by, m.left!.later, m.run!.rand!.length], [1.43, 'target', undefined, 6]);
  assert.ok(m.left!.exit!.at! > at(12, 9, 8) && m.left!.exit!.at! < at(12, 9, 9));
  const bars = unpackCandles(m.bars);
  assert.ok(bars[bars.length - 1].l <= 95_000, 'grafik hedefe varışı da gösterir');
  // Hedefte kapattıysa sonrası: hafta kapanana kadar bekler, kapanınca kesinleşir
  const full = { ...q, exit: 95_000, out: at(12, 9, 8, 30), r: 2.8 };
  const open = (await readMarket(full, load, at(12, 11, 13)))!;
  assert.ok(open.left!.later!.open && open.left!.exit === null);
  assert.equal(open.next, at(12, 11, 16, 30), 'cuma kapanışından sonra');
  const done = (await readMarket(full, load, at(12, 14, 9)))!.left!.later!;
  assert.ok(!done.open && done.end !== null && done.best >= 2.79 && done.at >= full.out, JSON.stringify(done));
  // Asia Low 2R’den yakın kalınca hedef, o kadar uzaktaki ilk likiditedir
  const near = (await readMarket({ ...q, at: at(12, 9, 4, 20), entry: 95_625 }, load, at(12, 14, 9)))!;
  const lows = new Map(near.levels.filter((l) => l.side === 'low').map((l) => [l.group, (near.entry - l.price) / (near.stop! - near.entry)]));
  assert.ok(lows.get('AS')! < 2 && lows.get('PD')! < 2 && lows.get('PW')! >= 2, JSON.stringify([...lows]));
  assert.equal(near.plan!.goal!.group, 'PW');
  // O likidite yalnızca adaydır: erken çıkış ona göre ölçülmez, kapanıştan sonrası yazar; rastgele kıyası da yoktur
  assert.deepEqual([near.left!.exit, near.left!.later!.best > 0, near.run!.rand!.length], [null, true, 5]);
  // Akşam, Asia kurulurken girildi: o gecenin Asia ve CRT uçları girişte yoktu, hedef olamaz
  const evening = (await readMarket({ asset: 'BTCUSD', side: 'SHORT', at: at(12, 8, 21), entry: 95_800, stop: 95_850, r: -1 }, load, at(12, 14, 9)))!;
  const away = (g: string) => { const l = evening.levels.find((x) => x.group === g && x.side === 'low')!; return (evening.entry - l.price) / 50; };
  assert.ok(away('AS') >= 2 && away('CRT') > 0, 'gecenin uçları işlem yönünde oluştu');
  assert.ok(evening.plan!.goal && !['AS', 'CRT'].includes(evening.plan!.goal.group), JSON.stringify(evening.plan));
  // Saklanan mumlar girişten iki işlem günü sonrasına uzar; çıkış testi yolu sunucuyla aynı bulur
  const whole = (await readMarket(q, load, at(12, 14, 9)))!;
  const kept = unpackCandles(whole.bars);
  assert.equal(kept.length - 1 - kept.findIndex((b) => b.t <= q.at && q.at < b.t + M5), 576);
  const t = { ...trade({ asset: 'BTCUSD', type: 'SHORT', entryNy: '03:45', rr: 1.4, status: 'WIN' }), market: packMarket(q, whole), fill: { entry: q.entry!, exit: q.exit!, stop: q.stop!, closedAt: q.out! } };
  const { best, end } = pathOf(t)!;
  assert.ok(Math.abs(best - whole.run!.best) < 0.02 && end === null === (whole.run!.end === null), `${best} ${whole.run!.best}`);
  // Devamı yaşanmadan o satır bilinmez, üç saat sonra yeniden hesaplanır; belli olan satır beklemez
  const early = (await readMarket(q, load, at(12, 9, 7)))!;
  assert.deepEqual([early.left, early.next], [{ exit: null, wait: true }, at(12, 9, 10)]);
});

test('4H ve Daily grafik: kaynağın mumlarıyla aynı, girişin öncesi ve sonrası; kayıt en uzun işlemde bile sığar', async () => {
  const now = query.at + 12 * DAY;
  for (const [asset, price, opensAt, tick] of [['EURUSD', euro, 17, 1e-5], ['XAUUSD', gold, 18, 0.1]] as const) {
    const q = { ...query, asset, entry: price(query.at), exit: price(query.out!), stop: price(query.at) * 1.002 };
    const m = (await readMarket(q, load, now))!;
    const hours: Candle[] = [];
    for (let t = at(5, 1, 0); t < now; t += HOUR) if (open(t) && !(opensAt === 18 && getNyParts(t)!.hour === 17)) hours.push(candle(t, HOUR, price));
    for (const [frame, whole, ms, most] of [[m.wide!.h4, fourHour(hours, opensAt), 4 * HOUR, 123], [m.wide!.d, daily(hours), DAY, 121]] as const) {
      const bars = unpackCandles(frame);
      assert.ok(bars.length > 80 && bars.length <= most, `${asset} ${bars.length}`);
      const k = bars.findIndex((b) => b.t <= q.at && q.at < b.t + ms);
      assert.ok(k >= 70 && bars.length - 1 - k >= 6, `${asset} giriş ${k} / ${bars.length}`);
      // Uydurma altında tek sözleşme değişimi vardır: ondan bir ay öncesine kadar kıyaslanır
      for (const b of bars.slice(2, -1).filter((x) => asset === 'EURUSD' || x.t > at(10, 25, 0))) {
        const real = whole.find((x) => Math.abs(x.t - b.t) < 2 * HOUR)!;
        for (const key of ['h', 'l', 'c'] as const) assert.ok(Math.abs(b[key] - real[key]) < (asset === 'XAUUSD' ? 11 : 0.0005), `${asset} ${new Date(b.t).toISOString()} ${key} ${b[key]} ${real[key]}`);
        assert.equal(getNyParts(b.t)!.hour % 4, opensAt % 4);
      }
      assert.ok(frame.ema.every((v) => Math.abs(v / price(q.at) - 1) < 0.1));
    }
    assert.equal(m.wide!.h4.tick, tick);
    // Girişten cumaya kadar açık kalan işlem, dört günlük mumlar ve 4H ile Daily birlikte
    const long = (await readMarket({ ...q, at: at(12, 7, 3), entry: price(at(12, 7, 3)), out: at(12, 11, 15, 30), exit: price(at(12, 11, 15, 30)) }, load, now))!;
    const text = packMarket(q, long);
    assert.ok(text.length < 16_000, `${asset} ${text.length}`);
    assert.equal(normalizeTrade({ ...trade({ asset }), market: text }).market, text, 'okurken düşmez');
  }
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
});

test('Sunucuya gelen soru denetlenir', () => {
  const now = at(12, 20, 0);
  const ok = { asset: 'EURUSD', side: 'SHORT', at: at(12, 9, 7), r: -1 };
  assert.deepEqual(readMarketQuery(ok, now), ok);
  assert.deepEqual(readMarketQuery({ ...ok, out: at(12, 9, 8), entry: 1.07, exit: 1.071, stop: null, fazla: 1 }, now), { ...ok, out: at(12, 9, 8), entry: 1.07, exit: 1.071 });
  for (const bad of [null, 'x', {}, { ...ok, side: 'BUY' }, { ...ok, asset: 'X'.repeat(30) }, { ...ok, at: now + HOUR }, { ...ok, at: now - 70 * DAY }, { ...ok, r: NaN }, { ...ok, entry: -1 }, { ...ok, out: at(12, 9, 6) }]) assert.equal(readMarketQuery(bad, now), null);
});

const record = (o: Partial<MarketRecord>): MarketRecord => ({ v: RECORD_VERSION, next: 0, at: 0, out: null, entry: 1, exit: null, stop: null, bars: packCandles([], 1e-5), ema: [1, 1], levels: [], asia: null, gaps: [], smt: null, reason: null, plan: null, dir: null, run: null, left: null, ...o });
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
  // Sınır girişten 59 × 24 saat sonradır: aynı takvim gününde girilmiş iki işlemden önceki alınmaz, sonraki alınır
  const later = (days: number, ...clocks: string[]) => clocks.map((entryNy) => !!dueMarket(trade({ entryNy }), at(12, 9, 7, 24) + days * DAY));
  assert.deepEqual([later(59, '07:23', '07:24', '09:00'), later(59.5, '07:24', '15:00'), later(60, '07:24', '09:00')], [[false, true, true], [false, false], [false, false]]);
});

test('İlk sürümle yazılmış kayıt okunur, fiyatı alınabiliyorsa yeniden hesaplanır', () => {
  const now = at(12, 10, 0);
  const t = trade({ entryNy: '07:24' });
  const { gaps, plan, left, ...rest } = record({ entry: 1.08 });
  void [gaps, plan, left];
  const old = { ...t, market: JSON.stringify({ ...rest, v: 1, key: '', gap: { from: 1, high: 2, low: 1, touchedAt: 3 } }) };
  const read = marketRecord(old)!;
  assert.deepEqual([read.gaps, read.plan, read.left], [[{ tf: '4H', from: 1, high: 2, low: 1, touchedAt: 3 }], null, null]);
  assert.ok(dueMarket(old, now));
  assert.equal(dueMarket(old, now + 70 * DAY), null, 'eski grafik olduğu gibi kalır');
  // Masada kalan R yedinci sürüme kadar başka bir şeyle kıyaslanıyordu: yenilenemeyen kayıtta yazmaz
  const measured = (v: number) => marketRecord({ market: JSON.stringify({ ...record({ entry: 1.08 }), v, key: '', left: { exit: { r: 1, by: 'target' }, entry: null } }) })!.left;
  assert.deepEqual([measured(6), measured(7)?.exit?.r], [null, 1]);
});

test('İşlem Tipi: elle seçilen, yoksa fiyattan bulunan; eski kayıtta bilinmez', () => {
  assert.equal(trendOf(stored({ kind: 'Reversal' })), 'Reversal');
  assert.equal(trendOf(stored({ kind: 'Reversal' }, { trend: 'Continuation' })), 'Continuation');
  assert.deepEqual([trendOf(stored({ kind: null })), trendOf(stored({})), trendOf(trade({}))], [null, null, null]);
});

test('Yön okuması ve hedef testi', () => {
  // Fiyatları bilinen işlemler: 1.000'dan short, stop 1.001; çıkış kayıtlı sonuçla aynı
  const priced = (r: number, o: Partial<MarketRecord>, t: Partial<Trade> = {}) => stored({ stop: 1.001, exit: 1 - r / 1000, ...o }, { rr: r, status: r > 0 ? 'WIN' : 'LOSS', fill: { entry: 1, exit: o.exit ?? 1 - r / 1000, stop: o.stop ?? 1.001, closedAt: at(12, 9, 12) }, ...t });
  const list = [
    priced(2, { dir: { ok: true, rand: 0.6 }, run: { best: 2.2, end: null } }),
    priced(-1, { dir: { ok: true, rand: 0.5, stopped: 0.2 }, run: { best: 1.2, end: null } }),
    priced(-0.6, { dir: { ok: false, rand: 0.7 }, run: { best: 0.3, end: 0.1 } }),
    priced(-1, { stop: 0.999, exit: 0.999, dir: { ok: false, rand: 0.4, stopped: 0.3 } }, { type: 'LONG' }),
    trade({}),
  ];
  const d = directionReading(list);
  assert.deepEqual([d.short.right, d.short.total, d.short.all, Math.round(d.short.random * 100)], [2, 3, 4, 60]);
  // Stopun ne zaman değdiği bilinmiyorsa (çıkış anı, mumlar yok) stoptan sonrası yorumlanmaz
  assert.deepEqual([d.long.right, d.long.total, d.stops], [0, 1, { ahead: 0, behind: 0, all: 3, random: null }]);
  // Eski kayıtlarda yol sunucunun ölçtüğüdür
  const old = list.map((t) => (t.market ? { ...t, market: t.market.replace(`"v":${RECORD_VERSION}`, '"v":3') } : t));
  const { fixed: t, ref, lacks } = exitTest(old)! as { fixed: ExitGroup } & ExitTest;
  assert.deepEqual([ref, lacks.none], [null, 3], 'hedefi bilinmeyen işlem sabit hedeflerde durur');
  assert.deepEqual(t.rows.map((r) => [r.target, r.wins, Math.round(r.netR * 10) / 10]), [[1, 2, 2.1], [1.5, 1, 0.6], [2, 1, 1.1], [2.5, 0, -1.9], [3, 0, -1.9]], 'haftayı 0.1R’de bitiren kazanç sayılmaz');
  assert.deepEqual([t.n, t.own.wins, Math.round(t.own.netR * 10) / 10], [3, 1, 0.4]);
  assert.equal(exitTest([trade({})]), null);
});

/* ---------- haftanın kenarları ---------- */
/** Sakin bir piyasa: 40.000 çevresinde ±60, `bumps` verilen anlarda ek hareket. `shut` olan anlarda mum yoktur */
const quiet = (bumps: (t: number) => number = () => 0, shut: (t: number) => boolean = () => false): LoadCandles => async (_symbol, step, from, to) => {
  const small = (a: number, b: number) => {
    const out: Candle[] = [];
    for (let t = Math.ceil(a / M5) * M5; t < b; t += M5) {
      if (!open(t) || shut(t)) continue;
      const c = 40_000 + 60 * Math.sin(t / (3 * HOUR)) + bumps(t);
      out.push({ t, o: c, h: c + 5, l: c - 5, c });
    }
    return out;
  };
  if (step === '5m') return small(from, to);
  const out: Candle[] = [];
  for (const b of small(from, to)) {
    const t = Math.floor(b.t / HOUR) * HOUR;
    const last = out[out.length - 1];
    if (last?.t === t) Object.assign(last, { h: Math.max(last.h, b.h), l: Math.min(last.l, b.l), c: b.c });
    else out.push({ ...b, t });
  }
  return out;
};
const saved = (q: MarketQuery, m: MarketRecord, more: Partial<Trade> = {}): Trade => ({
  ...trade({ asset: 'BTCUSD', type: q.side, rr: q.r, status: 'WIN' }), market: packMarket(q, m), fill: { entry: q.entry!, exit: q.exit!, stop: q.stop!, openedAt: q.at, closedAt: q.out! }, ...more,
});

test('Pazartesi girilen işlemin mumları cuma kapanışına kadar saklanır; kesilmiş eski kayıtta kapanış sunucunun ölçtüğüdür', async () => {
  const feed = quiet((t) => (t > at(12, 11, 14) ? 400 : 0)); // cuma öğleden sonra 400 yukarı
  const q: MarketQuery = { asset: 'BTCUSD', side: 'LONG', at: at(12, 7, 3, 55), out: at(12, 7, 9), entry: 40_000, exit: 40_020, stop: 39_500, r: 0 };
  const m = (await readMarket(q, feed, at(12, 20, 9)))!;
  const bars = unpackCandles(m.bars);
  assert.ok(bars[bars.length - 1].t >= at(12, 11, 15, 55), new Date(bars[bars.length - 1].t).toISOString());
  assert.ok(m.run!.end! > 0.6, `${m.run!.end}`);
  assert.ok(Math.abs(pathOf(saved(q, m))!.end! - m.run!.end!) < 0.006);
  const cut = { ...m, bars: packCandles(bars.filter((b) => b.t < at(12, 11, 13)), 0.01) };
  assert.equal(pathOf(saved(q, cut))!.end, m.run!.end);
});

test('5M ile 1 saatlik mumların birleştiği yerde bilinmeyen dakika kalmaz: geçen haftanın ucu tam orada olsa da bulunur', async () => {
  // Girişten on gün önce, saat 04:15: geçen haftanın en yükseği
  const feed = quiet((t) => (t === at(12, 7, 4, 15) ? 900 : 0));
  const m = (await readMarket({ asset: 'BTCUSD', side: 'SHORT', at: at(12, 17, 4, 35), entry: 40_000, stop: 40_200, r: -1 }, feed, at(12, 29, 9)))!;
  const top = m.levels.find((l) => l.group === 'PW' && l.side === 'high')!;
  assert.ok(top.price > 40_800, `${top.price}`);
});

test('Tatil haftasında piyasa perşembe kapanır: hedefe varmadan kapatılan işlem TP’siyle kıyaslanır, haftanın son fiyatından', async () => {
  const feed = quiet((t) => (t > at(12, 24, 9) ? 300 : 0), (t) => t >= at(12, 24, 17) && t < at(12, 27, 17));
  const q: MarketQuery = { asset: 'BTCUSD', side: 'LONG', at: at(12, 21, 4), out: at(12, 21, 8), entry: 40_000, exit: 40_050, stop: 39_500, r: 0.1 };
  // Cumartesi: haftası bitti, sonraki haftanın mumu henüz yok
  const m = (await readMarket(q, feed, at(12, 26, 9)))!;
  const t = saved(q, m, { fill: { entry: 40_000, exit: 40_050, stop: 39_500, target: 41_200, openedAt: q.at, closedAt: q.out! } });
  const v = leftOf(t)!;
  assert.deepEqual([v.aim!.source, v.kept!.by], ['tp', 'time']);
  assert.ok(Math.abs(v.kept!.r! - m.run!.end!) < 0.02 && v.kept!.r! > 0.4, `${v.kept!.r} ${m.run!.end}`);
});

test('Kaynağa dar aralık sorulmaz: yeni başlamış parça geriye, en eski parça ileriye genişler, dolu parça olduğu gibidir', () => {
  const now = at(1, 4, 12, 0);
  const range = (from: number, to: number) => { const r = askedRange(from, to, now); return [(r.from - now) / DAY, (r.to - now) / DAY]; };
  const kept = 59.9;
  // İki gün önce başlamış parça; kaynağın 5M'yi tuttuğu en eski güne denk gelen üç günlük parça; bitmiş on günlük parça; uzun geçmiş
  assert.deepEqual(range(now - 2 * DAY, now), [-10, 0]);
  assert.deepEqual(range(now - kept * DAY, now - (kept - 3) * DAY).map((x) => Math.round(x * 10) / 10), [-59.9, -49.9]);
  assert.deepEqual(range(now - 22 * DAY, now - 12 * DAY), [-22, -12]);
  assert.deepEqual(range(now - 700 * DAY, now), [-700, 0]);
  // Az önce bitmiş kısa parça gelecekten sormaz
  assert.deepEqual(range(now - 4 * DAY, now - 3 * DAY), [-10, 0]);
});
