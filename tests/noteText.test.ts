import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNote, toggleCheckLine, splitLinks, linkLabel, noteDateLabel, appendDatedLine, notePreview } from '../src/lib/noteText';

test('satır türleri: başlık, madde, işaret kutusu, tarihli satır, düz metin, boş satır', () => {
  const lines = parseNote('# Plan\n- EURUSD izle\n[ ] DXY kontrol\n- [x] Haber takvimi\n2 Ara: USDCHF\n12 aralık 2026: not\nserbest metin\n   ');
  assert.deepEqual(lines.map((l) => l.kind), ['heading', 'bullet', 'check', 'check', 'dated', 'dated', 'text', 'blank']);
  assert.deepEqual(lines[2], { kind: 'check', index: 2, checked: false, text: 'DXY kontrol' });
  assert.deepEqual(lines[3], { kind: 'check', index: 3, checked: true, text: 'Haber takvimi' });
  assert.deepEqual(lines[4], { kind: 'dated', index: 4, date: '2 Ara', text: 'USDCHF' });
  assert.equal((lines[5] as { date: string }).date, '12 aralık 2026');
  // İki nokta olmadan tarih düz metin sayılır (cümlenin parçası olabilir)
  assert.equal(parseNote('2 Ara günü toplantı')[0].kind, 'text');
});

test('işaret kutusu yalnızca kendi satırında değişir', () => {
  const c = '[ ] bir\n- [x] iki\nüç [ ] değil';
  assert.equal(toggleCheckLine(c, 0), '[x] bir\n- [x] iki\nüç [ ] değil');
  assert.equal(toggleCheckLine(c, 1), '[ ] bir\n- [ ] iki\nüç [ ] değil');
  assert.equal(toggleCheckLine(c, 9), c, 'olmayan satır: değişmez');
});

test('linkler: cümle sonundaki noktalama dışarıda, kısa etiket', () => {
  const parts = splitLinks('Grafik: https://www.tradingview.com/x/AbC123/. Sonra bak');
  assert.deepEqual(parts, [
    { kind: 'text', text: 'Grafik: ' },
    { kind: 'link', href: 'https://www.tradingview.com/x/AbC123/', label: 'tradingview.com/x/AbC123' },
    { kind: 'text', text: '. Sonra bak' },
  ]);
  assert.deepEqual(splitLinks('link yok'), [{ kind: 'text', text: 'link yok' }]);
  assert.ok(linkLabel('https://example.com/' + 'a'.repeat(80)).endsWith('…'));
});

test('hızlı satır: tarih Türkiye takviminden; notun tarih sırası korunur', () => {
  // 4 Ara 2026 01:30 Türkiye = 3 Ara NY akşamı: not tarihi Türkiye gününü yazar
  assert.equal(noteDateLabel(Date.UTC(2026, 11, 3, 22, 30)), '4 Ara');
  assert.equal(appendDatedLine('', '4 Ara', ' EURUSD '), '4 Ara: EURUSD');
  // Eskiden yeniye: sona
  assert.equal(appendDatedLine('Majörler\n2 Ara: USDCHF\n3 Ara: GBPUSD\n', '4 Ara', 'XAUUSD'), 'Majörler\n2 Ara: USDCHF\n3 Ara: GBPUSD\n4 Ara: XAUUSD');
  // Yeniden eskiye: ilk tarihli satırın üstüne (başlık satırı yerinde kalır)
  assert.equal(appendDatedLine('Majörler\n3 Ara: GBPUSD\n2 Ara: USDCHF', '4 Ara', 'XAUUSD'), 'Majörler\n4 Ara: XAUUSD\n3 Ara: GBPUSD\n2 Ara: USDCHF');
  // Yıl dönümü (Ara → Oca) ileri sayılır
  assert.equal(appendDatedLine('30 Ara: a\n2 Oca: b', '3 Oca', 'c'), '30 Ara: a\n2 Oca: b\n3 Oca: c');
  // Yeniden eskiye sıralı notta yıl dönümü: yeni satır yine en üste
  assert.equal(appendDatedLine('2 Oca: b\n30 Ara: a', '3 Oca', 'c'), '3 Oca: c\n2 Oca: b\n30 Ara: a');
});

test('önizleme: günlük düzeninde en yeni satır, değilse ilk dolu satır', () => {
  assert.equal(notePreview('2 Ara: USDCHF\n3 Ara: GBPUSD'), '3 Ara: GBPUSD');
  assert.equal(notePreview('3 Ara: GBPUSD\n2 Ara: USDCHF'), '3 Ara: GBPUSD');
  assert.equal(notePreview('\n- ilk madde\nikinci'), 'ilk madde');
  assert.equal(notePreview(''), '');
});

test('kısa zaman: bugün / dün saatle, daha eskisi tarihle (Türkiye saati)', async () => {
  const { noteStamp } = await import('../src/lib/noteText');
  const now = Date.UTC(2026, 11, 4, 7, 40); // 4 Ara 10:40 TR
  assert.equal(noteStamp(Date.UTC(2026, 11, 4, 7, 5), now), 'Bugün 10:05');
  assert.equal(noteStamp(Date.UTC(2026, 11, 2, 21, 30), now), 'Dün 00:30', 'gece yarısından sonra TR günü');
  assert.equal(noteStamp(Date.UTC(2026, 10, 30, 9, 0), now), '30 Kas');
  assert.equal(noteStamp(Date.UTC(2025, 11, 30, 9, 0), now), '30 Ara 2025');
  assert.equal(noteStamp(0, now), '');
});
