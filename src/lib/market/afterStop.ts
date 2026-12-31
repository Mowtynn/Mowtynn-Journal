import type { Trade } from '../../types';
import { partsOf } from '../ideas';
import { lackOf, NO_LACK, referenceAim, type Lacks } from './left';
import type { Candle } from './levels';
import { AFTER_BARS } from './model';
import { riskStop } from './query';
import { M5, unpackCandles } from './series';
import { marketRecord } from './stored';

/**
 * Stop sonrası hedef: başlangıç stopunda kapandığı platformdan belli olan işlemlerde fiyat, stoptan sonra ve girişten sonraki ilk 12 saat
 * dolmadan referans hedefe değdi mi? Hedefe varılması yönün doğru ya da girişin erken olduğunu kanıtlamaz. Saf fonksiyonlar.
 */
export interface Reached { hit: number; total: number }
export interface AfterStop {
  ref: Reached;
  /** Stopta kapandığı doğrulanan işlemler */
  stops: number;
  /** Ölçülebilen ama geçerli referansı olmayan stoplar `ref`'in paydasında yoktur; stop sayısını değiştirmezler */
  lacks: Lacks;
  /** Ölçülemeyenler: 12 saatten sonra stop olan, süresi dolmamış ya da mumu eksik, hedefi stopun mumunda da görülen */
  skipped: { late: number; wait: number; unsure: number };
}

/** Çıkış ile stop arasındaki kayma ve yuvarlama payı (riskin oranı) */
const SLIP = 0.02;

/**
 * Başlangıç stopunda mı kapandı: çıkış fiyatı platformda yazan stopta ya da ötesinde. -1R sonucu ya da fiyatın stopa sonradan değmesi yetmez.
 * Girişe çekilmiş ya da emirdeki ilk halinden taşınmış stop başlangıç stopu değildir
 */
export function stoppedOut({ fill: f, type }: Pick<Trade, 'fill' | 'type'>): boolean {
  if (!f || f.by === 'tp') return false;
  const sign = type === 'LONG' ? 1 : -1;
  const stop = riskStop(f);
  const risk = stop ? (f.entry - stop) * sign : 0;
  if (!stop || !(risk > 0) || (f.stop && Math.abs(f.stop - stop) > SLIP * risk)) return false;
  return (stop - f.exit) * sign >= -SLIP * risk;
}

const touches = (b: Candle, price: number, short: boolean): boolean => (short ? b.l <= price : b.h >= price);

/** Bir işlemin stoptan sonrası */
function chase(bars: readonly Candle[], closed: number, mark: number, goal: number, short: boolean): boolean | 'unsure' {
  for (let k = closed + 1; k <= mark; k++) if (touches(bars[k], goal, short)) return true;
  // Hedef yalnızca stopun mumunda görüldü: önce mi sonra mı, mumdan anlaşılmaz
  return touches(bars[closed], goal, short) ? 'unsure' : false;
}

/** Stopta kapandığı doğrulanan işlem yoksa null. Bölünmüş işlemin stop olan ilk girişi sayılır: fiyatın o stoptan sonrası bir kez gözlenir */
export function afterStop(trades: readonly Trade[]): AfterStop | null {
  const out: AfterStop = { ref: { hit: 0, total: 0 }, stops: 0, lacks: { ...NO_LACK }, skipped: { late: 0, wait: 0, unsure: 0 } };
  for (const idea of trades) {
    const t = partsOf(idea).find((p) => stoppedOut(p.trade))?.trade;
    if (!t) continue;
    out.stops++;
    const m = marketRecord(t);
    const [end, short] = [t.fill!.closedAt, t.type === 'SHORT'];
    const bars = m ? unpackCandles(m.bars) : [];
    const at = (ts: number) => bars.findIndex((b) => b.t <= ts && ts < b.t + M5);
    const [entered, closed] = m ? [at(m.at), at(end)] : [-1, -1];
    const mark = entered + AFTER_BARS;
    if (entered >= 0 && closed < 0 ? bars.length > mark && end > bars[mark].t : closed > mark) { out.skipped.late++; continue; }
    if (!m || entered < 0 || closed < 0 || bars.length <= mark) { out.skipped.wait++; continue; }
    const ref = referenceAim(m);
    if (!ref) { out.lacks[lackOf(m)]++; continue; }
    const hit = chase(bars, closed, mark, ref.price, short);
    if (hit === 'unsure') { out.skipped.unsure++; continue; }
    out.ref.total++;
    if (hit) out.ref.hit++;
  }
  return out.stops ? out : null;
}
