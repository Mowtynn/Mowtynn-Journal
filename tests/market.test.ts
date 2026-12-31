import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daily, dayStart, weekClose, weekly } from '../src/lib/market/history';
import { HOUR, MIN, levelName, priceRange, toBars, type Candle, type ChartLevel, type LevelGroup } from '../src/lib/market/levels';
import { endOf, goalOf, kindOf, leftOn, playOut, sweptLevels, unsure, walk, type GoalQuery, type KindQuery, type LeftQuery } from '../src/lib/market/model';
import { entryReason, findGaps, freshGap, smtLevel, touchedGap, type Approach } from '../src/lib/market/reason';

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
  const a: Approach = { side: 'SHORT', at: entered, entry: 1.0838, leg: 0, swept, slack: 0, over: 9 };
  const touched = touchedGap(gaps, a, [c(0, 1.0837, 1.083), c(2, 1.0839, 1.0835), c(4, 1.0842, 1.0837)]);
  assert.deepEqual([touched?.low, touched?.touchedAt], [1.084, t + 20 * MIN]);
  // Temas girişten sonraysa ya da boşluk girişe kadar bozulduysa sayılmaz
  assert.equal(touchedGap(gaps, a, [c(9, 1.0842, 1.0837)]), null);
  assert.equal(touchedGap([{ ...gaps[0], until: entered }], a, [c(4, 1.0842, 1.0837)]), null);
  // Süpürme yoksa (trend yönünde geri çekilme) son 12 saatteki temas yeter
  const plain = { ...a, swept: null };
  assert.equal(touchedGap(gaps, plain, [c(4, 1.0842, 1.0837)])?.low, 1.084);
  assert.equal(touchedGap(gaps, { ...plain, at: entered + 13 * HOUR }, [c(4, 1.0842, 1.0837)]), null);
  // Kenara aracı kurum farkı kadar yaklaşan değmiştir; bölgenin öte yanında kalan giriş ondan değildir
  assert.equal(touchedGap(gaps, plain, [c(4, 1.08394, 1.0837)]), null);
  assert.equal(touchedGap(gaps, { ...plain, slack: 0.0001 }, [c(4, 1.08394, 1.0837)])?.low, 1.084);
  assert.equal(touchedGap(gaps, { ...plain, entry: 1.0849 }, [c(4, 1.0852, 1.0842)]), null);
  // Bölgeyi geçip giden fiyat geri dönse de dönüş oradan değildir
  assert.equal(touchedGap(gaps, plain, [c(4, 1.0858, 1.0837)])?.low, 1.084);
  assert.equal(touchedGap(gaps, { ...plain, over: 0.001 }, [c(4, 1.0858, 1.0837)]), null);

  const own = [level('AS', 'high', 1.0838, t + 10 * MIN)];
  // DXY ters gider: euro tepeyi alırken DXY dibini almalıydı
  const missed = smtLevel(own, [level('AS', 'low', 106, null)], true, 'SHORT', entered);
  assert.equal(missed?.group, 'AS');
  assert.equal(smtLevel(own, [level('AS', 'low', 106, t + 20 * MIN)], true, 'SHORT', entered), null, '10 dakika geç alınan eş alınmış sayılır');
  assert.equal(smtLevel(own, [level('AS', 'high', 30, null)], false, 'SHORT', entered)?.group, 'AS', 'altın ile gümüş aynı yöne bakar');
  assert.equal(entryReason(touched, missed), '4H FVG');
  assert.equal(entryReason(null, missed), 'SMT Sweep');
  assert.equal(entryReason(null, null), null);
});

test('4H FVG: stopun koruduğu harekette değilen bölge, daha önce geçilen üstteki bölgeden önce gelir', () => {
  const t = 10 * H4;
  const gaps = [{ side: 'SHORT' as const, low: 100, high: 102, from: 0, until: Infinity }, { side: 'SHORT' as const, low: 96, high: 98, from: 0, until: Infinity }];
  const c = (i: number, h: number) => candle(t + i * 5 * MIN, h - 1, h, h - 1, h - 0.5);
  // Önce üst bölge, sonra düşüş; ikinci tepe alttaki bölgeden. Stop ikinci tepenin üstünde
  const path = [c(0, 101), c(1, 97), c(2, 95), c(3, 97.5), c(4, 95)];
  const a: Approach = { side: 'SHORT', at: t + 22 * MIN, entry: 94.5, leg: 0, swept: null, slack: 0, over: 9 };
  assert.equal(touchedGap(gaps, a, path)?.low, 100);
  assert.equal(touchedGap(gaps, { ...a, leg: t + 5 * MIN }, path)?.low, 96);
  assert.equal(touchedGap(gaps.slice(0, 1), { ...a, leg: t + 5 * MIN }, path)?.low, 100, 'harekette bölge yoksa önceki temas kalır');
});

