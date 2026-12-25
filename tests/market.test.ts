import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, MIN, levelName, priceRange, sweepCard, toBars, type Candle, type ChartLevel, type LevelGroup } from '../src/lib/market/levels';
import { entryReason, findGaps, smtLevel, touchedGap } from '../src/lib/market/reason';

/** New York saati (kış) → an; 5 Ocak 2027 Salı */
const at = (day: number, h: number, m = 0) => Date.UTC(2027, 0, day, h + 5, m);
const level = (group: LevelGroup, side: 'high' | 'low', price: number, takenAt: number | null = null): ChartLevel => ({ group, side, price, from: 0, takenAt });
const candle = (t: number, o: number, h: number, l: number, c: number): Candle => ({ t, o, h, l, c });

test('5M mumlar 15M olur: ilk açılış, son kapanış, uçlar; eksik mum sorun çıkarmaz', () => {
  const c = (i: number, o: number, h: number, l: number, k: number) => candle(i * 5 * MIN, o, h, l, k);
  assert.deepEqual(toBars([c(0, 1, 3, 1, 2), c(1, 2, 5, 2, 4), c(2, 4, 4, 0, 1), c(4, 1, 2, 1, 2)], 15), [candle(0, 1, 5, 0, 1), candle(15 * MIN, 1, 2, 1, 2)]);
});

test('Dikey ölçek: alınmamış yakın PDH görünür, uzaktaki aylık seviye mumları ezmez', () => {
  const bars = [candle(0, 1.07, 1.072, 1.067, 1.071)];
  const near = priceRange(bars, [], [level('PD', 'high', 1.074), level('PM', 'high', 1.127), level('PM', 'low', 1.01)]);
  assert.deepEqual(near, { lo: 1.067, hi: 1.074 });
  // Alınmış seviye ölçeği büyütmez; stop ve hedef büyütür
  assert.deepEqual(priceRange(bars, [1.0665, 1.073], [level('PD', 'high', 1.0745, 5)]), { lo: 1.0665, hi: 1.073 });
});

test('Sweep kartı giriş anındaki haliyle: saat, haftanın günü, tarih, uzaklık', () => {
  const entered = at(7, 6, 18);
  const card = sweepCard([
    level('AS', 'high', 1.0781, at(7, 2, 5)), level('AS', 'low', 1.0765),
    // Girişten sonra alınan seviye o an henüz alınmamıştır
    level('CRT', 'high', 1.0838, at(7, 5)), level('CRT', 'low', 1.0773, at(7, 12, 25)),
    level('PD', 'high', 1.0898), level('PD', 'low', 1.0754),
    level('PW', 'high', 1.094), level('PW', 'low', 1.0795, at(6, 10)),
    level('PM', 'high', 1.1273), level('PM', 'low', 1.0867, Date.UTC(2026, 11, 15, 15)),
  ], entered, 1.083, 0.0001);
  const text = card.map((r) => [r.group, r.high?.text, r.low?.text]);
  assert.deepEqual(text, [['AS', '02:05', '↓ 65'], ['CRT', '05:00', '↓ 57'], ['PD', '↑ 68', '↓ 76'], ['PW', '↑ 110', 'Çar 10:00'], ['PM', '↑ 443', '15 Ara']]);
  assert.deepEqual(card.flatMap((r) => [r.high, r.low]).filter((c) => c?.tone === 'near').map((c) => c!.text), ['↓ 57', '↑ 68']);
  assert.equal(levelName(level('PD', 'high', 1)), 'PDH');
  assert.equal(levelName(level('CRT', 'low', 1)), 'CRT Low');
});

const H4 = 4 * HOUR;
/** 1. ile 3. mum arasında 1.0840–1.0846 boşluk bırakan düşüş, ardından yükseliş */
const FALL = [candle(0, 1.0855, 1.086, 1.0846, 1.0848), candle(H4, 1.0848, 1.0849, 1.082, 1.0822), candle(2 * H4, 1.0822, 1.084, 1.0815, 1.0818)];

test('4H FVG: üç mumdan bulunur, gövdeyle aşılınca biter, fitil bitirmez', () => {
  const [gap] = findGaps(FALL);
  assert.deepEqual([gap.side, gap.low, gap.high, gap.from, gap.until], ['SHORT', 1.084, 1.0846, 3 * H4, Infinity]);
  assert.equal(findGaps([...FALL, candle(3 * H4, 1.0818, 1.0849, 1.081, 1.0842)])[0].until, Infinity);
  assert.equal(findGaps([...FALL, candle(3 * H4, 1.0818, 1.086, 1.081, 1.0847)])[0].until, 4 * H4);
});

test('Giriş sebebi: süpürmeden sonra 4H FVG’ye değildiyse FVG, değilmediyse eşinin alamadığı seviye (SMT)', () => {
  const gaps = findGaps(FALL);
  const t = 3 * H4;
  const c = (i: number, h: number, l: number) => candle(t + i * 5 * MIN, l, h, l, h);
  const entered = t + 40 * MIN;
  const swept = { price: 1.0838, at: t + 10 * MIN };
  const touched = touchedGap(gaps, 'SHORT', swept, [c(0, 1.0837, 1.083), c(2, 1.0839, 1.0835), c(4, 1.0842, 1.0837)], entered);
  assert.deepEqual([touched?.low, touched?.touchedAt], [1.084, t + 20 * MIN]);
  // Temas girişten sonraysa ya da boşluk girişe kadar bozulduysa sayılmaz
  assert.equal(touchedGap(gaps, 'SHORT', swept, [c(9, 1.0842, 1.0837)], entered), null);
  assert.equal(touchedGap([{ ...gaps[0], until: entered }], 'SHORT', swept, [c(4, 1.0842, 1.0837)], entered), null);
  // Süpürme yoksa (trend yönünde geri çekilme) son 12 saatteki temas yeter
  assert.equal(touchedGap(gaps, 'SHORT', null, [c(4, 1.0842, 1.0837)], entered)?.low, 1.084);
  assert.equal(touchedGap(gaps, 'SHORT', null, [c(4, 1.0842, 1.0837)], entered + 13 * HOUR), null);

  const own = [level('AS', 'high', 1.0838, t + 10 * MIN)];
  // DXY ters gider: euro tepeyi alırken DXY dibini almalıydı
  const missed = smtLevel(own, [level('AS', 'low', 106, null)], true, 'SHORT', entered);
  assert.equal(missed?.group, 'AS');
  assert.equal(smtLevel(own, [level('AS', 'low', 106, t + 20 * MIN)], true, 'SHORT', entered), null, '10 dakika geç alınan eş alınmış sayılır');
  assert.equal(smtLevel(own, [level('AS', 'high', 30, null)], false, 'SHORT', entered)?.group, 'AS', 'altın ile gümüş aynı yöne bakar');
  assert.equal(entryReason(touched, missed).kind, '4H FVG');
  assert.equal(entryReason(null, missed).kind, 'SMT Sweep');
  assert.equal(entryReason(null, null).kind, null);
});
