import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daily, dayStart, weekClose, weekly } from '../src/lib/market/history';
import { HOUR, MIN, levelName, priceRange, toBars, type Candle, type ChartLevel, type LevelGroup } from '../src/lib/market/levels';
import { endOf, goalOf, leftOn, ON_TIME, playOut, scanTurns, walk, type LeftQuery } from '../src/lib/market/model';
import { entryReason, findGaps, freshGap, gapOf, smtLevel, touchedGap, zoneAt, type Approach } from '../src/lib/market/reason';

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
  // Sebep olmasa da ucun içinde durduğu bölge bilinir: sebep elle değiştirilirse o çizilir
  assert.deepEqual(zoneAt('Daily', gaps, a, 82, hour(11, 3)), { ...box, touchedAt: hour(11, 3) });
  assert.equal(zoneAt('Daily', gaps, a, 79, hour(11, 3)), null);
  assert.deepEqual([gapOf([box], 'Daily FVG'), gapOf([box], '4H FVG'), gapOf([box], 'SMT Sweep'), gapOf([box], null)], [box, null, null, null]);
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

/** Fiyat 10'dan 14'e çıkar, 12'ye geri çekilir, 16'da (sıra 10) tepe yapar */
const UP = [10, 11, 12, 13, 14, 13, 12, 13, 14, 15, 16];
const mirrored = (bars: readonly Candle[]) => bars.map((b) => candle(b.t, -b.o, -b.l, -b.h, -b.c));
const turnAt = (bars: readonly Candle[], k: number, short = true, from = 0, blur = 0) => { const s = scanTurns(bars, from, short, blur); s.to(k); return s.turn(); };

test('5M onayı: uçtan sonraki son küçük dibin fitilini aşan gövde kapanışı; yeni uç onayı geçersiz kılar', () => {
  const bars = line([...UP, 15, 14, 13, 12, 11.9, 11.7, 11]);
  assert.deepEqual(turnAt(bars, 14), { tip: 10, done: null }, 'hiçbir dip kırılmadı');
  assert.deepEqual(turnAt(bars, 15), { tip: 10, done: { at: 15, from: 7, level: 12 } }, 'gövde, son itişin başladığı 12’nin altında');
  assert.deepEqual(turnAt(bars, 16), { tip: 10, done: { at: 16, from: 6, level: 11.8 } }, 'dibin fitili de aşıldı');
  const again = line([...UP, 15, 14, 13, 12, 11.7, 13, 15, 17]);
  assert.equal(turnAt(again, 17).done?.at, 15);
  assert.deepEqual(turnAt(again, 18), { tip: 18, done: null });
  // İki tepenin arasındaki dip de sayılır: uçtan önceki büyük dibe inmesi beklenmez
  const double = line([...UP, 15, 14.5, 15, 15.8, 15, 14.2, 14]);
  assert.deepEqual(turnAt(double, 16), { tip: 10, done: { at: 16, from: 12, level: 14.3 } });
  // Birden çok dip kırıldıysa sonuncusu yazılır; o ana kadarki ilk onayda durulabilir
  assert.deepEqual(turnAt(line([...UP, 15, 14.5, 15, 15.8, 15, 14.2, 14, 13, 12, 11.5]), 20).done, { at: 20, from: 6, level: 11.8 });
  const scan = scanTurns(double, 0, true, 0);
  assert.equal(scan.to(17, true)?.at, 16);
  assert.equal(scan.to(17, true), null);
  // Long, aynanın öbür yanı
  assert.deepEqual(turnAt(mirrored(double), 17, false), { tip: 10, done: { at: 16, from: 12, level: -14.3 } });
});

