import type { Trade } from '../../types';
import { lackOf, NO_LACK, referenceAim, type Lacks } from './left';
import type { Candle } from './levels';
import { AFTER_BARS } from './model';
import { M5, unpackCandles } from './series';
import { marketRecord } from './stored';

/**
 * Stop sonrası hedef: başlangıç stopunda kapandığı platformdan belli olan işlemlerde fiyat, stoptan sonra ve girişten sonraki ilk 12 saat
 * dolmadan hedefe değdi mi? Kendi TP'n yalnızca emirle verilen ilk TP'dir: kapanışta yazan TP yolda taşınmış ya da sonradan eklenmiş
 * olabilir, onun yerine geçmez. Fiyattan bulunan referans hedef ayrı bir örneklemdir, ikisi tek oranda toplanmaz. Hedefe varılması yönün
 * doğru ya da girişin erken olduğunu kanıtlamaz. Saf fonksiyonlar.
 */
export interface Reached { hit: number; total: number }
export interface AfterStop {
  tp: Reached;
  ref: Reached;
  /** Stopta kapandığı doğrulanan işlemler */
  stops: number;
  /** Ölçülebilen ama ilk TP'si bilinmeyen stoplar `tp`'nin, geçerli referansı olmayanlar `ref`'in paydasında yoktur; stop sayısını değiştirmezler */
  noTp: number;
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
  const stop = f.first?.stop ?? f.stop;
  const risk = stop ? (f.entry - stop) * sign : 0;
  if (!stop || !(risk > 0) || (f.stop && Math.abs(f.stop - stop) > SLIP * risk)) return false;
  return (stop - f.exit) * sign >= -SLIP * risk;
}

const touches = (b: Candle, price: number, short: boolean): boolean => (short ? b.l <= price : b.h >= price);

/** Bir işlemin stoptan sonrası, verilen hedefle */
function chase(bars: readonly Candle[], closed: number, mark: number, goal: number, short: boolean): boolean | 'unsure' {
  for (let k = closed + 1; k <= mark; k++) if (touches(bars[k], goal, short)) return true;
  // Hedef yalnızca stopun mumunda görüldü: önce mi sonra mı, mumdan anlaşılmaz
  return touches(bars[closed], goal, short) ? 'unsure' : false;
}

/** Stopta kapandığı doğrulanan işlem yoksa null */
export function afterStop(trades: readonly Trade[]): AfterStop | null {
  const out: AfterStop = { tp: { hit: 0, total: 0 }, ref: { hit: 0, total: 0 }, stops: 0, noTp: 0, lacks: { ...NO_LACK }, skipped: { late: 0, wait: 0, unsure: 0 } };
  for (const t of trades) {
    if (!stoppedOut(t)) continue;
    out.stops++;
    const m = marketRecord(t);
    const [end, short] = [t.fill!.closedAt, t.type === 'SHORT'];
    const bars = m ? unpackCandles(m.bars) : [];
    const at = (ts: number) => bars.findIndex((b) => b.t <= ts && ts < b.t + M5);
    const [entered, closed] = m ? [at(m.at), at(end)] : [-1, -1];
    const mark = entered + AFTER_BARS;
    if (entered >= 0 && closed < 0 ? bars.length > mark && end > bars[mark].t : closed > mark) { out.skipped.late++; continue; }
    if (!m || entered < 0 || closed < 0 || bars.length <= mark) { out.skipped.wait++; continue; }
    const sign = short ? -1 : 1;
    const first = t.fill!.first?.target;
    const tp = first && (first - t.fill!.entry) * sign > 0 ? first : undefined;
    const ref = referenceAim(m);
    if (!tp) out.noTp++;
    if (!ref) out.lacks[lackOf(m)]++;
    let unsure = false;
    for (const [key, goal] of [['tp', tp], ['ref', ref?.price]] as const) {
      if (!goal) continue;
      const hit = chase(bars, closed, mark, goal, short);
      if (hit === 'unsure') { unsure = true; continue; }
      out[key].total++;
      if (hit) out[key].hit++;
    }
    if (unsure) out.skipped.unsure++;
  }
  return out.stops ? out : null;
}
