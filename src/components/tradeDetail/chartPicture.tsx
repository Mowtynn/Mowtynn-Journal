import { createRoot } from 'react-dom/client';
import type { Trade } from '../../types';
import { tpOf } from '../../lib/market/left';
import type { MarketRecord } from '../../lib/market/read';
import { withExportSafeText } from '../../lib/download';
import type { Minutes } from './chartEngine';
import { TradeChart } from './TradeChart';

/** Fiyat grafiğinin görseli (indirilen işlem sayfası için): ekran dışında, her cihazda aynı boyda çizilir */
export async function priceChartAsData(trade: Trade, record: MarketRecord, after = false, minutes: Minutes | null = null): Promise<string | null> {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:980px;height:660px;pointer-events:none';
  document.body.append(host);
  const root = createRoot(host);
  try {
    await new Promise<void>((resolve, reject) => {
      const limit = window.setTimeout(() => reject(new Error('Grafik çizilemedi')), 10_000);
      root.render(<TradeChart bare after={after} record={record} asset={trade.asset} type={trade.type} target={tpOf(trade)} minutes={minutes} onReady={() => { window.clearTimeout(limit); resolve(); }} />);
    });
    const { toPng } = await import('html-to-image');
    return await withExportSafeText(host, () => toPng(host, { pixelRatio: 2, width: 980, height: 660, style: { left: '0', position: 'static' } }));
  } catch (e) {
    console.error('Fiyat grafiği görsele çevrilemedi:', e);
    return null;
  } finally {
    root.unmount();
    host.remove();
  }
}
