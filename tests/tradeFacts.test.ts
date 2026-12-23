import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tradeFacts } from '../src/lib/tradeFacts';
import { DEFAULT_DEFINITION_TITLES } from '../src/constants/constants';
import { entryTimestamp } from '../src/lib/tradingTime';
import { trade } from './fixtures';

test('işlem girdileri: formdaki sıra; eski alanlar yalnızca doluysa, kullanıcının verdiği adlarla', () => {
  const yeni = trade({ status: 'WIN', rr: 2, createdAt: entryTimestamp('2026-12-29', '05:20')!, trend: 'Reversal', entryNy: '05:20', session: 'LON' });
  assert.deepEqual(tradeFacts(yeni).map((f) => [f.label, f.value]), [['İşlem Tipi', 'Reversal'], ['Giriş Saati', '05:20'], ['Session', 'LON']]);
  // Boş kalan girdi satırı durur (pencerede tire görünür)
  assert.deepEqual(tradeFacts({ ...yeni, entryNy: undefined, trend: undefined }).map((f) => f.value), ['', '', 'LON']);
  // Giriş saati sorulmadan önceki işlemde satır yok; doluysa eski alanlar en sonda
  const eski = trade({ status: 'LOSS', rr: -1, createdAt: entryTimestamp('2026-12-11', '02:20')!, trend: 'Reversal', session: 'LON', level: 'PDH/PDL', sweepTime: '02:15', target: 'CRT', confirmationTags: ['SMT', 'LRLR'] });
  assert.deepEqual(tradeFacts(eski).map((f) => f.label), ['İşlem Tipi', 'Session', 'Seviye', 'POI Sweep Time', 'Target', 'Confirmations']);
  assert.equal(tradeFacts(eski).at(-1)?.value, 'SMT, LRLR');
  assert.equal(tradeFacts(yeni, { ...DEFAULT_DEFINITION_TITLES, sessions: 'Oturum Saati' })[2].label, 'Oturum Saati');
});
