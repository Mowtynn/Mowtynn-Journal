import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DEFINITION_TITLES, titleCase } from '../src/constants/constants';
import { REQUIRABLE_FIELDS } from '../src/lib/requiredFields';
import { prepareTradeExportRows, prepareWeeklyExportRows, tradeSummaryRows } from '../src/utils/exportTrades';
import { weekObservations } from '../src/lib/weekObservations';
import { weekRows } from '../src/lib/weeklyReview';
import { entryTimestamp } from '../src/lib/tradingTime';
import { trade } from './fixtures';

/** Başlık, alan adı ve sütun adlarında her kelime büyük harfle başlar (bağlaçlar küçük): kural titleCase ile aynı */
const baslik = (kaynak: string, adlar: string[]) => {
  const bozuk = adlar.filter((x) => titleCase(x) !== x).map((x) => `${x} → ${titleCase(x)}`);
  assert.deepEqual(bozuk, [], kaynak);
};

test('alan adları ve dışa aktarma sütunları baş harfleri büyük', () => {
  baslik('form başlıkları', Object.values(DEFAULT_DEFINITION_TITLES).filter((x): x is string => typeof x === 'string'));
  baslik('zorunlu alanlar', REQUIRABLE_FIELDS.map((f) => f.label));
  const t = trade({ status: 'WIN', rr: 2, level: 'FVG', sweepTime: '02:05', target: 'CRT', confirmationTags: ['SMT'], asiaRange: 'Range' } as never);
  baslik('işlem sütunları', Object.keys(prepareTradeExportRows([t])[0]));
  baslik('özet satırları', tradeSummaryRows([t]).map((r) => r.Metrik));
  baslik('haftalık sütunlar', Object.keys(prepareWeeklyExportRows(weekRows([t], [{ id: 'weekly-2026-12-14', date: '2026-12-14', title: '', content: '', createdAt: 1, updatedAt: 1, weekly: { good: 'a', avoid: 'b', focus: 'c' }, focusKept: 'yes' }]))[0]));
});

test('haftanın gözlemleri kısa bilgi satırıdır: her kelime büyük, sonunda nokta yok', () => {
  const at = (id: string, day: string, asset: string, rr: number) => trade({ id, asset, rr, status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', createdAt: entryTimestamp(day, '05:20')! });
  const lines = (list: Parameters<typeof weekObservations>[0]) => weekObservations(list).map((s) => s.replace(/\u00a0/g, ' '));
  assert.deepEqual(lines([at('a', '2026-12-10', 'EURUSD', 4), at('b', '2026-12-10', 'XAUUSD', 3), at('c', '2026-12-11', 'EURUSD', -1)]), [
    '2 İşlem Aynı Günde: Perşembe, Gün Toplamı +7R',
    'Tek Kayıp EURUSD İşleminde (-1R), En Büyük Katkı EURUSD +3R',
  ]);
  const two = [at('a', '2026-12-10', 'EURUSD', -1), at('b', '2026-12-10', 'EURUSD', -1), at('c', '2026-12-11', 'XAUUSD', -1), at('d', '2026-12-11', 'XAUUSD', 2)];
  assert.deepEqual(lines(two), [
    '4 İşlem İki Günde: Perşembe 2 (-2R), Cuma 2 (+1R)',
    "3 Kaybın 2'si EURUSD İşlemlerinde, En Büyük Katkı XAUUSD +1R",
  ]);
  // Haftanın beş gününde de ikişer işlem: "beş" kısaltma ("BE") sanılıp büyük harfle yazılmaz
  const five = ['07', '08', '09', '10', '11'].flatMap((d) => [at(`${d}a`, `2026-12-${d}`, 'EURUSD', 1), at(`${d}b`, `2026-12-${d}`, 'EURUSD', 1)]);
  assert.equal(lines(five)[0], '10 İşlem Beş Günde: Pazartesi 2 (+2R), Salı 2 (+2R), Çarşamba 2 (+2R), Perşembe 2 (+2R), Cuma 2 (+2R)');
  const pairs = ['EURUSD', 'XAUUSD', 'GBPUSD', 'NAS100', 'USDJPY'].map((asset, i) => at(asset, `2026-12-${['07', '08', '09', '10', '11'][i]}`, asset, -1));
  assert.deepEqual(lines(pairs), ['5 Kayıp Beş Farklı Paritede (-5R)']);
  // Dar ekranda satır, gün ile sayısı ve toplamı arasından bölünmez
  assert.ok(weekObservations(two)[0].endsWith('Perşembe\u00a02\u00a0(-2R), Cuma\u00a02\u00a0(+1R)'));
});
