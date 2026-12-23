import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expectancyWithout } from '../src/lib/tradeInsight';
import { trade } from './fixtures';

const t = (id: string, rr: number, p = {}) => trade({ id, rr, status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', prop: true, ...p });

test('işlem detayındaki ortalama: bu işlem hariç, aynı hesap türünden, en az 3 işlem', () => {
  const all = [t('a', 4), t('b', 2), t('c', -1), t('d', 2), t('h', 9, { prop: undefined, accountCategory: 'DEMO' })];
  assert.deepEqual(expectancyWithout(all[0], all), { avgR: 1, n: 3 });
  assert.deepEqual(expectancyWithout(all[1], all), { avgR: 1.67, n: 3 });
  // Hesapsız işlem prop'larla kıyaslanmaz; yeterli işlem yoksa gösterilmez
  assert.equal(expectancyWithout(all[4], all), null);
  assert.equal(expectancyWithout(all[0], all.slice(0, 3)), null);
  assert.equal(expectancyWithout(all[0], []), null);
  // Sonucu sayı olmayan kayıt ortalamaya girmez
  assert.deepEqual(expectancyWithout(all[0], [...all, t('x', Number.NaN)]), { avgR: 1, n: 3 });
});
