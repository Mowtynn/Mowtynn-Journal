import test from 'node:test';
import assert from 'node:assert/strict';
import { formatClockTyping, parseClockTyping } from '../src/lib/clockTyping';

const type = (keys: string) => keys.split('').reduce((v, k) => formatClockTyping(v + k), '');

test('saat yazımı: dört rakam 13:20 olur, iki nokta kendiliğinden gelir', () => {
  assert.equal(type('1320'), '13:20');
  assert.deepEqual(parseClockTyping('13:20'), { h: 13, m: 20 });
  assert.deepEqual(parseClockTyping(type('0005')), { h: 0, m: 5 });
});
test('saat yazımı: kendi iki noktasını koyan da yazabilir', () => {
  assert.equal(type('9:05'), '9:05');
  assert.deepEqual(parseClockTyping('9:05'), { h: 9, m: 5 });
  assert.equal(type('13:20'), '13:20');
  assert.equal(formatClockTyping('13.20'), '13:20');
});
test('saat yazımı: üç rakam H:mm sayılır', () => {
  // Alanda "90:5" görünür; tamamlanınca 09:05
  assert.equal(type('905'), '90:5');
  assert.deepEqual(parseClockTyping('90:5'), { h: 9, m: 5 });
});
test('saat yazımı: eksik ve geçersiz yazım değer üretmez', () => {
  assert.equal(parseClockTyping(''), null);
  assert.equal(parseClockTyping('13'), null);
  assert.equal(parseClockTyping('25:10'), null);
  assert.equal(parseClockTyping('13:75'), null);
  assert.equal(formatClockTyping('ab'), '');
});
test('saat yazımı: fazla rakam ve harf atılır', () => {
  assert.equal(formatClockTyping('132055'), '13:20');
  assert.equal(formatClockTyping('1a3b2c0'), '13:20');
});