/* ---------- Daily ve Weekly FVG ---------- */
/** İşlem gününün (17:00) başından `n` saat sonra; 4 Ocak 2027 Pazartesi 1. gün */
const hour = (day: number, h: number) => dayStart(`2027-01-${String(day).padStart(2, '0')}`) + h * HOUR;

test('Daily ve Weekly mumlar 17:00’den toplanır', () => {
  const bars = [candle(hour(8, 22), 5, 6, 4, 5), candle(hour(11, 0), 5, 9, 5, 8), candle(hour(11, 23), 8, 8, 2, 3), candle(hour(12, 1), 3, 4, 3, 4)];
  assert.deepEqual(daily(bars).map((b) => [b.t, b.o, b.h, b.l, b.c]), [[hour(8, 22), 5, 6, 4, 5], [hour(11, 0), 5, 9, 2, 3], [hour(12, 1), 3, 4, 3, 4]]);
  assert.deepEqual(weekly(bars).map((b) => [b.t, b.o, b.h, b.l, b.c]), [[hour(8, 22), 5, 6, 4, 5], [hour(11, 0), 5, 9, 2, 4]]);
});

test('Daily FVG: yalnızca o harekette dışarıdan girilen ve ilk kez bu kadar derine gidilen bölge sebeptir', () => {
  const day = (d: number, h: number, l: number, c: number) => candle(hour(d, 0), l, h, l, c);
  // 4–6 Ocak düşüşü 90–94, 6–8 Ocak düşüşü 80–84 arasında boşluk bırakır
  const gaps = findGaps([day(4, 100, 94, 95), day(5, 95, 88, 89), day(6, 90, 84, 85), day(7, 89, 79, 80), day(8, 80, 76, 77)], 0.5, 'Daily');
  assert.deepEqual(gaps.map((g) => [g.low, g.high, g.from, g.until]), [[90, 94, hour(7, 0), Infinity], [80, 84, hour(9, 0), Infinity]]);
  const path = [candle(hour(11, 1), 77, 78, 76, 78), candle(hour(11, 2), 78, 81, 78, 81), candle(hour(11, 3), 81, 82, 79.5, 80), candle(hour(11, 4), 79, 79, 78, 78.5)];
  const a: Approach = { side: 'SHORT', at: hour(11, 5), entry: 78.5, leg: 0, swept: null, slack: 0, over: 9 };
  const box = { tf: 'Daily', from: hour(9, 0), high: 84, low: 80, touchedAt: hour(11, 2) } as const;
  assert.deepEqual(freshGap('Daily', gaps, a, path), box);
  assert.equal(freshGap('Daily', gaps, { ...a, side: 'LONG' }, path), null, 'öteki yön');
  assert.equal(freshGap('Daily', gaps, a, path.map((c) => ({ ...c, h: Math.min(c.h, 79.9), l: Math.min(c.l, 79) }))), null, 'uç bölgeye varmadı');
  assert.equal(freshGap('Daily', gaps, { ...a, entry: 85 }, path), null, 'giriş bölgenin üstünde: bölge tutmadı');
  // Bölgenin bu derinliğine daha önce gidilmiş: fiyat içinde geziyor, dönüşün sebebi o değil
  assert.equal(freshGap('Daily', gaps, a, [candle(hour(9, 3), 78, 82.5, 78, 79), ...path]), null);
  assert.equal(freshGap('Daily', gaps, a, [candle(hour(9, 3), 78, 81, 78, 79), ...path])?.low, 80, 'daha sığ değinildiyse derini yenidir');
  // Dünden beri içinde duran fiyat
  assert.equal(freshGap('Daily', gaps, { ...a, at: hour(11, 22), entry: 80.5 }, [...path.slice(0, 2), ...[12, 16, 21].map((h) => candle(hour(11, h), 81, 81.5, 80.2, 81))]), null, 'temas eski');
  // İki bölgeye de girildiyse uca en yakını
  const deep = [...path.slice(0, 3), candle(hour(11, 3.5), 82, 91, 82, 90)];
  assert.equal(freshGap('Daily', gaps, { ...a, entry: 83 }, deep)?.low, 90);
  assert.equal(entryReason(freshGap('Daily', gaps, a, path), null), 'Daily FVG');
});

