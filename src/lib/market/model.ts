/**
 * Stratejinin mumlardan okunanları: işlem tipi ve hedef. Bunlarla sorulara cevap verilir: işlem hedefe kadar tutulsaydı, stop başka türlü
 * yönetilseydi ne olurdu? Cevaplar artı ya da eksi olabilir; yalnızca kaçırılanı saymak yanıltırdı. Saf fonksiyonlar.
 */
import { HOUR, type Candle, type ChartLevel, type LevelGroup } from './levels';
import type { Side } from './reason';
import { M5 } from './series';

export interface LevelRef { group: LevelGroup; side: ChartLevel['side'] }
/** Fiyattan bulunan hedef: işlem yönünde, girişte duran seviyelerden strateji sırasıyla yeterince uzaktaki ilki (`goalOf`) */
export interface Goal extends LevelRef { price: number }

/** Hedef girişten en az bu kadar uzakta olmalı (R). Eşik yuvarlanmamış sayıya uygulanır: 1.999R yetmez, tam 2R yeter (pay yalnızca kayan nokta hatasıdır) */
const MIN_GOAL_R = 2;
export const farEnough = (r: number): boolean => r >= MIN_GOAL_R - 1e-6;
/**
 * Asia'nın ya da CRT 01'in karşı ucu standart hedeftir. Önceki günün, haftanın ve ayın ucu uzatmadır: ancak uzun vadeli yön uyuyorsa hedef olur
 * ve o yön ne platformda ne kayıtta yazar. İşlemin yönünden ya da sonraki fiyattan çıkarılmaz, bu seviyeler yalnızca adaydır
 */
export const isStandard = (l: LevelRef): boolean => l.group === 'AS' || l.group === 'CRT';
/** Bulunan seviye 3M referansı sayılır mı: standart hedef ve en az 2R uzakta. Girişte durduğu `goalOf`'tan bellidir; gerçek TP aranmaz */
export const isReference = (goal: Goal, r: number): boolean => isStandard(goal) && farEnough(r);
/** Çıkış Testi'nin sabit hedefleri (R) */
export const TARGETS = [1, 1.5, 2, 2.5, 3] as const;
/** Bir işlem günü, 5M mum sayısıyla */
export const DAY_BARS = 288;
/** Yönün ölçüldüğü an: girişten 12 saatlik işlem süresi sonra, 5M mum sayısıyla (hafta sonu sayılmaz) */
export const AFTER_BARS = 144;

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
  /** Stopun ve girişe dönüşün mumunda lehte gidilen yer: hedef o mumdaysa hangisinin önce geldiği bilinmez (`unsure`) */
  stopHigh?: number;
  backHigh?: number;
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

/** Saklanan kayıtta iki ondalık; hesaplar yuvarlanmamış sayıyla yapılır */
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
    const high = r(short ? b.l : b.h);
    const held = path.back === null;
    stepPath(path, dead ? -1 : low, high, dead);
    if (held && path.back !== null) path.backHigh = high;
    if (dead) path.stopHigh = high;
    if (dead || path.best >= far) break;
  }
  return path;
}

/** Hedef ile stop (ya da girişe çekilmiş stop) aynı mumda görüldü: hangisi önce geldi, mumdan anlaşılmaz */
export function unsure({ best, back, stopHigh, backHigh }: Path, target: number, rule: ExitRule = 'hold'): boolean {
  if (rule !== 'hold' && target > SECURED && back !== null) return back < target && backHigh !== undefined && backHigh >= target;
  return best < target && stopHigh !== undefined && stopHigh >= target;
}

/** Bu hedefle ve bu çıkış kuralıyla sonuç (R). Hedefe de stopa da varılmadıysa hafta kapanırken durduğu yerden kapanmış sayılır */
export function endOf({ best, end, back }: Path, target: number, rule: ExitRule = 'hold'): number {
  const held = best >= target ? target : end ?? -1;
  if (rule === 'hold' || target <= SECURED || best < SECURED) return held;
  const safe = back === null ? held : back >= target ? target : 0;
  return rule === 'be' ? safe : (SECURED + safe) / 2;
}

/** Asia 00:00'da, CRT 05:00'te, önceki günün, haftanın ve ayın uçları gün başında seviye olur; ondan önce grafikte yokturlar. `today`: işlem gününün başı */
const bornAt = (l: LevelRef, today: number): number => today + (l.group === 'AS' ? 7 : l.group === 'CRT' ? 12 : 0) * HOUR;

/** Stratejinin hedef sırası */
const GOAL_ORDER: readonly LevelGroup[] = ['AS', 'CRT', 'PD', 'PW', 'PM'];

