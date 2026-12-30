import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLUSTER_MIN_DAYS, edgeFromR, edgeOfTrades, tCrit80, tCrit95 } from '../src/lib/edgeStats';
import { fixed } from '../src/lib/format';
import { rangeNote } from '../src/lib/rangeNote';
import { picksResult } from '../src/lib/tradeFilters';
import { NOW, DAY, trade } from './fixtures';
import type { Trade } from '../src/types';

const close = (a: number, b: number, tol: number, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} ≠ ${b}`);
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
let seed = Number(process.env.PROP_SEED) || 4242;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const make = (n: number): Trade[] =>
  Array.from({ length: n }, (_, i) => {
    const u = rnd();
    const rr = u < 0.45 ? Math.round((0.5 + rnd() * 3) * 10) / 10 : u < 0.55 ? 0 : -1;
    return trade({ id: `e${i}`, rr, status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', createdAt: NOW - (n - i) * 7 * 3_600_000 });
  });

test('elle hesaplanan örnek', () => {
  // R: +2, −1, +3, 0, −1 → net 3, ortalama 0.6; örnek sapma 1.8166; %95: 0.6 ± 2.776 × 1.8166/√5
  const e = edgeFromR([2, -1, 3, 0, -1]);
  assert.deepEqual([e.n, e.wins, e.losses, e.breakevens, e.netR, e.expectancy, e.winRate], [5, 2, 2, 1, 3, 0.6, 40]);
  close(e.expLo!, -1.655, 0.001, 'alt sınır');
  close(e.expHi!, 2.855, 0.001, 'üst sınır');
  assert.equal(e.profitFactor, 2.5);
  assert.deepEqual([e.avgWin, e.avgLoss], [2.5, -1]);
  // Eğri: 2, 1, 4, 4, 3 → en derin düşüş 1
  assert.equal(e.maxDrawdownR, 1);
});

test('girişten kapanan işlem kazanma oranının paydasında, ortalama kazanç ve kaybın dışındadır; toplama girer', () => {
  const e = edgeFromR([2, -0.1, -1, 0.1, 3, -0.1, -1]);
  assert.deepEqual([e.n, e.wins, e.losses, e.breakevens, e.netR], [7, 2, 2, 3, 2.9]);
  assert.deepEqual([e.avgWin, e.avgLoss], [2.5, -1]);
  close(e.winRate, (2 / 7) * 100, 1e-6);
  close(e.profitFactor!, 5.1 / 2.2, 1e-6, 'toplam kazanç ÷ toplam kayıp');
});

test('boş ve tek işlemlik listeler; kayıp yoksa kazanç / kayıp oranı yok', () => {
  const z = edgeFromR([]);
  assert.deepEqual([z.n, z.netR, z.expectancy, z.winRate, z.maxDrawdownR, z.profitFactor], [0, 0, 0, 0, 0, null]);
  const one = edgeFromR([2]);
  assert.deepEqual([one.n, one.expectancy, one.expLo, one.expHi, one.profitFactor], [1, 2, null, null, null]);
  assert.equal(edgeFromR([-1, -1]).profitFactor, 0);
  assert.equal(edgeFromR([0, 0]).profitFactor, null);
});

test('t kritik değerleri tabloyla aynı', () => {
  const T = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228];
  T.forEach((v, i) => close(tCrit95(i + 1), v, 0.0006, `t(${i + 1})`));
  for (const [df, v] of [[40, 2.021], [60, 2.0], [120, 1.98], [1000, 1.962]] as const) close(tCrit95(df), v, 0.001, `t(${df})`);
  for (const [df, v] of [[1, 3.078], [5, 1.476], [10, 1.372], [30, 1.31], [31, 1.3095], [60, 1.2958], [1000, 1.2824]] as const) close(tCrit80(df), v, 0.0006, `t80(${df})`);
});

test('bağımsız ikinci hesapla aynı: ortalama, güven aralığı, oranlar, en derin düşüş', () => {
  for (const n of [2, 5, 29, 30, 31, 90, 200]) {
    const tr = make(n);
    const rs = tr.map((x) => x.rr);
    const e = edgeFromR(rs);
    const mean = sum(rs) / n;
    const sd = Math.sqrt(sum(rs.map((r) => (r - mean) ** 2)) / (n - 1));
    const half = (tCrit95(n - 1) * sd) / Math.sqrt(n); // örneğin kendi sapması; az işlemde de taban eklenmez
    close(e.netR, sum(rs), 1e-6, 'net R');
    close(e.expectancy, mean, 1e-6, 'işlem başı');
    const mixed = rs.some((r) => r > 0) && rs.some((r) => r < 0);
    assert.equal(e.expLo !== null && e.expHi !== null, mixed, `iki yönlü sonuç yoksa aralık yok n=${n}`);
    if (mixed) {
      close(e.expLo!, mean - half, 1e-5, `alt n=${n}`);
      close(e.expHi!, mean + half, 1e-5, `üst n=${n}`);
    }
    const win = rs.filter((r) => r > 0);
    const loss = rs.filter((r) => r < 0);
    close(e.winRate, (win.length / n) * 100, 1e-5, 'kazanma oranı');
    if (win.length) close(e.avgWin, sum(win) / win.length, 1e-6, 'ort. kazanç');
    if (loss.length) close(e.avgLoss, sum(loss) / loss.length, 1e-6, 'ort. kayıp');
    if (loss.length) close(e.profitFactor!, sum(win) / -sum(loss), 1e-6, 'kazanç / kayıp');
    // Tanımdan: 0 dahil her önceki zirveden her sonraki noktaya düşüşlerin en büyüğü
    let cum = 0;
    let peak = 0;
    let dd = 0;
    for (const r of rs) {
      cum += r;
      peak = Math.max(peak, cum);
      dd = Math.max(dd, peak - cum);
    }
    close(e.maxDrawdownR, dd, 1e-6, 'En Derin Düşüş');
    // Beklenti, kazanma oranı ve ortalamalar birbirini tutar
    close(e.expectancy, (e.wins / n) * e.avgWin + (e.losses / n) * e.avgLoss, 1e-5, 'E = WR·W + LR·L');
    // Gün kümesi düzeltmesi aralığı daraltmaz
    const c = edgeOfTrades(tr);
    assert.ok(c.expectancy === e.expectancy && (!mixed || (c.expLo! <= e.expLo! + 1e-6 && c.expHi! >= e.expHi! - 1e-6)));
  }
});

test('aynı gün birlikte kazanan işlemler aralığı genişletir; her gün tek işlemse fark yok', () => {
  const day = (i: number) => NOW - i * DAY;
  const rs = Array.from({ length: CLUSTER_MIN_DAYS * 2 }, (_, i) => (i % 2 ? 2 : -1));
  // Her gün aynı yönde sonuçlanan üç işlem
  const triple = rs.flatMap((r, d) => [0, 1, 2].map((k) => trade({ id: `k${d}_${k}`, rr: r, status: r > 0 ? 'WIN' : 'LOSS', createdAt: day(d) + k * 60_000 })));
  const single = triple.map((x, i) => ({ ...x, id: `s${i}`, createdAt: day(i) }));
  const a = edgeOfTrades(triple);
  const b = edgeOfTrades(single);
  assert.equal(a.expectancy, b.expectancy);
  assert.ok(a.expHi! - a.expLo! > (b.expHi! - b.expLo!) * 1.4, 'bağımlı günler daha belirsiz');
  const plain = edgeFromR(single.map((x) => x.rr));
  close(b.expLo!, plain.expLo!, 1e-9);
});

test('tek yuvarlama: 11/31 = %35.48 → "%35"; 0.6245R → "0.62"', () => {
  const e = edgeFromR([...Array(11).fill(1), ...Array(20).fill(-1)]);
  assert.equal(fixed(e.winRate, 0), '35');
  assert.equal(fixed(e.winRate, 1), '35.5');
  assert.equal(fixed(edgeFromR([...Array(1249).fill(1), ...Array(751).fill(0)]).expectancy, 2), '0.62');
});

test('oran işlemlerin sırasına göre oynamaz, R iki katına çıkınca değişmez', () => {
  const rs = make(80).map((x) => x.rr);
  const e = edgeFromR(rs);
  assert.equal(edgeFromR([...rs].reverse()).profitFactor, e.profitFactor);
  const dbl = edgeFromR(rs.map((r) => r * 2));
  close(dbl.profitFactor!, e.profitFactor!, 1e-6);
  close(dbl.maxDrawdownR, e.maxDrawdownR * 2, 1e-6);
  assert.equal(dbl.winRate, e.winRate);
});

test('tek yönlü sonuçta %95 aralığı yoktur: yedi kez −1R varsayılan sapmayla sıfırı aşan bir aralık vermez, tek noktaya da çökmez', () => {
  for (const rs of [Array(7).fill(-1), [-1, -1, -1, -1, -0.95], [2, 3.1, 1.4, 2.2, 4], [0, 0, 0, 0, 0], [0, -1, -1, -1, 0]]) {
    const e = edgeFromR(rs);
    assert.deepEqual([e.n, e.expLo, e.expHi], [rs.length, null, null], rs.join());
    close(e.expectancy, sum(rs) / rs.length, 1e-6);
  }
  // Sapması 1R'den küçük karma örnek: aralık verinin kendi yayılımıdır (0.12 ± 2.776 × 0.2168/√5)
  const tight = edgeFromR([0.3, -0.2, 0.3, 0.2, 0]);
  close(tight.expLo!, 0.12 - (2.7764 * 0.216795) / Math.sqrt(5), 1e-4);
  close(tight.expHi!, 0.12 + (2.7764 * 0.216795) / Math.sqrt(5), 1e-4);
});

test('aralığın notu: sonuç filtresi açıkken beklenti denmez; az ve tek yönlü örnekte sayı uydurulmaz', () => {
  const mixed = edgeFromR([2, -1, 3, 0, -1]);
  assert.equal(rangeNote(mixed, false), '%95: -1.66 ile 2.86R Arası');
  assert.equal(rangeNote(mixed, true), 'Sonuç Filtreli, Beklenti Değil');
  assert.deepEqual([rangeNote(edgeFromR(Array(7).fill(-1)), false), rangeNote(edgeFromR([2, 1, 3, 0, 2]), false)], ['Kazanç Yok, Aralık Hesaplanmaz', 'Kayıp Yok, Aralık Hesaplanmaz']);
  assert.equal(rangeNote(edgeFromR([2, -1, 3, 0]), false), undefined, 'beşten az işlemde aralık yazılmaz');
  // Üç sonuç birden seçiliyse seçim yoktur
  assert.deepEqual([[], ['WIN'], ['LOSS', 'BREAKEVEN'], ['LOSS', 'WIN', 'BREAKEVEN']].map(picksResult), [false, true, true, false]);
});
