/**
 * Stratejinin mumlardan okunan adımları: dönüş onayı ve hedef. Bunlarla iki soruya cevap verilir: işlem hedefe kadar tutulsaydı, onay
 * beklenseydi ne olurdu? İki cevap da artı ya da eksi olabilir; yalnızca kaçırılanı saymak yanıltırdı. Saf fonksiyonlar.
 */
import type { Candle, ChartLevel, LevelGroup } from './levels';
import type { Side } from './reason';

export interface LevelRef { group: LevelGroup; side: ChartLevel['side'] }
/** Hedef: süpürülen seviyenin alınmamış karşı ucu; süpürme yoksa işlem yönündeki alınmamış seviye */
export interface Goal extends LevelRef { price: number }

/** Hedef girişten en az bu kadar uzakta olmalı (R) */
export const MIN_GOAL_R = 2;
/** Hedef Testi'nin sabit hedefleri (R) */
export const TARGETS = [1, 1.5, 2, 2.5, 3] as const;

/** Süpürme olmayan işlemde (Continuation) hedefin arandığı sıra */
const GOAL_ORDER: readonly LevelGroup[] = ['AS', 'CRT', 'PD', 'PW', 'PM'];

/**
 * Hedef: işlem gününde süpürülen seviyelerin henüz alınmamış karşı uçlarından en az 2R uzaktaki en yakını; hiçbiri o kadar uzak değilse en
 * uzaktaki. Stop bilinmiyorsa en yakını. Karşı uçların hepsi alınmışsa null. Süpürme yoksa işlem yönünde alınmamış seviyelerden, sırayla,
 * 2R uzaktaki ilki.
 */
export function goalOf(swept: readonly ChartLevel[], levels: readonly ChartLevel[], entry: number, risk: number | null, at: number, side: Side): Goal | null {
  const short = side === 'SHORT';
  const away = (l: ChartLevel) => (short ? entry - l.price : l.price - entry);
  const open = levels.filter((l) => l.side === (short ? 'low' : 'high') && (l.takenAt === null || l.takenAt > at) && away(l) > 0);
  const far = (l: ChartLevel) => !risk || away(l) >= MIN_GOAL_R * risk;
  let end: ChartLevel | undefined;
  if (swept.length) {
    const ends = open.filter((l) => swept.some((s) => s.group === l.group)).sort((a, b) => away(a) - away(b));
    end = ends.find(far) ?? ends[ends.length - 1];
  } else end = GOAL_ORDER.map((g) => open.find((l) => l.group === g && far(l))).find((l) => l);
  return end ? { group: end.group, side: end.side, price: end.price } : null;
}

/** Ucu yapan hareketin başladığı dip ya da tepe en çok bu kadar mum geride aranır (5 saat) */
const SWING_REACH = 60;

/** Ucu yapan mumdan önceki son belirgin dip (short) ya da tepe (long), fitiliyle; yoksa null */
export function swingBefore(bars: readonly Candle[], tip: number, short: boolean): number | null {
  for (let j = tip - 1; j > 1 && j > tip - SWING_REACH; j--) {
    const [a, b, c, d] = [bars[j - 2], bars[j - 1], bars[j], bars[j + 1]];
    if (short ? c.l <= b.l && c.l <= d.l && c.l < a.l : c.h >= b.h && c.h >= d.h && c.h > a.h) return short ? c.l : c.h;
  }
  return null;
}

/** Dönüşün taranması: şimdiye kadarki uç ve onu izleyen onay (mumun sırası) */
export interface Turn { tip: number; done: number | null }

/**
 * Dönüş onayı: 5M mum gövdesiyle, ucu yapan hareketin son dibinin (long'da tepesinin) fitilinin ötesinde kapanır. Yeni uç, önceki onayı
 * geçersiz kılar. `turn` verilirse kaldığı yerden sürer.
 */
export function scanTurn(bars: readonly Candle[], from: number, to: number, short: boolean, turn: Turn | null = null): Turn | null {
  let state = turn;
  for (let k = Math.max(0, from); k <= to && k < bars.length; k++) {
    const b = bars[k];
    if (!state || (short ? b.h > bars[state.tip].h : b.l < bars[state.tip].l)) state = { tip: k, done: null };
    if (state.done !== null) continue;
    const swing = swingBefore(bars, state.tip, short);
    if (swing !== null && (short ? b.c < swing : b.c > swing)) state = { ...state, done: k };
  }
  return state;
}

