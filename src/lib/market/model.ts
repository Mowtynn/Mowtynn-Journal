/**
 * Stratejinin mumlardan okunan adımları: dönüş onayı ve hedef. Bunlarla sorulara cevap verilir: işlem hedefe kadar tutulsaydı, onayda
 * girilseydi, stop başka türlü yönetilseydi ne olurdu? Cevaplar artı ya da eksi olabilir; yalnızca kaçırılanı saymak yanıltırdı. Saf fonksiyonlar.
 */
import { MIN, type Candle, type ChartLevel, type LevelGroup } from './levels';
import type { Side } from './reason';
import { M5 } from './series';

export interface LevelRef { group: LevelGroup; side: ChartLevel['side'] }
/** Hedef: süpürülen seviyenin alınmamış karşı ucu; süpürme yoksa işlem yönündeki alınmamış seviye */
export interface Goal extends LevelRef { price: number }

/** Hedef girişten en az bu kadar uzakta olmalı (R) */
export const MIN_GOAL_R = 2;
/** Çıkış Testi'nin sabit hedefleri (R) */
export const TARGETS = [1, 1.5, 2, 2.5, 3] as const;
/** Bir işlem günü, 5M mum sayısıyla */
export const DAY_BARS = 288;

/** Çıkış kuralı. `hold` stop yerinde kalır, `be` 1R görülünce girişe çekilir, `half` 1R'de yarısı kapanır, kalanın stopu girişe çekilir */
export type ExitRule = 'hold' | 'be' | 'half';
export const EXIT_RULES: readonly ExitRule[] = ['hold', 'be', 'half'];
/** Stopun girişe çekildiği ve yarısının kapandığı yer (R) */
const SECURED = 1;

/** Bir girişin yolu, R cinsinden. Hangi hedef ve hangi çıkış kuralı olursa olsun sonuç buradan bulunur */
export interface Path {
  /** Stopa değene kadar en uzak yer */
  best: number;
  /** Hafta kapanırken durduğu yer; stop olduysa null */
  end: number | null;
  /** 1R görüldükten sonra girişe dönene kadar en uzak yer; dönmediyse null */
  back: number | null;
}

/** Fiyat bir mumda `low`'a kadar inip `high`'a kadar çıktı (R): yolun yeni hali. Aynı mumda ikisi de olduysa önce kötüsü sayılır; `dead` stop oldu */
export function stepPath(p: Path, low: number, high: number, dead: boolean): void {
  if (p.back === null && p.best >= SECURED && low <= 0) p.back = p.best;
  if (!dead) p.best = Math.max(p.best, high);
}

export interface WalkQuery {
  bars: readonly Candle[];
  /** Giriş mumunun sırası */
  entered: number;
  entry: number;
  stop: number;
  short: boolean;
  /** Platformdaki kapanış: işlem o ana kadar açıktı, stop daha önce değmiş olamaz (kaynağın mumu bir iki pip farklı olabilir) */
  out?: number | null;
  /** İşlem stop oldu: stop o kapanışta değmiştir */
  stopped?: boolean;
  /** Haftanın kapanışı: hedefe de stopa da varmayan işlem o an kapanmış sayılır */
  until: number;
}

const round = (v: number) => Math.round(v * 100) / 100;

/** En uzak sabit hedef (R): işlemin kendi hedefi daha yakınsa yol buraya kadar izlenir */
export const FAR = Math.max(...TARGETS);

/**
 * Girişten sonra stopa ya da haftanın kapanışına kadar fiyatın yolu. `far` (R) geçilince iz sürülmez. Mumlar bunların hiçbirine yetmiyorsa
 * null
 */
export function walk({ bars, entered, entry, stop, short, out = null, stopped = false, until }: WalkQuery, far = FAR): Path | null {
  const risk = Math.abs(entry - stop);
  const r = (p: number) => (short ? entry - p : p - entry) / risk;
  const path: Path = { best: 0, end: null, back: null };
  for (let k = entered + 1; ; k++) {
    const b = bars[k];
    if (!b) return null;
    if (b.t >= until) { path.end = r(bars[k - 1].c); break; }
    const alive = out !== null && b.t + M5 <= out;
    const low = r(short ? b.h : b.l);
    const dead = !alive && ((stopped && out !== null) || low <= -1);
    stepPath(path, dead ? -1 : low, r(short ? b.l : b.h), dead);
    if (dead || path.best >= far) break;
  }
  return { best: round(path.best), end: path.end === null ? null : round(path.end), back: path.back === null ? null : round(path.back) };
}

