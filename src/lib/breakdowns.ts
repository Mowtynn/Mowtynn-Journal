/**
 * Performans Dağılımı kırılımları: haftanın günü (NY), seans, parite, Confirmations ve İşlem Tipi.
 * Hepsi tek geçişte hesaplanır (eskiden her kırılım işlemleri ayrı ayrı dolaşıyordu).
 */
import type { Trade } from '../types';
import { nyWallDate, normalizePair } from './tradingTime';
import { tradeConfirmations } from './tradeModel';

export interface BreakdownRow {
  label: string;
  total: number;
  wins: number;
  losses: number;
  be: number;
  /** Net R */
  rr: number;
}

export interface AssetBreakdown extends BreakdownRow {
  /** R eğrisi: paritenin işlemleri tarih sırasıyla toplanır; 0'dan başlar, her işlemden sonra bir nokta */
  curve: number[];
  /** Paritedeki son işlemin zamanı (ms) */
  lastAt: number;
}

/** Hafta pazartesiden başlar; anahtarlar ekrandaki kısa gün adlarıdır */
export const WEEK_ORDER = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'] as const;
export type DayKey = (typeof WEEK_ORDER)[number];
export const DAY_FULL_NAMES: Record<DayKey, string> = {
  Pzt: 'Pazartesi',
  Sal: 'Salı',
  Çar: 'Çarşamba',
  Per: 'Perşembe',
  Cum: 'Cuma',
  Cmt: 'Cumartesi',
  Paz: 'Pazar',
};
/** Date.getDay() sırası (0 = pazar) */
const BY_JS_DAY: DayKey[] = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];

export interface Breakdowns {
  days: Record<DayKey, BreakdownRow>;
  /** Net R'ye göre azalan */
  assets: AssetBreakdown[];
  /** Net R'ye göre azalan */
  sessions: BreakdownRow[];
  /** Çoklu seçim: işlem her etikete bir kez sayılır. Net R'ye göre azalan */
  confirmations: BreakdownRow[];
  /** İşlem Tipi (Continuation / Reversal). Net R'ye göre azalan */
  trendTypes: BreakdownRow[];
  /** Seviye (Asia'nın ötesindeki referans: alınan seviye, yalnızca FVG ya da SMT Sweep). Net R'ye göre azalan */
  levels: BreakdownRow[];
  targets: BreakdownRow[];
}

const emptyRow = (label: string): BreakdownRow => ({ label, total: 0, wins: 0, losses: 0, be: 0, rr: 0 });

const add = (row: BreakdownRow, t: Trade, r: number) => {
  row.total++;
  row.rr += r;
  if (t.status === 'WIN') row.wins++;
  else if (t.status === 'LOSS') row.losses++;
  else row.be++;
};

const byNetR = <T extends BreakdownRow>(a: T, b: T) => b.rr - a.rr;

export function computeBreakdowns(trades: readonly Trade[]): Breakdowns {
  const days = Object.fromEntries(WEEK_ORDER.map((k) => [k, emptyRow(DAY_FULL_NAMES[k])])) as Record<DayKey, BreakdownRow>;
  const assets = new Map<string, AssetBreakdown>();
  const sessions = new Map<string, BreakdownRow>();
  const confirmations = new Map<string, BreakdownRow>();
  const trendTypes = new Map<string, BreakdownRow>();
  const levels = new Map<string, BreakdownRow>();
  const targets = new Map<string, BreakdownRow>();
  const bump = (m: Map<string, BreakdownRow>, label: string, t: Trade, r: number) => {
    let row = m.get(label);
    if (!row) m.set(label, (row = emptyRow(label)));
    add(row, t, r);
  };

  // R eğrileri için tarih sırası; eşit zamanlı işlemlerde gelen sıra korunur (sort kararlıdır)
  const ordered = [...trades].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  for (const t of ordered) {
    const r = Number.isFinite(t.rr) ? t.rr : 0;

    // Geçersiz tarihte gün bulunamaz: işlem gün dağılımına girmez, diğer kırılımlarda sayılır
    const day = BY_JS_DAY[nyWallDate(t.createdAt).getDay()];
    if (day) add(days[day], t, r);

    const pair = normalizePair(t.asset);
    let a = assets.get(pair);
    if (!a) assets.set(pair, (a = { ...emptyRow(pair), curve: [0], lastAt: 0 }));
    add(a, t, r);
    a.curve.push(a.rr);
    a.lastAt = Math.max(a.lastAt, t.createdAt || 0);

    bump(sessions, t.session || 'Belirtilmemiş', t, r);
    for (const c of new Set(tradeConfirmations(t))) bump(confirmations, c, t, r);
    if (t.trend) bump(trendTypes, t.trend, t, r);
    if (t.level) bump(levels, t.level, t, r);
    if (t.target) bump(targets, t.target, t, r);
  }

  return {
    days,
    assets: [...assets.values()].sort(byNetR),
    sessions: [...sessions.values()].sort(byNetR),
    confirmations: [...confirmations.values()].sort(byNetR),
    trendTypes: [...trendTypes.values()].sort(byNetR),
    levels: [...levels.values()].sort(byNetR),
    targets: [...targets.values()].sort(byNetR),
  };
}

/** Kazanma oranı (%): BE işlemleri paydada (projedeki diğer WR hesaplarıyla aynı) */
export const winRatePct = (row: Pick<BreakdownRow, 'wins' | 'total'>): number => (row.total > 0 ? (row.wins / row.total) * 100 : 0);

/** İşlem başına ortalama R */
export const avgR = (row: Pick<BreakdownRow, 'rr' | 'total'>): number => (row.total > 0 ? row.rr / row.total : 0);
