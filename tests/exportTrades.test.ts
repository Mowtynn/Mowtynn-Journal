import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareTradeExportRows, fitCell, csvCell, rowsToCsv, tradeSummaryRows, prepareWeeklyExportRows, fileSlug } from '../src/utils/exportTrades';
import { nyInputToTs } from '../src/lib/tradingTime';
import { trade } from './fixtures';

test('dışa aktarım: formdaki her girdi bir sütunda, değerler eksiksiz', () => {
  const t = trade({
    id: 'full', status: 'WIN', rr: 2.5, type: 'SHORT', asset: 'XAUUSD',
    createdAt: nyInputToTs('2026-10-19T09:30')!, exitAt: nyInputToTs('2026-10-19T10:45')!,
    platform: 'FTMO 10K · Phase 1', accountId: 'acc1', accountCategory: 'CHALLENGE', accountStage: 1,
    riskPct: 0.5, riskAmount: 50, stopPips: 10, tpPips: 30, asiaRangePips: 18,
    asiaRange: 'Trend', sweepTime: '02:15', planFidelity: 'A+', trend: 'Continuation', newsDay: false, asiaRangeFvg: 'Var',
    session: 'London', entryClock: '16:30', level: 'PDH/PDL', htfTimeframe: '15M', timeframe: '5M', confirmations: ['FVG', 'OB'], entryModels: ['Breaker'],
    tpTargets: ['PDH / PDL'], target: 'CRT', confirmationTags: ['Discount'], quickEntry: true,
    notes: 'satır 1\nsatır 2', screenshot: 'https://www.tradingview.com/x/abc/',
  });
  const row = prepareTradeExportRows([t])[0] as Record<string, unknown>;
  const values = Object.values(row).map(String);
  for (const expected of ['XAUUSD', 'SHORT', 'WIN', '2.5', 'Prop',
    'Trend', '02:15', 'Continuation', 'London', 'Discount', 'CRT', 'PDH/PDL', '16:30',
    'satır 1\nsatır 2', 'https://www.tradingview.com/x/abc/', '19.10.2026']) {
    assert.ok(values.includes(expected), `eksik: ${expected}`);
  }
  // kaldırılan girdiler (saat, çıkış, süre, timeframe'ler, PD Array, stop / TP pip, işlem yönetimi) sütun değildir
  for (const gone of ['Saat', 'Çıkış', 'Süre', 'Giriş Saati (saatlik)', 'Timeframe', 'Entry Timeframe', 'PD Array', 'Stop Pip', 'TP Pip', 'İşlem Yönetimi', 'Planlanan R:R', 'Kaçırılan R', 'Asia Range Pip', "Çıkış Sonrası TP'ye Ulaştı", 'İşlem Durumu', 'News Day', 'Entry Model', 'Asia Range FVG (1H)', 'Hesap ID', 'Hesap Türü', 'Aşama', 'Risk (%)', 'Risk ($)', 'Setup Kalitesi']) {
    assert.ok(!(gone in row), `sütun kaldırılmalıydı: ${gone}`);
  }
  // Giriş saati Türkiye saatiyle; New York karşılığı ayrı sütunda (Ekim: 7 saat geri)
  assert.equal(row['Giriş saati'], '16:30');
  assert.equal(row['Giriş saati (NY)'], '09:30');
  assert.ok(!values.includes('FVG, OB') && !values.includes('15M') && !values.includes('5M'));
  assert.ok(!values.includes('Breaker') && !values.includes('PDH / PDL') && !values.includes('Var') && !values.includes('A+'));
  assert.match(String(row['Hızlı kayıt']), /Evet/);
  // kullanıcının başlıkları sütun adı olur
  const titled = prepareTradeExportRows([t], { sessions: 'Seans' })[0] as Record<string, unknown>;
  assert.equal(titled['Seans'], 'London');
});

test('Excel hücre sınırı: çok uzun metin kısaltılır', () => {
  assert.equal(fitCell('abc'), 'abc');
  assert.ok(fitCell('x'.repeat(40000)).endsWith('(kısaltıldı)'));
});

test('dışa aktarım: aynı başlık verilen iki alan birbirini ezmez', () => {
  const t = trade({ id: 'x', status: 'WIN', rr: 1, session: 'London', trend: 'Reversal' });
  const row = prepareTradeExportRows([t], { sessions: 'Bağlam', trendTypes: 'Bağlam' })[0] as Record<string, unknown>;
  const vals = Object.values(row);
  assert.ok(vals.includes('London') && vals.includes('Reversal'), 'iki alan da var');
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
  assert.equal(get('Kazanma oranı (%)'), 50);
  assert.equal(get('Net R'), 2);
  assert.equal(get('Kazanç / kayıp (profit factor)'), '-');
});

