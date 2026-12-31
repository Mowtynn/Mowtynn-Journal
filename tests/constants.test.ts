import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getTradeAccountKind, getTradeAccountName, sanitizeDefinitionTitles } from '../src/constants/constants';

test('hesap türü: Prop ya da Demo; eski Challenge / Funded / hesap bağı Prop, alan yoksa Demo', () => {
  assert.equal(getTradeAccountKind({ prop: true }), 'PROP');
  assert.equal(getTradeAccountKind({ accountCategory: 'FUNDED' }), 'PROP');
  assert.equal(getTradeAccountKind({ accountCategory: 'CHALLENGE' }), 'PROP');
  assert.equal(getTradeAccountKind({ accountId: 'a' }), 'PROP');
  assert.equal(getTradeAccountKind({ accountCategory: 'DEMO', accountId: 'a' }), 'DEMO');
  assert.equal(getTradeAccountKind({}), 'DEMO');
  assert.equal(getTradeAccountName({ prop: true }), 'Prop');
  assert.equal(getTradeAccountName({}), 'Demo');
});

test('eski başlıklar R tabanlı adlara göç eder; PnL başlığı silinir', () => {
  const t = sanitizeDefinitionTitles({ platforms: 'Platform', rr: 'R:R Oranı', financialCard: 'Finansal Sonuç', setupCard: 'Kurulum', pnl: 'PNL' } as any) as any;
  assert.equal(t.platforms, 'Hesap');
  assert.equal(t.rr, 'Sonuç');
  assert.equal('pnl' in t, false);
  // Formda kart başlığı kalmadı
  assert.equal('financialCard' in t || 'setupCard' in t || 'basicInfoCard' in t, false);
});

test('eski varsayılan adlar yeni yazımı alır, kullanıcının verdiği ad aynen kalır', () => {
  const t = sanitizeDefinitionTitles({ rr: 'Sonuç R', notesCard: 'Analiz & Notlar', entryClock: 'Giriş Saati', trendTypes: 'İşlem Tipi', chartLink: 'Grafik Linki' });
  assert.deepEqual([t.rr, t.notesCard, t.entryClock, t.trendTypes, t.chartLink], ['Sonuç', 'Not', 'Giriş Saati', 'İşlem Tipi', 'Grafik Linki']);
  assert.equal(sanitizeDefinitionTitles({ notesCard: 'Günlüğüm' }).notesCard, 'Günlüğüm');
});

test('kullanıcının kendi başlıkları korunur', () => {
  const t = sanitizeDefinitionTitles({ platforms: 'Hesaplarım', rr: 'Getiri (R)' });
  assert.equal(t.platforms, 'Hesaplarım');
  assert.equal(t.rr, 'Getiri'); // parantezli ekler temizlenir
});

test('Premium / Discount başlığı Confirmations olur; özel başlık korunur', () => {
  assert.equal(sanitizeDefinitionTitles({ premiumDiscounts: 'Premium / Discount' }).premiumDiscounts, 'Confirmations');
  assert.equal(sanitizeDefinitionTitles({}).premiumDiscounts, 'Confirmations');
  assert.equal(sanitizeDefinitionTitles({ premiumDiscounts: 'Bölge' }).premiumDiscounts, 'Bölge');
});

test('kaldırılan Entry Time başlığı kayıttan düşer', () => {
  const out = sanitizeDefinitionTitles({ entryHours: 'Entry Time' } as any) as any;
  assert.equal('entryHours' in out, false);
});

test('baş harf büyük: girdiler ve tanımlar her kelimenin ilk harfi büyük, kısaltmalar korunur', async () => {
  const { titleCase, titleCaseList } = await import('../src/constants/constants');
  assert.equal(titleCase('asia range'), 'Asia Range');
  assert.equal(titleCase('entry model'), 'Entry Model');
  assert.equal(titleCase('giriş modeli'), 'Giriş Modeli');
  assert.equal(titleCase('inverse fvg'), 'Inverse FVG');
  assert.equal(titleCase('iFVG'), 'iFVG');
  assert.equal(titleCase('NY AM'), 'NY AM');
  assert.equal(titleCase('5M'), '5M');
  // Türkçe harfi atılınca kısaltmaya benzeyen kelime kısaltma değildir; Türkçe klavyenin "ı"sıyla yazılan kısaltma kısaltmadır
  assert.deepEqual(['beş', 'aşımı', 'açmış', 'şema', 'be', 'ıfvg', 'tp'].map(titleCase), ['Beş', 'Aşımı', 'Açmış', 'Şema', 'BE', 'IFVG', 'TP']);
  assert.equal(titleCase('continuation vs reversal'), 'Continuation vs Reversal');
  assert.deepEqual(titleCaseList(['order block', 'Order Block', 'fvg']), ['Order Block', 'FVG']);
});

