import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daily, dayStart, tradingDaysBefore, weekly, weeksBefore } from '../src/lib/market/history';
import { HOUR, MIN, levelName, priceRange, toBars, type Candle, type ChartLevel, type LevelGroup } from '../src/lib/market/levels';
import { goalOf, leftOn, playOut, scanTurn, swingBefore, type LeftQuery } from '../src/lib/market/model';
import { entryReason, findGaps, smtLevel, touchedGap, zoneAt } from '../src/lib/market/reason';

const level = (group: LevelGroup, side: 'high' | 'low', price: number, takenAt: number | null = null): ChartLevel => ({ group, side, price, from: 0, takenAt });
const candle = (t: number, o: number, h: number, l: number, c: number): Candle => ({ t, o, h, l, c });

test('5M mumlar 15M olur: ilk açılış, son kapanış, uçlar; eksik mum sorun çıkarmaz', () => {
  const c = (i: number, o: number, h: number, l: number, k: number) => candle(i * 5 * MIN, o, h, l, k);
  assert.deepEqual(toBars([c(0, 1, 3, 1, 2), c(1, 2, 5, 2, 4), c(2, 4, 4, 0, 1), c(4, 1, 2, 1, 2)], 15), [candle(0, 1, 5, 0, 1), candle(15 * MIN, 1, 2, 1, 2)]);
});

test('Dikey ölçek: alınmamış yakın PDH görünür, uzaktaki aylık seviye mumları ezmez', () => {
  const bars = [candle(0, 1.07, 1.072, 1.067, 1.071)];
  assert.deepEqual(priceRange(bars, [], [1.074, 1.127, 1.01]), { lo: 1.067, hi: 1.074 });
  assert.deepEqual(priceRange(bars, [1.0665, 1.073], []), { lo: 1.0665, hi: 1.073 }, 'stop ve hedef büyütür');
});

test('Seviye adları indikatördeki gibi', () => {
  assert.deepEqual([levelName(level('PD', 'high', 1)), levelName(level('CRT', 'low', 1)), levelName(level('AS', 'high', 1))], ['PDH', 'CRT Low', 'Asia High']);
});

const H4 = 4 * HOUR;
/** 1. ile 3. mum arasında 1.0840–1.0846 boşluk bırakan düşüş, ardından yükseliş */
const FALL = [candle(0, 1.0855, 1.086, 1.0846, 1.0848), candle(H4, 1.0848, 1.0849, 1.082, 1.0822), candle(2 * H4, 1.0822, 1.084, 1.0815, 1.0818)];

test('4H FVG: üç mumdan bulunur, gövdeyle aşılınca biter, fitil bitirmez', () => {
  const [gap] = findGaps(FALL);
  assert.deepEqual([gap.side, gap.low, gap.high, gap.from, gap.until], ['SHORT', 1.084, 1.0846, 3 * H4, Infinity]);
  assert.equal(findGaps([...FALL, candle(3 * H4, 1.0818, 1.0849, 1.081, 1.0842)])[0].until, Infinity);
  assert.equal(findGaps([...FALL, candle(3 * H4, 1.0818, 1.086, 1.081, 1.0847)])[0].until, 4 * H4);
  assert.equal(findGaps(FALL, 0.0007).length, 0, 'dar boşluk sayılmaz');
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
  assert.equal(touched?.tf, '4H');
  assert.equal(entryReason([touched!], missed), '4H FVG');
  assert.equal(entryReason([], missed), 'SMT Sweep');
  assert.equal(entryReason([], null), null);
});

/* ---------- Daily ve Weekly FVG ---------- */
/** İşlem gününün (17:00) başından `n` saat sonra; 4 Ocak 2027 Pazartesi 1. gün */
const hour = (day: number, h: number) => dayStart(`2027-01-${String(day).padStart(2, '0')}`) + h * HOUR;

