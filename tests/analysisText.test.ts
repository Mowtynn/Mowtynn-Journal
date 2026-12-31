import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement, type ComponentProps, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Trade } from '../src/types';
import { ChallengeSimulator } from '../src/components/analysis/ChallengeSimulator';
import { CoverageNote } from '../src/components/deepAnalysis/CoverageNote';
import { DayCard } from '../src/components/deepAnalysis/DayCard';
import { DirectionCard } from '../src/components/deepAnalysis/DirectionCard';
import { DrawdownMetric } from '../src/components/deepAnalysis/DrawdownMetric';
import { RecentPanel } from '../src/components/deepAnalysis/RecentPanel';
import { inCloseOrder } from '../src/lib/closeOrder';
import type { AfterStop } from '../src/lib/market/afterStop';
import { daysFromTrades, passRange } from '../src/lib/challengeSim';
import { formatR } from '../src/lib/format';
import type { Recovery } from '../src/lib/recovery';
import { ExitCard } from '../src/components/deepAnalysis/ExitCard';
import { LeftCard } from '../src/components/deepAnalysis/LeftCard';
import { SourceCard } from '../src/components/deepAnalysis/SourceCard';
import { tradeDays } from '../src/lib/dayOrder';
import { doubtsIn } from '../src/lib/ideas';
import { directionReading, edgeSources, exitTest, leftSummary, priceCoverage } from '../src/lib/market/insights';
import { at, bare, cut, ran, sold, trade } from './priced';

/** Kartların ekranda yazdığı metin, satır satır */
const lines = <P extends object>(card: ComponentType<P>, props: P): string[] =>
  renderToStaticMarkup(createElement(card, props)).replace(/<\/(p|li|dt|dd|h3|tr|div|button)>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s*\n\s*/g, '\n').replace(/[^\S\n]+/g, ' ').split('\n').map((x) => x.trim()).filter(Boolean);
const left = (list: Trade[]) => lines(LeftCard, { data: leftSummary(list)!, all: list.length, onOpen: () => {} });
const coverage = (list: Trade[], prices = true) => lines(CoverageNote, { prices: prices ? priceCoverage(list) : null, trades: list, doubts: doubtsIn(list, list) });

test('Masada Kalan R kartı: görünen farkla cümle aynı şeyi söyler; yalnızca erken çıkışların değiştiği başlıkta yazar', () => {
  const card = left([cut(103.62, 'target', 0.38)]);
  assert.deepEqual(card.slice(0, 3), ['Masada Kalan R', '1/1 İşlem', 'Yalnızca hedeften önce kapanan işlemler hedefe kadar açık kalsaydı ne değişirdi? Ötekiler gerçek çıkışında kalır.']);
  assert.ok(card.includes('Referans hedeften önce kapanan işlemi hedefe kadar açık tutsaydın toplam sonuç 0.4R daha yüksek olurdu.'));
  assert.deepEqual(card.slice(-4), ['Gerçek Çıkışın, Fiyattan', '+3.6R', 'Erken Çıkışlar Hedefe Kadar', '+4R']);
  assert.ok(!card.join(' ').includes('-0R'));
});

test('Masada Kalan R kartı: stopla kapananlar ve hedefi geçenler için hedefe kadar tutulmuş denmez, iki yan uydurulmaz', () => {
  const stops = left([sold(99, { exit: null }), sold(99, { exit: null }), trade(null, { type: 'LONG', rr: -1 })]);
  assert.deepEqual(stops.slice(1, 2).concat(stops.slice(3)), ['2/3 İşlem', 'Bu grupta ölçülebilen erken çıkış yok.', '2 işlem stopla kapandı.', 'Gerçek Çıkışın, Fiyattan', '-2R']);
  const past = left([sold(104.6, { exit: null }), sold(103.93, { exit: null })]);
  assert.deepEqual(past.slice(3, 5), ['Bu grupta ölçülebilen erken çıkış yok.', '1 işlem hedefte ya da ötesinde, 1 işlem hedefin hemen önünde kapandı.']);
  // Ölçülemeyen örneklem nötr sonuç değildir: neden sayılmadığı yazar, toplam yazmaz
  const blank = left([bare(cut(103.62, 'target', 0.38))]);
  assert.deepEqual(blank.slice(1, 2).concat(blank.slice(3)), ['0/1 İşlem', '— Masada Kaldı', '— Korudun', 'Bu grupta ölçülebilen işlem yok.', 'Sayılmayan: 1 işlemin stopu platformda yazmıyor.']);
});