test('baş harf büyük: işlem alanları okunurken düzelir', async () => {
  const { normalizeTrade } = await import('../src/lib/tradeModel');
  const t = normalizeTrade({ id: 'a', asset: 'eurusd', type: 'LONG', status: 'WIN', rr: 1, createdAt: 1, notes: '', screenshot: null, session: 'london kz', strategy: 'asia range', entryModels: ['breaker', 'inverse fvg'] } as any);
  assert.equal(t.session, 'LON');
  assert.equal(t.strategy, 'Asia Range');
  assert.deepEqual(t.entryModels, ['Breaker', 'Inverse FVG']);
});

test('Asia Range ve Sweep Time: yalnızca geçerli değerler kalır', async () => {
  const { normalizeTrade, isValidTrade, normalizeClock } = await import('../src/lib/tradeModel');
  const base = { id: 'a', asset: 'EURUSD', type: 'LONG', status: 'WIN', rr: 1, createdAt: 1, notes: '', screenshot: null };
  const ok = normalizeTrade({ ...base, asiaRange: 'sweept', sweepTime: '2:05' } as any);
  assert.equal(ok.asiaRange, 'Swept');
  assert.equal(ok.sweepTime, '02:05');
  assert.equal(isValidTrade(ok), true);
  const bad = normalizeTrade({ ...base, asiaRange: 'Silver Bullet', sweepTime: '25:00' } as any);
  assert.equal('asiaRange' in bad, false);
  assert.equal('sweepTime' in bad, false);
  assert.equal(isValidTrade({ ...base, asiaRange: 'Foo' }), false);
  assert.equal(isValidTrade({ ...base, sweepTime: '9:00' }), false);
  assert.equal(normalizeClock('0930'), '09:30');
  assert.equal(normalizeClock('23:59'), '23:59');
  assert.equal(normalizeClock('24:00'), undefined);
});

test('kaldırılan alanların başlıkları düşer, zaman dilimi eki silinmez', async () => {
  const { sanitizeDefinitionTitles, cleanDefinitionTitleString } = await import('../src/constants/constants');
  const t = sanitizeDefinitionTitles({ asiaRangeFvgs: 'Asia Range FVG', entryModels: 'Entry', tpTargets: 'TP', newsDays: 'News' } as any) as any;
  assert.equal(t.asiaRangeFvgs, undefined);
  assert.equal(t.entryModels, undefined);
  assert.equal(t.tpTargets, undefined);
  assert.equal(t.newsDays, undefined);
  assert.equal(cleanDefinitionTitleString('Parite (Varlık)'), 'Parite');
  assert.equal(cleanDefinitionTitleString('Asia Range FVG (1H)'), 'Asia Range FVG (1H)');
});

test('başlık: eski "Sweep Time" adı POI Sweep Time olur, kullanıcının özel adı korunur', async () => {
  const { sanitizeDefinitionTitles } = await import('../src/constants/constants');
  assert.equal(sanitizeDefinitionTitles({ sweepTime: 'Sweep Time' } as any).sweepTime, 'POI Sweep Time');
  assert.equal(sanitizeDefinitionTitles({} as any).sweepTime, 'POI Sweep Time');
  assert.equal(sanitizeDefinitionTitles({ sweepTime: 'Likidite Saati' } as any).sweepTime, 'Likidite Saati');
});

test('başlık: eski "Trend Yapısı" adı İşlem Tipi olur, özel ad korunur', async () => {
  const { sanitizeDefinitionTitles } = await import('../src/constants/constants');
  assert.equal(sanitizeDefinitionTitles({ trendTypes: 'Trend Yapısı' } as any).trendTypes, 'İşlem Tipi');
  assert.equal(sanitizeDefinitionTitles({} as any).trendTypes, 'İşlem Tipi');
  assert.equal(sanitizeDefinitionTitles({ trendTypes: 'Yapı' } as any).trendTypes, 'Yapı');
});