/** Bu hedefle ve bu çıkış kuralıyla sonuç (R). Hedefe de stopa da varılmadıysa hafta kapanırken durduğu yerden kapanmış sayılır */
export function endOf({ best, end, back }: Path, target: number, rule: ExitRule = 'hold'): number {
  const held = best >= target ? target : end ?? -1;
  if (rule === 'hold' || target <= SECURED || best < SECURED) return held;
  const safe = back === null ? held : back >= target ? target : 0;
  return rule === 'be' ? safe : (SECURED + safe) / 2;
}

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

/* ---------- 5M onayı ----------
   Dönüşün ucundan sonra bir 5M mum, son küçük dibin (long'da tepenin) fitilinin ötesinde gövdesiyle kapanır. Bu, "bölgenin kırılması"dır:
   uçtan önceki dip de, iki tepenin arasındaki dip de, uca giden son itişin başladığı dar bölge de olabilir. */

/** Kapanışlar, önceki dört saatin ortalama mumunun bu kadarı geri dönünce bir dip ya da tepe oluşmuştur */
const LEG = 0.25;
/** Ortalama mumun hesaplandığı mum sayısı (dört saat) */
const CALM = 48;
/** Dipler süpürmenin bu kadar mum öncesinden toplanır */
const WARM_UP = 90;

/** Kırılım: kıran mumun sırası, kırılan dibin ya da tepenin sırası ve fiyatı */
export interface Break { at: number; from: number; level: number }
/** Şimdiye kadarki uç ve ondan sonra gelen son onay */
export interface Turn { tip: number; done: Break | null }
export interface TurnScan {
  /** `k` mumuna kadar (o da içinde) ilerler. Yolda gelen ilk onayda durması istenirse `stop`; onayın mumunu ya da null döndürür */
  to: (k: number, stop?: boolean) => Break | null;
  turn: () => Turn;
}

/**
 * Dönüşün taranması. `from`: süpürmenin ya da bölgeye değmenin mumu. `blur`: iki kaynağın mumu bu kadar farklı olabilir; ucu ya da dibi bu
 * kadar aşmayan mum aşmamış sayılır. Yeni uç, önceki onayı geçersiz kılar.
 */
