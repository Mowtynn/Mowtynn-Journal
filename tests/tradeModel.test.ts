import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTrade, normalizeTrades, isValidTrade, canonicalAssetList, statusOfR, tradeConfirmations } from '../src/lib/tradeModel';
import { applyGlobalFilters } from '../src/lib/tradeFilters';
import { trade } from './fixtures';

test('dolar sonucu (pnl) kayıttan düşer', () => {
  const t = normalizeTrade({ id: '1', asset: 'EURUSD', type: 'LONG', status: 'WIN', rr: 2, pnl: 500, notes: '', screenshot: null, createdAt: 1 } as any);
  assert.equal('pnl' in t, false);
  assert.equal(t.rr, 2);
});

test('breakeven girişten kapanan işlemdir: ±0.1R; R silinmez, daha büyük her sonuç kazanç ya da kayıptır', () => {
  assert.deepEqual([-1, -0.2, -0.15, -0.14, -0.1, -0.04, 0, 0.1, 0.149, 0.15, 0.2, 2].map(statusOfR), ['LOSS', 'LOSS', 'LOSS', ...Array(6).fill('BREAKEVEN'), 'WIN', 'WIN', 'WIN']);
  const clean = (status: string, rr: number) => { const t = normalizeTrade({ id: '1', status, rr } as any); return [t.status, t.rr]; };
  assert.deepEqual([clean('BREAKEVEN', 0.1), clean('BREAKEVEN', -0.1), clean('WIN', 0.1), clean('LOSS', -0.1), clean('LOSS', 0.12)], [['BREAKEVEN', 0.1], ['BREAKEVEN', -0.1], ['BREAKEVEN', 0.1], ['BREAKEVEN', -0.1], ['BREAKEVEN', -0.1]]);
  assert.deepEqual([clean('WIN', 0.2), clean('LOSS', -0.2)], [['WIN', 0.2], ['LOSS', -0.2]]);
  // Eski formda durum elle seçilirdi: breakeven'a yazılmış büyük R sayılmaz
  assert.deepEqual(clean('BREAKEVEN', 0.4), ['BREAKEVEN', 0]);
  assert.equal(normalizeTrade({ id: '1', status: 'NE', rr: 2 } as any).status, 'NE', 'tanımsız durum düzeltilmez, kayıt geçersiz kalır');
});

test('R metin gelirse sayıya çevrilir; okunamayan sonuç breakeven sayılmaz, kayıt geçersiz kalır', () => {
  const of = (rr: unknown, status = 'WIN') => normalizeTrade({ id: 't1', asset: 'EURUSD', type: 'LONG', createdAt: 1792624020000, notes: '', screenshot: null, status, rr } as any);
  assert.deepEqual([of('2.5').rr, of(' -1 ', 'LOSS').rr, isValidTrade(of('2.5'))], [2.5, -1, true]);
  for (const rr of ['abc', '', ' ', null, undefined, Infinity, NaN]) for (const status of ['WIN', 'LOSS']) {
    const t = of(rr, status);
    assert.deepEqual([t.rr, t.status, isValidTrade(t)], [NaN, status, false]);
    assert.equal(normalizeTrade(JSON.parse(JSON.stringify(t))).status, status, 'cihazdan yeniden okununca da 0 olmaz');
    assert.deepEqual(applyGlobalFilters([t, of(2)], { activeAccountCategory: 'DEMO', globalDateLimit: 'ALL', globalSelectedAssets: [], globalSelectedSessions: [], globalSelectedStatuses: [], globalSelectedTypes: [], globalSelectedTrendTypes: [] } as any).map((x) => x.rr), [2]);
  }
  assert.deepEqual([of(null, 'BREAKEVEN').rr, isValidTrade(of(null, 'BREAKEVEN'))], [0, true]);
});

test('eski "entry" metni Entry Model dizisine çevrilir, eski alanlar silinir', () => {
  const t = normalizeTrade({ id: '1', status: 'WIN', rr: 1, entry: 'Breaker, MSS ,', htfBias: 'Bull', spreadPips: 1, liquiditySweep: 'x' } as any) as any;
  assert.deepEqual(t.entryModels, ['Breaker', 'MSS']);
  for (const k of ['entry', 'htfBias', 'spreadPips', 'liquiditySweep']) assert.equal(k in t, false, k);
});

