import type { Trade } from '../src/types';
import type { Candle } from '../src/lib/market/levels';
import { RECORD_VERSION } from '../src/lib/market/query';
import type { MarketRecord } from '../src/lib/market/read';
import { M5, packCandles } from '../src/lib/market/series';

/** Fiyat kaydı olan uydurma işlemler */

/** 28 Aralık 2026 Pazartesi, New York saatiyle */
export const at = (h: number, m = 0) => Date.UTC(2026, 11, 28, h + 5, m);
let n = 0;
/** Fiyat kaydı verilen işlem platformdan aktarılmış gibidir: giriş, çıkış ve stop orada yazar (`bare` yazmayan hali) */
export const trade = (record: Partial<MarketRecord> | null, t: Partial<Trade> = {}): Trade => {
  const m = record && { v: RECORD_VERSION, key: '', next: 0, at: at(4), out: at(8), entry: 100, exit: 98, stop: 101, bars: packCandles([], 1e-5), ema: [1, 1], levels: [], asia: null, gaps: [], smt: null, reason: null, plan: null, dir: null, run: null, left: null, ...record };
  return {
    id: `t${n++}`, asset: 'EURUSD', type: 'SHORT', rr: 2, status: 'WIN', notes: '', screenshot: null, createdAt: at(4), entryNy: '04:00',
    ...(m && m.stop !== null && m.exit !== null ? { fill: { entry: m.entry, exit: m.exit, stop: m.stop, closedAt: at(8) } } : {}), ...t, ...(m ? { market: JSON.stringify(m) } : {}),
  };
};
/** Aynı işlem, platformda stop yazmıyor: kayıttaki stop sonuçtan geriye hesaplanmıştır */
export const bare = (t: Trade): Trade => { const { stop: _, ...fill } = t.fill!; return { ...t, id: `${t.id}b`, fill }; };

/** 04:00'te 100'den long, stop 99; 08:00'de `exit`'te kapatıldı. Referans hedef 104 */
export const sold = (exit: number, left: MarketRecord['left'], t: Partial<Trade> = {}, more: Partial<MarketRecord> = {}) => trade({ entry: 100, stop: 99, exit, left, plan: { swept: null, goal: { group: 'AS', side: 'high', price: 104 } }, ...more }, { type: 'LONG', rr: exit - 100, ...t });

/** 04:00'te 100'den girilen işlemin saklanan mumları: dakikası dakikasına bilinen yol, sonra gün boyu son fiyat */
export const walked = (prices: number[]): Candle[] => {
  const all = [100, ...prices, ...Array.from({ length: 320 }, () => prices[prices.length - 1])];
  return all.map((c, i) => ({ t: at(4) + i * M5, o: i ? all[i - 1] : c, h: Math.max(i ? all[i - 1] : c, c), l: Math.min(i ? all[i - 1] : c, c), c }));
};
export const ran = (prices: number[], goal: number | null, r: number, more: Partial<MarketRecord> = {}, bars = walked(prices)): Trade => trade({
  out: null, entry: 100, stop: 99, exit: 100 + r, bars: packCandles(bars, 0.01), plan: { swept: null, goal: goal === null ? null : { group: 'AS', side: 'high', price: goal } },
  run: { best: 0, end: null, rand: [0, 0, 0, 0, 0, 0.3], managed: { be: [0, 0, 0, 0, 0, 0.1], half: [0, 0, 0, 0, 0, 0.2] } }, ...more,
}, { type: 'LONG', asset: 'XAUUSD', rr: r, status: r > 0 ? 'WIN' : 'LOSS' });

/** Hedefi 104 olan long'un elle kapatılışı ve hedefe kadar tutulsaydı sonucunun farkı */
export const cut = (exit: number, by: 'target' | 'stop' | 'time', r: number, t: Partial<Trade> = {}) => sold(exit, { exit: { r, by } }, t);