test('Daily ve Weekly mumlar 17:00’den toplanır; işlem günü ve haftası geriye sayılır', () => {
  const bars = [candle(hour(8, 22), 5, 6, 4, 5), candle(hour(11, 0), 5, 9, 5, 8), candle(hour(11, 23), 8, 8, 2, 3), candle(hour(12, 1), 3, 4, 3, 4)];
  assert.deepEqual(daily(bars).map((b) => [b.t, b.o, b.h, b.l, b.c]), [[hour(8, 22), 5, 6, 4, 5], [hour(11, 0), 5, 9, 2, 3], [hour(12, 1), 3, 4, 3, 4]]);
  assert.deepEqual(weekly(bars).map((b) => [b.t, b.o, b.h, b.l, b.c]), [[hour(8, 22), 5, 6, 4, 5], [hour(11, 0), 5, 9, 2, 4]]);
  // Salıdan iki işlem günü önce cumadır; hafta pazartesinin işlem gününden başlar
  assert.equal(tradingDaysBefore(hour(12, 5), 2), hour(8, 0));
  assert.equal(weeksBefore(hour(13, 5), 1), hour(4, 0));
});

test('Daily FVG: dönüşün ucu bölgeye ulaşmış, giriş öte yanda değil, temas yeni; en yakın bölge seçilir', () => {
  const day = (d: number, h: number, l: number, c: number) => candle(hour(d, 0), l, h, l, c);
  // 4–6 Ocak düşüşü 90–94, 6–8 Ocak düşüşü 80–84 arasında boşluk bırakır
  const gaps = findGaps([day(4, 100, 94, 95), day(5, 95, 88, 89), day(6, 90, 84, 85), day(7, 89, 79, 80), day(8, 80, 76, 77)], 0.5, 'Daily');
  assert.deepEqual(gaps.map((g) => [g.low, g.high, g.from, g.until]), [[90, 94, hour(7, 0), Infinity], [80, 84, hour(9, 0), Infinity]]);
  const path = [candle(hour(11, 1), 77, 78, 76, 78), candle(hour(11, 2), 78, 81, 78, 81), candle(hour(11, 3), 81, 82, 79.5, 80), candle(hour(11, 4), 80, 80, 78, 78.5)];
  const at = hour(11, 5), since = hour(7, 0);
  const reach = { tip: 82, entry: 78.5, at, since };
  assert.deepEqual(zoneAt('Daily', gaps, 'SHORT', null, path, reach), { tf: 'Daily', from: hour(9, 0), high: 84, low: 80, touchedAt: hour(11, 2) });
  assert.equal(zoneAt('Daily', gaps, 'LONG', null, path, reach), null, 'öteki yön');
  assert.equal(zoneAt('Daily', gaps, 'SHORT', null, path, { ...reach, tip: 79.9 }), null, 'uç bölgeye varmadı');
  assert.equal(zoneAt('Daily', gaps, 'SHORT', null, path, { ...reach, tip: 86, entry: 85 }), null, 'giriş bölgenin üstünde: bölge tutmadı');
  assert.equal(zoneAt('Daily', gaps, 'SHORT', { price: 84.5, at }, path, reach), null, 'süpürülen seviye bölgenin ötesinde');
  assert.equal(zoneAt('Daily', gaps, 'SHORT', null, path, { ...reach, since: hour(11, 3) }), null, 'temas eski');
  // İki bölgeye de girildiyse uca en yakını
  const deep = [...path.slice(0, 3), candle(hour(11, 3.5), 82, 91, 82, 90)];
  assert.equal(zoneAt('Daily', gaps, 'SHORT', null, deep, { ...reach, tip: 91, entry: 83 })?.low, 90);
  assert.equal(entryReason([zoneAt('Daily', gaps, 'SHORT', null, path, reach)!], null), 'Daily FVG');
});

