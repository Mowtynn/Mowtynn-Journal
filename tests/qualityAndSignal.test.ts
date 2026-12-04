import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signalStrength } from '../src/lib/setupScorecard';
import { edgeFromR } from '../src/lib/asiaAnalytics';


test('bulgu güveni: olumlu bulgu 30 işlemden önce kesin sayılmaz; açık sızıntı beklemez', () => {
  const pos = (n: number) => edgeFromR(Array.from({ length: n }, (_, i) => (i % 3 === 2 ? -1 : 2)), Array.from({ length: n }, (_, i) => (i % 3 === 2 ? 'LOSS' : 'WIN')));
  assert.equal(signalStrength(pos(9)), 'EARLY');
  assert.equal(signalStrength(pos(30)), 'CONFIRMED');
  const leak = edgeFromR([-1, -1, -1, -1, -1, -1], ['LOSS', 'LOSS', 'LOSS', 'LOSS', 'LOSS', 'LOSS']);
  assert.equal(signalStrength({ ...leak, expHi: -0.5 }), 'CONFIRMED');
  const mixed = edgeFromR([-1, 2, -1, -1, 1], ['LOSS', 'WIN', 'LOSS', 'LOSS', 'WIN']);
  assert.equal(signalStrength(mixed), 'EARLY');
});