/**
 * İşlem gününde, girişten önce, işlemin arkasında alınan seviye. `open`: aralığın karşı ucu girişte duruyordu. `doubt`: alındığı kesin değil;
 * `edge` seviyeye yalnızca değilmiş (aşım iki kaynağın farkından küçük), `order` girişle aynı mumda alınmış, hangisi önce bilinmez
 */
export interface SweptLevel extends LevelRef { at: number; open: boolean; doubt?: 'edge' | 'order' }

export interface GoalQuery {
  /** İşlem gününde, girişten önce, işlemin arkasında alınan seviyeler */
  swept: readonly ChartLevel[];
  levels: readonly ChartLevel[];
  entry: number;
  /** Platformda yazan stopun girişe uzaklığı; bilinmiyorsa null. Sonuçtan geriye bulunan stop buraya girmez: kapanış, girişteki hükmü değiştirmez */
  risk: number | null;
  /** Giriş anı ve giriş mumunun başı: o mumda değilen seviyenin girişten önce mi sonra mı değildiği bilinmez */
  at: number;
  candle: number;
  /** İşlem gününün başı */
  today: number;
  side: Side;
}

const awayFrom = ({ side, entry }: GoalQuery) => (l: ChartLevel): number => (side === 'SHORT' ? entry - l.price : l.price - entry);
/** İşlem yönünde, giriş anında grafikte duran ve alınmamış seviyeler. Girişten sonra oluşacak Asia ya da CRT ucunu fiyat kendisi yapar: hedef olamaz */
function standing(q: GoalQuery): ChartLevel[] {
  const away = awayFrom(q);
  return q.levels.filter((l) => l.side === (q.side === 'SHORT' ? 'low' : 'high') && q.at >= bornAt(l, q.today) && (!l.until || q.at < l.until) && (l.takenAt === null || l.takenAt > q.at) && away(l) > 0);
}
/** Süpürülen seviyelerin girişte hâlâ duran karşı uçları */
const facingEnds = (q: GoalQuery): ChartLevel[] => standing(q).filter((l) => q.swept.some((s) => s.group === l.group));

/**
 * Süpürülen seviyeler, sırayla. Fitilin seviyeyi geçmesi yeter, kapanış aranmaz (gövdeyle kırılım 5M Tynn'in şartıdır). `past` seviyenin
 * girişten önceki mumlarda en çok ne kadar aşıldığı; `blur` iki kaynağın aynı mumdaki olağan farkı
 */
export function sweptLevels(q: GoalQuery, past: (l: ChartLevel) => number, blur: number): SweptLevel[] {
  const ends = facingEnds(q);
  return q.swept.map((l): SweptLevel => {
    const doubt = l.takenAt! >= q.candle ? 'order' : past(l) <= blur ? 'edge' : null;
    return { group: l.group, side: l.side, at: l.takenAt!, open: ends.some((x) => x.group === l.group), ...(doubt ? { doubt } : {}) };
  });
}

/**
 * Fiyattan bulunan hedef: sırayla (Asia, CRT, önceki gün, hafta, ay) en az 2R uzaktaki ilk seviye. Hiçbiri o kadar uzak değilse süpürülen
 * seviyelerin duran karşı uçlarından en uzaktaki, o da yoksa null. Stop bilinmiyorsa sıradaki ilk seviye. Yalnızca giriş anında bilinenlere
 * bakar; planlanan hedefin yerine geçmez. Referans mı, yalnızca aday mı olduğunu `isReference` söyler
 */
export function goalOf(q: GoalQuery): Goal | null {
  const away = awayFrom(q);
  const open = standing(q);
  const far = (l: ChartLevel) => !q.risk || farEnough(away(l) / q.risk);
  const end = GOAL_ORDER.map((g) => open.find((l) => l.group === g && far(l))).find((l) => l)
    ?? facingEnds(q).reduce<ChartLevel | undefined>((a, b) => (a && away(a) >= away(b) ? a : b), undefined);
  return end ? { group: end.group, side: end.side, price: end.price } : null;
}

/** İşlem Tipi: dönüş ya da devam */
export const KINDS = ['Reversal', 'Continuation'] as const;
export type Kind = (typeof KINDS)[number];

export interface KindQuery {
  levels: readonly ChartLevel[];
  side: Side;
  at: number;
  entry: number;
  /** İşlem gününün başı */
  today: number;
  /** Girişi doğuran hareketin mumları: stop bunların ucunun arkasındadır */
  leg: readonly Candle[];
  /** Bu kadar yaklaşan fiyat seviyeyi almış sayılır: iki aracı kurumun mumu bu kadar farklıdır */
  blur: number;
}