/* ---------- stratejinin adımları ve masada kalan R ---------- */
/** Kapanışlardan 5M mumlar: gövde ile fitil arasında 0.2 */
const line = (closes: number[], from = 0): Candle[] => closes.map((c, i) => { const o = i ? closes[i - 1] : c; return candle(from + i * 5 * MIN, o, Math.max(o, c) + 0.2, Math.min(o, c) - 0.2, c); });

test('Hedef: süpürülen seviyenin alınmamış karşı uçlarından en az 2R uzaktaki en yakını', () => {
  const swept = [level('AS', 'high', 100, 5), level('PD', 'high', 101, 6)];
  const all = [...swept, level('AS', 'low', 97), level('PD', 'low', 90)];
  assert.deepEqual(goalOf(swept, all, 99, 1, 10, 'SHORT'), { group: 'AS', side: 'low', price: 97 });
  assert.equal(goalOf(swept, all, 99, 2, 10, 'SHORT')?.group, 'PD', 'Asia Low 2R’den yakın');
  assert.equal(goalOf(swept, all, 99, 9, 10, 'SHORT')?.group, 'PD', 'hiçbiri 2R değil: en uzağı');
  assert.equal(goalOf(swept, all, 99, null, 10, 'SHORT')?.group, 'AS', 'stop bilinmiyor: en yakını');
  assert.equal(goalOf(swept, [...swept, level('AS', 'low', 97, 9), level('PD', 'low', 90, 20)], 99, 1, 10, 'SHORT')?.group, 'PD', 'girişten önce alınan hedef olmaz, sonra alınan olur');
  assert.equal(goalOf(swept, swept, 99, 1, 10, 'SHORT'), null, 'karşı uçların hepsi alınmış');
  // Süpürme yok (Continuation): önce Asia, 2R'den yakınsa sıradaki seviye; 2R uzakta seviye yoksa hedef bilinmez
  assert.equal(goalOf([], all, 99, 1, 10, 'SHORT')?.group, 'AS');
  assert.equal(goalOf([], all, 99, 2, 10, 'SHORT')?.group, 'PD');
  assert.equal(goalOf([], all, 99, 9, 10, 'SHORT'), null);
});

test('Dönüş onayı: ucu yapan hareketin son dibinin fitilini aşan gövde kapanışı; yeni uç onayı geçersiz kılar', () => {
  // Yükseliş 10 → 14, 12’ye geri çekilme (son dip, fitili 11.8), 16’ya tepe, düşüş
  const up = [10, 11, 12, 13, 14, 13, 12, 13, 14, 15, 16];
  const bars = line([...up, 15, 14, 13, 12, 11.9, 11.7, 11]);
  assert.equal(swingBefore(bars, 10, true), 11.8);
  assert.deepEqual(scanTurn(bars, 0, 15, true), { tip: 10, done: null }, 'gövde 11.9: fitil henüz aşılmadı');
  assert.deepEqual(scanTurn(bars, 0, 16, true), { tip: 10, done: 16 });
  const again = line([...up, 15, 14, 13, 12, 11.7, 13, 15, 17]);
  assert.deepEqual(scanTurn(again, 0, 15, true), { tip: 10, done: 15 });
  assert.deepEqual(scanTurn(again, 0, 18, true), { tip: 18, done: null });
  // Kaldığı yerden sürer; long’da aynanın öbür yanı
  assert.deepEqual(scanTurn(bars, 16, 16, true, { tip: 10, done: null }), { tip: 10, done: 16 });
  const mirror = bars.map((b) => candle(b.t, -b.o, -b.l, -b.h, -b.c));
  assert.deepEqual(scanTurn(mirror, 0, 17, false), { tip: 10, done: 16 });
  assert.equal(swingBefore(line([1, 2, 3, 4]), 3, true), null, 'dip yok');
});

