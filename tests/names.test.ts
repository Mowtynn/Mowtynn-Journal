import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { instrumentName, pairName } from '../src/lib/market/names';
import { marketOf, MARKETS } from '../src/lib/market/sources';
import { isConsistent } from '../src/lib/shotMoney';
import { parseHub, parseShot } from '../src/lib/shotText';
import { toDrafts } from '../src/lib/shotImport';

test('Aracı kurumların aynı araca verdiği bütün adlar tek araçtır', () => {
  const same: Record<string, string[]> = {
    NAS100: ['US100', 'us100.cash', 'US100Cash', '#US100', 'US100.r', 'USTEC', 'USTEC.x', 'USTECH100', 'US Tech 100', 'NAS100.i', 'NAS100USD', 'OANDA:NAS100USD', 'NASDAQ', 'Nasdaq 100', 'NDX', 'NDX100', 'UT100', 'NQ1!', 'MNQH2027'],
    SPX500: ['US500', 'US500.cash', 'SP500', 'S&P 500', 'SPX', 'SPXUSD', 'SPX500USD', 'US SPX 500', 'ES1!', 'ESH7'],
    US30: ['US30.cash', 'DJ30', 'DJI', 'WS30', 'Dow Jones', 'Wall Street 30', 'YM1!'],
    XAUUSD: ['XAU/USD', 'XAUUSD.r', 'XAUUSDm', 'GOLD', 'GOLDm', 'GC1!'],
    XAGUSD: ['SILVER', 'XAG', 'XAGUSD.pro'],
    EURUSD: ['EUR/USD', 'eurusd', 'EURUSD.pro', 'EURUSD_i', 'FX:EURUSD', 'EURUSDecn1'],
    DXY: ['USDX', 'US Dollar Index', 'TVC:DXY'],
    BTCUSD: ['BTCUSDT', 'BTC'],
  };
  for (const [name, list] of Object.entries(same)) for (const x of [name, ...list]) assert.equal(marketOf(x)?.name, name, x);
  // Görüntüde karışan harf ve rakamlar
  for (const [x, name] of [['US1OO', 'NAS100'], ['NASIOO', 'NAS100'], ['US5OO', 'SPX500'], ['US3O', 'US30'], ['G0LD', 'XAUUSD']]) assert.equal(instrumentName(x), name, x);
  for (const name of Object.keys(MARKETS)) assert.equal(instrumentName(name), name);
});

test('Benzeyen başka araç karışmaz', () => {
  for (const x of ['XAUEUR', 'XAGEUR', 'BTCEUR', 'EURJPY', 'GBPJPY', 'US2000', 'GER40', 'UK100', 'JP225', 'ESP35', 'ESTX50', 'USOIL', 'NATGAS', 'SOLUSD', 'SPY', 'NASDAQ:AAPL', 'AAPL', 'SIRI', '', null, 5]) assert.equal(instrumentName(x), null, String(x));
});

test('Journal’da araç tek adla durur: tanımlı pariteler arasındaki adıyla, yoksa genel adıyla', () => {
  assert.equal(pairName('US100.cash', ['EURUSD', 'NAS100']), 'NAS100');
  assert.equal(pairName('NAS100', ['EURUSD', 'US100']), 'US100');
  assert.equal(pairName('US500.cash', ['EURUSD']), 'SPX500');
  assert.equal(pairName('US100', ['US100', 'NAS100']), 'US100', 'ikisi de tanımlıysa yazıldığı gibi');
  assert.equal(pairName('GER40.r', ['EURUSD']), 'GER40R');
});

const shot = (symbol: string, exit = '26 550.00') => `${symbol}, buy 2.00 2026.12.21 17:20:10\n26 500.00 → ${exit} 100.00\n#10000001 Açılış: 2026.12.21 15:12:05\nS/L: 26 475.00 Swap: 0.00\nT/P: 26 550.00 Komisyon: 0.00`;

test('İşlem Geçmişi: ad ne yazarsa yazsın aynı araca kaydedilir ve iki kez eklenmez', () => {
  for (const symbol of ['US100', 'US100.cash', 'USTEC', 'NAS100.i']) {
    const [d] = toDrafts(parseShot(shot(symbol)).positions, [], ['EURUSD', 'NAS100']);
    assert.deepEqual([d.trade.asset, d.r, d.suspect], ['NAS100', 2, null], symbol);
    const saved = { ...d.trade, id: 'a', asset: 'NAS100', notes: '', screenshot: null } as Trade;
    assert.equal(toDrafts(parseShot(shot(symbol)).positions, [saved], ['NAS100'])[0].existing?.id, 'a');
    assert.equal(toDrafts(parseShot(shot(symbol)).positions, [{ ...saved, entryNy: undefined }], ['NAS100'])[0].existing?.id, 'a', 'saatsiz eski kayıt');
  }
  const [hub] = parseHub('US100.cash (Buy) 02.03.27 14:35 02.03.27 16:20 $26500 $26550 1 -$2 $0 +$48').positions;
  assert.equal(hub.symbol, 'US100');
  assert.equal(parseHub('USTECH100 (Buy) 02.03.27 14:35 02.03.27 16:20 $26500 $26550 1 -$2 $0 +$48').positions[0].symbol, 'USTECH100');
});

test('Endekste yanlış okunan rakam da yakalanır: bir puanın karşılığı yuvarlak bir sayı olmalı', () => {
  const [ok] = parseShot(shot('US100')).positions, [bad] = parseShot(shot('US100', '26 580.00')).positions;
  assert.equal(isConsistent(ok), true);
  assert.equal(isConsistent(bad), false);
});