/* ---------- stratejinin adımları ve masada kalan R ---------- */
/** Kapanışlardan 5M mumlar: gövde ile fitil arasında 0.2 */
const line = (closes: number[], from = 0): Candle[] => closes.map((c, i) => { const o = i ? closes[i - 1] : c; return candle(from + i * 5 * MIN, o, Math.max(o, c) + 0.2, Math.min(o, c) - 0.2, c); });

test('Referans hedef: Asia, CRT, önceki gün, hafta, ay sırasıyla en az 2R uzaktaki ilk alınmamış seviye', () => {
  // İşlem günü 0'da (17:00) başlar: Asia 7. saatte, CRT 12. saatte seviye olur, CRT 20. saatte silinir
  const H = 3_600_000;
  const swept = [level('AS', 'high', 100, 8 * H), level('PD', 'high', 101, 9 * H)];
  const q: GoalQuery = { swept, levels: [...swept, level('AS', 'low', 97), level('PD', 'low', 90)], entry: 99, risk: 1, at: 10 * H, candle: 10 * H, today: 0, side: 'SHORT' };
  const group = (more: Partial<GoalQuery>) => goalOf({ ...q, ...more })?.group ?? null;
  assert.deepEqual(goalOf(q), { group: 'AS', side: 'low', price: 97 });
  assert.equal(group({ risk: 1.0005 }), 'PD', '1.999R yetmez, tam 2R yeter');
  assert.equal(group({ risk: 1.1 }), 'PD', 'Asia Low 2R’den yakın');
  assert.equal(group({ risk: null }), 'AS', 'stop bilinmiyor: sıradaki ilk');
  assert.equal(group({ levels: [...swept, level('AS', 'low', 97, 9 * H), level('PD', 'low', 90, 20 * H)] }), 'PD', 'girişten önce alınan hedef olmaz, sonra alınan olur');
  assert.equal(group({ levels: swept }), null, 'önünde duran seviye yok');
  // Sıra süpürülen seviyeye bakmaz: yalnızca CRT High alındıysa da önce Asia Low, o yoksa CRT Low, 2R değilse sıradaki likidite
  const crt = level('CRT', 'high', 100, 12.5 * H);
  const late = { swept: [crt], at: 14 * H };
  const lows = [level('CRT', 'low', 96.5), level('AS', 'low', 96), level('PM', 'low', 80), level('PW', 'low', 93)];
  assert.equal(group({ ...late, levels: [crt, ...lows] }), 'AS');
  assert.equal(group({ ...late, levels: [crt, lows[0], ...lows.slice(2)] }), 'CRT');
  assert.equal(group({ ...late, levels: [crt, ...lows], risk: 2 }), 'PW');
  // Hiçbiri 2R değil: süpürülen seviyelerin duran karşı uçlarından en uzağı; süpürme yoksa hedef bilinmez
  assert.equal(group({ risk: 9 }), 'PD');
  assert.equal(group({ swept: [swept[0]], risk: 9 }), 'AS');
  assert.equal(group({ swept: [], risk: 1 }), 'AS');
  assert.equal(group({ swept: [], risk: 9 }), null);
  // Girişten sonra oluşacak uç hedef olmaz: fiyat onu kendisi yapar. CRT 13:00'te silinir
  const open = [level('AS', 'low', 96), level('CRT', 'low', 95), level('PD', 'low', 90)];
  assert.deepEqual([4, 8].map((h) => group({ swept: [], levels: open, at: h * H })), ['PD', 'AS']);
  const noAsia = [{ ...open[1], until: 20 * H }, open[2]];
  assert.deepEqual([11, 12, 19, 20].map((h) => group({ swept: [], levels: noAsia, at: h * H })), ['PD', 'CRT', 'CRT', 'PD']);
  // Karşı ucu duran süpürme, hedef başka seviye olsa da bilinir
  const seen = (more: Partial<GoalQuery>, over = 1) => sweptLevels({ ...q, ...more }, () => over, 0.1).map((x) => [x.group, x.open, x.doubt ?? '']);
  assert.deepEqual(seen({}), [['AS', true, ''], ['PD', true, '']]);
  assert.deepEqual(seen({ swept: [swept[0]], levels: [level('AS', 'low', 97, 9 * H), level('PD', 'low', 90)] }), [['AS', false, '']]);
  // Yalnızca değmek süpürmek değildir; giriş mumunda alınanın girişten önce olduğu bilinmez
  assert.deepEqual([seen({}, 0)[0], seen({}, 0.1)[0], seen({}, 0.11)[0]], [['AS', true, 'edge'], ['AS', true, 'edge'], ['AS', true, '']]);
  assert.deepEqual(seen({ candle: 9 * H }), [['AS', true, ''], ['PD', true, 'order']]);
  assert.equal(goalOf({ ...q, side: 'LONG', swept: [], entry: 99, levels: [level('PW', 'high', 103), level('PD', 'high', 102)] })?.group, 'PD', 'long yönünde üst uçlar');
});