test('haftalık değerlendirme dışa aktarımı: en yeni hafta üstte, boş cevap ve kayıt saati yoksa "-"', () => {
  const rows = prepareWeeklyExportRows([
    { id: 'weekly-2026-10-12', date: '2026-10-12', title: '', content: '', createdAt: 0, updatedAt: 0, weekly: { good: 'plan', avoid: '', focus: ' 2 işlem ' }, focusKept: 'partly' },
    { id: 'weekly-2026-10-19', date: '2026-10-19', title: '', content: '', createdAt: 0, updatedAt: 0 },
  ]);
  assert.deepEqual(rows.map((r) => r['Hafta Başı (Pzt)']), ['2026-10-19', '2026-10-12']);
  assert.equal(rows[0]['Hafta'], '19–25 Eki 2026');
  assert.equal(rows[0]['Neyi iyi yaptım?'], '-');
  assert.equal(rows[0]['Son Güncelleme'], '-');
  assert.equal(rows[1]['Neyi iyi yaptım?'], 'plan');
  assert.equal(rows[1]['Gelecek haftanın odağı'], '2 işlem');
  assert.equal(rows[0]['Haftanın odağına uyum'], '-');
  assert.equal(rows[1]['Haftanın odağına uyum'], 'Kısmen');
});

test('dışa aktarım: formdan kalkan alanların sütunu yalnızca eski işlemlerde değer varsa yazılır', () => {
  const eski = trade({ id: 'e', status: 'BREAKEVEN', rr: 0, asiaRange: 'Trend', sweepTime: '02:40', target: 'CRT', trend: 'Reversal' });
  const yeni = trade({ id: 'y', status: 'WIN', rr: 2, trend: 'Reversal', session: 'London', entryClock: '13:20', createdAt: nyInputToTs('2026-12-29T13:20')! });
  const removed = ['Seviye', 'POI Sweep Time', 'Target', 'Confirmations', 'Asia Range'];
  // Yalnızca yeni işlemler: kaldırılan sütunların hiçbiri yok
  const only = prepareTradeExportRows([yeni])[0] as Record<string, unknown>;
  for (const k of [...removed, 'POI Bölgesi', 'POI Sweep Saati (30 dk)', 'POI Timeframe']) assert.equal(k in only, false, k);
  for (const k of ['İşlem tipi', 'Giriş saati', 'Giriş saati (NY)', 'Session', 'Sonuç (R)', 'Durum']) assert.ok(k in only, `sütun yok: ${k}`);
  assert.equal(only['Giriş saati (NY)'], '05:20');
  // Eski işlem varsa: değeri olan alanların sütunu her satırda aynı yerde
  const rows = prepareTradeExportRows([yeni, eski]) as Record<string, unknown>[];
  assert.deepEqual(Object.keys(rows[0]), Object.keys(rows[1]));
  assert.deepEqual(removed.filter((k) => k in rows[0]), ['POI Sweep Time', 'Target', 'Asia Range']);
  assert.deepEqual([rows[0]['POI Sweep Time'], rows[1]['POI Sweep Time'], rows[1]['Target'], rows[1]['Asia Range']], ['-', '02:40', 'CRT', 'Trend']);
  assert.equal(rows[1]['Giriş saati'], '-');
  assert.equal(rows[1]['Giriş saati (NY)'], '-');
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

test('özet sayfası: ortalama kazanç / kayıp, başabaş oranı ve en derin düşüş elle hesaplananla aynı', () => {
  const mk = (i: number, rr: number) => ({ id: `t${i}`, asset: 'EURUSD', type: 'LONG', status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', rr, createdAt: 1_790_000_000_000 + i * 3_600_000 }) as any;
  // Eğri: 2, 1, 0, -1(dip), 2, 2 → zirve 2, dip -1 → MDD 3
  const trades = [mk(1, 2), mk(2, -1), mk(3, -1), mk(4, -1), mk(5, 3), mk(6, 0)];
  const rows = Object.fromEntries(tradeSummaryRows(trades).map((r) => [r.Metrik, r.Değer]));
  assert.equal(rows['Ortalama kazanç (R)'], 2.5);
  assert.equal(rows['Ortalama kayıp (R)'], -1);
  assert.equal(rows['En derin düşüş (R)'], -3);
  assert.equal(rows['Net R'], 2);
  // Başabaş WR = 1/(2.5+1) × (2+3)/6 × 100 = 23.8
  assert.equal(rows['Başabaş kazanma oranı (%)'], 23.8);
});
