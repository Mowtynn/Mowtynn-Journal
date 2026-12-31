import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { prepareTradeExportRows, fitCell, csvCell, rowsToCsv, tradeSummaryRows, prepareWeeklyExportRows, fileSlug, excelDay, tableSheet } from '../src/utils/exportTrades';
import { weekRows } from '../src/lib/weeklyReview';
import { nyInputToTs } from '../src/lib/tradingTime';
import { trade } from './fixtures';

test('dışa aktarım: formdaki her girdi bir sütunda, değerler eksiksiz', () => {
  const t = trade({
    id: 'full', status: 'WIN', rr: 2.5, type: 'SHORT', asset: 'XAUUSD',
    createdAt: nyInputToTs('2026-10-19T09:30')!, exitAt: nyInputToTs('2026-10-19T10:45')!,
    platform: 'FTMO 10K · Phase 1', accountId: 'acc1', accountCategory: 'CHALLENGE', accountStage: 1,
    riskPct: 0.5, riskAmount: 50, stopPips: 10, tpPips: 30, asiaRangePips: 18,
    asiaRange: 'Trend', sweepTime: '02:15', planFidelity: 'A+', trend: 'Continuation', newsDay: false, asiaRangeFvg: 'Var',
    session: 'LON', entryNy: '09:30', level: 'PDH/PDL', htfTimeframe: '15M', timeframe: '5M', confirmations: ['FVG', 'OB'], entryModels: ['Breaker'],
    tpTargets: ['PDH / PDL'], target: 'CRT', confirmationTags: ['Discount'], quickEntry: true,
    notes: 'satır 1\nsatır 2', screenshot: 'https://www.tradingview.com/x/abc/',
  });
  const row = prepareTradeExportRows([t])[0] as Record<string, unknown>;
  const values = Object.values(row).map(String);
  for (const expected of ['XAUUSD', 'Short', 'Kazanç', '2.5', 'Prop',
    'Trend', '02:15', 'Continuation', 'LON', 'Discount', 'CRT', 'PDH/PDL', '09:30',
    'satır 1\nsatır 2', 'https://www.tradingview.com/x/abc/', '19.10.2026']) {
    assert.ok(values.includes(expected), `eksik: ${expected}`);
  }
  // kaldırılan girdiler (saat, çıkış, süre, timeframe'ler, PD Array, stop / TP pip, işlem yönetimi) sütun değildir
  for (const gone of ['Saat', 'Çıkış', 'Süre', 'Giriş Saati (saatlik)', 'Timeframe', 'Entry Timeframe', 'PD Array', 'Stop Pip', 'TP Pip', 'İşlem Yönetimi', 'Planlanan R:R', 'Kaçırılan R', 'Asia Range Pip', "Çıkış Sonrası TP'ye Ulaştı", 'İşlem Durumu', 'News Day', 'Entry Model', 'Asia Range FVG (1H)', 'Giriş Saati (NY)', 'Hesap ID', 'Hesap Türü', 'Aşama', 'Risk (%)', 'Risk ($)', 'Setup Kalitesi']) {
    assert.ok(!(gone in row), `sütun kaldırılmalıydı: ${gone}`);
  }
  assert.equal(row['Giriş Saati'], '09:30');
  assert.ok(!values.includes('FVG, OB') && !values.includes('15M') && !values.includes('5M'));
  assert.ok(!values.includes('Breaker') && !values.includes('PDH / PDL') && !values.includes('Var') && !values.includes('A+'));
  assert.match(String(row['Hızlı Kayıt']), /Evet/);
  // kullanıcının başlıkları sütun adı olur
  const titled = prepareTradeExportRows([t], { sessions: 'Seans' })[0] as Record<string, unknown>;
  assert.equal(titled['Seans'], 'LON');
});

test('Excel hücre sınırı: çok uzun metin kısaltılır', () => {
  assert.equal(fitCell('abc'), 'abc');
  assert.ok(fitCell('x'.repeat(40000)).endsWith('(kısaltıldı)'));
});

test('dışa aktarım: aynı başlık verilen iki alan birbirini ezmez', () => {
  const t = trade({ id: 'x', status: 'WIN', rr: 1, session: 'LON', trend: 'Reversal' });
  const row = prepareTradeExportRows([t], { sessions: 'Bağlam', trendTypes: 'Bağlam' })[0] as Record<string, unknown>;
  const vals = Object.values(row);
  assert.ok(vals.includes('LON') && vals.includes('Reversal'), 'iki alan da var');
  const clash = prepareTradeExportRows([t], { assets: 'Gün' })[0] as Record<string, unknown>;
  assert.ok(Object.values(clash).includes(t.asset) && typeof clash['Gün'] === 'string' && clash['Gün'] !== t.asset);
});

