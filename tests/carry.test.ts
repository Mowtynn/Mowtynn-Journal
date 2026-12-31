import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { HOUR, type Candle } from '../src/lib/market/levels';
import { checkRows } from '../src/lib/market/match';
import { queryKey, queryOf, RECORD_VERSION } from '../src/lib/market/query';
import { carryFor, contractsFor, pricesOf, readMarket, type LoadCandles } from '../src/lib/market/read';
import { alignByCarry, fitted, M5 } from '../src/lib/market/series';
import { MARKETS } from '../src/lib/market/sources';
import { dueMarket } from '../src/lib/market/stored';
import { getNyParts } from '../src/lib/tradingTime';
import { candle, DAY, open, wave } from './feed';

/* NAS100'ün vadelisi nakit endeksin üstündedir; aradaki fark faize ve sözleşmenin bitişine kalan güne bağlıdır. Uydurma piyasa: nakit endeks,
   mevsimle değişen bir oran, dört sözleşme ve değişim anları. Aracı kurumlar nakdin 0–%0.11 üstünde yazar */
const { NAS100 } = MARKETS;
const utc = (s: string) => Date.parse(`${s}Z`);
const cash = (t: number) => 27_000 * (1 + wave(t) * 2.4);
/** Yıllık oran: iki yılda gezdiği aralık (%3.3–4.5) */
const rate = (t: number) => 0.039 + 0.006 * Math.sin(t / (24 * DAY));
const CONTRACTS = [
  { name: 'NQZ26.CME', end: utc('2026-12-18T00:00:00'), until: utc('2026-12-14T16:32:00') },
  { name: 'NQH27.CME', end: utc('2027-03-19T00:00:00'), until: utc('2027-03-15T13:32:00') },
  { name: 'NQM27.CME', end: utc('2027-06-18T00:00:00'), until: utc('2027-06-14T07:32:00') },
  { name: 'NQU27.CME', end: utc('2027-09-17T00:00:00'), until: Infinity },
];
const future = (end: number) => (t: number) => cash(t) / (1 - (rate(t) * (end - t)) / (365 * DAY));
const contract = (t: number) => CONTRACTS.find((c) => t < c.until)!;
/** Nakit borsa 09:30–16:00 arası açıktır: saatlik mumları buçukta başlar, sonuncusu yarım saattir */
const inSession = (t: number) => { const p = getNyParts(t)!; const m = p.hour * 60 + p.minute; return p.weekday > 0 && p.weekday < 6 && m >= 570 && m < 960; };
/** `asked`: kaynağa giden istekler; `now`: yaşanmamış mum verilmez */
const feed = (now: number, { broken = false, asked = [] as string[] } = {}): LoadCandles => async (symbol, step, from, to) => {
  asked.push(`${symbol} ${step}`);
  const size = step === '5m' ? M5 : HOUR;
  const out: Candle[] = [];
  const own = CONTRACTS.find((c) => c.name === symbol);
  if (symbol === '^NDX') {
    if (broken) throw new Error('503');
    for (let t = Math.ceil((from - HOUR / 2) / size) * size + (size === HOUR ? HOUR / 2 : 0); t < Math.min(to, now); t += size) if (inSession(t)) out.push(candle(t, size === HOUR && !inSession(t + HOUR) ? HOUR / 2 : size, cash));
    // Kaynak, kapalı borsanın son fiyatını sıranın sonuna ayrıca yazar
    return out.length ? [...out, { ...out[out.length - 1], t: out[out.length - 1].t + HOUR / 2 }] : out;
  }
  const price = own ? future(own.end) : symbol === 'NQ=F' ? (t: number) => future(contract(t).end)(t) : (t: number) => cash(t) / 4;
  for (let t = Math.ceil(from / size) * size; t < Math.min(to, now); t += size) if (open(t) && getNyParts(t)!.hour !== 17) out.push(candle(t, size, price));
  return out;
};
/** Mumların, ortadaki aracı kurumun fiyatından en büyük sapması (puan) */
const worst = (bars: readonly Candle[], size: number) => Math.max(...bars.map((b) => Math.abs(b.c - cash(b.t + size) * 1.0004)));

test('NAS100: taşıma maliyeti nakit endeksten ölçülür; faiz değişse, sözleşme değişse de fiyat birkaç puan içindedir', async () => {
  for (const [from, to] of [['2026-11-20', '2026-12-04'], ['2026-12-10', '2026-12-18'], ['2027-01-04', '2027-01-15'], ['2027-03-10', '2027-03-20'], ['2027-05-03', '2027-05-14'], ['2027-06-10', '2027-06-18']].map((d) => d.map((x) => utc(`${x}T00:00:00`)))) {
    const load = feed(to);
    const rateAt = await carryFor(NAS100, load, from, to, to);
    for (const [step, size] of [['5m', M5], ['1h', HOUR]] as const) {
      const bars = fitted(NAS100, await load('NQ=F', step, from, to), null, size, await contractsFor(NAS100, load, step, from, to, to), rateAt);
      assert.ok(worst(bars, size) < 14, `${new Date(from).toISOString().slice(0, 10)} ${step}: ${worst(bars, size).toFixed(1)} puan`);
    }
  }
  // Tek bir sabit bunu yapamaz: oran sabitten uzaktayken fark açılır
  const [from, to] = [utc('2027-03-22T00:00:00'), utc('2027-03-27T00:00:00')];
  const load = feed(to);
  const own = await load('NQ=F', '5m', from, to);
  assert.ok(worst(alignByCarry(own, M5, NAS100.carry!), M5) > 25);
  assert.ok(worst(fitted(NAS100, own, null, M5, new Map(), await carryFor(NAS100, load, from, to, to)), M5) < 14);
});

