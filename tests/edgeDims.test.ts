import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dimensionValue, dimensionLabel, buildSetupScorecard, UNSPECIFIED } from '../src/lib/setupScorecard';
import { scanDimensionsFor, computeEdgeSummary, scanPairs } from '../src/lib/edgeSummary';
import { HOUR_FINE_MIN } from '../src/lib/asiaAnalytics';
import { nyInputToTs } from '../src/lib/tradingTime';
import { trade, DAY } from './fixtures';
import type { Trade } from '../src/types';

/** Kış günü: Türkiye saati New York'tan 8 saat ileride */
const KIS = nyInputToTs('2026-12-29T12:00')!;
const t = (rr: number, p: Partial<Trade> = {}) => trade({ status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', rr, prop: true, createdAt: KIS, ...p });

test('giriş saati boyutu New York saatiyle: 1 saatlik ve 30 dakikalık dilimler', () => {
  assert.equal(dimensionValue(t(1, { entryClock: '13:20' }), 'entryHour1h'), '05:00–06:00');
  assert.equal(dimensionValue(t(1, { entryClock: '13:20' }), 'entryHour'), '05:00–05:30');
  assert.equal(dimensionValue(t(1, { entryClock: '13:45' }), 'entryHour'), '05:30–06:00');
  // Gece işlemi: Türkiye'de 02:30, New York'ta bir önceki akşam 18:30
  assert.equal(dimensionValue(t(1, { entryClock: '02:30' }), 'entryHour1h'), '18:00–19:00');
  // Yazın fark 7 saat: aynı Türkiye saati bir saat ileri düşer
  assert.equal(dimensionValue(t(1, { entryClock: '13:20', createdAt: nyInputToTs('2026-07-14T12:00')! }), 'entryHour1h'), '06:00–07:00');
  // Saati girilmemiş eski işlem: POI Sweep Time giriş saati yerine geçmez
  assert.equal(dimensionValue(t(1, { sweepTime: '02:05' }), 'entryHour1h'), UNSPECIFIED);
  assert.equal(dimensionLabel('entryHour1h'), 'Giriş Saati (NY, 1 saat)');
  assert.equal(dimensionValue(t(1, { trend: 'Reversal', type: 'SHORT' }), 'sweptSide'), 'Asia High');
  assert.equal(dimensionValue(t(1, { trend: 'Reversal', type: 'LONG' }), 'sweptSide'), 'Asia Low');
  assert.equal(dimensionValue(t(1, { trend: 'Continuation', type: 'LONG' }), 'sweptSide'), UNSPECIFIED);
  // Tek değerli boyutlar bütünü böler
  const list = [t(1, { entryClock: '13:20' }), t(1), t(-1, { entryClock: '15:10', trend: 'Reversal' })];
  for (const d of ['trend', 'session', 'sweptSide', 'entryHour1h', 'entryHour'] as const) {
    const card = buildSetupScorecard(list, [d], { minSample: 1, includeUnspecified: true });
    assert.equal(card.rows.reduce((s, r) => s + r.edge.n, 0), list.length, d);
  }
});

test('tarama alanları: az veride 1 saatlik, çok veride 30 dakikalık giriş saati; ikisi birden taranmaz', () => {
  const trades: Trade[] = [];
  for (let i = 0; i < 40; i++) {
    trades.push(t(i % 2 ? 2 : -1, { id: 'x' + i, entryClock: i % 2 ? '13:20' : '16:05', createdAt: KIS - i * DAY }));
  }
  const dims = scanDimensionsFor(trades);
  assert.ok(dims.includes('entryHour1h') && !dims.includes('entryHour'));
  const many = Array.from({ length: HOUR_FINE_MIN }, (_, i) => t(1, { id: 'm' + i, entryClock: '14:40', createdAt: KIS - i * 3600000 }));
  const d2 = scanDimensionsFor(many);
  assert.ok(d2.includes('entryHour') && !d2.includes('entryHour1h'));
  // Edge Özeti saat farkını yakalar: 05–06 NY girişleri +2R, 08–09 girişleri −1R
  const s = computeEdgeSummary(trades, 10, KIS);
  const hour = [...s.strengths, ...s.leaks].find((x) => x.dimension === 'entryHour1h');
  assert.ok(hour, 'giriş saati bulguda');
  assert.equal(hour!.dimensionLabel, 'Giriş Saati (NY, 1 saat)');
});

test('birleşim taraması: saat ile session eşleşmez; aynı işlemleri kapsayan birleşimler tek kez listelenir', () => {
  const trades: Trade[] = [];
  // İşlem Tipi ile Süpürülen Asia Tarafı (Short) aynı işlemleri ayırır
  for (let i = 0; i < 48; i++) {
    const rev = i % 2 === 1;
    trades.push(t(i % 3 === 0 ? 2 : -1, {
      id: 'p' + i, createdAt: KIS - i * DAY, trend: rev ? 'Reversal' : 'Continuation', type: 'SHORT',
      entryClock: Math.floor(i / 2) % 2 ? '13:20' : '15:10', session: Math.floor(i / 2) % 2 ? 'London' : 'NY AM', asset: Math.floor(i / 4) % 2 ? 'XAUUSD' : 'EURUSD',
    }));
  }
  const pairs = scanPairs(trades, 5, undefined, 0);
  assert.ok(pairs.length > 0);
  assert.ok(!pairs.some((p) => p.dims.includes('session') && (p.dims.includes('entryHour1h') || p.dims.includes('entryHour'))));
  const sigs = pairs.map((p) => trades.filter((x) => dimensionValue(x, p.dims[0]) === p.values[0] && dimensionValue(x, p.dims[1]) === p.values[1]).map((x) => x.id).join(','));
  assert.equal(new Set(sigs).size, sigs.length, 'tekrar eden birleşim yok');
  // Alan sırasında önce gelen kalır: Reversal + EURUSD bulunur, eşdeğeri Asia High + EURUSD düşer
  const withAsset = pairs.filter((p) => p.dims.includes('asset'));
  assert.ok(withAsset.some((p) => p.dims.includes('trend')));
  assert.ok(!withAsset.some((p) => p.dims.includes('sweptSide')));
});
