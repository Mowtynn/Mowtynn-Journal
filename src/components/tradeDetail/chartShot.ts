import type { Trade } from '../../types';
import type { MarketRecord } from '../../lib/market/read';
import { marketOf } from '../../lib/market/sources';
import { confirmedOf, reasonOf } from '../../lib/market/stored';
import { CHART_FONT } from './chartDrawing';
import { drawChart } from './chartEngine';

const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

/**
 * Fiyat grafiğinin küçük görüntüsü (işlem listesindeki önizleme): grafik ekran dışında gerçek boyunda çizilir, motorun kendi görüntüsü
 * alınır. Küçültülmediği için yazılar okunur kalır. Dönen adres kullanılmayınca bırakılmalıdır (URL.revokeObjectURL).
 */
export async function chartShot(trade: Trade, record: MarketRecord, width: number, height: number): Promise<string | null> {
  const lw = await import('lightweight-charts');
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${width}px;height:${height}px;pointer-events:none`;
  document.body.append(host);
  const drawn = drawChart(lw, host, { record, asset: trade.asset, type: trade.type, target: trade.fill?.target, reason: reasonOf(trade), confirmed: confirmedOf(trade), minutes: 15 });
  try {
    if (!drawn) return null;
    await frame();
    const canvas = drawn.chart.takeScreenshot(true);
    const c = canvas.getContext('2d');
    if (c) {
      const r = canvas.width / width;
      c.font = `${Math.round(11 * r)}px ${CHART_FONT}`;
      c.textBaseline = 'top';
      c.fillStyle = '#9C9C9C';
      c.fillText(`${marketOf(trade.asset)?.name ?? trade.asset} · 15`, 8 * r, 8 * r);
    }
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
    return blob && URL.createObjectURL(blob);
  } finally {
    drawn?.chart.remove();
    host.remove();
  }
}