export function scanTurns(bars: readonly Candle[], from: number, short: boolean, blur: number): TurnScan {
  // Her şey short gibi hesaplanır, long'da fiyatlar ters çevrilir
  const sign = short ? 1 : -1;
  const high = (b: Candle) => (short ? b.h : -b.l);
  const low = (b: Candle) => (short ? b.l : -b.h);
  const start = Math.max(1, from - WARM_UP);
  let next = start;
  let tip = from;
  let rise = 0;
  let top = start - 1, bottom = start - 1;
  type Dip = { from: number; wick: number; body: number };
  const wicks: Dip[] = [], bodies: Dip[] = [];
  let base: { from: number; level: number } | null = null;
  // Öncelik: fitilin ötesinde kapanış, son itişin başladığı yer, yalnızca gövdenin ötesi
  let byWick: Break | null = null, byBase: Break | null = null, byBody: Break | null = null;
  const found = () => byWick ?? byBase ?? byBody;

  const calm = (k: number): number => {
    let sum = 0;
    const first = Math.max(0, k - CALM);
    for (let j = first; j < k; j++) sum += bars[j].h - bars[j].l;
    return sum / Math.max(1, k - first);
  };
  /** Uca giden son itişin başladığı yer; itişten önce fiyat dar bir bölgede durduysa o bölgenin alt kenarı */
  const baseOf = (at: number): { from: number; level: number } | null => {
    const usual = calm(at);
    const body = (j: number) => (bars[j].c - bars[j].o) * sign;
    let j = body(at) < 0 ? at - 1 : at;
    const last = j;
    for (let big = 0; j > 0 && body(j) >= 0; j--) {
      big = Math.max(big, body(j));
      if (big > 0.8 * usual && body(j) < 0.25 * big) break;
    }
    const first = j + 1;
    if (first > last) return null;
    const open = bars[first].o * sign;
    let level = open;
    let k = first - 1;
    for (; k > 0 && first - k <= 6 && Math.abs(body(k)) <= 0.35 * usual && Math.abs(bars[k].o * sign - open) <= 0.6 * usual; k--) level = Math.min(level, bars[k].o * sign, bars[k].c * sign);
    return { from: k + 1, level };
  };

  const step = (k: number): Break | null => {
    const b = bars[k];
    const close = b.c * sign;
    if (k === from || (k > from && high(b) > high(bars[tip]) + blur)) {
      tip = k;
      byWick = byBase = byBody = null;
      base = baseOf(k);
    }
    const leg = Math.max(LEG * calm(k), blur);
    const [topClose, bottomClose] = [bars[top].c * sign, bars[bottom].c * sign];
    if (rise >= 0) {
      if (close >= topClose) top = k;
      else if (topClose - close >= leg) { rise = -1; bottom = k; }
    }
    if (rise <= 0 && bottom !== k) {
      if (close <= bottomClose) bottom = k;
      else if (close - bottomClose >= leg) {
        rise = 1;
        top = k;
        const dip = { from: bottom, wick: Math.min(...bars.slice(Math.max(0, bottom - 1), bottom + 2).map(low)), body: bottomClose };
        wicks.push(dip);
        bodies.push(dip);
      }
    }
    // Bir mum birden çok dibi kırabilir: en derini sayılır
    const breaks = (dips: Dip[], level: (d: Dip) => number, slack: number): Break | null => {
      let hit: Break | null = null;
      while (dips.length && close < level(dips[dips.length - 1]) + slack) { const d = dips.pop()!; hit = { at: k, from: d.from, level: level(d) * sign }; }
      return k >= tip && k >= from ? hit : null;
    };
    const [w, y] = [breaks(wicks, (d) => d.wick, blur), breaks(bodies, (d) => d.body, 0)];
    if (w) byWick = w;
    if (y) byBody = y;
    const z = !byBase && base && k > tip && close < base.level + blur / 2 ? { at: k, from: base.from, level: base.level * sign } : null;
    if (z) byBase = z;
    return w ?? z ?? y;
  };

  return {
    to: (k, stop = false) => {
      for (; next <= k && next < bars.length; ) {
        const hit = step(next++);
        if (hit && stop) return hit;
      }
      return null;
    },
    turn: () => ({ tip, done: found() }),
  };
}

export type Ending = 'target' | 'stop' | 'time';
export interface Played { r: number; by: Ending; at: number }

/** Bir girişin sonu: hedef mi stop mu önce geldi; hafta kapanana kadar ikisi de gelmediyse o anki yeri. Mumlar yetmiyorsa null */
export function playOut(bars: readonly Candle[], from: number, entry: number, stop: number, goal: number, short: boolean, until: number): Played | null {
  const risk = Math.abs(entry - stop);
  const r = (p: number) => (short ? entry - p : p - entry) / risk;
  for (let k = from; ; k++) {
    const b = bars[k];
    if (!b) return null;
    if (b.t >= until) return { r: r(bars[k - 1].c), by: 'time', at: b.t };
    // Aynı mumda ikisi de olduysa önce stop sayılır
    if (short ? b.h >= stop : b.l <= stop) return { r: -1, by: 'stop', at: b.t };
    if (short ? b.l <= goal : b.h >= goal) return { r: r(goal), by: 'target', at: b.t };
  }
}

/**
 * Böyle yapılmasaydı ne olurdu. `r`: gerçek sonuçtan farkı; artıysa kaybettirdi, eksiyse kazandırdı. `by`: 'own' işlemin kapatıldığı yerde
 * kapanırdı, 'none' onay hiç gelmedi, 'small' onayda hedefe 2R yoktu (ikisinde de işlem açılmazdı)
 */
export interface Early {
  r: number;
  by: Ending | 'own' | 'none' | 'small';
  /** Erken kapamada fiyatın hedefe ya da stopa vardığı an, erken ve geç girişte onayın geldiği an */
  at?: number;
  /** Onayda girilip hedefe tutulsaydı kalacak R; işlem açılmazsa 0 */
  model?: number;
}
export interface Left {
  /** Hedefe kadar tutulsaydı. Hedefte, stopta ya da hedefin ötesinde kapandıysa null */
  exit: Early | null;
  /** Girişten sonraki ilk onay beklenseydi. Girişten önce onay varsa sayılmaz; onayın aranacağı yer belli değilse null */
  entry: Early | null;
  /** Girişten önceki son onayda girilseydi. Onayda girildiyse ya da onay yoksa null */
  late?: Early | null;
  /** Bir kısmının sonu henüz yaşanmadı */
  wait?: true;
}

