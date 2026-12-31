import type { Trade } from '../types';
import { inCloseOrder, sureEdges } from './closeOrder';
import { byEntryTime, cleanR, rOf } from './tradeModel';
import { normalizePair } from './tradingTime';
import { hourBucket1h, hourBucketOrder } from './edgeStats';
import { trendOf } from './market/stored';

/**
 * Performans sayfasının hesapları: kümülatif R eğrisi ve kırılımlar. Kırılımlar formdaki girdilerdir (işlem tipi, yön, session, parite,
 * giriş saati); işlem tipi seçilmediyse fiyattan bulunur. Hepsi tek geçişte; saf fonksiyonlar.
 */

export interface CurvePoint {
  trade: Trade;
  /** Bu işleme kadar toplam R */
  cum: number;
  /** Zirveden uzaklık (0 ya da eksi); aynı gün kapanan işlemlerin sırası bilinmiyorsa null */
  drawdown: number | null;
}

/** Kümülatif R: kapanış sırasıyla (lib/closeOrder), işlem başına bir nokta */
export function equityCurve(trades: readonly Trade[]): CurvePoint[] {
  let cum = 0;
  let peak = 0;
  const list = inCloseOrder(trades);
  const sure = sureEdges(list);
  return list.map(({ trade, r }, i) => {
    // Kayan nokta artığı birikmesin (0,1 + 0,2 …): 6 basamakta tutulur
    cum = cleanR(cum + r);
    // Sırası bilinmeyen grubun içindeki tepe gerçek olmayabilir: zirve yalnızca kesin noktalarda ilerler
    if (sure[i + 1]) peak = Math.max(peak, cum);
    return { trade, cum, drawdown: sure[i + 1] ? cleanR(cum - peak) : null };
  });
}

export interface BreakdownRow {
  label: string;
  n: number;
  wins: number;
  losses: number;
  netR: number;
  trades: Trade[];
}

export type BreakdownKey = 'trend' | 'direction' | 'session' | 'asset' | 'hour';

export interface Breakdown {
  key: BreakdownKey;
  rows: BreakdownRow[];
  /** Bu alanı boş olan işlem sayısı (satırlara girmez) */
  missing: number;
}

const VALUE: Record<BreakdownKey, (t: Trade) => string | null | undefined> = {
  trend: trendOf,
  direction: (t) => (t.type === 'LONG' ? 'Long' : t.type === 'SHORT' ? 'Short' : null),
  session: (t) => t.session,
  asset: (t) => normalizePair(t.asset),
  hour: (t) => hourBucket1h(t.entryNy),
};
export const BREAKDOWN_KEYS = Object.keys(VALUE) as BreakdownKey[];

/** Kırılımlar: satırlar net R'ye göre (saat ise işlem günü akışıyla: Asia akşamı → London → NY) */
export function computeBreakdowns(trades: readonly Trade[]): Record<BreakdownKey, Breakdown> {
  const maps = Object.fromEntries(BREAKDOWN_KEYS.map((k) => [k, new Map<string, BreakdownRow>()])) as Record<BreakdownKey, Map<string, BreakdownRow>>;
  const missing = Object.fromEntries(BREAKDOWN_KEYS.map((k) => [k, 0])) as Record<BreakdownKey, number>;
  for (const t of [...trades].sort(byEntryTime)) {
    for (const k of BREAKDOWN_KEYS) {
      const label = (VALUE[k](t) || '').trim();
      if (!label) {
        missing[k]++;
        continue;
      }
      let row = maps[k].get(label);
      if (!row) maps[k].set(label, (row = { label, n: 0, wins: 0, losses: 0, netR: 0, trades: [] }));
      row.n++;
      if (t.status === 'WIN') row.wins++;
      else if (t.status === 'LOSS') row.losses++;
      row.netR = cleanR(row.netR + rOf(t));
      row.trades.push(t);
    }
  }
  const rows = (k: BreakdownKey) => {
    const list = [...maps[k].values()];
    return k === 'hour'
      ? list.sort((a, b) => hourBucketOrder(a.label) - hourBucketOrder(b.label))
      : list.sort((a, b) => b.netR - a.netR || b.n - a.n || a.label.localeCompare(b.label, 'tr'));
  };
  return Object.fromEntries(BREAKDOWN_KEYS.map((k) => [k, { key: k, rows: rows(k), missing: missing[k] }])) as Record<BreakdownKey, Breakdown>;
}

/** Kazanma oranı (%): breakeven işlemler paydada (projedeki diğer oranlarla aynı) */
export const winRateOf = (row: Pick<BreakdownRow, 'wins' | 'n'>): number => (row.n > 0 ? (row.wins / row.n) * 100 : 0);
/** İşlem başına ortalama R */
export const avgROf = (row: Pick<BreakdownRow, 'netR' | 'n'>): number => (row.n > 0 ? row.netR / row.n : 0);