test('Haftanın kapanışı cuma 16:00; ondan sonra açılan işlemde 17:00', () => {
  const friday = (h: number) => Date.UTC(2027, 0, 15, h + 5);
  assert.equal(weekClose(hour(11, 3)), friday(16));
  assert.equal(weekClose(friday(15.5)), friday(16));
  assert.equal(weekClose(friday(16)), friday(17));
  assert.equal(weekClose(hour(18, 1)), friday(16) + 7 * 24 * HOUR, 'pazar akşamı yeni haftadır');
});

test('Girişin sonu: hedef, stop ya da haftanın kapanışı; aynı mumda önce stop', () => {
  const bars = line([10, 9, 8, 7, 6, 5]);
  assert.deepEqual(playOut(bars, 1, 10, 11, 7, true, Infinity), { r: 3, by: 'target', at: bars[3].t });
  assert.deepEqual(playOut(bars, 1, 10, 9.9, 7, true, Infinity), { r: -1, by: 'stop', at: bars[1].t });
  assert.deepEqual(playOut(bars, 1, 10, 12, 1, true, bars[4].t), { r: 1.5, by: 'time', at: bars[4].t }, 'kapanıştan önceki son fiyat');
  assert.equal(playOut(bars, 1, 10, 12, 1, true, Infinity), null, 'henüz yaşanmadı');
  assert.deepEqual(playOut([candle(0, 5, 20, 0, 5)], 0, 5, 10, 1, true, Infinity), { r: -1, by: 'stop', at: 0 });
});

const ask = (bars: Candle[], q: Pick<LeftQuery, 'closed' | 'exit'> & Partial<LeftQuery>): LeftQuery => ({ bars, out: bars[q.closed].t + MIN, entry: 15, stop: 17, goal: 5, short: true, close: Infinity, ...q });

test('Masada kalan R: hedeften önce kapanan işlem hedefe kadar tutulsaydı', () => {
  // 15'ten short, stop 17. 10'da kapattı (2.5R), hedef 5 (5R) sonra geldi
  const fall = line([15, 14, 12, 10, 9, 8, 6, 5, 4]);
  assert.deepEqual(leftOn(ask(fall, { closed: 3, exit: 10 })), { exit: { r: 2.5, by: 'target', at: fall[7].t } });
  // Kapattıktan sonra stopa döndü: erken kapamak 2.5R korudu
  const back = line([15, 13, 12, 14, 17.5, 18]);
  assert.deepEqual(leftOn(ask(back, { closed: 2, exit: 12 })), { exit: { r: -2.5, by: 'stop', at: back[4].t } });
  // Hafta kapanana kadar ikisi de gelmediyse o anki yeri; sonu yaşanmadıysa bekler
  const calm = line([15, 13, 12, 11, 11, 11]);
  assert.deepEqual(leftOn(ask(calm, { closed: 2, exit: 12, close: calm[5].t })), { exit: { r: 0.5, by: 'time' } });
  assert.deepEqual(leftOn(ask(calm, { closed: 2, exit: 12 })), { exit: null, wait: true });
  // Stop olan işlemde söylenecek bir şey yok
  assert.deepEqual(leftOn(ask(back, { closed: 4, exit: 17 })), { exit: null });
});