/**
 * İşlem Tipi fiyattan. Dönüşün ucu bir seviye aldıysa Reversal. Almadıysa: işlem Asia'nın alınmış ucuna doğruysa Continuation; gün içinde
 * arkada alınmış bir seviyenin karşı ucu hâlâ duruyorsa (geç ya da ikinci giriş) Reversal; hiçbir uç alınmamışken Asia'nın içinden
 * girildiyse Continuation. Asia bitmeden girilen, hiçbir seviye almamış işlemde bilinmez: null
 */
export function kindOf({ levels, side, at, entry, today, leg, blur }: KindQuery): Kind | null {
  const short = side === 'SHORT';
  const back = short ? 'high' : 'low';
  // Seviye oluşmadan önceki mum onu yapmıştır, almış sayılmaz
  const born = (l: ChartLevel) => bornAt(l, today);
  // Önceki günlerde alınmış seviye artık seviye değildir
  const known = levels.filter((l) => at >= born(l) && !(l.takenAt !== null && l.takenAt < today));
  const taken = (l: ChartLevel) => l.takenAt !== null && l.takenAt <= at;
  const [behind, ahead] = [known.filter((l) => l.side === back), known.filter((l) => l.side !== back)];
  if (behind.some((l) => leg.some((b) => b.t >= born(l) && (short ? b.h >= l.price - blur : b.l <= l.price + blur)))) return 'Reversal';
  if (ahead.some((l) => l.group === 'AS' && taken(l))) return 'Continuation';
  if (behind.some((l) => taken(l) && ahead.some((x) => x.group === l.group && !taken(x)))) return 'Reversal';
  if (known.some(taken)) return 'Continuation';
  const asia = known.filter((l) => l.group === 'AS').map((l) => l.price);
  return asia.length === 2 && entry >= Math.min(...asia) - blur && entry <= Math.max(...asia) + blur ? 'Continuation' : null;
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

/** Erken kapanmasaydı ne olurdu. `r`: gerçek sonuçtan farkı; artıysa masada kaldı, eksiyse erken kapamak korudu */
export interface Early {
  r: number;
  by: Ending;
  /** Fiyatın hedefe ya da stopa vardığı an */
  at?: number;
}
/** Kapanıştan sonra, ilk stop değene ya da hafta kapanana kadar */
export interface Later {
  /** En uzak yer (R, girişe göre) ve oraya varılan an. Daha ileri gidilmediyse çıkışın kendisi */
  best: number;
  at: number;
  /** Hafta kapanırken durduğu yer (R); stop değdiyse null */
  end: number | null;
  /** Haftası henüz kapanmadı, stop da değmedi */
  open?: true;
}
export interface Left {
  /** Hedefe kadar tutulsaydı. Hedefte, stopta ya da hedefin ötesinde kapandıysa null */
  exit: Early | null;
  /** Hedefte kapandıysa (ya da hedefi bilinmiyorsa) sonrası */
  later?: Later;
  /** Sonu henüz yaşanmadı */
  wait?: true;
}

/** Bundan büyük kayıp stoptur; daha küçüğü elle kapatılmıştır */
export const STOPPED_R = -0.85;
/** Hedefin bu kadar yakınında kapanan işlem hedefte kapanmış sayılır (R) */
export const NEAR_R = 0.1;

export interface LeftQuery {
  bars: readonly Candle[];
  /** Çıkış mumunun sırası ve çıkış anı */
  closed: number;
  out: number;
  entry: number;
  exit: number;
  stop: number;
  goal: number | null;
  short: boolean;
  /** Haftanın kapanışı */
  close: number;
}

/** Masada kalan R: hedeften önce kapandıysa hedefe kadar tutulsaydı, hedefte kapandıysa fiyat sonra nereye gitti. Stop olan işlemde ikisi de yok */
export function leftOn({ bars, closed, out, entry, exit, stop, goal, short, close }: LeftQuery): Left {
  const risk = Math.abs(entry - stop);
  const r = (p: number) => (short ? entry - p : p - entry) / risk;
  const took = r(exit);
  if (took <= STOPPED_R) return { exit: null };
  if (goal !== null && r(goal) - took > NEAR_R) {
    const kept = playOut(bars, closed + 1, entry, stop, goal, short, close);
    return kept ? { exit: { r: round(kept.r - took), by: kept.by, ...(kept.by === 'time' ? {} : { at: kept.at }) } } : { exit: null, wait: true };
  }
  const later: Later = { best: took, at: out, end: took };
  for (let k = closed + 1; ; k++) {
    const b = bars[k];
    if (!b) { later.open = true; break; }
    if (b.t >= close) break;
    if (r(short ? b.h : b.l) <= -1) { later.end = null; break; }
    const far = r(short ? b.l : b.h);
    if (far > later.best) { later.best = far; later.at = b.t; }
    later.end = r(b.c);
  }
  return { exit: null, later: { ...later, best: round(later.best), end: later.end === null ? null : round(later.end) } };
}