/** Bundan büyük kayıp stoptur; daha küçüğü elle kapatılmıştır */
export const STOPPED_R = -0.85;
/** Hedefin bu kadar yakınında kapanan işlem hedefte kapanmış sayılır (R) */
const NEAR_R = 0.1;
/** Onaydan bu kadar sonrasına kadar girilen işlem onayda girilmiş sayılır */
export const ON_TIME = 15 * MIN;

export interface LeftQuery {
  bars: readonly Candle[];
  /** Giriş anı */
  at: number;
  /** Giriş ve çıkış mumunun sırası */
  entered: number;
  closed: number;
  entry: number;
  exit: number;
  stop: number;
  goal: number;
  short: boolean;
  /** Dönüşün giriş mumuna kadar yapılmış taraması; onayın aranacağı bir süpürme ya da bölge yoksa null */
  scan: TurnScan | null;
  /** Taramanın başladığı mum: stop, buradan sonraki en uç fiyata konur */
  from: number;
  /** Onayın son beklendiği an: işlem gününün sonu */
  until: number;
  /** Haftanın kapanışı */
  close: number;
}

/** Masada kalan R. Sonu henüz yaşanmamış satır null kalır, `wait` yazar */
export function leftOn(q: LeftQuery): Left {
  const { bars, short, entry, stop, goal, closed, close } = q;
  const gain = (from: number, to: number, risk: number) => (short ? from - to : to - from) / risk;
  const own = Math.abs(entry - stop);
  const took = gain(entry, q.exit, own);
  const stopped = took <= STOPPED_R;
  let wait = false;

  let exit: Early | null = null;
  if (!stopped && gain(entry, goal, own) - took > NEAR_R) {
    const kept = playOut(bars, closed + 1, entry, stop, goal, short, close);
    if (kept) exit = { r: round(kept.r - took), by: kept.by, ...(kept.by === 'time' ? {} : { at: kept.at }) };
    else wait = true;
  }

  /**
   * `k` mumunun kapanışında, stop dönüşün ucunda girilseydi. Hedefe 2R yoksa işlem açılmazdı. Gerçek işlem elle kapatıldıysa bu da aynı
   * yerde kapanır: yalnızca girişin farkı ölçülür. İşlem stop olduysa ya da onay çıkıştan sonra geldiyse hedefe kadar tutulur.
   */
  const enterAt = (k: number): Early | null => {
    const at = bars[k].t + M5;
    const price = bars[k].c;
    const leg = bars.slice(q.from, k + 1);
    const wall = short ? Math.max(...leg.map((b) => b.h)) : Math.min(...leg.map((b) => b.l));
    const risk = Math.abs(wall - price);
    if (!risk || gain(price, goal, risk) < MIN_GOAL_R) return { r: round(-took), by: 'small', at, model: 0 };
    const model = playOut(bars, k + 1, price, wall, goal, short, close);
    if (!model) { wait = true; return null; }
    const shared = !stopped && k < closed && model.at >= bars[closed].t;
    const r = shared ? gain(price, q.exit, risk) : model.r;
    return { r: round(r - took), by: shared ? 'own' : model.by, at, model: round(model.r) };
  };
  const first = (): Early | null => {
    for (let k = q.entered + 1; ; k++) {
      const b = bars[k];
      if (!b) { wait = true; return null; }
      // Onay gelmeden gün bitti ya da fiyat hedefe gitti: işlem hiç açılmazdı
      if (b.t >= q.until || (short ? b.l <= goal : b.h >= goal)) return { r: round(-took), by: 'none', model: 0 };
      if (q.scan!.to(k, true)) return enterAt(k);
    }
  };
  const done = q.scan?.turn().done;
  const late = done && q.at - (bars[done.at].t + M5) > ON_TIME ? enterAt(done.at) : null;
  const waited = q.scan && first();
  return { exit, entry: waited, late, ...(wait ? { wait: true as const } : {}) };
}
