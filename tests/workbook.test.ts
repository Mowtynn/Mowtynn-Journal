import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { buildWorkbook, columnName, crc32, workbookParts, type Sheet } from '../src/lib/workbook';
import { decimalFormat, tableSheet } from '../src/utils/exportTrades';

/** Zip'i merkez dizininden okur: her dosyanın boyu, sağlaması ve içeriği tutmalı */
function unzip(data: Uint8Array): Record<string, string> {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const end = data.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50, 'zip sonu');
  const count = view.getUint16(end + 10, true);
  assert.equal(view.getUint32(end + 12, true) + view.getUint32(end + 16, true), end, 'dizin boyu ve yeri');
  const out: Record<string, string> = {};
  let at = view.getUint32(end + 16, true);
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(at, true), 0x02014b50, 'dizin kaydı');
    const method = view.getUint16(at + 10, true);
    const [crc, packed, size] = [16, 20, 24].map((o) => view.getUint32(at + o, true));
    const nameLen = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(data.subarray(at + 46, at + 46 + nameLen));
    assert.equal(view.getUint32(local, true), 0x04034b50, `${name}: dosya başı`);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const body = data.subarray(start, start + packed);
    const raw = method === 8 ? new Uint8Array(inflateRawSync(body)) : body;
    assert.equal(raw.length, size, `${name}: boy`);
    assert.equal(crc32(raw), crc, `${name}: sağlama`);
    out[name] = new TextDecoder().decode(raw);
    at += 46 + nameLen;
  }
  return out;
}
/** Açılan her etiket kapanıyor mu */
function wellFormed(name: string, text: string) {
  const open: string[] = [];
  for (const m of text.replace(/<\?xml[^>]*\?>/, '').matchAll(/<(\/?)([\w:]+)((?:\s[\w:]+="[^"<]*")*)\s*(\/?)>|<|>/g)) {
    assert.ok(m[2], `${name}: bozuk etiket ${text.slice(Math.max(0, m.index - 30), m.index + 40)}`);
    if (m[1]) assert.equal(open.pop(), m[2], `${name}: yanlış kapanış`);
    else if (!m[4]) open.push(m[2]);
  }
  assert.deepEqual(open, [], `${name}: açık kalan etiket`);
  assert.doesNotMatch(text, /&(?!amp;|lt;|gt;|quot;)/, `${name}: kaçırılmamış &`);
}

const SAMPLE: Sheet = {
  name: 'İşlemler',
  filter: true,
  columns: [{ header: 'Sıra', width: 10, align: 'right' }, { header: 'Tarih', width: 14, format: 'dd.mm.yyyy' }, { header: 'Sonuç (R)', width: 14, align: 'right', format: '+0.0;-0.0;0.0', signed: true }, { header: 'Not', width: 60, wrap: true }, { header: 'Grafik Linki', width: 40 }],
  rows: [
    [1, 46377, 2, 'A & B <c> "d"\nsatır \u0007 iki 😀 \uD83D _x0041_', 'https://www.tradingview.com/x/AbC001xY/?a=1&b=2'],
    [2, '-', -1.5, '=1+1', '-'],
    [3, 46378, 0, '', 'https://boşluklu adres'],
  ],
};

test('Excel dosyası geçerli bir zip ve her belgesi düzgün XML', async () => {
  const files = unzip(await buildWorkbook([SAMPLE, { name: "Öz'et [1]", columns: [{ header: 'Metrik', width: 30 }, { header: 'Değer', width: 40 }], rows: [['Net R', 12.4]] }]));
  assert.deepEqual(Object.keys(files), ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml', 'xl/worksheets/_rels/sheet1.xml.rels', 'xl/worksheets/sheet2.xml', 'xl/styles.xml', 'xl/sharedStrings.xml']);
  Object.entries(files).forEach(([name, text]) => wellFormed(name, text));
  assert.match(files['xl/workbook.xml'], /<sheet name="Öz'et {2}1" sheetId="2"/);
  assert.match(files['xl/workbook.xml'], /'Öz''et {2}1'!\$1:\$1/);
  assert.match(files['xl/workbook.xml'], /_FilterDatabase" localSheetId="0" hidden="1">'İşlemler'!\$A\$1:\$E\$4</);
});

test('hücreler: sayı sayı kalır, formüle benzeyen metin metin kalır, adres tıklanır', () => {
  const files = Object.fromEntries(workbookParts([SAMPLE]).map((p) => [p.name, p.text]));
  const page = files['xl/worksheets/sheet1.xml'];
  assert.match(page, /<c r="B2" s="\d+"><v>46377<\/v>/);
  assert.match(page, /<c r="C3" s="\d+"><v>-1.5<\/v>/);
  assert.doesNotMatch(page, /<f>/);
  assert.match(files['xl/sharedStrings.xml'], /<t xml:space="preserve">A &amp; B &lt;c&gt; &quot;d&quot;\nsatır {2}iki 😀 {2}_x005F_x0041_<\/t>/);
  assert.equal((page.match(/<hyperlink /g) || []).length, 1);
  assert.match(files['xl/worksheets/_rels/sheet1.xml.rels'], /Target="https:\/\/www\.tradingview\.com\/x\/AbC001xY\/\?a=1&amp;b=2" TargetMode="External"/);
  // Artı, eksi ve sıfır üç ayrı renkte
  const style = (ref: string) => new RegExp(`<c r="${ref}" s="(\\d+)"`).exec(page)![1];
  assert.equal(new Set(['C2', 'C3', 'C4'].map(style)).size, 3);
  // Her hücrenin biçimi gerçekten tanımlı
  const count = Number(/<cellXfs count="(\d+)"/.exec(files['xl/styles.xml'])![1]);
  assert.ok([...page.matchAll(/ s="(\d+)"/g)].every((m) => Number(m[1]) < count));
  assert.equal((files['xl/styles.xml'].match(/<cellXfs[\s\S]*<\/cellXfs>/)![0].match(/<xf /g) || []).length, count);
});

test('sütun adları Z\'den sonra AA ile sürer', () => {
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(columnName), ['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']);
});

test('tablo: sayı sağda ve eşit ondalıkta, yazı ve tarih solda, uzun not satırlara bölünür', () => {
  assert.equal(decimalFormat([2, 1.9, '-']), '0.0');
  assert.equal(decimalFormat([2, 3]), null);
  const sheet = tableSheet('İşlemler', [
    { 'Sıra': 1, 'Tarih': '22.12.2026', 'Sonuç (R)': 2, 'Kazanma (%)': 55.5, 'Not': 'a\nb' },
    { 'Sıra': 2, 'Tarih': '-', 'Sonuç (R)': 1.9, 'Kazanma (%)': '-', 'Not': '22.12.2026' },
  ]);
  const col = Object.fromEntries(sheet.columns.map((c) => [c.header, c]));
  assert.deepEqual(sheet.columns.map((c) => c.align), ['right', 'left', 'right', 'right', 'left']);
  assert.equal(col['Tarih'].format, 'dd.mm.yyyy');
  assert.equal(col['Sonuç (R)'].format, '+0.0;-0.0;0.0');
  assert.equal(col['Kazanma (%)'].format, '0.0');
  assert.equal(col['Not'].wrap, true);
  assert.deepEqual(sheet.rows, [[1, 46378, 2, 55.5, 'a\nb'], [2, '-', 1.9, '-', '22.12.2026']]);
  assert.ok(sheet.columns.every((c) => c.width >= c.header.length + 5 && c.width <= 60), 'başlık ve süzme oku sığar');
});
