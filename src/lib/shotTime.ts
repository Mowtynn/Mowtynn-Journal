import type { PositionFacts } from './samePosition';
import { nyInputToTs } from './tradingTime';
import type { ShotPosition, ShotZone } from './shotText';

/** MT5 sunucusu New York'tan 7 saat ileridedir (günlük mum New York 17:00'de kapanır) */
const SERVER_AHEAD_H = 7;

/** Ekrandaki saat → gerçek an. Sunucu saati New York'la birlikte yaz saatine geçer */
export function instantOf(stamp: string, zone: ShotZone): number | null {
  const wall = Date.parse(`${stamp}Z`);
  if (!Number.isFinite(wall)) return null;
  if (zone === 'utc') return wall;
  // Türkiye yıl boyu UTC+3
  if (zone === 'tr') return wall - 3 * 3_600_000;
  const ny = nyInputToTs(new Date(wall - SERVER_AHEAD_H * 3_600_000).toISOString().slice(0, 16));
  return ny === null ? null : ny + (wall % 60_000);
}

/** Pozisyonun gerçek anları: saat dilimi fiyattan bulunduysa oradan */
export const momentsOf = (p: Pick<ShotPosition, 'openedAt' | 'closedAt' | 'zone' | 'at'>): { openedAt: number | null; closedAt: number | null } =>
  p.at ? { openedAt: p.at.open, closedAt: p.at.close } : { openedAt: p.openedAt ? instantOf(p.openedAt, p.zone) : null, closedAt: instantOf(p.closedAt, p.zone) };
/** Okunan satırın karşılaştırılan bilgileri; kapanış anı çözülemiyorsa null */
export const factsOf = (p: ShotPosition): PositionFacts | null => {
  const { openedAt, closedAt } = momentsOf(p);
  return closedAt === null ? null : { asset: p.symbol, type: p.type, entry: p.entry, exit: p.exit, openedAt, closedAt, ticket: p.ticket, lots: p.lots };
};
