import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usdSide, usdExposureOf, computeUsdExposure } from '../src/lib/usdExposure';
import { summarizeDays, dayContextOf } from '../src/lib/dayContext';
import { weekObservations } from '../src/lib/weekObservations';
import { dayClusterKey } from '../src/lib/asiaAnalytics';
import { nyInputToTs } from '../src/lib/tradingTime';
import { trade } from './fixtures';

const ny = (s: string) => nyInputToTs(s)!;

test('USD yönü pariteden ve yönden çıkar', () => {
  // XXXUSD: long → USD short
  assert.equal(usdSide('EURUSD', 'LONG'), 'SHORT');
  assert.equal(usdSide('EURUSD', 'SHORT'), 'LONG');
  assert.equal(usdSide('GBPUSD', 'SHORT'), 'LONG');
  assert.equal(usdSide('XAUUSD', 'SHORT'), 'LONG');
  assert.equal(usdSide('XAGUSD', 'LONG'), 'SHORT');
  // USDXXX ve dolar endeksi: long → USD long
  assert.equal(usdSide('USDJPY', 'LONG'), 'LONG');
  assert.equal(usdSide('USDCAD', 'SHORT'), 'SHORT');
  assert.equal(usdSide('USDTRY', 'LONG'), 'LONG');
  assert.equal(usdSide('DXY', 'LONG'), 'LONG');
  assert.equal(usdSide('DXY', 'SHORT'), 'SHORT');
  assert.equal(usdSide('DX1!', 'LONG'), 'LONG');
  // Yazım biçimi, aracı kurum eki ve takma ad
  assert.equal(usdSide('eur/usd', 'LONG'), 'SHORT');
  assert.equal(usdSide('XAUUSD.pro', 'SHORT'), 'LONG');
  assert.equal(usdSide('EURUSDm', 'LONG'), 'SHORT');
  assert.equal(usdSide('GOLD', 'LONG'), 'SHORT');
  // USD dışı: çapraz pariteler, endeksler, kripto, petrol
  for (const a of ['EURGBP', 'GBPJPY', 'NQ100', 'NAS100', 'US30', 'BTCUSDT', 'BTCUSD', 'XTIUSD', 'USOIL', 'JPN225', '', 'USD']) {
    assert.equal(usdExposureOf(a), 0, a);
  }
  // Yön seçilmemişse yön yok
  assert.equal(usdSide('EURUSD', ''), null);
  assert.equal(usdSide('EURUSD', undefined), null);
});