test('listeler temizlenir: boşluk kırpılır, büyük/küçük harf tekrarı atılır, boş liste silinir', () => {
  const t = normalizeTrade({ id: '1', status: 'WIN', rr: 1, confirmations: [' FVG', 'fvg', 'OB', 3, ''], tpTargets: [] } as any) as any;
  assert.deepEqual(t.confirmations, ['FVG', 'OB']);
  assert.equal('tpTargets' in t, false);
});

test('News Day yalnızca true/false olarak tutulur', () => {
  assert.equal('newsDay' in normalizeTrade({ id: '1', status: 'WIN', rr: 1, newsDay: 'Var' } as any), false);
  assert.equal(normalizeTrade({ id: '1', status: 'WIN', rr: 1, newsDay: false } as any).newsDay, false);
});

test('liste normalizasyonu bozuk öğeleri atar', () => {
  assert.equal(normalizeTrades([null, 5, { id: 'a', status: 'WIN', rr: 1 }]).length, 1);
  assert.deepEqual(normalizeTrades('x'), []);
});

test('çıkış anı: sonlu ve girişten sonra olmalı, değilse düşer', () => {
  const ok = normalizeTrade({ id: 'x', asset: 'EURUSD', type: 'LONG', status: 'WIN', rr: 1, notes: '', screenshot: null, createdAt: 1000, exitAt: 5000 });
  assert.equal(ok.exitAt, 5000);
  const before = normalizeTrade({ id: 'y', asset: 'EURUSD', type: 'LONG', status: 'WIN', rr: 1, notes: '', screenshot: null, createdAt: 5000, exitAt: 1000 });
  assert.equal('exitAt' in before, false);
  const bad = normalizeTrade({ id: 'z', asset: 'EURUSD', type: 'LONG', status: 'WIN', rr: 1, notes: '', screenshot: null, createdAt: 5000, exitAt: 'x' as any });
  assert.equal('exitAt' in bad, false);
});

test('buluta yazılabilir işlem: kurallardaki zorunlu alanlar; biçim onarımı', () => {
  const ok = normalizeTrade({ id: 't1', asset: ' EURUSD ', type: 'long', status: 'win', rr: '2', createdAt: '1792624020000', notes: '', screenshot: null } as any);
  assert.equal(ok.asset, 'EURUSD');
  assert.equal(ok.type, 'LONG');
  assert.equal(ok.status, 'WIN');
  assert.equal(ok.createdAt, 1792624020000);
  assert.equal(isValidTrade(ok), true);
  assert.equal(isValidTrade(normalizeTrade({ id: 't2', asset: '', type: 'LONG', status: 'WIN', rr: 1, createdAt: 1 } as any)), false);
  assert.equal(isValidTrade(normalizeTrade({ id: 't3', asset: 'X', type: 'LONG', status: 'OPEN', rr: 1, createdAt: 1 } as any)), false);
  assert.equal(isValidTrade(normalizeTrade({ id: 't4', asset: 'X', type: 'LONG', status: 'WIN', rr: 1 } as any)), false);
});

test('parite tek biçim: EUR/USD, eur-usd, "EUR USD" → EURUSD; liste tekilleşir', () => {
  assert.equal(normalizeTrade({ id: 'a', asset: 'EUR/USD', type: 'LONG', status: 'WIN', rr: 1, createdAt: 1 } as any).asset, 'EURUSD');
  assert.equal(normalizeTrade({ id: 'b', asset: ' eur-usd ', type: 'LONG', status: 'WIN', rr: 1, createdAt: 1 } as any).asset, 'EURUSD');
  assert.deepEqual(canonicalAssetList(['EUR/USD', 'EURUSD', 'xau/usd', 'XAUUSD', '', 'NQ100']), ['EURUSD', 'XAUUSD', 'NQ100']);
});

