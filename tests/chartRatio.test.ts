import { test } from 'node:test';
import assert from 'node:assert/strict';

/* Pencere boyu görselin oranına göre; oklar (üst kenar ve genişlik) işlemden işleme yerinde kalır. */
const depo = new Map<string, string>();
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (k: string) => depo.get(k) ?? null,
  setItem: (k: string, v: string) => void depo.set(k, v),
  removeItem: (k: string) => void depo.delete(k),
};

test('görselin oranı hatırlanır; aynı link farklı yazılsa da bulunur, gömülü görsel anahtar olmaz', async () => {
  const { chartRatio, rememberChartRatio } = await import('../src/lib/chartRatio');
  assert.equal(chartRatio('https://www.tradingview.com/x/AbC123xy/'), null);
  rememberChartRatio(' www.tradingview.com/x/AbC123xy/ ', 2535, 1757);
  assert.equal(chartRatio('https://www.tradingview.com/x/AbC123xy/'), 1.443);
  assert.equal(JSON.parse(depo.get('tj_chart_ratio_v1')!)['https://www.tradingview.com/x/AbC123xy/'], 1.443);
  rememberChartRatio('data:image/png;base64,' + 'A'.repeat(5000), 100, 50);
  rememberChartRatio('https://a.b/c.png', 0, 50);
  rememberChartRatio(null, 10, 10);
  assert.equal(Object.keys(JSON.parse(depo.get('tj_chart_ratio_v1')!)).length, 1);
});

test('kayıt sayısı sınırlı: en eskiler düşer', async () => {
  const { chartRatio, rememberChartRatio } = await import('../src/lib/chartRatio');
  for (let i = 0; i < 450; i++) rememberChartRatio(`https://a.b/${i}.png`, 1500 + i, 1000);
  assert.equal(chartRatio('https://a.b/0.png'), null);
  assert.equal(chartRatio('https://a.b/449.png'), 1.949);
  assert.equal(Object.keys(JSON.parse(depo.get('tj_chart_ratio_v1')!)).length, 400);
});

test('başvuru oranı: listedeki grafiklerin ortancası, hiçbiri bilinmiyorsa varsayılan; aşırı değer sınırlı', async () => {
  const { DEFAULT_CHART_RATIO, frameRatioOf, rememberChartRatio } = await import('../src/lib/chartRatio');
  assert.equal(frameRatioOf(['https://yok/1.png', null, undefined, '']), DEFAULT_CHART_RATIO);
  [[2535, 1757], [2535, 1757], [2517, 1642], [2837, 1757], [2837, 1757]].forEach(([w, h], i) => rememberChartRatio(`https://g/${i}.png`, w, h));
  assert.equal(frameRatioOf([0, 1, 2, 3, 4].map((i) => `https://g/${i}.png`)), 1.533);
  rememberChartRatio('https://g/dik.png', 500, 1000);
  assert.equal(frameRatioOf(['https://g/dik.png']), 1.35);
});

test('çerçeve: her oranda görsel çerçeveye sığar, pencere ortada, üst kenar görselden bağımsız', async () => {
  const { chartFrame, fitChart } = await import('../src/lib/chartRatio');
  const ekranlar = [[1920, 1200], [1920, 1080], [1536, 864], [1440, 774], [1366, 660], [1280, 900], [1024, 768]];
  for (const [vw, vh] of ekranlar) {
    const room = vh - 56 - 32;
    const chrome = 63 + 78;
    const left = Math.round(Math.min(450, Math.max(400, vw * 0.3)));
    const f = chartFrame({ ratio: 1.533, maxW: Math.min(1600, vw * 0.9) - left - 44, maxH: room - chrome, chrome, room });
    for (const r of [1.2, 1.443, 1.533, 1.615, 1.73, 1.98, 2.6]) {
      const c = fitChart(f, r);
      assert.ok(c.w <= f.w && c.h <= f.h, `${vw}x${vh} ${r}`);
      assert.ok(f.top + chrome + c.h <= room, `${vw}x${vh} ${r} altta taşma`);
      assert.ok(Math.abs(c.w / c.h - r) < 0.02, `${vw}x${vh} ${r} oran`);
      // Sık görülen oranlarda yanlarda en çok %7 pay kalır (kutu ortada), geniş görselde hiç kalmaz
      if (r >= 1.443) assert.ok(c.w >= f.w * 0.93, `${vw}x${vh} ${r} yan boşluk ${f.w - c.w}`);
      // Ortanca görselde üst ve alt pay eşit, sığmıyorsa üste yaslı
      if (r === 1.533 && f.top > 0) assert.ok(Math.abs(room - chrome - c.h - 2 * f.top) <= 2 || room - chrome - f.h === f.top, `${vw}x${vh} ortalı değil`);
    }
  }
});

test('çerçeve: sol sütun grafikten uzunsa üst kenar ona da yer bırakır (oklar yine oynamaz)', async () => {
  const { chartFrame } = await import('../src/lib/chartRatio');
  const ortak = { ratio: 1.98, maxW: 820, maxH: 545, chrome: 141, room: 686 };
  const kisa = chartFrame(ortak);
  const dolu = chartFrame({ ...ortak, tallest: 665 });
  assert.equal(kisa.w, dolu.w);
  assert.equal(kisa.h, dolu.h);
  assert.ok(kisa.top > 50 && dolu.top === 11, `${kisa.top} ${dolu.top}`);
  assert.ok(dolu.top + 665 <= ortak.room);
  assert.equal(chartFrame({ ...ortak, tallest: 900 }).top, 0);
});