test('USD dağılımı ve bağımsız USD kararı (aynı gün aynı yön = bir karar)', () => {
  const d1 = ny('2026-11-10T09:00');
  const d2 = ny('2026-11-11T09:00');
  const d3 = ny('2026-11-12T09:00');
  const trades = [
    // 10 Kas: üç işlem, hepsi USD long → 1 karar
    trade({ id: 'a', asset: 'EURUSD', type: 'SHORT', status: 'WIN', rr: 2, createdAt: d1 }),
    trade({ id: 'b', asset: 'GBPUSD', type: 'SHORT', status: 'WIN', rr: 3, createdAt: d1 + 60_000 }),
    trade({ id: 'c', asset: 'XAUUSD', type: 'SHORT', status: 'LOSS', rr: -1, createdAt: d1 + 120_000 }),
    // 11 Kas: USD long + USD short → 2 karar
    trade({ id: 'd', asset: 'USDJPY', type: 'LONG', status: 'WIN', rr: 1.5, createdAt: d2 }),
    trade({ id: 'e', asset: 'EURUSD', type: 'LONG', status: 'LOSS', rr: -1, createdAt: d2 + 60_000 }),
    // 12 Kas: USD short ×2 → 1 karar, bir de USD dışı
    trade({ id: 'f', asset: 'EURUSD', type: 'LONG', status: 'BREAKEVEN', rr: 0, createdAt: d3 }),
    trade({ id: 'g', asset: 'XAUUSD', type: 'LONG', status: 'WIN', rr: 2, createdAt: d3 + 60_000 }),
    trade({ id: 'h', asset: 'NQ100', type: 'LONG', status: 'WIN', rr: 1, createdAt: d3 + 120_000 }),
  ];
  const u = computeUsdExposure(trades);
  assert.deepEqual(
    { n: u.long.n, netR: u.long.netR, wins: u.long.wins, losses: u.long.losses, decisions: u.long.decisions },
    { n: 4, netR: 5.5, wins: 3, losses: 1, decisions: 2 },
  );
  assert.deepEqual(
    { n: u.short.n, netR: u.short.netR, wins: u.short.wins, losses: u.short.losses, be: u.short.breakevens, decisions: u.short.decisions },
    { n: 3, netR: 1, wins: 1, losses: 1, be: 1, decisions: 2 },
  );
  assert.equal(u.other.n, 1);
  assert.equal(u.usdTrades, 7);
  assert.equal(u.decisions, 4);
  // Prop ve Hesapsız aynı gün: ayrı kararlar (projedeki karar birimi NY günü × hesap türü)
  const prop = trade({ id: 'p', asset: 'EURUSD', type: 'SHORT', status: 'WIN', rr: 1, createdAt: d1, accountCategory: 'FUNDED' });
  assert.equal(computeUsdExposure([trades[0], prop]).long.decisions, 2);
});

test('gün bağlamı: günün özeti ve işlem detayındaki aynı gün listesi', () => {
  const d1 = ny('2026-11-10T09:00');
  const a = trade({ id: 'a', asset: 'EURUSD', type: 'SHORT', status: 'WIN', rr: 3, createdAt: d1 });
  const b = trade({ id: 'b', asset: 'GBPUSD', type: 'SHORT', status: 'WIN', rr: 2, createdAt: d1 + 60_000 });
  const c = trade({ id: 'c', asset: 'XAUUSD', type: 'SHORT', status: 'LOSS', rr: -1, createdAt: d1 + 120_000 });
  const lone = trade({ id: 'z', asset: 'EURGBP', type: 'LONG', status: 'WIN', rr: 1, createdAt: ny('2026-11-11T09:00') });
  const days = summarizeDays([c, a, lone, b]);
  const day = days.get(dayClusterKey(a))!;
  assert.deepEqual(day, { n: 3, netR: 4, usdLong: 3, usdShort: 0, usdOther: 0, usdAll: 'LONG' });
  assert.deepEqual(days.get(dayClusterKey(lone)), { n: 1, netR: 1, usdLong: 0, usdShort: 0, usdOther: 1, usdAll: null });

  const ctx = dayContextOf(a, [lone, c, b, a])!;
  assert.deepEqual(ctx.others.map((t) => t.id), ['b', 'c']);
  assert.equal(ctx.n, 3);
  assert.equal(ctx.netR, 4);
  assert.equal(ctx.usdAll, 'LONG');
  // Ekrandaki (düzenlenmiş) hali sayılır, listedeki eski kopyası değil
  assert.equal(dayContextOf({ ...a, rr: 5 }, [lone, c, b, a])!.netR, 6);
  // Karışık USD yönü: tek yön yok
  const mixed = dayContextOf(a, [a, b, trade({ id: 'm', asset: 'USDJPY', type: 'SHORT', status: 'WIN', rr: 1, createdAt: d1 + 1 })])!;
  assert.equal(mixed.usdAll, null);
  assert.equal(mixed.usdShort, 1);
  // Günde tek işlem: bağlam yok
  assert.equal(dayContextOf(lone, [lone, a, b, c]), null);
  assert.equal(dayContextOf(a, null), null);
});

