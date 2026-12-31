import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import type { ChartLevel } from '../src/lib/market/levels';
import { goalOf, type GoalQuery } from '../src/lib/market/model';
import { queryOf } from '../src/lib/market/query';
import { readMarket, type LoadCandles, type MarketQuery } from '../src/lib/market/read';
import { packMarket, stopSource } from '../src/lib/market/stored';
import { planOf, stepsOf, stepsSummary } from '../src/lib/market/steps';
import { entryTimestamp } from '../src/lib/tradingTime';
import { at, candle, load, open, STORY } from './feed';

/** 3M'nin sınır durumları: sweep ve hedef yalnızca giriş anında bilinenden, tek hesaptan. Fiyatlar ve saatler uydurma */

const H = 3_600_000;
const level = (group: ChartLevel['group'], side: ChartLevel['side'], price: number, takenAt: number | null = null): ChartLevel => ({ group, side, price, from: 0, takenAt });

test('Referans: alınmamış Asia ucu CRT’den önce gelir; Asia alınmışsa CRT’nin karşı ucu. Short ve long simetrik', () => {
  // Short 100, ilk stop 101; Asia Low 97.5, CRT Low 97
  const short = (asiaTaken: number | null, more: Partial<GoalQuery> = {}): GoalQuery => {
    const swept = [level('CRT', 'high', 100.5, 13 * H)];
    return { swept, levels: [...swept, level('AS', 'low', 97.5, asiaTaken), level('CRT', 'low', 97)], entry: 100, risk: 1, at: 14 * H, candle: 14 * H, today: 0, side: 'SHORT', ...more };
  };
  const mirror = (q: GoalQuery): GoalQuery => ({
    ...q, side: 'LONG', entry: 200 - q.entry, swept: q.swept.map(flip), levels: q.levels.map(flip),
  });
  const flip = (l: ChartLevel): ChartLevel => ({ ...l, side: l.side === 'high' ? 'low' : 'high', price: 200 - l.price });
  const name = (q: GoalQuery) => { const g = goalOf(q); return g && `${g.group} ${g.side} ${g.price}`; };
  assert.deepEqual([name(short(null)), name(mirror(short(null)))], ['AS low 97.5', 'AS high 102.5']);
  assert.deepEqual([name(short(9 * H)), name(mirror(short(9 * H)))], ['CRT low 97', 'CRT high 103']);
  // Asia 2R vermiyorsa sıradaki; hiçbiri vermiyorsa süpürülenin karşı ucu durur ama 2R diye sunulmaz
  assert.deepEqual([name(short(null, { risk: 1.3 })), name(short(null, { risk: 2 }))], ['CRT low 97', 'CRT low 97']);
  // Girişten sonra alınması hedefi değiştirmez; CRT mumu 05:00'te kapanmadan ucu bilinmez
  assert.deepEqual([name(short(15 * H)), name(short(9 * H, { at: 11 * H, candle: 11 * H }))], ['AS low 97.5', null]);
});

/** Elle çizilmiş yoldan mumlar */
const feedOf = (points: [number, number][]): LoadCandles => async (_, step, from, to) => {
  const size = step === '5m' ? 300_000 : H;
  const price = (t: number) => { const j = Math.max(1, points.findIndex(([x]) => x > t)); const [[a, p], [b, r]] = [points[j - 1], points[j]]; return p + ((r - p) * (Math.max(a, t) - a)) / (b - a); };
  const out = [];
  for (let t = Math.ceil(from / size) * size; t < to; t += size) if (open(t)) out.push(candle(t, size, price));
  return out;
};
const NOW = at(12, 14, 9);
const BASE: MarketQuery = { asset: 'BTCUSD', side: 'SHORT', at: at(12, 9, 3, 45), out: at(12, 9, 6), entry: 95_975, exit: 95_500, stop: 96_325, r: 1.4 };
/** Hikâyenin girişten sonrası başka türlü yaşansaydı */
const after = (when: number, points: [number, number][]) => feedOf([...STORY.filter(([t]) => t < when), ...points]);

