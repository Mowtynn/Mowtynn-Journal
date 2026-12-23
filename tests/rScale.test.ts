import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyToR, posToR, R_HI, R_LO, rToPos } from '../src/lib/rScale';

test('sonuç cetveli: uçlar, tek ondalık, tam sayılar yakınken yakalanır', () => {
  assert.equal(posToR(0), R_LO);
  assert.equal(posToR(1), R_HI);
  assert.equal(posToR(-3), R_LO);
  assert.equal(posToR(9), R_HI);
  for (let r = R_LO; r <= R_HI; r++) {
    assert.equal(posToR(rToPos(r)), r);
    assert.equal(posToR(rToPos(r + 0.06)), r, `${r} yakınında`);
    assert.ok(Object.is(posToR(rToPos(0)), 0), 'eksi sıfır olmaz');
  }
  // Aradaki değerler tek ondalıkla seçilebilir
  for (const r of [-0.5, 0.3, 1.5, 2.2, 3.8]) assert.equal(posToR(rToPos(r)), r);
  for (let p = 0; p <= 1; p += 0.01) assert.ok(Math.abs(posToR(p) * 10 - Math.round(posToR(p) * 10)) < 1e-9);
});

test('cetvel dışındaki sonuç uçta durur', () => {
  assert.equal(rToPos(9.4), 1);
  assert.equal(rToPos(-3), 0);
});

test('klavye: ok 0,1 · PageUp / PageDown 1 · Home / End uçlar; başka tuş yok sayılır', () => {
  assert.equal(keyToR('ArrowRight', null), 0.1);
  assert.equal(keyToR('ArrowLeft', 2), 1.9);
  assert.equal(keyToR('PageUp', 1.5), 2.5);
  assert.equal(keyToR('PageDown', -0.5), R_LO);
  assert.equal(keyToR('Home', 3), R_LO);
  assert.equal(keyToR('End', 3), R_HI);
  assert.equal(keyToR('ArrowUp', R_HI), R_HI);
  assert.equal(keyToR('a', 1), null);
});