test('Kapsam satırı: kayıtlı R, fiyattan R ve kapsam dışı adıyla yazar; stopu yazmayan işlem fiyattan toplama girmez', () => {
  const apart = trade({ entry: 200, stop: 210, exit: 186 }, { rr: 2.5 });
  const [line, note] = coverage([apart, trade(null, { rr: 4.4 })]);
  assert.equal(line, '1/2 İşlem · Kayıtlı +2.5R · Fiyattan +1.4R · Kapsam Dışı 1 İşlem, Kayıtlı +4.4R, Short');
  assert.ok(!/maliyet/i.test(note), 'fark maliyet diye açıklanmaz');
  assert.equal(coverage([apart, bare(trade({}, { rr: 2 })), trade(null, { rr: -1 }), trade(null, { rr: 3, type: 'LONG' })])[0], '2/4 İşlem · Kayıtlı +4.5R · Stopu Yazan 1 İşlem: Kayıtlı +2.5R, Fiyattan +1.4R · Kapsam Dışı 2 İşlem, Kayıtlı +2R, 1 Long, 1 Short');
  assert.equal(coverage([bare(trade({}, { rr: 2 }))])[0], '1/1 İşlem · Kayıtlı +2R · Stopu Yazan İşlem Yok');
});

test('Rastgele giriş üç kartta aynı pencereyle anlatılır, farkları yazar', () => {
  const list = [ran([101.4, 100, 104], 104, 4, { dir: { ok: true, rand: 0.5 } })];
  const texts = [
    lines(SourceCard, { data: edgeSources(list)!, all: 1 }), lines(ExitCard, { data: exitTest(list)!, all: list.length }), lines(DirectionCard, { data: directionReading(list), all: 1, adverse: null, after: null }),
  ].map((x) => x.join(' '));
  for (const x of texts) assert.match(x, /[Rr]astgele giriş: önceki ve sonraki 10 gün/);
  assert.deepEqual(texts.map((x) => [/haftası kapanmış olanlar|haftası henüz kapanmamış girişler sayılmaz/.test(x), /yarım saatte bir/.test(x), /, saatte bir/.test(x)]), [[true, true, false], [true, false, false], [false, false, true]]);
  assert.ok(texts.every((x) => !/aynı günlerde/.test(x)));
  // İlk kaynak yön seçimini de içerir: adı, bazı ve nasıl hesaplandığı (read · randomRuns) yazar
  assert.match(texts[0], /Yön ve Piyasa Baz alınan, seninle aynı yöndeki rastgele giriş:.*aynı stop uzaklığı, 2R hedef, hafta kapanışına kadar\. Cuma öğleden sonrası/);
  assert.doesNotMatch(texts[0], /Piyasanın Gidişi/);
});