test('Tek farkı girişten sonrası olan iki fiyat serisinde sweep, referans, tip ve plan hükmü aynıdır', async () => {
  const cut = at(12, 9, 3, 50);
  const known = STORY.filter(([t]) => t <= at(12, 9, 3, 30));
  const join: [number, number] = [cut, 95_900];
  const futures = [
    feedOf([...known, join, [at(12, 9, 6), 97_500], [at(12, 20, 0), 98_000]]),
    feedOf([...known, join, [at(12, 9, 6), 94_000], [at(12, 20, 0), 90_000]]),
  ];
  const [up, down] = await Promise.all(futures.map((f) => readMarket(BASE, f, NOW)));
  assert.deepEqual([up!.plan, up!.kind, up!.reason, up!.tip], [down!.plan, down!.kind, down!.reason, down!.tip]);
  assert.notDeepEqual([up!.run!.best, up!.left], [down!.run!.best, down!.left], 'sonrası gerçekten başka');
  assert.deepEqual(up!.plan, { swept: [{ group: 'AS', side: 'high', at: at(12, 9, 2, 5), open: true }, { group: 'PD', side: 'high', at: at(12, 9, 2, 30), open: true }], goal: { group: 'AS', side: 'low', price: 95_000 } });
  // Çıkış, sonuç ve kapanış anı değişince de aynı: stopu yazmayan işlemde bile
  const { stop: _, ...blind } = BASE;
  const plans = await Promise.all([BASE, { ...BASE, exit: 96_325, r: -1, out: at(12, 9, 5) }, { ...BASE, r: 6 }].map(async (q) => (await readMarket(q, futures[1], NOW))!.plan));
  assert.deepEqual([plans[1], plans[2]], [plans[0], plans[0]]);
  const guesses = await Promise.all([{ ...blind }, { ...blind, exit: 96_400, r: -1 }, { ...blind, r: 0.4 }].map(async (q) => (await readMarket(q, futures[1], NOW))!.plan));
  assert.deepEqual([guesses[1], guesses[2]], [guesses[0], guesses[0]]);
});

test('Sweep fitille olur, değmek yetmez; girişle aynı mumdaki sıra bilinmez', async () => {
  const sweptOf = async (q: MarketQuery, f: LoadCandles) => (await readMarket(q, f, NOW))!.plan!.swept.map((s) => [s.group, s.open, s.doubt ?? '']);
  // 02:00–02:40 arası Asia High (95.400) geçilir; giriş 02:07'de, süpürmenin mumunda
  assert.deepEqual((await sweptOf({ ...BASE, at: at(12, 9, 2, 7), entry: 95_450, stop: 95_600 }, load))[0], ['AS', true, 'order']);
  assert.deepEqual((await sweptOf({ ...BASE, at: at(12, 9, 2, 20), entry: 95_600, stop: 95_800 }, load))[0], ['AS', true, '']);
  // Tepe seviyeyi yalnızca 10 dolar geçiyor: kaynakların farkından (≈29) küçük, aracı kurumda alınmamış olabilir
  const peak = (price: number) => after(at(12, 9, 0), [[at(12, 9, 0), 95_200], [at(12, 9, 2), 95_300], [at(12, 9, 2, 40), price], [at(12, 9, 3), 95_250], [at(12, 9, 9), 94_900], [at(12, 20, 0), 94_000]]);
  const late = { ...BASE, at: at(12, 9, 3, 2), entry: 95_250, stop: 95_450, out: at(12, 9, 6), exit: 95_100 };
  assert.deepEqual([await sweptOf(late, peak(95_410)), await sweptOf(late, peak(95_500)), await sweptOf(late, peak(95_390))], [[['AS', true, 'edge']], [['AS', true, '']], []]);
});

test('İki ucu da alınmış aralık karşı uç vermez; önceki günün ucu alınmışsa yalnızca o hareket yazılır, SMT denmez', async () => {
  const trade = async (q: MarketQuery, f: LoadCandles, more: Partial<Trade> = {}): Promise<Trade> => {
    const t = { id: 'x', asset: q.asset, type: q.side, rr: q.r, status: 'WIN', notes: '', screenshot: null, trend: 'Reversal', createdAt: entryTimestamp('2026-12-09', '04:30')!, entryNy: '04:30', fill: { entry: q.entry!, exit: q.exit!, stop: q.stop, openedAt: q.at, closedAt: q.out! }, ...more } as Trade;
    return { ...t, market: packMarket(queryOf(t)!, (await readMarket(queryOf(t)!, f, NOW))!) };
  };
  const q = { ...BASE, at: at(12, 9, 4, 30), entry: 95_600, stop: 95_900, exit: 95_100 };
  // Asia önce 95.400'ün üstüne, sonra 95.000'in altına gider: iki ucu da alınmış
  const both = after(at(12, 9, 0), [[at(12, 9, 0), 95_200], [at(12, 9, 2), 95_460], [at(12, 9, 3), 94_900], [at(12, 9, 4), 95_650], [at(12, 9, 5), 95_550], [at(12, 9, 9), 94_500], [at(12, 20, 0), 94_000]]);
  const spent = stepsOf(await trade(q, both))![0];
  assert.deepEqual([spent.verdict, spent.value], ['open', 'Belirsiz (Karşı Uç Alınmış)']);
  // Yalnızca PDH alınmış, Asia ona varmamış bir gün: yazan tek şey seviyenin adıdır
  const pdh = stepsOf(await trade({ ...q, at: at(12, 9, 3, 45), entry: 95_975, stop: 96_325 }, load))![0];
  assert.deepEqual([pdh.verdict, pdh.value], ['ok', 'Asia High 02:05, PDH 02:30']);
  assert.doesNotMatch(JSON.stringify(stepsOf(await trade(q, load))), /SMT/);
});

