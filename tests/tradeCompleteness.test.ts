import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeIncomplete, setupFieldTitle, SETUP_FIELDS } from '../src/lib/tradeCompleteness';
import { DEFAULT_DEFINITION_TITLES } from '../src/constants/constants';
import { computeCoverage } from '../src/lib/asiaAnalytics';
import { nyInputToTs } from '../src/lib/tradingTime';
import { trade, NOW, DAY } from './fixtures';
import type { Trade } from '../src/types';

/** Giriş saatinin sorulduğu bir gün (23 Aralık 2026 ve sonrası) */
const YENI = nyInputToTs('2026-12-29T14:00')!;
const full: Partial<Trade> & Pick<Trade, 'rr' | 'status'> = { rr: 2, status: 'WIN', createdAt: YENI, trend: 'Reversal', entryClock: '13:20', session: 'London' };

test('dolu işlem eksik sayılmaz; boş alanlar form sırasıyla listelenir', () => {
  const missing = (t: Trade) => summarizeIncomplete([t]).byField.map((x) => x.field.label);
  assert.deepEqual(missing(trade({ ...full })), []);
  assert.deepEqual(missing(trade({ ...full, entryClock: undefined, session: undefined })), ['Giriş Saati', 'Session']);
  assert.deepEqual(missing(trade({ status: 'WIN', rr: 1, createdAt: YENI })), ['İşlem Tipi', 'Giriş Saati', 'Session']);
  assert.equal(summarizeIncomplete([trade({ ...full })]).trades.length, 0);
});

test('giriş saati sorulmadan önceki işlemler saatsiz diye eksik görünmez', () => {
  const eski = trade({ ...full, createdAt: nyInputToTs('2026-12-22T21:00')!, entryClock: undefined });
  assert.equal(summarizeIncomplete([eski]).trades.length, 0);
  assert.equal(summarizeIncomplete([{ ...eski, createdAt: nyInputToTs('2026-12-23T00:05')! }]).trades.length, 1);
  // Kaldırılan alanların boşluğu eksik sayılmaz
  assert.deepEqual(SETUP_FIELDS.map((f) => f.field), ['trend', 'entryClock', 'session']);
});

test('özet: yalnızca eksik işlemler, en yeni önce; alan sayıları form sırasıyla', () => {
  const a = trade({ ...full, id: 'a', createdAt: YENI + DAY, entryClock: undefined });
  const b = trade({ ...full, id: 'b', createdAt: YENI + 3 * DAY, entryClock: undefined, session: undefined });
  const c = trade({ ...full, id: 'c', createdAt: YENI + 2 * DAY });
  const s = summarizeIncomplete([a, b, c]);
  assert.deepEqual(s.trades.map((t) => t.id), ['b', 'a']);
  assert.deepEqual(s.byField.map((x) => [x.field.label, x.count]), [['Giriş Saati', 2], ['Session', 1]]);
});

test('özet saklanma sırasından bağımsız (eşit zamanda kimlik sırası)', () => {
  const x = trade({ id: 'x', createdAt: NOW, rr: 1, status: 'WIN' });
  const y = trade({ id: 'y', createdAt: NOW, rr: 1, status: 'WIN' });
  assert.deepEqual(summarizeIncomplete([y, x]).trades.map((t) => t.id), ['x', 'y']);
  assert.deepEqual(summarizeIncomplete([x, y]).trades.map((t) => t.id), ['x', 'y']);
});

test('veri eksiği panosu aynı alan listesini kullanır; giriş saatinin paydası yalnızca sorulan işlemler', () => {
  const rows = computeCoverage([
    trade({ ...full }),
    trade({ ...full, entryClock: undefined }),
    trade({ ...full, createdAt: NOW, entryClock: undefined }), // eski kayıt: saat sorulmadı
    trade({ ...full, createdAt: NOW }), // eski kayıt ama saati sonradan girilmiş
  ]);
  assert.deepEqual(rows.map((r) => r.label), SETUP_FIELDS.map((f) => f.label));
  const clock = rows.find((r) => r.field === 'entryClock')!;
  assert.deepEqual([clock.filled, clock.base, clock.pct], [2, 3, 67]);
  assert.equal(rows.find((r) => r.field === 'session')!.base, 4);
  assert.ok(rows.every((r) => r.unlocks.length > 0));
});

test('başlıklar: kullanıcının verdiği başlık kullanılır, yoksa varsayılan', () => {
  const clock = SETUP_FIELDS.find((f) => f.field === 'entryClock')!;
  assert.equal(setupFieldTitle(clock), 'Giriş Saati');
  assert.equal(setupFieldTitle(clock, { ...DEFAULT_DEFINITION_TITLES, entryClock: 'Saat (TSİ)' }), 'Saat');
  // Varsayılan başlıklar alan listesindeki etiketlerle aynı: hatırlatma ile veri eksiği panosu aynı adları gösterir
  assert.deepEqual(SETUP_FIELDS.map((f) => setupFieldTitle(f, DEFAULT_DEFINITION_TITLES)), SETUP_FIELDS.map((f) => f.label));
});

test('Ana Panel hatırlatması yalnızca verilen (zorunlu) alanlara bakar', () => {
  const req = SETUP_FIELDS.filter((f) => ['trend', 'entryClock'].includes(f.field));
  const t = trade({ ...full, id: 'z', session: undefined });
  assert.equal(summarizeIncomplete([t], req).trades.length, 0);
  assert.equal(summarizeIncomplete([{ ...t, trend: undefined }], req).trades.length, 1);
});