test('Hedefte kapanan işlemin sonrası: en uzak yer, oraya varılan an ve sonu; hafta kapanınca biter', () => {
  // 5'te kapattı (5R). 2'ye indi (6.6R, fitille), sonra stopun üstüne çıktı; ondan sonraki dip sayılmaz
  const run = line([15, 9, 5, 4, 2, 6, 12, 18, 0]);
  assert.deepEqual(leftOn(ask(run, { closed: 2, exit: 5 })), { exit: null, later: { best: 6.6, at: run[4].t, end: null } });
  // Haftanın kapanışında durduğu yer
  assert.deepEqual(leftOn(ask(run, { closed: 2, exit: 5, close: run[6].t })).later, { best: 6.6, at: run[4].t, end: 4.5 });
  // Haftası bitmediyse şimdiye kadarı
  assert.deepEqual(leftOn(ask(run.slice(0, 5), { closed: 2, exit: 5 })).later, { best: 6.6, at: run[4].t, end: 6.5, open: true });
  // Daha ileri gitmedi: en uzak yer çıkışın kendisidir
  const up = line([15, 9, 4.8, 6, 8, 18]).map((b, i) => (i === 3 ? { ...b, l: 5 } : b));
  assert.deepEqual(leftOn(ask(up, { closed: 2, exit: 5 })).later, { best: 5, at: up[2].t + MIN, end: null });
  // Hedefi bilinmeyen işlemde de sonrası yazılır; long'da ayna
  const gone = run.map((b) => candle(b.t, -b.o, -b.l, -b.h, -b.c));
  assert.deepEqual(leftOn(ask(gone, { closed: 2, entry: -15, stop: -17, exit: -8, goal: null, short: false })).later, { best: 6.6, at: run[4].t, end: null });
});

test('İşlem Tipi: dönüşün ucu, Asia’nın alınan ucu, alınmamış karşı uç, Asia’nın içi; sırayla', () => {
  const today = 1000 * HOUR;
  const at = today + 16 * HOUR; // 09:00
  const early = today + 9 * HOUR;
  const asia = (high: number | null, low: number | null) => [level('AS', 'high', 110, high), level('AS', 'low', 100, low)];
  const ask = ({ tip = 106, tipAt = at - HOUR, ...q }: Partial<KindQuery> & { tip?: number; tipAt?: number }) => kindOf({ levels: asia(null, null), side: 'SHORT', at, entry: 105, today, leg: [candle(tipAt, 105, Math.max(105, tip), Math.min(105, tip), 105)], blur: 0.1, ...q });
  assert.equal(ask({ levels: asia(early, null), tip: 112 }), 'Reversal', 'dönüşün ucu Asia High’ı aldı');
  assert.equal(ask({ levels: asia(null, null), tip: 109.95 }), 'Reversal', 'iki kaynağın farkı kadar kalan uç almış sayılır');
  assert.equal(ask({ levels: asia(null, early) }), 'Continuation', 'Asia’nın alınmış ucuna doğru');
  assert.equal(ask({ levels: asia(early, early) }), 'Continuation', 'iki uç da alınmış, bu hareket hiçbirini almadı');
  assert.equal(ask({ levels: asia(early, early), tip: 111 }), 'Reversal', 'ama uç yine tepenin ötesindeyse dönüştür');
  assert.equal(ask({ levels: asia(early, null) }), 'Reversal', 'geç giriş: karşı uç duruyor');
  assert.equal(ask({}), 'Continuation', 'uç alınmadan Asia’nın içinden');
  assert.equal(ask({ entry: 95, tip: 96 }), null, 'Asia’nın dışında, alınmış uç yok');
  assert.equal(ask({ tip: 110, tipAt: today + 5 * HOUR }), 'Continuation', 'tepeyi yapan mum onu almış sayılmaz');
  // Long, aynanın öbür yanı
  assert.equal(ask({ levels: asia(null, early), side: 'LONG', tip: 98 }), 'Reversal');
  assert.equal(ask({ levels: asia(early, null), side: 'LONG', tip: 104 }), 'Continuation');
  // Girişten sonra alınan seviye sayılmaz; önceki günlerde alınmış haftalık tepe artık seviye değildir
  assert.equal(ask({ levels: asia(null, at + HOUR) }), 'Continuation');
  assert.equal(ask({ levels: [...asia(null, null), level('PW', 'high', 105, today - HOUR)] }), 'Continuation');
  // Asia bitmeden: seviyesi yoktur; önceki günün tepesini aldıysa dönüş, almadıysa bilinmez
  const evening = { at: today + 4 * HOUR, tipAt: today + 3 * HOUR, levels: [...asia(null, null), level('PD', 'high', 120), level('PD', 'low', 90)] };
  assert.deepEqual([ask(evening), ask({ ...evening, tip: 121 })], [null, 'Reversal']);
});