test('Asia’nın içinden devam işlemi: kapanmamış aralığın uçları ne sweep ne hedeftir, süpürme aranmaz', async () => {
  const q: MarketQuery = { asset: 'BTCUSD', side: 'SHORT', at: at(12, 8, 21), entry: 95_800, stop: 95_850, r: -1 };
  const m = (await readMarket(q, load, NOW))!;
  assert.ok(m.plan!.swept.every((s) => !['AS', 'CRT'].includes(s.group)) && !['AS', 'CRT'].includes(m.plan!.goal?.group ?? ''), JSON.stringify(m.plan));
  const t = { id: 'c', asset: 'BTCUSD', type: 'SHORT', rr: 2.2, status: 'WIN', notes: '', screenshot: null, trend: 'Continuation', createdAt: at(12, 9, 0), entryNy: '21:00', fill: { entry: 95_800, exit: 95_690, stop: 95_850, target: 95_690, first: { stop: 95_850, target: 95_690 }, openedAt: q.at, closedAt: at(12, 9, 1) } } as Trade;
  const steps = stepsOf({ ...t, market: packMarket(queryOf(t)!, m) })!;
  assert.deepEqual([steps.map((s) => s.verdict), stepsSummary(steps)], [['none', 'ok'], '1 Uyumlu']);
});

test('Beş örneğin sayıları uydurma hali: döngüsel doğrulama yok, referans onay vermez, kayıp planı bozmaz', async () => {
  const make = async (fill: Partial<NonNullable<Trade['fill']>>, t: Partial<Trade> = {}) => {
    const x = { id: 'x', asset: 'BTCUSD', type: 'SHORT', rr: 2, status: 'WIN', notes: '', screenshot: null, trend: 'Reversal', createdAt: entryTimestamp('2026-12-09', '03:45')!, entryNy: '03:45', fill: { entry: 95_975, exit: 95_275, openedAt: BASE.at, closedAt: BASE.out!, ...fill }, ...t } as Trade;
    return { ...x, market: packMarket(queryOf(x)!, (await readMarket(queryOf(x)!, load, NOW))!) };
  };
  const goal = (t: Trade) => { const s = stepsOf(t)![1]; return [s.verdict, s.value]; };
  // Stop yazmıyor, kayıtlı +2R'den geriye bulunmuş: o sonuç hedefi doğrulamaz
  const circular = await make({});
  assert.deepEqual([stopSource(circular), goal(circular), planOf(circular)], ['result', ['open', 'Referans Asia Low'], undefined]);
  // Eski Target etiketi ve 2R'den uzak referans: ikisi de plan değildir
  assert.deepEqual(goal(await make({ stop: 96_325 }, { target: 'Asia H/L' })), ['open', 'Referans Asia Low, 2.8R']);
  // Kapanıştaki TP 1.3R, journal +2.2R: iki değer de durur, ilk emir bilinmediği için hüküm yok
  const moved = await make({ stop: 96_325, exit: 95_520, target: 95_520 }, { rr: 2.2, target: 'CRT H/L' });
  assert.deepEqual([goal(moved), moved.rr], [['open', 'İlk TP Yazmıyor, Kapanışta 1.3R'], 2.2]);
  // İlk TP 5R, işlem stop oldu: planın 2R şartı kapanıştan etkilenmez. Yalnızca kapanışta yazan 5R ilk emir sayılmaz
  const lost = { stop: 96_325, exit: 96_325, target: 94_225 };
  assert.deepEqual(goal(await make({ ...lost, first: { stop: 96_325, target: 94_225 } }, { rr: -1, status: 'LOSS' })), ['ok', 'İlk TP 5R']);
  assert.deepEqual(goal(await make(lost, { rr: -1, status: 'LOSS' })), ['open', 'İlk TP Yazmıyor, Kapanışta 5R']);
  // Asia ve CRT 2R vermiyorsa daha uzak seviye bulunur ama yalnızca aday olarak
  const wide = goal(await make({ entry: 95_625, stop: 96_325, exit: 95_300, openedAt: at(12, 9, 4, 20) }, { entryNy: '04:20', createdAt: entryTimestamp('2026-12-09', '04:20')! }));
  assert.equal(wide[0], 'open');
  assert.match(wide[1], /^Referans Adayı PWL, [\d.]+R$/);
});
