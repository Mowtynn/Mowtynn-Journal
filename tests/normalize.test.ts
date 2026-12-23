import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTrade } from '../src/lib/tradeModel';
import { trade } from './fixtures';

test('R işareti durumla tutarlı: ters işaretli eski kayıt düzeltilir', () => {
  assert.equal(normalizeTrade({ ...trade({ status: 'LOSS', rr: 1 }) }).rr, -1);
  assert.equal(normalizeTrade({ ...trade({ status: 'WIN', rr: -2 }) }).rr, 2);
  assert.equal(normalizeTrade({ ...trade({ status: 'BREAKEVEN', rr: 3 }) }).rr, 0);
});

test('isteğe bağlı alanların türü onarılır (bulut kuralıyla uyumlu)', () => {
  const t = normalizeTrade({ ...trade({ status: 'WIN', rr: 1 }), session: 5 as any, stopPips: '12' as any, maePips: 'x' as any, accountCategory: 'X' as any, notes: undefined as any });
  assert.equal('session' in t, false);
  assert.equal(t.stopPips, 12);
  assert.equal('maePips' in t, false);
  assert.equal('accountCategory' in t, false);
  assert.equal(t.notes, '');
});