test('Çıkış kuralları: stop yerinde, 1R sonrası girişte, 1R’de yarısı', () => {
  // 100'den long, stop 99. Yol: 101.5'e çıkar, 99.8'e döner, sonra 103'e gider. Hafta 300 mum sonra kapanır
  const week = (prices: number[]) => line([100, ...prices, ...Array.from({ length: 300 }, () => prices[prices.length - 1])]);
  const until = 300 * 5 * MIN;
  const at = (prices: number[], o = {}) => walk({ bars: week(prices), entered: 0, entry: 100, stop: 99, short: false, until, ...o })!;
  /** Yol yuvarlanmadan döner; yazıda iki ondalık */
  const neat = (p: ReturnType<typeof walk>) => { const two = (v: number | null) => v && Math.round(v * 100) / 100; return p && { best: two(p.best), end: two(p.end), back: two(p.back) }; };
  const back = at([101, 101.3, 100.1, 101, 102.7]);
  assert.deepEqual(neat(back), { best: 2.9, end: 2.7, back: 1.5 });
  assert.deepEqual([1, 1.5, 2, 3].map((t) => Math.round(endOf(back, t) * 100) / 100), [1, 1.5, 2, 2.7]);
  assert.deepEqual([1, 1.5, 2, 3].map((t) => endOf(back, t, 'be')), [1, 1.5, 0, 0]);
  assert.deepEqual([1, 1.5, 2, 3].map((t) => endOf(back, t, 'half')), [1, 1.25, 0.5, 0.5]);
  // En uzak hedef görülünce iz sürülmez: sonrası beklenmez
  assert.deepEqual(neat(walk({ bars: line([100, 101, 102, 103]), entered: 0, entry: 100, stop: 99, short: false, until })), { best: 3.2, end: null, back: null });
  assert.equal(walk({ bars: line([100, 101, 102, 103]), entered: 0, entry: 100, stop: 99, short: false, until }, 5), null, 'hedef 5R: henüz yaşanmadı');
  // 1R'yi görüp stop olan: kural kurtarır
  const lost = at([101, 100, 98.5]);
  assert.deepEqual([endOf(lost, 2), endOf(lost, 2, 'be'), endOf(lost, 2, 'half')], [-1, 0, 0.5]);
  // 1R'yi hiç görmeyen: üçü de aynı
  const never = at([100.5, 98.5]);
  assert.deepEqual([endOf(never, 2), endOf(never, 2, 'be'), endOf(never, 2, 'half')], [-1, -1, -1]);
  // Ne hedef ne stop: hafta kapanırken durduğu yer; yarısı 1R'de kapanmıştır
  const open = at([101.2, 100.6]);
  assert.deepEqual([endOf(open, 3), endOf(open, 3, 'be'), endOf(open, 3, 'half')].map((r) => Math.round(r * 100) / 100), [0.6, 0.6, 0.8]);
  // 1R mumunun kendi içinde dönüş sayılmaz; aynı mumda stop ile uç varsa önce stop
  assert.equal(walk({ bars: [candle(0, 100, 100, 100, 100), candle(1, 100, 101.2, 99.9, 101), ...line(Array.from({ length: 300 }, () => 103))], entered: 0, entry: 100, stop: 99, short: false, until })!.back, null);
  // Hedef o mumda görüldüyse sıra bilinmez: 3R'ye kadarı belirsiz, ötesi stoptur
  const clash = walk({ bars: [candle(0, 100, 100, 100, 100), candle(1, 100, 103, 98, 101)], entered: 0, entry: 100, stop: 99, short: false, until })!;
  assert.deepEqual([neat(clash), clash.stopHigh, unsure(clash, 2), unsure(clash, 3.5)], [{ best: 0, end: null, back: null }, 3, true, false]);
  assert.equal(walk({ bars: week([101]).slice(0, 200), entered: 0, entry: 100, stop: 99, short: false, until }), null, 'hafta bitmedi');
  // Platformda hâlâ açıkken görünen stop sayılmaz; stop olduğu bilinen işlem o kapanışta biter
  const bars = week([98.9, 101, 102.5]);
  assert.equal(neat(walk({ bars, entered: 0, entry: 100, stop: 99, short: false, until, out: bars[3].t + 6 * MIN }))!.best, 2.7);
  assert.deepEqual(neat(walk({ bars: week([99.3, 102]), entered: 0, entry: 100, stop: 99, short: false, until, out: 11 * MIN, stopped: true })), { best: 0.2, end: null, back: null });
});
