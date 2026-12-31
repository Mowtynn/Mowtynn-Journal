import type { Trade } from '../types';
import { byEntryTime, netROf } from './tradeModel';
import { dayClusterKey } from './edgeStats';
import { ideasOf, ideaWith, recordsOf } from './ideas';

/**
 * Gün bağlamı: aynı gün açılan işlemler (işlem günü × hesap türü).
 * İşlem listesinde aynı günün satırları birbirine bağlanır; işlem detayında o günün diğer işlemleri gösterilir.
 * Saf fonksiyonlar.
 */

export interface DaySummary {
  n: number;
  netR: number;
  /** Kayıt sayısı: riski bölünmüş işlem birden çok giriştir */
  entries: number;
}

const summarize = (list: Trade[]): DaySummary => ({ n: list.length, netR: netROf(list), entries: recordsOf(list).length });

/** İşlemlerden (lib/ideas) gün anahtarı → günün özeti (yalnızca geçerli tarihli işlemler; tarihsiz işlem kendi başına bir gündür) */
export function summarizeDays(trades: Trade[]): Map<string, DaySummary> {
  const groups = new Map<string, Trade[]>();
  for (const t of trades) {
    const k = dayClusterKey(t);
    const g = groups.get(k);
    if (g) g.push(t);
    else groups.set(k, [t]);
  }
  const out = new Map<string, DaySummary>();
  groups.forEach((list, k) => out.set(k, summarize(list)));
  return out;
}

export interface DayContext extends DaySummary {
  /** Aynı günün diğer kayıtları (giriş sırasıyla); işlem bölünmüşse öteki girişleri de */
  others: Trade[];
}

/** Kaydın günü: aynı günde başka kayıt yoksa null */
export function dayContextOf(trade: Trade, all: Trade[] | null | undefined): DayContext | null {
  if (!all || !Number.isFinite(trade.createdAt)) return null;
  const key = dayClusterKey(trade);
  // Gösterilen kayıt her zaman ekrandaki haliyle sayılır (listedeki kopyası eski olabilir)
  const now = all.some((t) => t.id === trade.id && t !== trade) ? all.map((t) => (t.id === trade.id ? trade : t)) : all;
  const day = ideasOf(now).filter((t) => t.id !== trade.id && Number.isFinite(t.createdAt) && dayClusterKey(t) === key);
  const mine = ideaWith(trade, now);
  const list = [mine, ...day.filter((t) => t !== mine)];
  const others = recordsOf(list).filter((t) => t.id !== trade.id).sort(byEntryTime);
  return others.length ? { ...summarize(list), others } : null;
}