test('Girişin sonu: hedef, stop ya da süre; aynı mumda önce stop', () => {
  const bars = line([10, 9, 8, 7, 6, 5]);
  assert.deepEqual(playOut(bars, 1, 10, 11, 7, true, 4), { r: 3, by: 'target', at: bars[3].t });
  assert.deepEqual(playOut(bars, 1, 10, 9.9, 7, true, 4), { r: -1, by: 'stop', at: bars[1].t });
  assert.deepEqual(playOut(bars, 1, 10, 12, 1, true, 3), { r: 1.5, by: 'time', at: bars[3].t });
  assert.equal(playOut(bars, 1, 10, 12, 1, true, 20), null, 'henüz yaşanmadı');
  assert.deepEqual(playOut([candle(0, 5, 20, 0, 5)], 0, 5, 10, 1, true, 1), { r: -1, by: 'stop', at: 0 });
});

test('Masada kalan R: erken kapama ve erken giriş, iki yönde de', () => {
  // Tepe 16 (sıra 10), son dip 12: onay 16. sırada 11.7 kapanışıyla. Sonra 4’e iner
  const fall = line([10, 11, 12, 13, 14, 13, 12, 13, 14, 15, 16, 15, 14, 13, 12, 11.9, 11.7, 10, 9, 8, 7, 6, 5, 4, 4, 4, 4, 4]);
  const base: LeftQuery = { bars: fall, entered: 11, closed: 17, entry: 15, exit: 10, stop: 17, goal: 5, short: true, turn: { tip: 10, done: null }, until: Infinity, day: 6 };
  // 15’ten girip 10’da kapattı (+2.5R), hedef 5 (+5R) geldi: 2.5R masada. Onay 11.7’de, stop 16.2: hedefe 1.5R kalırdı, girilmezdi
  const went = { r: 2.5, by: 'target', at: fall[22].t };
  assert.deepEqual(leftOn(base), { exit: went, entry: { r: -5, by: 'small', at: fall[17].t } });
  // Hedef uzaksa onay da 2R verir: hedefe gidilirdi ama daha az kazandırırdı
  const deep = line([...fall.map((b) => b.c).slice(0, 23), 3, 1, 1, 1, 1, 1]);
  assert.deepEqual(leftOn({ ...base, goal: 1, day: 8, bars: deep })?.entry, { r: Math.round(((11.7 - 1) / 4.5 - 7) * 100) / 100, by: 'target', at: fall[17].t });
  // Onayla girildiyse yalnızca çıkışa bakılır; hedefte kapandıysa ikisi de yok
  const turned = { tip: 10, done: 11 };
  assert.deepEqual(leftOn({ ...base, turn: turned }), { exit: went, entry: null });
  assert.deepEqual(leftOn({ ...base, exit: 5, closed: 22, turn: turned }), { exit: null, entry: null });
  // Kapattıktan sonra stopa döndü: 1.5R + 1R korundu; ikisi de gelmediyse gün sonundaki yer
  const back = line([...fall.map((b) => b.c).slice(0, 14), 12, 14, 16, 18]);
  assert.deepEqual(leftOn({ ...base, bars: back, closed: 14, exit: 12, turn: turned })?.exit, { r: -2.5, by: 'stop', at: back[17].t });
  assert.deepEqual(leftOn({ ...base, goal: 1, turn: turned })?.exit, { r: 3, by: 'time' });
  // Stop oldu, sonra onay geldi ve hedefe gitti: kayıp 1R ile onayın kazancı masada
  const stopped = { ...base, entry: 13, stop: 13.5, exit: 13.5, entered: 7, closed: 8, goal: 1, turn: { tip: 4, done: null }, day: 8, bars: deep };
  assert.deepEqual(leftOn(stopped), { exit: null, entry: { r: Math.round(((11.7 - 1) / 4.5 + 1) * 100) / 100, by: 'target', at: fall[17].t } });
  // Onay gün bitene kadar gelmedi: kayıp hiç yaşanmazdı
  assert.deepEqual(leftOn({ ...stopped, until: fall[14].t })?.entry, { r: 1, by: 'none' });
  assert.equal(leftOn({ ...base, bars: fall.slice(0, 19) }), null, 'devamı yaşanmadı');
});