test('5M onayı: dar bölgeden sonra gelen itişte bölgenin kenarı; kaynak farkı kadar taşan uç yeni uç değildir', () => {
  // Fiyat 12 çevresinde durur, tek itişle 16'ya çıkar, bölgenin altında kapanınca onay
  const flat = [10, 11, 12, 12.1, 11.9, 12, 12.1, 14, 16];
  const bars = line([...flat, 15, 14, 13, 12.2, 11.95, 11.85]);
  assert.deepEqual(turnAt(bars, 13).done, null);
  assert.deepEqual(turnAt(bars, 14).done?.level, 11.9);
  // Uç 16.2'de; 16.25'lik fitil iki kaynağın farkıdır, 16.5 yeni uçtur
  const after = (h: number) => { const b = line([...flat, 15, 14, 13, 11.5, 15]); b[13].h = h; return turnAt(b, 13, true, 0, 0.1); };
  assert.equal(after(16.25).done?.at, 12);
  assert.deepEqual(after(16.5), { tip: 13, done: null });
  // Uçta, geri çekilmeden dönen fiyat henüz onay vermemiştir
  assert.equal(turnAt(line([10, 11, 12, 13, 14, 15, 14.5]), 6).done, null);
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

/** Tepe 16 (sıra 10, fitil 16.2), onay 16. sıranın kapanışında 11.7'de */
const DOWN = [...UP, 15, 14, 13, 12, 12, 11.7];
const r2 = (v: number) => Math.round(v * 100) / 100;
/** `bars` giriş mumuna kadar taranmış soru */
const ask = (bars: Candle[], q: Partial<LeftQuery> & Pick<LeftQuery, 'entered' | 'closed' | 'entry' | 'exit' | 'stop' | 'goal'>): LeftQuery => {
  const scan = scanTurns(bars, 0, true, 0);
  scan.to(q.entered);
  return { bars, at: bars[q.entered].t, short: true, scan, from: 0, until: Infinity, close: Infinity, ...q };
};

test('Masada kalan R: hedefe tutmak ve onayı beklemek, gerçek sonuca göre', () => {
  const fall = line([...DOWN, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 1, 1]);
  // 15'ten girdi (onay henüz yok), 10'da kapattı: 2.5R. Hedef 5 (5R) geldi: 2.5R masada
  const base = { entered: 11, closed: 17, entry: 15, exit: 10, stop: 17, goal: 5 };
  const went = { r: 2.5, by: 'target', at: fall[22].t };
  const one = leftOn(ask(fall, base));
  assert.deepEqual(one.exit, went);
  // Onay 11.7'de, stop 16.2'de: hedefe 1.5R kalmıştı, işlem açılmazdı. Kaybettiği hedefteki 5R değil, aldığı 2.5R olurdu
  assert.deepEqual(one.entry, { r: -2.5, by: 'small', at: fall[17].t, model: 0 });
  assert.equal(one.late, null);
  // Hedef uzaksa onayda girilirdi. Kendi işlemi elle kapandığından o da aynı yerde kapanır: yalnızca girişin farkı kalır
  const deep = leftOn(ask(fall, { ...base, goal: 1 }));
  assert.deepEqual(deep.entry, { r: r2((11.7 - 10) / 4.5 - 2.5), by: 'own', at: fall[17].t, model: r2((11.7 - 1) / 4.5) });
  // Onaydan önce kapattıysa onaydaki giriş hedefe kadar tutulur
  assert.deepEqual(leftOn(ask(fall, { ...base, goal: 1, closed: 13, exit: 13 })).entry, { r: r2((11.7 - 1) / 4.5 - 1), by: 'target', at: fall[17].t, model: r2((11.7 - 1) / 4.5) });
  // Hedefte kapandı: tutacak bir şey yok
  assert.equal(leftOn(ask(fall, { ...base, exit: 5, closed: 22 })).exit, null);
  // Süpürme de bölge de yoksa onay aranmaz
  assert.deepEqual(leftOn(ask(fall, { ...base, scan: null })), { exit: went, entry: null, late: null });
});

test('Masada kalan R: kapattıktan sonra stopa dönen işlemde masada bir şey kalmaz', () => {
  // 1.5R'de kapattı, fiyat hedefe varmadan stopa döndü. Onay kapanıştan sonra geldi, orada hedefe 2R yoktu
  const back = line([...DOWN, 12, 14, 17.5, 18, 18]);
  const x = leftOn(ask(back, { entered: 11, closed: 14, entry: 15, exit: 12, stop: 17, goal: 6 }));
  assert.deepEqual(x.exit, { r: -2.5, by: 'stop', at: back[19].t });
  assert.deepEqual(x.entry, { r: -1.5, by: 'small', at: back[17].t, model: 0 }, 'beklemek 1.5R kaybettirirdi');
  // Hafta kapanana kadar ikisi de gelmediyse o anki yeri
  const calm = line([...DOWN, 11, 11, 11, 11]);
  const time = leftOn(ask(calm, { entered: 11, closed: 14, entry: 15, exit: 12, stop: 17, goal: 6, close: calm[19].t }));
  assert.deepEqual(time.exit, { r: 0.5, by: 'time' });
  // Sonu yaşanmadı: satır boş, bekliyor
  assert.deepEqual(leftOn(ask(calm, { entered: 11, closed: 14, entry: 15, exit: 12, stop: 17, goal: 6 })), { exit: null, entry: { r: -1.5, by: 'small', at: calm[17].t, model: 0 }, late: null, wait: true });
});

test('Masada kalan R: stop olan işlemde beklemenin sonucu', () => {
  const fall = line([...DOWN, 10, 8, 6, 4, 2, 1, 1]);
  const stopped = { entered: 7, closed: 9, entry: 13, exit: 14.5, stop: 14.5, goal: 1 };
  // Tepeden önce girip stop oldu; tepe ve onay sonra geldi, o giriş hedefe gitti: kaybı ve kaçan kazancı birlikte
  assert.deepEqual(leftOn(ask(fall, stopped)), { exit: null, entry: { r: r2((11.7 - 1) / 4.5 + 1), by: 'target', at: fall[17].t, model: r2((11.7 - 1) / 4.5) }, late: null });
  // Onay gün bitene kadar gelmedi: işlem açılmaz, 1R kaybedilmezdi
  assert.deepEqual(leftOn(ask(fall, { ...stopped, until: fall[14].t })).entry, { r: 1, by: 'none', model: 0 });
});

test('Geç giriş: son onayda girilseydi; onaydan sonraki ilk on beş dakika geç sayılmaz', () => {
  const fall = line([...DOWN, 10, 11, 9, 8, 7, 6, 5, 4, 3, 2, 1, 1, 1, 1]);
  // 21. sırada 7'den girdi, stop 11.3, hedef 1'e tuttu: 6 / 4.3. Son onay 19. sırada, 10'daki dibin altında 9'da
  const own = { entered: 21, closed: 27, entry: 7, exit: 1, stop: 11.3, goal: 1 };
  const last = fall[19];
  const x = leftOn(ask(fall, { ...own, at: last.t + 5 * MIN + ON_TIME + 1 }));
  assert.equal(x.exit, null);
  // Orada stop 16.2'de, hedefe 1.1R kalmıştı: işlem açılmazdı
  assert.deepEqual(x.late, { r: r2(-6 / 4.3), by: 'small', at: last.t + 5 * MIN, model: 0 });
  assert.equal(leftOn(ask(fall, { ...own, at: last.t + 5 * MIN + ON_TIME })).late, null);
  // Hedef uzaksa o giriş işlemle aynı yerde kapanır
  const far = line([...DOWN, 10, 11, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, -2, -4, -6]);
  const y = leftOn(ask(far, { ...own, goal: -6, closed: 25, exit: 3, at: last.t + 5 * MIN + ON_TIME + 1 }));
  assert.deepEqual(y.late, { r: r2((9 - 3) / 7.2 - 4 / 4.3), by: 'own', at: last.t + 5 * MIN, model: r2(15 / 7.2) });
  assert.deepEqual(y.exit, { r: r2((7 + 6) / 4.3 - 4 / 4.3), by: 'target', at: far[31].t });
});

test('Çıkış kuralları: stop yerinde, 1R sonrası girişte, 1R’de yarısı', () => {
  // 100'den long, stop 99. Yol: 101.5'e çıkar, 99.8'e döner, sonra 103'e gider. Hafta 300 mum sonra kapanır
  const week = (prices: number[]) => line([100, ...prices, ...Array.from({ length: 300 }, () => prices[prices.length - 1])]);
  const until = 300 * 5 * MIN;
  const at = (prices: number[], o = {}) => walk({ bars: week(prices), entered: 0, entry: 100, stop: 99, short: false, until, ...o })!;
  const back = at([101, 101.3, 100.1, 101, 102.7]);
  assert.deepEqual(back, { best: 2.9, end: 2.7, back: 1.5 });
  assert.deepEqual([1, 1.5, 2, 3].map((t) => endOf(back, t)), [1, 1.5, 2, 2.7]);
  assert.deepEqual([1, 1.5, 2, 3].map((t) => endOf(back, t, 'be')), [1, 1.5, 0, 0]);
  assert.deepEqual([1, 1.5, 2, 3].map((t) => endOf(back, t, 'half')), [1, 1.25, 0.5, 0.5]);
  // En uzak hedef görülünce iz sürülmez: sonrası beklenmez
  assert.deepEqual(walk({ bars: line([100, 101, 102, 103]), entered: 0, entry: 100, stop: 99, short: false, until }), { best: 3.2, end: null, back: null });
  assert.equal(walk({ bars: line([100, 101, 102, 103]), entered: 0, entry: 100, stop: 99, short: false, until }, 5), null, 'hedef 5R: henüz yaşanmadı');
  // 1R'yi görüp stop olan: kural kurtarır
  const lost = at([101, 100, 98.5]);
  assert.deepEqual([endOf(lost, 2), endOf(lost, 2, 'be'), endOf(lost, 2, 'half')], [-1, 0, 0.5]);
  // 1R'yi hiç görmeyen: üçü de aynı
  const never = at([100.5, 98.5]);
  assert.deepEqual([endOf(never, 2), endOf(never, 2, 'be'), endOf(never, 2, 'half')], [-1, -1, -1]);
  // Ne hedef ne stop: hafta kapanırken durduğu yer; yarısı 1R'de kapanmıştır
  const open = at([101.2, 100.6]);
  assert.deepEqual([endOf(open, 3), endOf(open, 3, 'be'), endOf(open, 3, 'half')], [0.6, 0.6, 0.8]);
  // 1R mumunun kendi içinde dönüş sayılmaz; aynı mumda stop ile uç varsa önce stop
  assert.equal(walk({ bars: [candle(0, 100, 100, 100, 100), candle(1, 100, 101.2, 99.9, 101), ...line(Array.from({ length: 300 }, () => 103))], entered: 0, entry: 100, stop: 99, short: false, until })!.back, null);
  assert.deepEqual(walk({ bars: [candle(0, 100, 100, 100, 100), candle(1, 100, 103, 98, 101)], entered: 0, entry: 100, stop: 99, short: false, until }), { best: 0, end: null, back: null });
  assert.equal(walk({ bars: week([101]).slice(0, 200), entered: 0, entry: 100, stop: 99, short: false, until }), null, 'hafta bitmedi');
  // Platformda hâlâ açıkken görünen stop sayılmaz; stop olduğu bilinen işlem o kapanışta biter
  const bars = week([98.9, 101, 102.5]);
  assert.equal(walk({ bars, entered: 0, entry: 100, stop: 99, short: false, until, out: bars[3].t + 6 * MIN })!.best, 2.7);
  assert.deepEqual(walk({ bars: week([99.3, 102]), entered: 0, entry: 100, stop: 99, short: false, until, out: 11 * MIN, stopped: true }), { best: 0.2, end: null, back: null });
});