test('İlk Zarar Sonrası kartı: oran filtreden önceki günlerden, katkı filtredeki işlemlerden; filtre açıkken kapsamı yazar', () => {
  const day = (d: number, h: number, rr: number, asset = 'EURUSD'): Trade => {
    const open = Date.UTC(2026, 11, d, h, 0, 10);
    return { ...trade(null), id: `d${d}${h}`, asset, prop: true, rr, status: rr > 0 ? 'WIN' : 'LOSS', createdAt: open, entryNy: `0${h - 5}:00`, fill: { entry: 1, exit: 1 + rr / 100, stop: 0.99, openedAt: open, closedAt: open + 1_800_000 } };
  };
  const all = [day(14, 8, -1), day(14, 10, 2.6, 'XAUUSD'), day(15, 8, -1), day(16, 8, -1)];
  const card = (shown: Trade[], byResult = false) => {
    const ids = (list: Trade[]) => new Set(list.map((t) => t.id));
    const x = lines(DayCard, { days: tradeDays(all), shown: ids(shown), pool: ids(all), byResult, onOpen: () => {} } satisfies ComponentProps<typeof DayCard>);
    return x.slice(x.indexOf('İkinci Hak')).slice(0, 8);
  };
  assert.deepEqual(card(all), ['İkinci Hak', '1/3 Gün', 'Toplam Katkı', '+2.6R 1 İşlem', 'En İyi İkinci İşlem Hariç', '—', 'İşlem Başı', '+2.6R']);
  // Yalnızca kayıplar ya da yalnızca EURUSD: günler aynı, altının katkısı yazılmaz
  for (const shown of [all.filter((t) => t.rr < 0), all.filter((t) => t.asset === 'EURUSD')]) assert.deepEqual(card(shown, true), ['İkinci Hak', '1/3 Gün', 'Toplam Katkı', '—', 'En İyi İkinci İşlem Hariç', '—', 'İşlem Başı', '—']);
  assert.deepEqual(card(all.filter((t) => t.rr > 0), true).slice(0, 4), ['İkinci Hak', '1/3 Gün', 'Toplam Katkı', '+2.6R 1 İşlem']);
  const ids = new Set(all.filter((t) => t.rr > 0).map((t) => t.id));
  const text = (shown: Set<string>) => lines(DayCard, { days: tradeDays(all), shown, pool: new Set(all.map((t) => t.id)), byResult: true, onOpen: () => {} }).join(' ');
  assert.match(text(ids), /İkinci hakkın oranı filtreden önceki bütün günlerden, katkı yalnızca filtredeki işlemlerden\./);
  assert.doesNotMatch(text(new Set(all.map((t) => t.id))), /filtre/);
});

