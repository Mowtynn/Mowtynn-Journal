import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeEdgeSummary, cachedEdgeAnalysis } from '../src/lib/edgeSummary';
import { NOW, DAY, trade } from './fixtures';
import type { Trade } from '../src/types';

const t = (rr: number, p: Partial<Trade> = {}, i = 0) =>
  trade({ status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', rr, createdAt: NOW - (200 - i) * DAY, ...p });

test('sızıntı ve güç: yeterli örneklemli tekil alan değerleri', () => {
  const list = [
    ...Array.from({ length: 10 }, (_, i) => t(i % 4 === 0 ? -1 : 2, { session: 'London', riskPct: 0.5 }, i - 2)),
    ...Array.from({ length: 8 }, (_, i) => t(i === 0 ? 1 : -1, { session: 'NY PM', riskPct: 1 }, i + 10)),
    t(5, { session: 'Asia' }, 30), // az örneklem: listede yok
  ];
  const s = computeEdgeSummary(list);
  assert.equal(s.total, 19);
  assert.equal(s.leaks[0].value, 'NY PM');
  assert.equal(s.leaks[0].edge.netR, -6);
  assert.equal(s.strengths[0].value, 'London');
  assert.ok(!s.leaks.concat(s.strengths).some((x) => x.value === 'Asia'));
  // olumlu bulguya yüksek eşik: kanıtlanmamış 8 işlemli pozitif alan "daha çok yap"a girmez
  const few = computeEdgeSummary(list.filter((x) => x.session !== 'London' || x.createdAt > NOW - 200 * DAY));
  assert.ok(!few.strengths.some((x) => x.value === 'London'));
});

test('boş liste güvenli', () => {
  const s = computeEdgeSummary([]);
  assert.equal(s.total, 0);
  assert.deepEqual(s.leaks, []);
  assert.deepEqual(s.bestSetups, []);
});


test('kural zamanları: kaldırılan girdiler temizlenir, Trend → İşlem Tipi (birleşik kurallarda da)', async () => {
  const { migrateRuleSince } = await import('../src/lib/ruleSince');
  const out = migrateRuleSince({
    'TAKE|Sweep Saati (NY, 30 dk): 02:00–02:30': 5,
    'TAKE|POI Sweep Saati (NY, 1 saat): 02:00–03:00': 7,
    'TAKE|Seviye: PDH/PDL': 1,
    'TAKE|Target: Asia H/L': 1,
    'TAKE|POI Bölgesi: 4H+': 1,
    'AVOID|Confirmations: SMT': 1,
    'AVOID|Confirmation: SMT: Var': 1,
    'AVOID|Confirmation Sayısı: 1 confirmation': 1,
    'TAKE|Entry TF: 5M': 1,
    'AVOID|Trend: Reversal + Session: NY AM': 3,
    'AVOID|İşlem Tipi: Reversal + Session: NY AM': 6,
    'AVOID|Trend: Reversal + PD Array: Premium': 4,
    'AVOID|Session: London + Seviye: FVG': 4,
    'TAKE|Giriş Saati (NY, 1 saat): 05:00–06:00': 8,
    'TAKE|Session: London': 2,
    bozuk: 'x',
  });
  assert.deepEqual(out, {
    'AVOID|İşlem Tipi: Reversal + Session: NY AM': 3,
    'TAKE|Giriş Saati (NY, 1 saat): 05:00–06:00': 8,
    'TAKE|Session: London': 2,
  });
  assert.deepEqual(migrateRuleSince(null), {});
});

test('cachedEdgeAnalysis: aynı liste ve gün için sonuç yeniden kullanılır, değişince yeniden hesaplanır', () => {
  const list = Array.from({ length: 24 }, (_, i) => t(i % 3 === 0 ? -1 : 2, { session: i % 2 ? 'London' : 'NY AM' }, i));
  const a = cachedEdgeAnalysis(list, NOW);
  assert.equal(cachedEdgeAnalysis(list, NOW), a, 'aynı liste + aynı gün: aynı nesne');
  assert.equal(cachedEdgeAnalysis(list, NOW + 3600_000), a, 'aynı gün içinde saat farkı önbelleği bozmaz');
  assert.notEqual(cachedEdgeAnalysis(list, NOW + 2 * DAY), a, 'takvim günü değişince "son 7 gün" yeniden sayılır');
  const copy = [...list];
  const b = cachedEdgeAnalysis(copy, NOW);
  assert.notEqual(b, a, 'yeni liste nesnesi: yeniden hesaplanır');
  assert.deepEqual(b.summary.total, computeEdgeSummary(copy, undefined, NOW).total);
  assert.equal(b.summary.total, 24);
  assert.equal(typeof b.oos.ready, 'boolean');
});
