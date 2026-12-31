import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tradeFacts } from '../src/lib/tradeFacts';
import { DEFAULT_DEFINITION_TITLES } from '../src/constants/constants';
import { entryTimestamp } from '../src/lib/tradingTime';
import { trade } from './fixtures';
import { bare, sold as priced } from './priced';

test('işlem girdileri: formdaki sıra; eski alanlar yalnızca doluysa, kullanıcının verdiği adlarla', () => {
  const yeni = trade({ status: 'WIN', rr: 2, createdAt: entryTimestamp('2026-12-29', '05:20')!, trend: 'Reversal', entryNy: '05:20', session: 'LON' });
  assert.deepEqual(tradeFacts(yeni).map((f) => [f.label, f.value]), [['İşlem Tipi', 'Reversal'], ['Giriş Saati', '05:20'], ['Session', 'LON']]);
  // Boş kalan girdi satırı durur (pencerede tire görünür)
  assert.deepEqual(tradeFacts({ ...yeni, entryNy: undefined, trend: undefined }).map((f) => f.value), ['', '', 'LON']);
  // Giriş saati sorulmadan önceki işlemde satır yok; doluysa eski alanlar en sonda
  const eski = trade({ status: 'LOSS', rr: -1, createdAt: entryTimestamp('2026-12-11', '02:20')!, trend: 'Reversal', session: 'LON', level: 'PDH/PDL', sweepTime: '02:15', target: 'CRT', confirmationTags: ['SMT', 'LRLR'] });
  assert.deepEqual(tradeFacts(eski).map((f) => f.label), ['İşlem Tipi', 'Session', 'Seviye', 'POI Sweep Time', 'Target', 'Confirmations']);
  assert.equal(tradeFacts(eski).at(-1)?.value, 'SMT, LRLR');
  assert.equal(tradeFacts(yeni, { ...DEFAULT_DEFINITION_TITLES, sessions: 'Oturum Saati' })[2].label, 'Oturum Saati');
});

test('yazılan sonuç platform fiyatlarını tutmuyorsa fiyata göre sonuç da görünür', () => {
  const at = entryTimestamp('2026-12-29', '05:20')!;
  const sold = (rr: number, fill: object) => trade({ status: rr < 0 ? 'LOSS' : 'WIN', rr, type: 'SHORT', createdAt: at, entryNy: '05:20', fill: { entry: 1.2, exit: 1.197, stop: 1.202, openedAt: at, closedAt: at + 3_600_000, ...fill } });
  const seen = (t: ReturnType<typeof sold>) => tradeFacts(t).find((f) => f.key === 'priceR')?.value;
  assert.equal(seen(sold(2.4, {})), '+1.5R');
  // Küçük fark komisyon ve yuvarlamadır
  assert.equal(seen(sold(1.7, {})), undefined);
  // Stop bilinmiyorsa ya da girişin öteki yanındaysa söylenecek bir şey yoktur
  assert.equal(seen(sold(2.4, { stop: undefined })), undefined);
  assert.equal(seen(sold(2.4, { stop: 1.199 })), undefined);
  assert.equal(seen(sold(-1, { exit: 1.202 })), undefined);
});

test('İlk stop biliniyorsa pencerede ve fiyata göre sonuçta kapanıştaki stop onun yerine geçmez', () => {
  const at = entryTimestamp('2026-12-29', '05:20')!;
  const seen = (rr: number, fill: object) => {
    const facts = tradeFacts(trade({ status: 'WIN', rr, type: 'SHORT', createdAt: at, entryNy: '05:20', fill: { entry: 1.2, exit: 1.196, openedAt: at, closedAt: at + 3_600_000, ...fill } }));
    return ['stop', 'priceR'].map((k) => facts.find((f) => f.key === k)?.value);
  };
  // 20 pip ilk stop yolda 5 pipe çekilmiş: kayıtlı +2R fiyatla tutar, 8R diye bir şey yoktur
  assert.deepEqual(seen(2, { stop: 1.2005, first: { stop: 1.202 } }), ['1.20200', undefined]);
  // Girişin ötesine çekilen stop kayda yazılmaz; ilki yine görünür
  assert.deepEqual(seen(2, { first: { stop: 1.202 } }), ['1.20200', undefined]);
  // Sonucu kapanıştaki stopla hesaplanmış kayda emir sonradan eklendiyse doğru sonuç yanında yazar
  assert.deepEqual(seen(8, { stop: 1.2005, first: { stop: 1.202 } }), ['1.20200', '+2R']);
  // Emri okunmadıysa ya da emirde yalnızca hedef varsa bilinen tek stop kapanıştakidir
  assert.deepEqual([seen(8, { stop: 1.2005 }), seen(8, { stop: 1.2005, first: { target: 1.19 } })], [['1.20050', undefined], ['1.20050', undefined]]);
});

test('platform stop yazmadıysa hesapta kullanılan stop tahmin diye yazar; ikisi de yoksa satırı yoktur', () => {
  const stop = (t: ReturnType<typeof priced>) => tradeFacts(t).filter((f) => f.key === 'stop').map((f) => [f.label, f.value]);
  const t = { ...priced(102, null), asset: 'BTCUSD' };
  assert.deepEqual([stop(t), stop(bare(t))], [[['Stop', '99.0']], [['Tahmini Stop', '99.0']]]);
  assert.deepEqual([stop({ ...bare(t), market: undefined }), stop({ ...t, fill: undefined })], [[], []]);
});
