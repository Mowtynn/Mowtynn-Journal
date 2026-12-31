import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingFields, logicProblem } from '../src/lib/integrity';
import { nyInputToTs } from '../src/lib/tradingTime';
import { trade } from './fixtures';

const complete = {
  stopPips: 10, tpPips: 30, asiaRangePips: 20,
  asiaRange: 'Swept' as const, trend: 'Continuation', newsDay: false, entryModels: ['Breaker'],
};

test('tam kayıtta eksik yok', () => {
  assert.deepEqual(missingFields(trade({ status: 'WIN', rr: 2, prop: true, ...complete })), []);
  assert.deepEqual(missingFields(trade({ status: 'WIN', rr: 2, accountId: 'a', ...complete })), []);
  assert.deepEqual(missingFields(trade({ status: 'WIN', rr: 2, accountCategory: 'DEMO', ...complete })), []);
});

test('hesap türü zorunlu: ne Prop ne Demo seçilmişse "Hesap" eksik; risk artık sorulmaz', () => {
  assert.ok(missingFields(trade({ status: 'WIN', rr: 2, ...complete })).includes('Hesap'));
  assert.ok(!missingFields(trade({ status: 'WIN', rr: 2, accountCategory: 'FUNDED', ...complete })).includes('Hesap'));
  assert.ok(!missingFields(trade({ status: 'WIN', rr: 2, prop: true, ...complete })).includes('Risk %'));
});

test('analiz alanları eksikse listelenir', () => {
  const m = missingFields(trade({ status: 'WIN', rr: 2, accountCategory: 'DEMO' }));
  assert.ok(m.includes('İşlem Tipi'));
  // Giriş saati sorulmadan önceki işlemde eksik sayılmaz, sonrakinde sayılır
  assert.ok(!m.includes('Giriş Saati'));
  assert.ok(missingFields(trade({ status: 'WIN', rr: 2, prop: true, trend: 'Reversal', createdAt: nyInputToTs('2026-12-29T14:00')! })).includes('Giriş Saati'));
  assert.deepEqual(missingFields(trade({ status: 'WIN', rr: 2, prop: true, trend: 'Reversal', entryNy: '05:20', createdAt: nyInputToTs('2026-12-29T14:00')! })), []);
  for (const k of ['Asia Range', 'News Day', 'Entry Model', 'Target', 'Session']) assert.ok(!m.includes(k), `${k} formdan kaldırıldı / otomatik`);
  for (const k of ['Stop Pip', 'TP Pip', 'Asia Range Pip']) assert.ok(!m.includes(k), `${k} artık istenmez`);
});

test('mantık hataları: durum ile R çelişirse', () => {
  for (const [status, rr] of [['WIN', -1], ['LOSS', 1], ['BREAKEVEN', 0.5], ['WIN', 0.1]] as const) assert.equal(logicProblem(trade({ status, rr })), 'Durum Sonuçla Uyuşmuyor');
  assert.equal(logicProblem(trade({ status: 'BREAKEVEN', rr: -0.1 })), null);
  assert.equal(logicProblem(trade({ status: 'WIN', rr: 2 })), null);
  assert.equal(logicProblem(trade({ status: 'WIN', rr: 2, asset: '' })), 'Parite veya Durum Eksik');
  // Sonucu okunamayan kayıt breakeven sayılmaz, adıyla görünür
  for (const status of ['WIN', 'LOSS'] as const) assert.equal(logicProblem(trade({ status, rr: NaN })), 'Sonuç Eksik');
  // Yönü ya da tarihi okunamayan kayıt analizlere girmez: kontrol listesinde görünür
  assert.equal(logicProblem(trade({ status: 'WIN', rr: 2, type: '' as never })), 'Yön Eksik');
  assert.equal(logicProblem(trade({ status: 'WIN', rr: 2, createdAt: NaN })), 'Tarih Eksik');
});
