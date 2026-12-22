import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SETUP_DIMENSIONS, DEFAULT_SETUP_DIMENSIONS } from '../src/lib/setupScorecard';
import { SCAN_DIMENSIONS, scanDimensionsFor } from '../src/lib/edgeSummary';
import { applyGlobalFilters, EMPTY_EXTRA_FILTERS, FILTER_DIMENSIONS, countExtraFilters, sanitizeExtraFilters } from '../src/lib/tradeFilters';
import { REQUIRABLE_FIELDS } from '../src/lib/requiredFields';
import { SETUP_FIELDS } from '../src/lib/tradeCompleteness';
import { FORM_LABEL_KEYS } from '../src/constants/constants';
import { isValidTrade, normalizeTrade } from '../src/lib/tradeModel';
import { prepareTradeSave } from '../src/lib/recordStore';
import { trade, NOW, DAY } from './fixtures';
import type { Trade } from '../src/types';

/* Formdan kalkan alanlar (Seviye, POI Sweep Time, Target, Confirmations; daha önce POI Timeframe, Asia Range):
   analizde ve filtrede yoklar, ama eski işlemlerdeki değerleri hiçbir adımda kaybolmaz. */

const old = (p: Partial<Trade> = {}): Trade =>
  normalizeTrade(trade({
    id: 'eski', status: 'WIN', rr: 2, prop: true, createdAt: NOW - 3 * DAY, trend: 'Reversal', session: 'London',
    level: 'PDH/PDL', sweepTime: '02:05', target: 'Asia H/L', confirmationTags: ['SMT', 'cTrend'], poiTimeframe: '4H', asiaRange: 'Range',
    entryModels: ['Breaker'], tpTargets: ['PDH / PDL'], planFidelity: 'A+', accountId: 'acc1', accountStage: 1, riskPct: 0.5,
    ...p,
  }));

test('kaldırılan alanlar form, zorunlu alan, eksik alan, karne, tarama ve filtre listelerinde yok', () => {
  const gone = ['level', 'levels', 'target', 'targets', 'sweepTime', 'sweepHour', 'sweepHour1h', 'premiumDiscount', 'premiumDiscounts', 'confCount', 'poiZone', 'poiTimeframe', 'asiaRange', 'sweptSide'];
  const lists: Record<string, readonly string[]> = {
    form: FORM_LABEL_KEYS,
    zorunlu: REQUIRABLE_FIELDS.map((f) => f.id),
    eksik: SETUP_FIELDS.map((f) => f.field),
    karne: SETUP_DIMENSIONS.map((d) => d.id),
    varsayılan: DEFAULT_SETUP_DIMENSIONS,
    tarama: SCAN_DIMENSIONS,
    filtre: FILTER_DIMENSIONS,
  };
  for (const [name, list] of Object.entries(lists)) for (const k of gone) assert.ok(!list.includes(k), `${name}: ${k}`);
  // Eski işlemler taransa da kaldırılan alanlardan boyut üretilmez
  assert.ok(scanDimensionsFor(Array.from({ length: 30 }, () => old())).every((d) => !d.startsWith('conf')));
});

test('düzenleyip kaydetme: form yalnızca kendi alanlarını yazar, eski değerlerin hepsi kalır', () => {
  const before = old();
  // Formun gönderdiği kayıt (AddTradeForm): R ve not değişti
  const saved = normalizeTrade(prepareTradeSave([before], {
    id: 'eski', createdAt: before.createdAt, asset: 'EURUSD', type: 'LONG', status: 'WIN', rr: 3,
    trend: 'Reversal', entryClock: undefined, session: 'London', notes: 'not', screenshot: undefined, prop: true, accountCategory: undefined, quickEntry: undefined,
  }, 0, () => 'x').trade);
  const { rr, notes, ...rest } = saved;
  const { rr: rr0, notes: notes0, ...rest0 } = before;
  assert.equal(rr, 3);
  assert.equal(notes, 'not');
  assert.deepEqual([rr0, notes0], [2, '']);
  assert.deepEqual(rest, rest0);
  assert.equal('entryClock' in saved, false);
  assert.ok(isValidTrade(saved));
});

test('kayıtlı eski filtreler okunurken düşer: gizli filtre listeyi süzmez', () => {
  const saved = sanitizeExtraFilters({
    premiumDiscounts: ['SMT'],
    dims: { level: ['FVG'], target: ['CRT'], poiZone: ['4H+'], poiTimeframe: ['4H'], sweepHour: ['02:00–02:30'], weekday: ['Pazartesi'] },
  });
  assert.equal('premiumDiscounts' in saved, false);
  assert.deepEqual(saved.dims, { weekday: ['Pazartesi'] });
  const only = sanitizeExtraFilters({ premiumDiscounts: ['SMT'], dims: { level: ['FVG'] } });
  assert.deepEqual(only, EMPTY_EXTRA_FILTERS);
  assert.equal(countExtraFilters(only), 0);
  const list = [old(), old({ id: 'b', level: 'CRT', confirmationTags: undefined })];
  const out = applyGlobalFilters(list, {
    activeAccountCategory: 'PROP', globalDateLimit: 'all', globalSelectedAssets: [], globalSelectedSessions: [],
    globalSelectedStatuses: [], globalSelectedTypes: [], globalSelectedTrendTypes: [], globalExtra: only,
  }, NOW);
  assert.equal(out.length, 2);
});
