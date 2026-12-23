import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_DEFINITION_TITLES, titleCase } from '../src/constants/constants';
import { REQUIRABLE_FIELDS } from '../src/lib/requiredFields';
import { prepareTradeExportRows, prepareWeeklyExportRows, tradeSummaryRows } from '../src/utils/exportTrades';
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
  baslik('haftalık sütunlar', Object.keys(prepareWeeklyExportRows([{ id: 'weekly-2026-12-14', date: '2026-12-14', title: '', content: '', createdAt: 1, updatedAt: 1 }])[0]));
});
