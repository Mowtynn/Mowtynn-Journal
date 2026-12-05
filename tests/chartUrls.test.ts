import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tvSnapshotUrl, normalizeChartLink, isChartShareLink, isTradingViewShare, isOpenMarketShare, isHttpLink } from '../src/lib/chartUrls';
import { siteTokenExpiry, gateStart } from '../src/lib/siteToken';

test('TradingView görsel adresi linkten çıkar (klasör: kimliğin ilk harfi, küçük)', () => {
  assert.equal(tvSnapshotUrl('https://www.tradingview.com/x/AbC123xy/'), 'https://s3.tradingview.com/snapshots/a/AbC123xy.png');
  assert.equal(tvSnapshotUrl('https://tradingview.com/x/9bY8T3jP'), 'https://s3.tradingview.com/snapshots/9/9bY8T3jP.png');
  assert.equal(tvSnapshotUrl('https://www.tradingview.com/x/Qw12Er34/?s=1'), 'https://s3.tradingview.com/snapshots/q/Qw12Er34.png');
  assert.equal(tvSnapshotUrl('  https://www.tradingview.com/x/Zz99Yy88/#a  '), 'https://s3.tradingview.com/snapshots/z/Zz99Yy88.png');
  // Paylaşım linki değilse ya da kimlik okunamıyorsa tahmin yapılmaz (sunucuya sorulur)
  assert.equal(tvSnapshotUrl('https://www.tradingview.com/chart/3O8fTZ6l/'), null);
  assert.equal(tvSnapshotUrl('https://www.tradingview.com/x/'), null);
  assert.equal(tvSnapshotUrl('https://www.tradingview.com/x/ab-cd/'), null);
  assert.equal(tvSnapshotUrl('https://share.openmarket.xyz/abc123'), null);
  assert.equal(tvSnapshotUrl(''), null);
});

test('grafik linki türleri ve temizleme', () => {
  assert.equal(normalizeChartLink(' tradingview.com/x/AbC123xy/ '), 'https://tradingview.com/x/AbC123xy/');
  assert.equal(normalizeChartLink('www.tradingview.com/x/AbC123xy/'), 'https://www.tradingview.com/x/AbC123xy/');
  assert.ok(isTradingViewShare('https://www.tradingview.com/x/AbC123xy/'));
  assert.ok(isOpenMarketShare('https://share.openmarket.xyz/abc123'));
  assert.ok(isOpenMarketShare('https://k6a.ai/abc123'));
  assert.ok(isChartShareLink('https://k6a.ai/abc123'));
  assert.ok(!isChartShareLink('https://example.com/chart.png'));
  assert.ok(isHttpLink('https://example.com/chart.png'));
  assert.ok(!isHttpLink('not a link'));
});

test('site jetonu: bitiş zamanı jetonun içinden okunur, açılış kararı ona göre verilir', () => {
  const now = 1_800_000_000_000;
  const future = `${now + 60_000}.deadbeef`;
  const past = `${now - 1}.deadbeef`;
  assert.equal(siteTokenExpiry(future), now + 60_000);
  assert.equal(siteTokenExpiry('abc.def'), null);
  assert.equal(siteTokenExpiry('1800000000000'), null, 'imzasız');
  assert.equal(siteTokenExpiry('1800000000000.'), null, 'boş imza');
  assert.equal(siteTokenExpiry('1.2.3'), null);
  assert.equal(siteTokenExpiry(null), null);

  assert.equal(gateStart(null, now), 'login');
  assert.equal(gateStart('', now), 'login');
  assert.equal(gateStart(future, now), 'open', 'süresi dolmamış: beklemeden açılır');
  assert.equal(gateStart(past, now), 'login', 'süresi dolmuş: sunucuya sorulmadan giriş');
  assert.equal(gateStart('eski-bicim-jeton', now), 'verify', 'tanınmayan biçim: sunucu kararı beklenir');
});
