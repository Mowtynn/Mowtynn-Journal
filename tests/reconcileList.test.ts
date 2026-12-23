import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcileList, sameRecord, mergeCloudSnapshot, byCreatedDesc } from '../src/lib/recordStore';

type R = { id: string; createdAt: number; v?: number; tags?: string[] };

test('sameRecord: anahtar sırası ve undefined alanlar önemsiz', () => {
  assert.equal(sameRecord({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1, d: undefined }), true);
  assert.equal(sameRecord({ a: 1 }, { a: 2 }), false);
  assert.equal(sameRecord([1, 2], [2, 1]), false);
  assert.equal(sameRecord({ a: [] }, { a: {} }), false);
});

test('reconcileList: değişiklik yoksa aynı dizi, değişen kayıt yeni nesne', () => {
  const prev: R[] = [{ id: 'a', createdAt: 2, tags: ['x'] }, { id: 'b', createdAt: 1 }];
  const same = prev.map((r) => JSON.parse(JSON.stringify(r)) as R);
  assert.equal(reconcileList(prev, same), prev);

  const changed = [{ ...same[0], v: 5 }, same[1]];
  const out = reconcileList(prev, changed);
  assert.notEqual(out, prev);
  assert.notEqual(out[0], prev[0]);
  assert.equal(out[1], prev[1]);

  const reordered = [same[1], same[0]];
  const out2 = reconcileList(prev, reordered);
  assert.notEqual(out2, prev);
  assert.equal(out2[0], prev[1]);
});

test('mergeCloudSnapshot: aynı bulut verisi tekrar gelince referans korunur', () => {
  const local: R[] = [{ id: 'a', createdAt: 2 }, { id: 'b', createdAt: 1 }];
  const cloud = local.map((r) => ({ ...r }));
  const res = mergeCloudSnapshot(cloud, local, { fromServer: true, held: new Set(), synced: new Set(['a', 'b']), sort: byCreatedDesc<R> });
  assert.equal(res.list, local);
});
