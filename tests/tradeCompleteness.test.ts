import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeIncomplete, setupFieldTitle, SETUP_FIELDS } from '../src/lib/tradeCompleteness';
import { DEFAULT_DEFINITION_TITLES } from '../src/constants/constants';
import { computeCoverage } from '../src/lib/asiaAnalytics';
import { trade, NOW, DAY } from './fixtures';
import type { Trade } from '../src/types';

const full: Partial<Trade> & Pick<Trade, 'rr' | 'status'> = { rr: 2, status: 'WIN', level: 'PDH/PDL', target: 'Asia H/L', asiaRange: 'Range', trend: 'Reversal', sweepTime: '05:45', session: 'NY', confirmationTags: ['SMT'] };

test('dolu işlem eksik sayılmaz; boş alanlar form sırasıyla listelenir', () => {
  const missing = (t: Trade) => SETUP_FIELDS.filter((f) => !f.filled(t)).map((f) => f.label);
  assert.deepEqual(missing(trade({ ...full })), []);
  assert.deepEqual(missing(trade({ ...full, target: undefined, confirmationTags: [] })), ['Target', 'Confirmations']);
  // POI Timeframe formdan kalktı: boşluğu eksik sayılmaz (POI bölgesi türetilir)
  assert.equal(SETUP_FIELDS.some((f) => f.field === 'poiTimeframe'), false);
  assert.equal(summarizeIncomplete([trade({ ...full })]).trades.length, 0);
});

test('özet: yalnızca eksik işlemler, en yeni önce; alan sayıları form sırasıyla', () => {
  const a = trade({ ...full, id: 'a', createdAt: NOW - 2 * DAY, confirmationTags: [] });
  const b = trade({ ...full, id: 'b', createdAt: NOW, target: undefined, confirmationTags: [] });
  const c = trade({ ...full, id: 'c', createdAt: NOW - DAY });
  const s = summarizeIncomplete([a, b, c]);
  assert.deepEqual(s.trades.map((t) => t.id), ['b', 'a']);
  assert.deepEqual(s.byField.map((x) => [x.field.label, x.count]), [['Target', 1], ['Confirmations', 2]]);
});

test('özet saklanma sırasından bağımsız (eşit zamanda kimlik sırası)', () => {
  const x = trade({ id: 'x', createdAt: NOW, rr: 1, status: 'WIN' });
  const y = trade({ id: 'y', createdAt: NOW, rr: 1, status: 'WIN' });
  assert.deepEqual(summarizeIncomplete([y, x]).trades.map((t) => t.id), ['x', 'y']);
  assert.deepEqual(summarizeIncomplete([x, y]).trades.map((t) => t.id), ['x', 'y']);
});

test('veri eksiği panosu aynı alan listesini kullanır', () => {
  const rows = computeCoverage([trade({ ...full }), trade({ ...full, confirmationTags: [] })]);
  assert.deepEqual(rows.map((r) => r.label), SETUP_FIELDS.map((f) => f.label));
  const conf = rows.find((r) => r.label === 'Confirmations')!;
  assert.equal(conf.filled, 1);
  assert.equal(conf.pct, 50);
  assert.ok(rows.every((r) => r.unlocks.length > 0));
});

test('başlıklar: kullanıcının verdiği başlık kullanılır, yoksa varsayılan', () => {
  const conf = SETUP_FIELDS.find((f) => f.field === 'premiumDiscount')!;
  assert.equal(setupFieldTitle(conf), 'Confirmations');
  assert.equal(setupFieldTitle(conf, { ...DEFAULT_DEFINITION_TITLES, premiumDiscounts: 'Onaylar (Konfluens)' }), 'Onaylar');
  // Varsayılan başlıklar alan listesindeki etiketlerle aynı: hatırlatma ile veri eksiği panosu aynı adları gösterir
  assert.deepEqual(SETUP_FIELDS.map((f) => setupFieldTitle(f, DEFAULT_DEFINITION_TITLES)), SETUP_FIELDS.map((f) => f.label));
});

test('Ana Panel hatırlatması yalnızca verilen (zorunlu) alanlara bakar', () => {
  const req = SETUP_FIELDS.filter((f) => ['level', 'sweepTime'].includes(f.field));
  const t = trade({ ...full, id: 'z', confirmationTags: [], asiaRange: undefined });
  assert.equal(summarizeIncomplete([t], req).trades.length, 0);
  assert.equal(summarizeIncomplete([{ ...t, level: undefined }], req).trades.length, 1);
});