export type Ending = 'target' | 'stop' | 'time';
export interface Played { r: number; by: Ending; at: number }

/** Bir girişin sonu: hedef mi stop mu önce geldi; ikisi de `length` mumda gelmediyse son mumun yeri. Süre dolmadıysa null */
export function playOut(bars: readonly Candle[], from: number, entry: number, stop: number, goal: number, short: boolean, length: number): Played | null {
  const risk = Math.abs(entry - stop);
  const r = (p: number) => (short ? entry - p : p - entry) / risk;
  for (let k = from; k < from + length; k++) {
    const b = bars[k];
    if (!b) return null;
    // Aynı mumda ikisi de olduysa önce stop sayılır
    if (short ? b.h >= stop : b.l <= stop) return { r: -1, by: 'stop', at: b.t };
    if (short ? b.l <= goal : b.h >= goal) return { r: r(goal), by: 'target', at: b.t };
  }
  const last = bars[from + length - 1];
  return { r: r(last.c), by: 'time', at: last.t };
}

/** `r`: masada kalan (eksiyse erken davranmak kazandırdı). `by`: ne olurdu; 'none' onay hiç gelmedi, 'small' onayda hedefe 2R kalmamıştı */
export interface Early {
  r: number;
  by: Ending | 'none' | 'small';
  /** Erken kapamada fiyatın hedefe ya da stopa vardığı an, erken girişte onayın geldiği an */
  at?: number;
}
export interface Left {
  /** Erken kapama: hedefe kadar tutulsaydı. Hedefte, stopta ya da hedefin ötesinde kapandıysa null */
  exit: Early | null;
  /** Erken giriş: onay beklenseydi. Onayla girildiyse null */
  entry: Early | null;
}

/** Bundan büyük kayıp stoptur; daha küçüğü elle kapatılmıştır */
export const STOPPED_R = -0.85;
/** Hedefin bu kadar yakınında kapanan işlem hedefte kapanmış sayılır (R) */
const NEAR_R = 0.1;

export interface LeftQuery {
  bars: readonly Candle[];
  /** Giriş ve çıkış mumunun sırası */
  entered: number;
  closed: number;
  entry: number;
  exit: number;
  stop: number;
  goal: number;
  short: boolean;
  /** Girişe kadarki dönüş */
  turn: Turn;
  /** Onayın son beklendiği an: işlem gününün sonu */
  until: number;
  /** Bir işlem gününün mum sayısı */
  day: number;
}

const round = (v: number) => Math.round(v * 100) / 100;

/** Masada kalan R; devamı henüz yaşanmadıysa null */
export function leftOn(q: LeftQuery): Left | null {
  const { bars, short, entry, stop, goal } = q;
  const risk = Math.abs(entry - stop);
  const r = (p: number) => (short ? entry - p : p - entry) / risk;
  const took = r(q.exit);
  let exit: Early | null = null;
  let held = took;
  if (took > STOPPED_R && r(goal) - took > NEAR_R) {
    const kept = playOut(bars, q.closed + 1, entry, stop, goal, short, q.day);
    if (!kept) return null;
    held = kept.r;
    exit = { r: round(kept.r - took), by: kept.by, ...(kept.by === 'time' ? {} : { at: kept.at }) };
  }
  if (q.turn.done !== null) return { exit, entry: null };

  let turn: Turn = q.turn;
  for (let k = q.entered + 1; ; k++) {
    const b = bars[k];
    if (!b) return null;
    // Onay gelmeden gün bitti ya da fiyat hedefe gitti: işlem hiç açılmazdı
    if (b.t >= q.until || (short ? b.l <= goal : b.h >= goal)) return { exit, entry: { r: round(-held), by: 'none' } };
    turn = scanTurn(bars, k, k, short, turn)!;
    if (turn.done === null) continue;
    const at = bars[k + 1]?.t ?? b.t;
    const wall = short ? bars[turn.tip].h : bars[turn.tip].l;
    if (Math.abs(goal - b.c) < MIN_GOAL_R * Math.abs(wall - b.c)) return { exit, entry: { r: round(-held), by: 'small', at } };
    const waited = playOut(bars, k + 1, b.c, wall, goal, short, q.day);
    return waited && { exit, entry: { r: round(waited.r - held), by: waited.by, at } };
  }
}