test('CSV: Türkçe Excel için ondalık virgül, formül enjeksiyonu engelli, satır sonu korunur', () => {
  assert.equal(csvCell(2.5), '"2,5"');
  assert.equal(csvCell(-1), '"-1"');
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('-tehlikeli'), '"\'-tehlikeli"');
  assert.equal(csvCell('a\nb'), '"a\nb"');
  const csv = rowsToCsv([{ A: 1.5, B: 'x;y' }]);
  assert.ok(csv.startsWith('\uFEFF"A";"B"'));
  assert.ok(csv.includes('"1,5";"x;y"'));
});

test('özet sayfası: Performans ekranıyla aynı; kayıp yoksa oran yazılmaz', () => {
  const rows = tradeSummaryRows([trade({ id: 'a', status: 'WIN', rr: 2 }), trade({ id: 'b', status: 'BREAKEVEN', rr: 0 })]);
  const get = (m: string) => rows.find((r) => r.Metrik === m)?.Değer;
  assert.equal(get('Kazanma Oranı (%)'), 50);
  assert.equal(get('Net R'), 2);
  assert.equal(get('Kazanç / Kayıp (Profit Factor)'), '-');
});

test('haftalık dışa aktarım: haftanın sonucu; eski cevapların sütunu yalnızca varsa', () => {
  const list = [
    trade({ id: 'a', status: 'WIN', rr: 2, createdAt: nyInputToTs('2026-10-20T09:30')! }),
    trade({ id: 'b', status: 'LOSS', rr: -1, createdAt: nyInputToTs('2026-10-21T09:30')! }),
    trade({ id: 'c', status: 'WIN', rr: 1, createdAt: nyInputToTs('2026-10-13T09:30')! }),
  ];
  const yalin = prepareWeeklyExportRows(weekRows(list)) as Record<string, unknown>[];
  assert.deepEqual(yalin.map((r) => Object.values(r)), [
    [1, '19–25 Eki 2026', '19.10.2026', 2, 1, 0.5, 50],
    [2, '12–18 Eki 2026', '12.10.2026', 1, 1, 1, 100],
  ]);
  assert.equal('Neyi İyi Yaptım?' in yalin[0], false);
  const eski = { id: 'weekly-2026-10-12', date: '2026-10-12', title: '', content: '', createdAt: 0, updatedAt: 0, weekly: { good: 'plan', avoid: '', focus: ' 2 işlem ' }, focusKept: 'partly' as const };
  const rows = prepareWeeklyExportRows(weekRows(list, [eski])) as Record<string, unknown>[];
  assert.deepEqual([rows[0]['Neyi İyi Yaptım?'], rows[1]['Neyi İyi Yaptım?'], rows[1]['Gelecek Haftanın Odağı'], rows[1]['Haftanın Odağına Uyum']], ['-', 'plan', '2 işlem', 'Kısmen']);
  assert.equal('Neyi Tekrar Etmemeliyim?' in rows[0], false); // hiç yazılmamış cevabın sütunu yok
  assert.deepEqual(Object.keys(rows[0]), Object.keys(rows[1]));
});

test('Excel: tarih metni gerçek tarih olur, başka metin olmaz', () => {
  // 1 Ocak 2026 = 46023 (Excel'in 1900 takvimi)
  assert.equal(excelDay('01.01.2026'), 46023);
  assert.equal(excelDay('22.12.2026'), 46023 + 355);
  for (const v of ['2026-12-22', '22.12.26', '22.12.2026 14:00', '-', '']) assert.equal(excelDay(v), null, v);
});

test('eskiden elle verilmiş plana uygunluk ve hızlı kayıt sütunu yalnızca listede varsa', () => {
  const a = trade({ id: 'a', status: 'WIN', rr: 2 });
  const b = trade({ id: 'b', status: 'LOSS', rr: -1, onPlan: false });
  const only = prepareTradeExportRows([a])[0] as Record<string, unknown>;
  assert.equal('Plana Uygun' in only || 'Hızlı Kayıt' in only || 'İşlem ID' in only, false);
  const rows = prepareTradeExportRows([a, b]) as Record<string, unknown>[];
  assert.deepEqual(rows.map((r) => r['Plana Uygun']), ['-', 'Hayır']);
});