test('Son 20 İşlem: 20’ye kadar tek satır, 40’a kadar kıyassız, sonra iki dönem; aynı sayı iki kez yazılmaz', () => {
  const rs = (n: number) => Array.from({ length: n }, (_, i) => (i >= n - 20 ? [2, -1, 2, -1, 0][i % 5] : i % 2 ? -1 : 2));
  const list = (n: number, more: Partial<Trade> = {}) => inCloseOrder(rs(n).map((rr, i) => ({ ...trade(null, { rr, status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN' }), id: `s${String(i).padStart(3, '0')}`, createdAt: at(4) + i * 86_400_000, entryNy: undefined, fill: { entry: 1, exit: 1, openedAt: at(4) + i * 86_400_000, closedAt: at(5) + i * 86_400_000 + 7000 }, ...more })));
  const show = (n: number, byResult = false, more: Partial<Trade> = {}) => lines(RecentPanel, { list: list(n, more), byResult }).join(' ');
  assert.match(show(19), /^Son 20 İşlem 19\/20 · İlk Değer İçin 1 İşlem Daha$/);
  assert.match(show(0), /0\/20 · İlk Değer İçin 20 İşlem Daha/);
  const some = show(25);
  assert.match(some, /Karşılaştırma 40\. işlemde başlar, 15 işlem kaldı\./);
  assert.doesNotMatch(some, /Önceki|Öncekiler/);
  const full = show(40);
  assert.match(full, /Son 20 · İşlem Başı \+0\.4R Önceki 20 İşleme Göre -0\.1R Öncekiler \+0\.5R/);
  assert.match(full, /Kazanma Oranı %40\.0 %50\.0 Ortalama Kazanç \+2R \+2R Ortalama Kayıp -1R -1R Profit Factor 2\.00 2\.00/);
  assert.equal(full.match(/\+0\.4R/g)?.length, 1);
  // İlk 20: 10 kez +2R, 10 kez -1R; sonraki 20: 8 kez +2R, 10 kez -1R, 2 breakeven
  const [two, one] = [2, -1].map((r) => (n: number) => Array<number>(n).fill(r));
  const given = [...two(10), ...one(10), ...two(8), ...one(10), 0, 0].map((rr, i) => ({ ...trade(null, { rr, status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN' }), id: `g${i + 100}`, createdAt: at(4) + i * 86_400_000, entryNy: undefined }));
  assert.match(lines(RecentPanel, { list: inCloseOrder(given), byResult: false }).join(' '), /Son 20 · İşlem Başı \+0\.3R Önceki 20 İşleme Göre -0\.2R Öncekiler \+0\.5R/);
  assert.doesNotMatch(full, /filtreli|kapanış saati/);
  assert.match(show(40, true), /Sonuç filtreli: yalnızca seçilen sonuçlar kıyaslanıyor, beklenti değil\./);
  assert.match(show(40, false, { fill: undefined }), /40 işlemin kapanış saati yazmıyor, yalnızca günüyle sıralandı\./);
});

test('En Derin Düşüş’ün altı: en uzun toparlanma ve bugünkü durum; gün sonu ayrıca yazar', () => {
  const show = (data: Recovery) => lines(DrawdownMetric, { data }).join(' ');
  assert.equal(show({ deepest: 3, longest: { days: 6, trades: 9 }, now: { r: 1.2, days: 3, trades: 4 }, daily: false }), 'En Derin Düşüş -3R En Uzun Toparlanma 6 Gün, 9 İşlem Şu An Zirvenin 1.2R Altında, 3 Gün, 4 İşlem');
  assert.equal(show({ deepest: 2, longest: { days: 2, trades: 4 }, now: null, daily: true }), 'En Derin Düşüş Gün Sonu -2R En Uzun Toparlanma 2 Gün, 4 İşlem Şu An Zirvede');
  assert.equal(show({ deepest: 1, longest: null, now: { r: 1, days: 1, trades: 1 }, daily: false }), 'En Derin Düşüş -1R En Uzun Toparlanma — Şu An Zirvenin 1R Altında, 1 Gün, 1 İşlem');
  assert.equal(show({ deepest: 0, longest: null, now: null, daily: false }), 'En Derin Düşüş 0R En Uzun Toparlanma — Şu An Zirvede');
});

test('Stop sonrası hedef yalnızca referansı yazar; ölçülemeyen nedeniyle', () => {
  const list = [ran([101.4, 100, 104], 104, 4, { dir: { ok: true, rand: 0.5 } })];
  const card = (after: AfterStop | null) => lines(DirectionCard, { data: directionReading(list), all: 1, adverse: null, after }).join(' ');
  const lacks = { far: 0, near: 0, none: 0 };
  const text = card({ ref: { hit: 1, total: 5 }, stops: 7, lacks, skipped: { late: 1, wait: 1, unsure: 0 } });
  assert.match(text, /Stop Sonrası Hedef 7 Stop Referans Hedefe Varan %20 1\/5/);
  assert.match(text, /Girişten sonraki ilk 12 saatte, stop sonrası\. 2 stop ölçülemedi: süreden sonra gelmiş, fiyatı eksik ya da süresi dolmamış\./);
  assert.match(card({ ref: { hit: 0, total: 0 }, stops: 1, lacks, skipped: { late: 0, wait: 1, unsure: 0 } }), /Stop Sonrası Hedef 1 Stop Referans Hedefe Varan —/);
  assert.doesNotMatch(card(null), /Stop Sonrası/);
  assert.match(card({ ref: { hit: 0, total: 3 }, stops: 5, lacks: { ...lacks, far: 2 }, skipped: { late: 0, wait: 0, unsure: 0 } }), /Referans Hedefe Varan %0 0\/3 Girişten sonraki ilk 12 saatte, stop sonrası\. Referansta sayılmayan: 2 stopun yalnızca aday hedefi var/);
});

test('Challenge Simülatörü: aralık hesaplandığı gibi anlatılır, gelecekteki geçme olasılığı gibi sunulmaz', () => {
  const DAY = 86_400_000;
  const list = [2, -1, 3, -1, 2.5, -1, 2, 2].map((rr, i) => trade(null, { rr, status: rr > 0 ? 'WIN' : 'LOSS', createdAt: at(4) + i * DAY }));
  const text = lines(ChallengeSimulator, { trades: list, scopeName: 'Prop' }).join(' ');
  const { mean } = passRange(daysFromTrades(list), { riskPct: 1.25, target1: 8, target2: 5, maxDd: 10, dailyDd: 5, trailing: false, maxDays: 365 })!;
  assert.match(text, /Geçen Deneme Aralığı/);
  assert.ok(text.includes(`8 işlem gününe göre işlem başı ortalamanın %80 güven aralığı ${formatR(mean[0])} ile ${formatR(mean[1])}. İki oran, ortalaman bu uçlardayken geçen denemelerin payıdır; gelecekteki geçme olasılığın değildir.`), text);
  assert.match(text, /4\.000 deneme, 8 işlem günündeki 8 işlemden türetildi/);
  assert.doesNotMatch(text, /ihtimal|Aynen Sürerse|Geçme oranın/);
});
