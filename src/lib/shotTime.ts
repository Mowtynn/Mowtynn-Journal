import { sameMoment, type PositionFacts } from './samePosition';
import { isDay } from './shotBasics';
import { nyInputToTs, SERVER_AHEAD_H, serverStamp } from './tradingTime';
import type { ShotPosition, ShotZone } from './shotText';

/** Ekrandaki saat → gerçek an. Sunucu saati New York'la birlikte yaz saatine geçer */
export function instantOf(stamp: string, zone: ShotZone): number | null {
  const wall = Date.parse(`${stamp}Z`);
  if (!Number.isFinite(wall) || !isDay(stamp)) return null;
  if (zone === 'utc') return wall;
  // Türkiye yıl boyu UTC+3
  if (zone === 'tr') return wall - 3 * 3_600_000;
  const ny = nyInputToTs(new Date(wall - SERVER_AHEAD_H * 3_600_000).toISOString().slice(0, 16));
  return ny === null ? null : ny + (wall % 60_000);
}

/** Taşındığı geceler: MT5 sunucusunda gün New York 17:00'de döner, swap o zaman işler */
export function nightsBetween(openedAt: number, closedAt: number): number {
  const day = (at: number) => Date.parse(serverStamp(at).slice(0, 10)) / 86_400_000;
  return Math.max(0, day(closedAt) - day(openedAt));
}

/**
 * Pozisyonun gerçek anları: saat dilimi fiyattan bulunduysa oradan. Aynı saatle kapanışından sonra açılmış görünüyorsa biri yanlış okunmuştur:
 * açılış bilinmiyor sayılır (`reversed`)
 */
export function momentsOf(p: Pick<ShotPosition, 'openedAt' | 'closedAt' | 'zone' | 'at'>): { openedAt: number | null; closedAt: number | null; reversed: boolean } {
  const [openedAt, closedAt] = p.at ? [p.openedAt ? p.at.open : null, p.at.close] : [p.openedAt ? instantOf(p.openedAt, p.zone) : null, instantOf(p.closedAt, p.zone)];
  const reversed = openedAt !== null && closedAt !== null && openedAt > closedAt && !sameMoment(openedAt, closedAt);
  return { openedAt: reversed ? null : openedAt, closedAt, reversed };
}
/** Okunan satırın karşılaştırılan bilgileri; kapanış anı çözülemiyorsa null */
export const factsOf = (p: ShotPosition): PositionFacts | null => {
  const { openedAt, closedAt } = momentsOf(p);
  return closedAt === null ? null : { asset: p.symbol, type: p.type, entry: p.entry, exit: p.exit, openedAt, closedAt, ticket: p.ticket, lots: p.lots, gross: p.zone === 'mt5' ? p.profit : null };
};