test('haftalık otomatik gözlemler: en çok üç olgusal cümle', () => {
  const mon = ny('2026-11-09T09:00');
  const tue = ny('2026-11-10T09:00');
  const thu = ny('2026-11-12T09:00');
  const fri = ny('2026-11-13T09:00');
  const week = [
    trade({ id: '1', asset: 'EURUSD', type: 'SHORT', status: 'WIN', rr: 2, createdAt: tue }),
    trade({ id: '2', asset: 'EURUSD', type: 'SHORT', status: 'WIN', rr: 1, createdAt: tue + 60_000 }),
    trade({ id: '3', asset: 'XAUUSD', type: 'SHORT', status: 'LOSS', rr: -1, createdAt: tue + 120_000 }),
    trade({ id: '4', asset: 'GBPUSD', type: 'SHORT', status: 'WIN', rr: 1, createdAt: thu }),
    trade({ id: '5', asset: 'GBPUSD', type: 'SHORT', status: 'BREAKEVEN', rr: 0, createdAt: thu + 60_000 }),
    trade({ id: '6', asset: 'USDJPY', type: 'LONG', status: 'WIN', rr: 1, createdAt: fri }),
  ];
  assert.deepEqual(weekObservations(week), [
    '6 işlemin 6\'sı USD long (3 bağımsız USD kararı).',
    '5 işlem iki günde: Salı 3 (+2R), Perşembe 2 (+1R).',
    'Tek kayıp XAUUSD işleminde (-1R); en büyük katkı EURUSD +3R.',
  ]);

  // Karışık yön ve USD dışı işlem; tek çok işlemli gün; kayıplar tek paritede
  const mixed = [
    trade({ id: 'a', asset: 'EURUSD', type: 'LONG', status: 'LOSS', rr: -1, createdAt: mon }),
    trade({ id: 'b', asset: 'EURUSD', type: 'LONG', status: 'LOSS', rr: -1, createdAt: mon + 60_000 }),
    trade({ id: 'c', asset: 'USDCAD', type: 'LONG', status: 'WIN', rr: 2.5, createdAt: thu }),
    trade({ id: 'd', asset: 'NQ100', type: 'SHORT', status: 'WIN', rr: 1, createdAt: fri }),
  ];
  assert.deepEqual(weekObservations(mixed), [
    'USD long 1 işlem +2.5R, USD short 2 işlem -2R, 1 işlem USD dışı (2 bağımsız USD kararı).',
    '2 işlem aynı günde: Pazartesi, gün toplamı -2R.',
    '2 kaybın hepsi EURUSD işlemlerinde (-2R); en büyük katkı USDCAD +2.5R.',
  ]);

  // Her gün tek işlem, kayıp yok, tek parite: gün ve katkı cümlesi yok
  const calm = [
    trade({ id: 'x', asset: 'EURUSD', type: 'SHORT', status: 'WIN', rr: 2, createdAt: mon }),
    trade({ id: 'y', asset: 'EURUSD', type: 'SHORT', status: 'WIN', rr: 1, createdAt: tue }),
  ];
  assert.deepEqual(weekObservations(calm), ['2 işlemin 2\'si USD long.', 'Kayıp yok.']);

  // Dağınık kayıplar; USD'siz hafta
  const spread = [
    trade({ id: 'k', asset: 'EURGBP', type: 'SHORT', status: 'LOSS', rr: -1, createdAt: mon }),
    trade({ id: 'l', asset: 'NQ100', type: 'SHORT', status: 'LOSS', rr: -1, createdAt: tue }),
    trade({ id: 'm', asset: 'US30', type: 'LONG', status: 'LOSS', rr: -0.5, createdAt: thu }),
  ];
  assert.deepEqual(weekObservations(spread), ['3 kayıp üç farklı paritede (-2.5R).']);

  // Tek işlem ya da boş hafta: gözlem yok
  assert.deepEqual(weekObservations(week.slice(0, 1)), []);
  assert.deepEqual(weekObservations([]), []);
});
