import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import type { ChartLevel } from '../src/lib/market/levels';
import { goalOf, type GoalQuery } from '../src/lib/market/model';
import { queryOf } from '../src/lib/market/query';
import { readMarket, type LoadCandles, type MarketQuery } from '../src/lib/market/read';
import { marketRecord, measuredR, packMarket, stopSource } from '../src/lib/market/stored';
import { afterStop } from '../src/lib/market/afterStop';
import { exitTest, leftSummary } from '../src/lib/market/insights';
import { foundAim, leftOf } from '../src/lib/market/left';
import { entryTimestamp } from '../src/lib/tradingTime';
import { at, candle, load, open, STORY } from './feed';

/** 3M'nin sınır durumları: alınan seviyeler ve hedef yalnızca giriş anında bilinenden, tek hesaptan. Fiyatlar ve saatler uydurma */

const H = 3_600_000;
const level = (group: ChartLevel['group'], side: ChartLevel['side'], price: number, takenAt: number | null = null): ChartLevel => ({ group, side, price, from: 0, takenAt });

test('Referans: alınmamış Asia ucu CRT’den önce gelir; Asia alınmışsa CRT’nin karşı ucu. Short ve long simetrik', () => {
  // Short 100, ilk stop 101; Asia Low 97.5, CRT Low 97
  const short = (asiaTaken: number | null, more: Partial<GoalQuery> = {}): GoalQuery => {
    const swept = [level('CRT', 'high', 100.5, 13 * H)];
    return { swept, levels: [...swept, level('AS', 'low', 97.5, asiaTaken), level('CRT', 'low', 97)], entry: 100, risk: 1, at: 14 * H, today: 0, side: 'SHORT', ...more };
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
  assert.deepEqual([name(short(15 * H)), name(short(9 * H, { at: 11 * H }))], ['AS low 97.5', null]);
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

test('Tek farkı girişten sonrası olan iki fiyat serisinde alınan seviyeler, referans ve tip aynıdır', async () => {
  const cut = at(12, 9, 3, 50);
  const known = STORY.filter(([t]) => t <= at(12, 9, 3, 30));
  const join: [number, number] = [cut, 95_900];
  const futures = [
    feedOf([...known, join, [at(12, 9, 6), 97_500], [at(12, 20, 0), 98_000]]),
    feedOf([...known, join, [at(12, 9, 6), 94_000], [at(12, 20, 0), 90_000]]),
  ];
  const [up, down] = await Promise.all(futures.map((f) => readMarket(BASE, f, NOW)));
  const taken = (m: typeof up) => m!.levels.filter((l) => l.takenAt !== null && l.takenAt <= BASE.at).map((l) => [l.group, l.side, l.takenAt]);
  assert.deepEqual([taken(up), up!.plan, up!.kind, up!.reason, up!.tip], [taken(down), down!.plan, down!.kind, down!.reason, down!.tip]);
  assert.notDeepEqual([up!.run!.best, up!.left], [down!.run!.best, down!.left], 'sonrası gerçekten başka');
  assert.deepEqual(up!.plan, { goal: { group: 'AS', side: 'low', price: 95_000 } });
  assert.deepEqual(taken(up).filter(([, side]) => side === 'high').slice(0, 2), [['AS', 'high', at(12, 9, 2, 5)], ['PD', 'high', at(12, 9, 2, 30)]]);
  // Çıkış, sonuç ve kapanış anı değişince de aynı: stopu yazmayan işlemde bile
  const { stop: _, ...blind } = BASE;
  const plans = await Promise.all([BASE, { ...BASE, exit: 96_325, r: -1, out: at(12, 9, 5) }, { ...BASE, r: 6 }].map(async (q) => (await readMarket(q, futures[1], NOW))!.plan));
  assert.deepEqual([plans[1], plans[2]], [plans[0], plans[0]]);
  const guesses = await Promise.all([{ ...blind }, { ...blind, exit: 96_400, r: -1 }, { ...blind, r: 0.4 }].map(async (q) => (await readMarket(q, futures[1], NOW))!.plan));
  assert.deepEqual([guesses[1], guesses[2]], [guesses[0], guesses[0]]);
});

/** İşlemin kaydı, sunucunun hesapladığı gibi */
const priced = async (q: MarketQuery, f: LoadCandles, more: Partial<Trade> = {}): Promise<Trade> => {
  const t = { id: 'x', asset: q.asset, type: q.side, rr: q.r, status: q.r > 0 ? 'WIN' : 'LOSS', notes: '', screenshot: null, createdAt: q.at, entryNy: '03:45', fill: { entry: q.entry!, exit: q.exit!, stop: q.stop, openedAt: q.at, closedAt: q.out! }, ...more } as Trade;
  const ask = { ...queryOf({ ...t, createdAt: entryTimestamp('2026-12-09', t.entryNy!)! })! };
  return { ...t, createdAt: entryTimestamp('2026-12-09', t.entryNy!)!, market: packMarket(ask, (await readMarket(ask, f, NOW))!) };
};

test('Seviye fitille alınır, yakınına gelmek yetmez; iki ucu da alınmış aralık karşı uç vermez', async () => {
  const taken = async (q: MarketQuery, f: LoadCandles, side: 'high' | 'low' = 'high') => { const l = (await readMarket(q, f, NOW))!.levels.find((x) => x.group === 'AS' && x.side === side)!; return l.takenAt !== null && l.takenAt <= q.at; };
  // Asia High 95.400: tepe onu 10 dolar geçiyor ya da 10 dolar altında kalıyor
  const peak = (price: number) => after(at(12, 9, 0), [[at(12, 9, 0), 95_200], [at(12, 9, 2), 95_300], [at(12, 9, 2, 40), price], [at(12, 9, 3), 95_250], [at(12, 9, 9), 94_900], [at(12, 20, 0), 94_000]]);
  const late = { ...BASE, at: at(12, 9, 3, 2), entry: 95_250, stop: 95_450, out: at(12, 9, 6), exit: 95_100 };
  assert.deepEqual([await taken(late, peak(95_410)), await taken(late, peak(95_390))], [true, false]);
  // Asia önce 95.400'ün üstüne, sonra 95.000'in altına gider: iki ucu da alınmış, hedef sıradaki seviyedir
  const both = after(at(12, 9, 0), [[at(12, 9, 0), 95_200], [at(12, 9, 2), 95_460], [at(12, 9, 3), 94_900], [at(12, 9, 4), 95_650], [at(12, 9, 5), 95_550], [at(12, 9, 9), 94_500], [at(12, 20, 0), 94_000]]);
  const q = { ...BASE, at: at(12, 9, 4, 30), entry: 95_600, stop: 95_900, exit: 95_100 };
  assert.deepEqual([await taken(q, both), await taken(q, both, 'low')], [true, true]);
  assert.notEqual((await readMarket(q, both, NOW))!.plan!.goal?.group, 'AS');
});

test('Asia’nın içinden devam işlemi: kapanmamış aralığın uçları hedef değildir', async () => {
  const m = (await readMarket({ asset: 'BTCUSD', side: 'SHORT', at: at(12, 8, 21), entry: 95_800, stop: 95_850, r: -1 }, load, NOW))!;
  assert.ok(!['AS', 'CRT'].includes(m.plan!.goal?.group ?? ''), JSON.stringify(m.plan));
});

test('Tahmini stop hiçbir ölçüye girmez; eski Target etiketi ve kapanıştaki TP doğrulanmış hedef sayılmaz', async () => {
  const later = after(at(12, 9, 4), [[at(12, 9, 4), 96_400], [at(12, 9, 6), 95_600], [at(12, 20, 0), 95_500]]);
  // Stop yazmıyor, kayıtlı +2R'den geriye bulunmuş: o sonuç kendini doğrulayamaz
  const { stop: _, ...blind } = BASE;
  const circular = await priced({ ...blind, r: 2 }, load, { target: 'Asia H/L' });
  assert.deepEqual([stopSource(circular), measuredR(circular), leftOf(circular)?.est, exitTest([circular]), leftSummary([circular])!.n, circular.target], ['result', null, true, null, 0, 'Asia H/L']);
  // Kayıtlı +2.2R, fiyattan 1.36R: iki değer de durur
  const known = await priced(BASE, load, { rr: 2.2 });
  assert.deepEqual([stopSource(known), known.rr, Math.round(measuredR(known)! * 100) / 100, foundAim(marketRecord(known)!)!.name], ['platform', 2.2, 1.36, 'Asia Low']);
  // Stop sonrası hedef yalnızca referansa bakar: platformda yazan TP, ilk emirdeki de kapanıştaki de onu değiştirmez
  const lost = { ...BASE, exit: 96_325, r: -1, out: at(12, 9, 4) };
  const fill = { entry: lost.entry!, exit: 96_325, stop: 96_325, target: 94_225, openedAt: lost.at, closedAt: lost.out };
  const [closing, first] = [await priced(lost, later, { fill }), await priced(lost, later, { fill: { ...fill, first: { stop: 96_325, target: 95_700 } } })];
  assert.deepEqual([afterStop([closing]), afterStop([first])], Array(2).fill({ ref: { hit: 0, total: 1 }, stops: 1, lacks: { far: 0, near: 0, none: 0 }, skipped: { late: 0, wait: 0, unsure: 0 } }));
  // Asia ve CRT 2R vermiyorsa daha uzak seviye bulunur ama yalnızca aday olarak
  const wide = await priced({ ...BASE, at: at(12, 9, 4, 20), entry: 95_625, stop: 96_325, exit: 95_300 }, load, { entryNy: '04:20' });
  assert.deepEqual([foundAim(marketRecord(wide)!)!.name, foundAim(marketRecord(wide)!)!.lack, leftSummary([wide])!.n], ['PWL', 'far', 0]);
});
