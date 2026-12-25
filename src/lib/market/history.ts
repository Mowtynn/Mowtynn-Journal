import { getNyParts, nyInputToTs, shiftDay } from '../tradingTime';
import { HOUR, MIN, type Candle, type ChartLevel, type LevelGroup, type RangeBox } from './levels';

/**
 * Mumlardan 3M indikatörünün on seviyesi, aynı kurallarla: Asia 20:00–00:00, CRT 01:00–05:00, önceki gün / hafta / ay. İşlem günü 17:00'de
 * döner (altın ve endeksler 18:00'de açılır, arada mum yoktur). Dokunmak için fitil yeter. Mumlar önce 1 saatlik, son günlerde 5M'dir.
 */

/** Mumun işlem günü: pazartesi günü pazar 17:00'de başlar */
export const dayOf = (ts: number): string => getNyParts(ts + 7 * HOUR)!.date;
const weekOf = (day: string): string => shiftDay(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const monthOf = (day: string): string => day.slice(0, 7);
/** İşlem gününün başladığı an */
export const dayStart = (day: string): number => nyInputToTs(`${shiftDay(day, -1)}T17:00`)!;
const nyAt = (day: string, clock: string): number => nyInputToTs(`${day}T${clock}`)!;

interface Extremes { high: number; low: number; highAt: number; lowAt: number }

/** Mumların en yükseği ve en düşüğü; eşitlikte ilk oluşan mum kalır */
function extremes(bars: readonly Candle[]): Extremes | null {
  if (!bars.length) return null;
  const e = { high: -Infinity, low: Infinity, highAt: 0, lowAt: 0 };
  for (const b of bars) {
    if (b.h > e.high) { e.high = b.h; e.highAt = b.t; }
    if (b.l < e.low) { e.low = b.l; e.lowAt = b.t; }
  }
  return e;
}

export interface History { levels: ChartLevel[]; asia: RangeBox | null }

/** `at` anının işlem gününde grafikte duran seviyeler; `now` son bilinen mumun kapanışı */
export function levelsAt(bars: readonly Candle[], at: number, now: number): History {
  const day = dayOf(at);
  const start = dayStart(day);
  const end = start + 24 * HOUR;
  const keys = bars.map((b) => dayOf(b.t));
  const levels: ChartLevel[] = [];

  const add = (group: LevelGroup, e: Extremes | null, from: { high: number; low: number } | null, watchFrom: number, until?: number) => {
    if (!e) return;
    const seen = bars.filter((b) => b.t >= watchFrom && b.t < Math.min(until ?? Infinity, now));
    levels.push({ group, side: 'high', price: e.high, from: from?.high ?? e.highAt, takenAt: seen.find((b) => b.h >= e.high)?.t ?? null, ...(until ? { until } : {}) });
    levels.push({ group, side: 'low', price: e.low, from: from?.low ?? e.lowAt, takenAt: seen.find((b) => b.l <= e.low)?.t ?? null, ...(until ? { until } : {}) });
  };

  // Asia: işlem gününün ilk akşamı. Seans bitince geçerli olur, işlem günüyle biter
  const [asiaFrom, asiaTo] = [start + 3 * HOUR, start + 7 * HOUR];
  const asia = now > asiaTo ? extremes(bars.filter((b) => b.t >= asiaFrom && b.t < asiaTo)) : null;
  add('AS', asia, { high: asiaFrom, low: asiaFrom }, asiaTo, end);

  // CRT: 01:00–05:00, 13:00'te silinir
  const [crtFrom, crtTo] = [nyAt(day, '01:00'), nyAt(day, '05:00')];
  if (now > crtTo) add('CRT', extremes(bars.filter((b) => b.t >= crtFrom && b.t < crtTo)), null, crtTo, nyAt(day, '13:00'));

  // Önceki gün / hafta / ay: içinde mum bulunan son dönem. Yeni dönemde ilk dokunuşa kadar durur
  const previous = (group: LevelGroup, of: (d: string) => string) => {
    const cur = of(day);
    let last = -1;
    for (let i = 0; i < bars.length; i++) if (of(keys[i]) < cur) last = i;
    if (last < 0) return;
    const prev = of(keys[last]);
    const begin = bars.find((_, i) => of(keys[i]) === cur)?.t ?? start;
    add(group, extremes(bars.filter((_, i) => of(keys[i]) === prev)), null, begin);
  };
  previous('PD', (d) => d);
  previous('PW', weekOf);
  previous('PM', monthOf);
  return { levels, asia: asia ? { from: asiaFrom, to: asiaTo, high: asia.high, low: asia.low } : null };
}

/** Mumları işlem gününe ya da haftasına toplar */
function gathered(bars: readonly Candle[], of: (day: string) => string): Candle[] {
  const out: Candle[] = [];
  let key = '';
  for (const b of bars) {
    const k = of(dayOf(b.t));
    const last = out[out.length - 1];
    if (last && k === key) { last.h = Math.max(last.h, b.h); last.l = Math.min(last.l, b.l); last.c = b.c; }
    else out.push({ ...b });
    key = k;
  }
  return out;
}
/** Daily mumlar, grafikteki gibi 17:00'den 17:00'ye */
export const daily = (bars: readonly Candle[]): Candle[] => gathered(bars, (d) => d);
/** Weekly mumlar: pazar 17:00'den cuma 17:00'ye */
export const weekly = (bars: readonly Candle[]): Candle[] => gathered(bars, weekOf);
/** `at`'ın işlem gününden `days` işlem günü, haftasından `weeks` hafta öncesinin başı */
export const tradingDaysBefore = (at: number, days: number): number => {
  let d = dayOf(at);
  for (let n = 0; n < days;) { d = shiftDay(d, -1); if (new Date(`${d}T00:00:00Z`).getUTCDay() % 6) n++; }
  return dayStart(d);
};
export const weeksBefore = (at: number, weeks: number): number => dayStart(shiftDay(weekOf(dayOf(at)), -7 * weeks));

/** 4H mumlar grafikteki saatlerle: dövizde 17, 21, 01 … ; altın, gümüş ve endekslerde 18, 22, 02 … */
export function fourHour(bars: readonly Candle[], opensAt: 17 | 18): Candle[] {
  const out: Candle[] = [];
  for (const b of bars) {
    const p = getNyParts(b.t + (24 - opensAt) * HOUR)!;
    const t = b.t - ((p.hour * 60 + p.minute) % 240) * MIN;
    const last = out[out.length - 1];
    if (last?.t === t) { last.h = Math.max(last.h, b.h); last.l = Math.min(last.l, b.l); last.c = b.c; }
    else out.push({ ...b, t });
  }
  return out;
}
