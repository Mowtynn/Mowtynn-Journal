import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scopeTrades, scopeKey, scopeLabel } from '../src/lib/accountScope';
import { applyGlobalFilters, type GlobalTradeFilters } from '../src/lib/tradeFilters';
import { planQuestion } from '../src/lib/weeklyReview';
import { nyInputToTs } from '../src/lib/tradingTime';
import { trade, NOW } from './fixtures';

const trades = [
  // Eski hesap takibinden kalan kayıtlar (Challenge / Funded, hesap bağı) Prop sayılır
  trade({ id: 'a', status: 'WIN', rr: 2, accountId: 'c1', accountStage: 1, accountCategory: 'CHALLENGE' }),
  trade({ id: 'b', status: 'LOSS', rr: -1, accountId: 'c2' }),
  trade({ id: 'c', status: 'WIN', rr: 1, accountCategory: 'FUNDED', platform: 'Funded' }),
  // Yeni kayıtlar
  trade({ id: 'p', status: 'WIN', rr: 1, prop: true }),
  trade({ id: 'd', status: 'WIN', rr: 3, accountCategory: 'DEMO' }),
  trade({ id: 'e', status: 'LOSS', rr: -1 }), // hesap alanı olmayan eski işlem → Demo
];
const ids = (list: { id: string }[]) => list.map((t) => t.id).sort().join(',');

test('kapsam: Prop ve Demo birbirine karışmaz; eski Challenge / Funded kayıtları Prop', () => {
  assert.equal(ids(scopeTrades(trades, 'PROP')), 'a,b,c,p');
  assert.equal(ids(scopeTrades(trades, 'DEMO')), 'd,e');
  // Demo işaretli kayıt başka alanlarla Prop'a kaymaz
  assert.equal(ids(scopeTrades([trade({ id: 'x', status: 'WIN', rr: 1, accountCategory: 'DEMO', accountId: 'eski' })], 'DEMO')), 'x');
});

test('üst filtre: hesap türü diğer filtrelerle birlikte uygulanır', () => {
  const base: GlobalTradeFilters = {
    activeAccountCategory: 'PROP',
    globalDateLimit: 'ALL',
    globalSelectedAssets: [],
    globalSelectedSessions: [],
    globalSelectedStatuses: [],
    globalSelectedTypes: [],
    globalSelectedTrendTypes: [],
  };
  assert.equal(ids(applyGlobalFilters(trades, base, NOW)), 'a,b,c,p');
  assert.equal(ids(applyGlobalFilters(trades, { ...base, globalSelectedStatuses: ['WIN'] }, NOW)), 'a,c,p');
  assert.equal(ids(applyGlobalFilters(trades, { ...base, activeAccountCategory: 'DEMO' }, NOW)), 'd,e');
});

test('kapsam anahtarı ve adı', () => {
  assert.equal(scopeKey('PROP'), '');
  assert.equal(scopeKey('DEMO'), 'demo');
  assert.equal(scopeLabel('PROP'), 'Prop');
  assert.equal(scopeLabel('DEMO'), 'Demo');
});

test('haftanın sorusu kapsam başına ayrıdır', () => {
  const sat = Date.parse('2027-01-09T12:00:00Z');
  const wk = [trade({ id: 'w', status: 'WIN', rr: 1, prop: true, createdAt: nyInputToTs('2027-01-05T09:30')! }), trade({ id: 'd', status: 'WIN', rr: 1, accountCategory: 'DEMO', onPlan: true, createdAt: nyInputToTs('2027-01-05T09:30')! })];
  assert.deepEqual(planQuestion(scopeTrades(wk, 'PROP'), sat)?.open.map((t) => t.id), ['w']);
  assert.equal(planQuestion(scopeTrades(wk, 'DEMO'), sat), null);
});
