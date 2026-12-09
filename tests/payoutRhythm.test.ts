import { test } from 'node:test';
import assert from 'node:assert/strict';
import { yearRhythm } from '../src/lib/payouts';
import type { Payout } from '../src/types';

const p = (date: string, amount: number): Payout => ({ id: date + amount, date, amount, firm: 'X', createdAt: 0 });
const list = [p('2026-01-15', 300), p('2026-03-02', 200), p('2026-11-20', 600), p('2026-12-01', 100), p('2025-06-01', 1200)];

test('bu yıl: geçen aylara yayılır, çeyrekler geçen aya göre', () => {
  const r = yearRhythm(list, '2026', '2026-12-09');
  assert.equal(r.total, 1200);
  assert.equal(r.months, 12);
  assert.equal(r.monthlyAvg, 100);
  assert.deepEqual(r.quarters.map((q) => q.total), [500, 0, 0, 700]);
  assert.equal(r.quarters[0].monthlyAvg, 166.67);
  const mid = yearRhythm(list, '2026', '2026-05-10');
  assert.equal(mid.months, 5);
  assert.deepEqual(mid.quarters.map((q) => q.months), [3, 2, 0, 0]);
  assert.equal(mid.quarters[2].monthlyAvg, null);
  assert.equal(mid.monthlyAvg, 240); // yıldaki tüm kayıtlar ÷ 5 ay
});

test('geçmiş ve gelecek yıl', () => {
  const past = yearRhythm(list, '2025', '2026-12-09');
  assert.equal(past.months, 12);
  assert.equal(past.monthlyAvg, 100);
  assert.equal(past.quarters[1].total, 1200);
  const fut = yearRhythm(list, '2027', '2026-12-09');
  assert.equal(fut.months, 0);
  assert.equal(fut.monthlyAvg, null);
  assert.equal(yearRhythm([], '2026', '2026-12-09').total, 0);
});