test('dışa aktarım: formdan kalkan alanların sütunu yalnızca eski işlemlerde değer varsa yazılır', () => {
  const eski = trade({ id: 'e', status: 'BREAKEVEN', rr: 0, asiaRange: 'Trend', sweepTime: '02:40', target: 'CRT', trend: 'Reversal' });
  const yeni = trade({ id: 'y', status: 'WIN', rr: 2, trend: 'Reversal', session: 'LON', entryNy: '05:20', createdAt: nyInputToTs('2026-12-29T12:20')! });
  const removed = ['Seviye', 'POI Sweep Time', 'Target', 'Confirmations', 'Asia Range'];
  // Yalnızca yeni işlemler: kaldırılan sütunların hiçbiri yok
  const only = prepareTradeExportRows([yeni])[0] as Record<string, unknown>;
  for (const k of [...removed, 'POI Bölgesi', 'POI Sweep Saati (30 dk)', 'POI Timeframe']) assert.equal(k in only, false, k);
  for (const k of ['İşlem Tipi', 'Giriş Saati', 'Session', 'Sonuç (R)', 'Durum']) assert.ok(k in only, `sütun yok: ${k}`);
  assert.equal(only['Giriş Saati'], '05:20');
  // Eski işlem varsa: değeri olan alanların sütunu her satırda aynı yerde
  const rows = prepareTradeExportRows([yeni, eski]) as Record<string, unknown>[];
  assert.deepEqual(Object.keys(rows[0]), Object.keys(rows[1]));
  assert.deepEqual(removed.filter((k) => k in rows[0]), ['POI Sweep Time', 'Target', 'Asia Range']);
  assert.deepEqual([rows[0]['POI Sweep Time'], rows[1]['POI Sweep Time'], rows[1]['Target'], rows[1]['Asia Range']], ['-', '02:40', 'CRT', 'Trend']);
  assert.equal(rows[1]['Giriş Saati'], '-');
});

test('CSV: boş alan "-" ve düz sayı metni tırnaklanmaz; formül yine tırnaklanır', () => {
  assert.equal(csvCell('-'), '"-"');
  assert.equal(csvCell('-1,5'), '"-1,5"');
  assert.equal(csvCell('+2'), '"+2"');
  assert.equal(csvCell('-1+cmd'), '"\'-1+cmd"');
  assert.equal(csvCell('@SUM(A1)'), '"\'@SUM(A1)"');
});

test('dosya adı: Türkçe harf / boşluk / işaret güvenli, boş ad "rapor"', () => {
  assert.equal(fileSlug('Haftalık İşlem Raporu'), 'Haftalik_Islem_Raporu');
  assert.equal(fileSlug('14 Kasım 2026: Özet/Şube'), '14_Kasim_2026_Ozet_Sube');
  assert.equal(fileSlug('[3_islem]'), '3_islem');
  assert.equal(fileSlug('***'), 'rapor');
});

