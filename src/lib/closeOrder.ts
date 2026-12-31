import type { Trade } from '../types';
import { entryInstant } from './market/query';
import { rOrNull } from './tradeModel';
import { nyDateKey, trInput } from './tradingTime';

/**
 * İşlemlerin kapanış sırası: Toplam R eğrisi, En Derin Düşüş, toparlanma ve Son 20 aynı sırayı kullanır. Kapanış anı platformdan geldiyse
 * bilinir; elle girilmiş işlemde yalnızca günü (ve girişinden sonra olduğu) bilinir. Sıra kimlikle, kayıt sırasıyla ya da sonuçla kanıtlanmaz:
 * hangisinin önce kapandığı bilinmeyen işlemler bir gruptur (`edges`). Saf fonksiyonlar.
 */
export interface Closing {
  trade: Trade;
  r: number;
  /** Kapandığı gün (Türkiye), YYYY-MM-DD; kapanışı bilinmiyorsa işlemin günü */
  day: string;
  /** Kapanışın bulunduğu aralık (ms): saniyesi yazıyorsa bir saniye, dakikası yazıyorsa bir dakika, yazmıyorsa günün kalanı */
  from: number;
  to: number;
}

const MIN = 60_000;
const DAY = 86_400_000;
/** Türkiye yıl boyu UTC+3 */
const dayStart = (day: string): number => Date.parse(`${day}T00:00:00+03:00`);
/** Kapanış anı platformdan bilinmiyor */
export const dayOnly = (c: Closing): boolean => c.to - c.from > MIN;

const cache = new WeakMap<Trade, Closing | null>();
function closingOf(trade: Trade): Closing | null {
  let c = cache.get(trade);
  if (c !== undefined) return c;
  const [r, at] = [rOrNull(trade), trade.fill?.closedAt];
  if (r === null || !Number.isFinite(trade.createdAt)) c = null;
  else if (at) c = { trade, r, day: trInput(at).slice(0, 10), from: at, to: at + (at % MIN ? 1000 : MIN) };
  else {
    const day = nyDateKey(trade.createdAt);
    const [start, opened] = [dayStart(day), entryInstant(trade)];
    c = { trade, r, day, from: opened !== null && opened > start && opened < start + DAY ? opened : start, to: start + DAY };
  }
  cache.set(trade, c);
  return c;
}

const lists = new WeakMap<readonly Trade[], readonly Closing[]>();
/**
 * Sonucu geçerli işlemler, kapanış sırasıyla. Sırası bilinmeyenlerin kendi içindeki yeri yalnızca çizim içindir, her seferinde aynıdır. Aynı
 * liste bir kez sıralanır: eğri, düşüş ve Son 20 onu paylaşır
 */
export function inCloseOrder(trades: readonly Trade[]): readonly Closing[] {
  let list = lists.get(trades);
  if (!list) {
    list = trades.flatMap((t) => closingOf(t) ?? []).sort((a, b) => a.from - b.from || a.to - b.to || a.trade.createdAt - b.trade.createdAt || (a.trade.id < b.trade.id ? -1 : a.trade.id > b.trade.id ? 1 : 0));
    lists.set(trades, list);
  }
  return list;
}

/**
 * `k`. sınır (ilk `k` işlem ile sonrakiler arası) kesin mi. Aralıkları kesişen işlemler bir gruptur, grubun içinden geçen sınırın iki yanına
 * hangi işlemlerin düştüğü bilinmez; hepsinin sonucu aynıysa fark etmez
 */
export function sureEdges(list: readonly Closing[]): boolean[] {
  const sure = Array.from({ length: list.length + 1 }, () => true);
  for (let i = 0; i < list.length;) {
    let [end, to] = [i + 1, list[i].to];
    while (end < list.length && list[end].from < to) to = Math.max(to, list[end++].to);
    if (list.slice(i, end).some((c) => c.r !== list[i].r)) for (let k = i + 1; k < end; k++) sure[k] = false;
    i = end;
  }
  return sure;
}
