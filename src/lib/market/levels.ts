/**
 * Grafikteki seviyeler ve bölgeler: 3M indikatörünün on seviyesi aynı kurallarla, 4H FVG ve SMT. Çizgi, seviyeyi oluşturan mumdan
 * başlar, fiyat dokununca biter. Saf fonksiyonlar: mumların birleştirilmesi, dikey ölçek, Sweep kartının yazıları.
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
/** 4H FVG: `from` boşluğu tamamlayan mumun kapanışı, `touchedAt` fiyatın bölgeye ilk değdiği an */
export interface GapBox { from: number; high: number; low: number; touchedAt: number }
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
 * Dikey ölçek: görünen mumlar, işlemin kutusu, FVG; bir de yakındaki alınmamış seviyeler. Böylece işlem sırasında varılmamış PDH de
 * görünür, uzaktaki aylık seviye ise mumları ezmez: onun uzaklığı Sweep kartında yazar.
 */
export function priceRange(bars: readonly Candle[], extra: readonly number[], levels: readonly ChartLevel[], reach = 0.45): { lo: number; hi: number } {
  let lo = Math.min(...extra, ...bars.map((b) => b.l));
  let hi = Math.max(...extra, ...bars.map((b) => b.h));
  const room = (hi - lo) * reach;
  const near = levels.filter((l) => l.takenAt === null && l.price > lo - room && l.price < hi + room).map((l) => l.price);
  return { lo: Math.min(lo, ...near), hi: Math.max(hi, ...near) };
}

const WEEKDAY = new Intl.DateTimeFormat('tr-TR', { weekday: 'short', timeZone: 'America/New_York' });
const DAY_MONTH = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'America/New_York' });
export const nyClock = (ts: number): string => { const p = getNyParts(ts)!; return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`; };
/** İşlem günü ve haftası 17:00'de değişir */
const tradingDay = (ts: number) => Date.parse(`${getNyParts(ts + 7 * HOUR)!.date}T00:00:00Z`) / 86_400_000;

export interface SweepCell { text: string; tone: 'taken' | 'near' | 'far' }
export interface SweepRow { group: LevelGroup; high: SweepCell | null; low: SweepCell | null }

/**
 * İndikatördeki Sweep kartı, giriş anındaki haliyle: alınan seviyenin saati ("02:05", bu hafta "Per 10:00", daha eskisi "1 Ara"),
 * alınmayanın girişe uzaklığı ("↑ 68" pip). Alınmamış en yakın üst ve alt seviye belirgin yazılır.
 */
export function sweepCard(levels: readonly ChartLevel[], at: number, price: number, pip: number): SweepRow[] {
  const taken = (l: ChartLevel) => l.takenAt !== null && l.takenAt <= at;
  // Asia 00:00'da, CRT 05:00'te oluşur; giriş ondan önceyse kartta yeri boştur
  const ready = (l: ChartLevel) => l.until === undefined || (at >= l.until - (l.group === 'AS' ? 17 : 8) * HOUR && at < l.until);
  const open = levels.filter((l) => ready(l) && !taken(l));
  const above = Math.min(...open.filter((l) => l.price > price).map((l) => l.price));
  const below = Math.max(...open.filter((l) => l.price <= price).map((l) => l.price));
  const today = tradingDay(at);
  // 1 Ocak 1970 Perşembe: gün + 3, pazartesi başlayan hafta verir
  const week = (d: number) => Math.floor((d + 3) / 7);
  const cell = (group: LevelGroup, side: ChartLevel['side']): SweepCell | null => {
    const l = levels.find((x) => x.group === group && x.side === side);
    if (!l || !ready(l)) return null;
    if (taken(l)) {
      const day = tradingDay(l.takenAt!);
      const text = day === today ? nyClock(l.takenAt!) : week(day) === week(today) ? `${WEEKDAY.format(l.takenAt!)} ${nyClock(l.takenAt!)}` : DAY_MONTH.format(l.takenAt!);
      return { text, tone: 'taken' };
    }
    const pips = Math.abs(l.price - price) / pip;
    return { text: `${l.price > price ? '↑' : '↓'} ${pips < 10 ? pips.toFixed(1) : Math.round(pips)}`, tone: l.price === above || l.price === below ? 'near' : 'far' };
  };
  return (['AS', 'CRT', 'PD', 'PW', 'PM'] as const).map((group) => ({ group, high: cell(group, 'high'), low: cell(group, 'low') }));
}