test('Nakit endeks alınamazsa sabit oran kullanılır; öteki pariteler için endeks hiç sorulmaz', async () => {
  const [from, to] = [utc('2027-01-04T00:00:00'), utc('2027-01-08T00:00:00')];
  const down = feed(to, { broken: true });
  assert.equal(await carryFor(NAS100, down, from, to, to), undefined);
  const plain = alignByCarry(await down('NQ=F', '1h', from, to), HOUR, NAS100.carry!);
  assert.deepEqual((await pricesOf(NAS100, down, to - DAY, to, [], true)).h1.filter((b) => b.t >= from), plain);
  const asked: string[] = [];
  for (const name of ['EURUSD', 'GBPUSD', 'XAUUSD', 'XAGUSD', 'SPX500', 'DXY']) assert.equal(await carryFor(MARKETS[name], feed(to, { asked }), from, to, to), undefined, name);
  assert.deepEqual(asked, []);
});

test('Aktarım: her aracı kurumun gerçek NAS100 fiyatı kabul edilir, yanlış okunan fiyat yine yakalanır', async () => {
  // Kontrat değişiminin iki yanı, bitişe uzak ve yakın günler; kurumlar nakdin 0, %0.05 ve %0.1 üstünde
  for (const day of ['2026-12-11', '2026-12-15', '2027-01-12', '2027-02-17', '2027-03-11', '2027-03-16', '2027-03-24', '2027-04-20', '2027-06-15']) {
    const [open1, close1] = [utc(`${day}T14:05:00`), utc(`${day}T17:40:00`)];
    const stamp = (t: number) => new Date(t).toISOString().slice(0, 19);
    for (const over of [0, 5e-4, 1e-3]) {
      const [entry, exit] = [open1, close1].map((t) => Math.round(cash(t) * (1 + over) * 10) / 10);
      const row = (e: number, x: number) => ({ asset: 'US100.cash', opens: [stamp(open1)], closes: [stamp(close1)], entries: [e], exits: [x] });
      // Yüzler ve binler basamağı yanlış okunmuş
      const { rows } = await checkRows([row(entry, exit), row(entry + 100, exit), row(entry, exit - 200), row(entry - 3000, exit)], 'utc', feed(close1 + 3 * HOUR), close1 + 3 * HOUR);
      assert.deepEqual(rows.map((r) => [!!r?.open, !!r?.close]), [[true, true], [false, true], [true, false], [false, true]], `${day} %${over * 100}`);
    }
  }
});

test('NAS100 kaydı: seviyeler ve hedef gerçek fiyattan, sözleşme değişiminin haftasında da sahte seviye yok', async () => {
  for (const day of ['2026-12-15', '2027-03-16', '2027-01-13']) {
    const at = utc(`${day}T14:05:00`);
    const entry = cash(at) * 1.0004;
    const r = (await readMarket({ asset: 'NAS100', side: 'LONG', at, out: at + 3 * HOUR, entry, exit: cash(at + 3 * HOUR) * 1.0004, stop: entry - 60, r: 1 }, feed(at + 6 * HOUR), at + 6 * HOUR))!;
    assert.equal(r.levels.length, 10);
    // Her seviye, o günlerin gerçek (aracı kurum) ucudur
    for (const l of r.levels) {
      const [from, to] = l.group === 'AS' ? [at - 20 * HOUR, at] : l.group === 'CRT' ? [at - 12 * HOUR, at] : l.group === 'PD' ? [at - 3 * DAY, at] : l.group === 'PW' ? [at - 12 * DAY, at] : [at - 50 * DAY, at];
      let near = Infinity;
      for (let t = from; t < to; t += M5) near = Math.min(near, Math.abs(cash(t) * 1.0004 - l.price));
      assert.ok(near < 14, `${day} ${l.group} ${l.side}: ${near.toFixed(1)} puan`);
    }
  }
});

test('Yeni sürüm yalnızca NAS100 kaydını yeniler, ötekilerin fiyatı yeniden istenmez', () => {
  const now = utc('2027-01-20T12:00:00');
  const at = utc('2027-01-14T14:05:00');
  const due = (asset: string, v: number) => {
    const t = { id: asset, asset, type: 'LONG', rr: 1, status: 'WIN', notes: '', screenshot: null, createdAt: at, entryNy: '09:05', fill: { entry: 100, exit: 101, stop: 99, openedAt: at, closedAt: at + HOUR } } as Trade;
    const market = JSON.stringify({ v, key: queryKey(queryOf(t)!), next: 0, at, out: at + HOUR, entry: 100, exit: 101, stop: 99, bars: { t: 0, tick: 1, base: 0, data: '' }, ema: [1, 1], levels: [], asia: null, gaps: [], smt: null, reason: null, plan: null, dir: null, run: null, left: null });
    return !!dueMarket({ ...t, market }, now);
  };
  assert.deepEqual(['EURUSD', 'GBPUSD', 'XAUUSD', 'SPX500'].map((a) => due(a, 11)), [false, false, false, false]);
  assert.deepEqual([due('NAS100', 11), due('US100.cash', 11), due('NAS100', RECORD_VERSION), due('EURUSD', 10)], [true, true, false, true]);
});

test('Aynı işlem için aynı mumlar iki kez istenmez', async () => {
  const at = utc('2027-01-13T14:05:00');
  const seen: string[] = [];
  const load = feed(at + 6 * HOUR);
  await readMarket({ asset: 'NAS100', side: 'LONG', at, r: 1 }, (symbol, step, from, to) => { if (symbol === '^NDX') seen.push(`${step} ${Math.round((to - from) / DAY)}`); return load(symbol, step, from, to); }, at + 6 * HOUR);
  assert.equal(seen.length, 1, 'nakit endeks tek istekle');
});
