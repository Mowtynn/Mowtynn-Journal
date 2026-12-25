/**
 * Grafikteki seviyeler ve bölgeler: 3M indikatörünün on seviyesi aynı kurallarla, FVG ve SMT. Çizgi, seviyeyi oluşturan mumdan
 * başlar, fiyat dokununca biter. Saf fonksiyonlar: mumların birleştirilmesi, dikey ölçek.
 */
import { getNyParts } from '../tradingTime';

export interface Candle { t: number; o: number; h: number; l: number; c: number }

export type LevelGroup = 'AS' | 'CRT' | 'PD' | 'PW' | 'PM';

export interface ChartLevel {
  group: LevelGroup;
  side: 'high' | 'low';
  price: number;
  /** Seviyeyi oluşturan mum */
  from: number;
  /** İlk dokunulduğu an; dokunulmadıysa null */
  takenAt: number | null;
  /** Dokunulmasa da çizginin silindiği an (Asia 17:00, CRT 13:00) */
  until?: number;
}

/** Asia range'in kutusu */
export interface RangeBox { from: number; to: number; high: number; low: number }
/** FVG'nin mumu: strateji 4H ve üstünü bölge sayar */
export type GapFrame = '4H' | 'Daily' | 'Weekly';
/** FVG: `from` boşluğu tamamlayan mumun kapanışı, `touchedAt` fiyatın girişten önce bölgeye değdiği an */
export interface GapBox { tf: GapFrame; from: number; high: number; low: number; touchedAt: number }
/** SMT: parite yeni uç yaparken eşi (DXY, altında gümüş) karşılığını alamadı; çizgi eski uçtan yeni uca */
export interface SmtLine { from: number; fromPrice: number; to: number; toPrice: number; against: string }

export const MIN = 60_000;
export const HOUR = 60 * MIN;

/** Çizginin yazısı: "PDH", "CRT Low" */
export const levelName = (l: Pick<ChartLevel, 'group' | 'side'>): string => {
  const high = l.side === 'high';
  if (l.group === 'AS' || l.group === 'CRT') return `${l.group === 'AS' ? 'Asia' : 'CRT'} ${high ? 'High' : 'Low'}`;
  return `${l.group}${high ? 'H' : 'L'}`;
};

/** 5M mumlar → daha büyük mumlar ("15" → 15M) */
export function toBars(candles: readonly Candle[], minutes: number): Candle[] {
  const size = minutes * MIN;
  const out: Candle[] = [];
  for (const c of candles) {
    const t = Math.floor(c.t / size) * size;
    const last = out[out.length - 1];
    if (last?.t === t) { last.h = Math.max(last.h, c.h); last.l = Math.min(last.l, c.l); last.c = c.c; }
    else out.push({ ...c, t });
  }
  return out;
}

/**
 * Dikey ölçek: görünen mumlar ve `extra` (işlemin kutusu, 4H FVG) hep sığar, `near` yalnızca yakınsa: işlem sırasında varılmamış PDH
 * görünür, uzaktaki aylık seviye ise mumları ezmez.
 */
export function priceRange(bars: readonly Candle[], extra: readonly number[], near: readonly number[], reach = 0.45): { lo: number; hi: number } {
  const lo = Math.min(...extra, ...bars.map((b) => b.l));
  const hi = Math.max(...extra, ...bars.map((b) => b.h));
  const room = (hi - lo) * reach;
  const close = near.filter((p) => p > lo - room && p < hi + room);
  return { lo: Math.min(lo, ...close), hi: Math.max(hi, ...close) };
}

export const nyClock = (ts: number): string => { const p = getNyParts(ts)!; return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`; };