test('özet sayfası: ortalama kazanç / kayıp, breakeven oranı ve en derin düşüş elle hesaplananla aynı', () => {
  const mk = (i: number, rr: number) => ({ id: `t${i}`, asset: 'EURUSD', type: 'LONG', status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', rr, createdAt: 1_790_000_000_000 + i * 86_400_000 }) as any;
  // Eğri: 2, 1, 0, -1(dip), 2, 2 → zirve 2, dip -1 → MDD 3
  const trades = [mk(1, 2), mk(2, -1), mk(3, -1), mk(4, -1), mk(5, 3), mk(6, 0)];
  const rows = Object.fromEntries(tradeSummaryRows(trades).map((r) => [r.Metrik, r.Değer]));
  assert.equal(rows['Ortalama Kazanç (R)'], 2.5);
  assert.equal(rows['Ortalama Kayıp (R)'], -1);
  assert.equal(rows['En Derin Düşüş (R)'], -3);
  assert.equal(rows['Net R'], 2);
  // Breakeven WR = 1/(2.5+1) × (2+3)/6 × 100 = 23.8
  assert.equal(rows['Breakeven Kazanma Oranı (%)'], 23.8);
});

test('dışa aktarım: fiyattan bulunanların sütunu yalnızca kaydı olan işlem varsa yazılır', () => {
  const at = nyInputToTs('2026-12-29T05:20')!;
  const market = JSON.stringify({ v: 8, key: '', next: 0, at, out: at + 3_600_000, entry: 1.0851, exit: 1.0824, stop: 1.086, bars: { t: at, tick: 1e-5, base: 0, data: '' }, ema: [1, 1], levels: [], asia: null, gaps: [{ tf: '4H', from: 0, high: 1.09, low: 1.085, touchedAt: at }], smt: null, reason: '4H FVG', plan: { swept: { group: 'AS', side: 'high', at: nyInputToTs('2026-12-29T02:05') }, goal: { group: 'AS', side: 'low', price: 1.08 } }, dir: null, run: null, left: { exit: { r: 2.04, by: 'target' } }, kind: 'Reversal' });
  const priced = trade({ id: 'p', status: 'WIN', rr: 3, type: 'SHORT', createdAt: at, entryNy: '05:20', market, fill: { entry: 1.0851, exit: 1.0824, stop: 1.086, target: 1.08, first: { stop: 1.086, target: 1.08 }, openedAt: at, closedAt: at + 3_600_000 } });
  const bare = trade({ id: 'b', status: 'LOSS', rr: -1 });
  const rows = prepareTradeExportRows([priced, bare]) as Record<string, unknown>[];
  const names = ['İşlem Tipi', 'Giriş Fiyatı', 'Çıkış Fiyatı', 'Stop', 'Masada Kalan (R)'];
  assert.deepEqual(names.map((k) => rows[0][k]), ['Reversal', 1.0851, 1.0824, 1.086, 2.7]);
  assert.deepEqual(names.map((k) => rows[1][k]), names.map(() => '-'));
  const LATER = 'Kapattıktan Sonra En Çok (R)';
  assert.equal(LATER in rows[0], false);
  const held = { ...priced, market: market.replace('"exit":{"r":2.04,"by":"target"}', '"exit":null,"later":{"best":5.24,"at":1,"end":null}') };
  assert.equal((prepareTradeExportRows([held])[0] as Record<string, unknown>)[LATER], 5.2);
  // Kural değerlendirmesi hiçbir satırda yazmaz
  assert.deepEqual(['Sweep', 'Hedef', 'Plana Uygun'].filter((k) => k in rows[0]), []);
  // Tek seviyesi aday olan işlemde masada kalan yazmaz
  const { first: _f, target: _t, ...closing } = priced.fill!;
  const row = (x: Trade) => (prepareTradeExportRows([x, priced])[0] as Record<string, unknown>)['Masada Kalan (R)'];
  assert.deepEqual([row({ ...priced, fill: { ...closing, target: 1.08 } }), row({ ...priced, market: market.replace('"goal":{"group":"AS"', '"goal":{"group":"PD"'), fill: closing })], [2.7, '-']);
  // Stop, sonucun ölçüldüğü ilk stoptur: kapanışta yazan onun yerine geçmez
  const stopIn = (fill: object) => (prepareTradeExportRows([{ ...priced, fill: { ...closing, ...fill } }])[0] as Record<string, unknown>)['Stop'];
  assert.deepEqual([stopIn({ stop: 1.0853, first: { stop: 1.086 } }), stopIn({ stop: 1.0853 }), stopIn({ stop: undefined, first: { stop: 1.086 } })], [1.086, 1.0853, 1.086]);
  // Kapanıştaki stop yalnızca ilkinden ayrıysa, kendi sütununda
  const lastIn = (fill: object) => (prepareTradeExportRows([{ ...priced, fill: { ...closing, ...fill } }])[0] as Record<string, unknown>)['Kapanıştaki Stop'];
  assert.deepEqual([lastIn({ stop: 1.0853, first: { stop: 1.086 } }), lastIn({ stop: 1.0853 }), lastIn({ stop: 1.086, first: { stop: 1.086 } })], [1.0853, undefined, undefined]);
  // Stopu platformda yazmayan işlemde bu R'ler tahmindir: tabloya sayı diye girmez
  const { stop: _, first: _g, target: _h, ...unknown } = priced.fill!;
  const guess = prepareTradeExportRows([{ ...priced, fill: unknown }, { ...held, id: 'h', fill: unknown }, held, { ...priced, id: 'q' }]) as Record<string, unknown>[];
  assert.deepEqual([guess[0]['Stop'], guess[0]['Masada Kalan (R)'], guess[1][LATER]], ['-', '-', '-']);
  assert.deepEqual(names.filter((k) => k in (prepareTradeExportRows([bare])[0] as Record<string, unknown>)), ['İşlem Tipi']);
  // Fiyat sütununa ortak ondalık verilmez
  assert.equal(tableSheet('x', rows as never).columns.find((c) => c.header === 'Giriş Fiyatı')?.format, undefined);
});