test('grafik linki: yalnızca http(s) ya da gömülü görsel; tehlikeli şema düşer, şemasız link tamamlanır', async () => {
  const { normalizeTrade: n } = await import('../src/lib/tradeModel');
  const base = { id: 'x', asset: 'EURUSD', type: 'LONG', status: 'WIN', rr: 1, notes: '', createdAt: 1 } as any;
  assert.equal(n({ ...base, screenshot: 'javascript:alert(1)' }).screenshot, null);
  assert.equal(n({ ...base, screenshot: '  https://www.tradingview.com/x/abc/ ' }).screenshot, 'https://www.tradingview.com/x/abc/');
  assert.equal(n({ ...base, screenshot: 'www.tradingview.com/x/abc/' }).screenshot, 'https://www.tradingview.com/x/abc/');
  assert.equal(n({ ...base, screenshot: 'data:image/png;base64,AAA' }).screenshot, 'data:image/png;base64,AAA');
  assert.equal(n({ ...base, screenshot: '' }).screenshot, null);
});

test('görsel referansı (fsimg:) kabul edilir; bozuk referans düşer', () => {
  assert.equal(normalizeTrade({ ...trade({ id: 'g', status: 'WIN', rr: 1 }), screenshot: 'fsimg:img_abc_123' } as any).screenshot, 'fsimg:img_abc_123');
  assert.equal(normalizeTrade({ ...trade({ id: 'h', status: 'WIN', rr: 1 }), screenshot: 'fsimg:../x y' } as any).screenshot, null);
});

test('0R kaydedilmiş WIN / LOSS breakeven sayılır (ortalama kazanç / kaybı bozmaz)', () => {
  const w = normalizeTrade({ id: 'z1', asset: 'EURUSD', type: 'LONG', status: 'WIN', rr: 0, createdAt: 1 } as any);
  const l = normalizeTrade({ id: 'z2', asset: 'EURUSD', type: 'LONG', status: 'LOSS', rr: 0.04, createdAt: 1 } as any);
  assert.equal(w.status, 'BREAKEVEN');
  assert.equal(l.status, 'BREAKEVEN');
  assert.ok(Object.is(l.rr, 0));
});

test('Confirmations çoklu: eski tek değerli premiumDiscount listeye taşınır ve alan silinir', () => {
  const t = normalizeTrade({ ...trade({ status: 'WIN', rr: 1 }), premiumDiscount: 'Discount' } as any) as any;
  assert.deepEqual(t.confirmationTags, ['Discount']);
  assert.equal('premiumDiscount' in t, false);
  assert.equal(isValidTrade(t), true, 'taşınan kayıt buluta yazılabilir kalır');
});

test('Confirmations: yeni liste önceliklidir, temizlenir (kırpma, harf tekrarı, boş değer), boşsa alan düşer', () => {
  const t = normalizeTrade({ id: '1', status: 'WIN', rr: 1, confirmationTags: [' 1H POI', '1h poi', '4H POI', 3, ''], premiumDiscount: 'Premium' } as any) as any;
  assert.deepEqual(t.confirmationTags, ['1H POI', '4H POI'], 'eski tek değer yeni listeyi ezmez, karışmaz');
  assert.equal('premiumDiscount' in t, false);
  const e = normalizeTrade({ id: '2', status: 'WIN', rr: 1, confirmationTags: [], premiumDiscount: '  ' } as any) as any;
  assert.equal('confirmationTags' in e, false);
  assert.equal('premiumDiscount' in e, false);
});

test('tradeConfirmations: iki biçimi de okur', () => {
  assert.deepEqual(tradeConfirmations({ confirmationTags: ['1H POI', ' ', '4H POI'] }), ['1H POI', '4H POI']);
  assert.deepEqual(tradeConfirmations({ premiumDiscount: ' Premium ' }), ['Premium']);
  assert.deepEqual(tradeConfirmations({}), []);
  assert.deepEqual(tradeConfirmations({ confirmationTags: [], premiumDiscount: 'Premium' }), [], 'boş yeni liste: eski değer geri gelmez');
});

test('POI Timeframe: metin alanı olarak korunur, bozuk değer atılır, buluta yazılabilir', () => {
  const ok = normalizeTrade({ id: '1', asset: 'EURUSD', type: 'LONG', status: 'WIN', rr: 1, createdAt: 1, poiTimeframe: '4H' } as any);
  assert.equal(ok.poiTimeframe, '4H');
  assert.ok(isValidTrade(ok));
  const bad = normalizeTrade({ id: '2', asset: 'EURUSD', type: 'LONG', status: 'WIN', rr: 1, createdAt: 1, poiTimeframe: 42 } as any);
  assert.equal(bad.poiTimeframe, undefined);
});
