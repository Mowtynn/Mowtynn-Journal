import type { Trade } from '../types';
import { dayClusterKey, edgeFromR, type EdgeStats } from './edgeStats';
import { entryInstant } from './market/query';
import { instrumentKey } from './market/names';
import { likeness, recordFacts, sameMoment, type PositionFacts } from './samePosition';
import { cleanR, rOrNull, statusOfR } from './tradeModel';
import { nyDateKey } from './tradingTime';

/**
 * Günün sırası ve ondan çıkan iki soru: günde yalnızca ilk karar uygulansaydı ne değişirdi, ilk zarardan sonraki ikinci karar ne kattı?
 *
 * Havuz ikidir: Prop ve Demo. Challenge, Funded, firma ve hesap numarası sırayı bölmez, günlük hak hepsinde ortaktır. Sıra filtrelerden
 * önce, havuzun bütün kayıtlarından çıkar: filtre ilk işlemi gizleyince sonraki ilk sıraya yükselmez. İşlem günü açılışın günüdür
 * (journal'ın tarihi), dünden taşınan pozisyon bugünün sırasına girmez. Kanıtlanamayan gün iki yana da girmez, sayılır; eşitlik kimlikle,
 * listenin sırasıyla ya da sonuçla bozulmaz. Kayıtlar yalnızca okunur. Saf fonksiyonlar.
 */

const MIN = 60_000;
/** Bir anın bilinen aralığı: platform saniyesini de yazdıysa bir saniye, yalnızca dakikası biliniyorsa bir dakika */
type Span = readonly [number, number];
const spanOf = (ts: number): Span => [ts, ts + (ts % MIN ? 1000 : MIN)];
const around = (spans: readonly Span[]): Span => [Math.min(...spans.map((s) => s[0])), Math.max(...spans.map((s) => s[1]))];

/** Bir karar: tek kayıt, parça parça kapanmış pozisyonun kayıtları ya da bir emrin kopyaları */
export interface Position {
  trades: Trade[];
  /** Ortak net R. Kayıtların R'si ayrıysa null: başlangıç riskleri saklanmadığı için ağırlıklı ortalaması bulunamaz */
  r: number | null;
  /** Zararla mı kapandı; kayıtlarından biri zarar, öteki değilse null */
  lost: boolean | null;
  opened: Span | null;
  /** Tamamının kapandığı an; yalnızca platformdan geldiyse bilinir */
  closed: Span | null;
}

/** Günün neden karşılaştırılamadığı: saati eksik giriş, aynı anda açılmış ilk girişler, ortak R'si bilinmeyen karar */
export type Doubt = 'clock' | 'tie' | 'r';

export interface TradeDay {
  /** YYYY-MM-DD */
  date: string;
  positions: Position[];
  /** Günün ilk kararı; sıra kanıtlanamıyorsa null */
  first: Position | null;
  doubt: Exclude<Doubt, 'r'> | null;
  /** İlk giriş bir başkasıyla aynı dakikada: sıra platformun yazdığı saniyeden bellidir */
  bySecond: boolean;
}

/** Karşılaştırılan bilgileri; açılışı ekranda yazmayan kaydın anı elle yazılan giriş saatindendir */
const openingOf = (t: Trade): PositionFacts => ({ ...recordFacts(t)!, openedAt: entryInstant(t) });
/** Numarası aynı iki kayıt tek pozisyon mu: aynı anda açılmıştır ya da saati başka okunmuş aynı pozisyondur */
function onePosition(a: PositionFacts, b: PositionFacts): boolean {
  return (!!a.openedAt && !!b.openedAt && sameMoment(a.openedAt, b.openedAt)) || ['same', 'part'].includes(likeness(a, b));
}
/**
 * İki kayıt aynı karar mı. Saatin, paritenin ve yönün benzemesi de numaranın aynı olması da yetmez, iki hesapta aynı numara çıkabilir: ya
 * numarasıyla birlikte açılışı da aynıdır (yeniden aktarma, parçalı kapanış) ya da emir birebir aynıdır, açılış saniyesi, giriş fiyatı ve
 * stopuyla (başka hesaptaki kopya). Yalnızca dakikası bilinende kapanış da aynı olmalıdır.
 */
function sameDecision(a: Trade, b: Trade): boolean {
  const [f, g] = [a.fill, b.fill];
  if (!f || !g || a.type !== b.type || instrumentKey(a.asset) !== instrumentKey(b.asset)) return false;
  if (f.ticket && f.ticket === g.ticket && onePosition(openingOf(a), openingOf(b))) return true;
  if (!f.openedAt || f.openedAt !== g.openedAt || f.entry !== g.entry || (f.stop && g.stop && f.stop !== g.stop)) return false;
  return f.openedAt % MIN !== 0 || (f.closedAt === g.closedAt && f.exit === g.exit);
}

/** Sonucu okunamayan kayıt zarar da sayılmaz, zararsız da */
const isLoss = (r: number | null): boolean | null => (r === null ? null : statusOfR(r) === 'LOSS');

function positionsOf(trades: readonly Trade[]): Position[] {
  let groups: Trade[][] = [];
  for (const t of trades) {
    // Birbirine bağlı kayıtların hepsi bir gruptur: kayıtların veriliş sırası grupları değiştirmez
    const linked = groups.filter((g) => g.some((x) => sameDecision(x, t)));
    groups = [...groups.filter((g) => !linked.includes(g)), [...linked.flat(), t]];
  }
  return groups.map((g) => {
    const rs = g.map(rOrNull);
    const losses = rs.map(isLoss);
    const opens = g.flatMap((t) => { const at = entryInstant(t); return at === null ? [] : [spanOf(at)]; });
    const ends = g.flatMap((t) => (t.fill ? [spanOf(t.fill.closedAt)] : []));
    return {
      trades: g,
      r: rs.every((r) => r === rs[0]) ? rs[0] : null,
      lost: losses.every((x) => x === losses[0]) ? losses[0] : null,
      opened: opens.length ? around(opens) : null,
      closed: ends.length === g.length ? [Math.max(...ends.map((s) => s[0])), Math.max(...ends.map((s) => s[1]))] : null,
    };
  });
}

/** `p`, `q`'dan kesin olarak önce mi açıldı */
const before = (p: Position, q: Position): boolean => !!p.opened && !!q.opened && p.opened[1] <= q.opened[0];
/** Ötekilerin hepsinden kesin olarak önce açılan; sonrakilerin kendi aralarındaki eşitlik onu etkilemez */
const earliest = (list: readonly Position[]): Position | null => (list.length === 1 ? list[0] : list.find((p) => list.every((q) => q === p || before(p, q))) ?? null);

const sameMinute = (p: Position, q: Position): boolean => !!p.opened && !!q.opened && Math.floor(p.opened[0] / MIN) === Math.floor(q.opened[0] / MIN);
/** Açılışı ekranda görünmeyen pozisyon kapanış gününe yazılmıştır: dünden taşınmış olabilir, hangi günün girişi olduğu bilinmez */
const undated = (t: Trade): boolean => !!t.fill && entryInstant(t) === null;

/** Bütün kayıtlardan günler: işlem günü × havuz (Prop / Demo) */
export function tradeDays(all: readonly Trade[]): TradeDay[] {
  const days = new Map<string, Trade[]>();
  for (const t of all) {
    if (!Number.isFinite(t.createdAt)) continue;
    const k = dayClusterKey(t);
    const list = days.get(k);
    if (list) list.push(t);
    else days.set(k, [t]);
  }
  return [...days.values()].map((trades): TradeDay => {
    const positions = positionsOf(trades);
    const first = trades.some(undated) ? null : earliest(positions);
    return {
      date: nyDateKey(trades[0].createdAt),
      positions,
      first,
      doubt: first ? null : positions.some((p) => !p.opened) ? 'clock' : 'tie',
      bySecond: !!first && positions.some((p) => p !== first && sameMinute(p, first)),
    };
  });
}

/** Gün sonu birikimli R'de zirveden en derin düşüş (artı sayı) */
function deepestDrop(days: ReadonlyMap<string, number>): number {
  let sum = 0;
  let peak = 0;
  let deepest = 0;
  for (const date of [...days.keys()].sort()) {
    sum += days.get(date)!;
    peak = Math.max(peak, sum);
    deepest = Math.max(deepest, peak - sum);
  }
  return cleanR(deepest);
}

export interface DaySide {
  /** Karar sayısı; sıfırsa ötekiler gözlem değildir, ekranda "—" yazar */
  n: number;
  netR: number;
  /** Karşılaştırılan günlerin hepsine bölünür */
  perDay: number;
  drawdown: number;
}
export interface OneADay {
  /** Karşılaştırılan günler; iki yan aynı günlerdir */
  days: number;
  /** Bunlardan birden fazla girişi olanlar: fark yalnızca oradan gelir */
  multi: number;
  /** Bunlardan ilk girişi saniyesiyle belli olanlar */
  bySecond: number;
  /** Kanıtlanamadığı için iki yana da girmeyen günler ve nedenleri */
  unclear: number;
  doubts: Record<Doubt, number>;
  all: DaySide;
  first: DaySide;
}

export interface AfterLoss {
  /**
   * Hak kullanım oranı: `used` / `days`. Payda ilk işlemi zararla kapanan ve sonrası bilinen bütün günler, pay ilk zarar tamamen kapandıktan
   * sonra ikinci işlemin açıldığı günler. Parite, yön, seans ve sonuç filtrelerine bakmaz: günler sonuca göre seçilseydi oran genel
   * kullanım olmaktan çıkardı
   */
  days: number;
  used: number;
  unclear: number;
  /** İkinci işlemin ilki daha açıkken açıldığı günler: gün sayılır, işlem sayılmaz */
  open: number;
  /** O ikinci işlemlerden ekranda sayılanlar (filtreler uygulanmış) ve kattıkları */
  n: number;
  netR: number;
  /** Katkının en yüksek tek işlem çıkınca kalanı; ikiden az işlemde null */
  withoutBest: number | null;
  avgR: number;
  /** Aynı işlemlerin ölçüleri: ortalamanın %95 aralığı buradan */
  edge: EdgeStats;
  /** Her karardan bir kayıt */
  trades: Trade[];
}

/** `shown`: ekranda sayılan işlemler (başlangıç günü ve filtreler uygulanmış). Sıra `days`'ten gelir, toplamlara yalnızca bunlar girer */
export function oneADay(days: readonly TradeDay[], shown: ReadonlySet<string>): OneADay {
  const seen = (p: Position) => p.trades.some((t) => shown.has(t.id));
  let [used, multi, bySecond] = [0, 0, 0];
  const doubts: Record<Doubt, number> = { clock: 0, tie: 0, r: 0 };
  const side = () => ({ n: 0, byDay: new Map<string, number>() });
  const [all, first] = [side(), side()];
  const add = (s: ReturnType<typeof side>, date: string, p: Position) => { s.n++; s.byDay.set(date, (s.byDay.get(date) ?? 0) + p.r!); };
  for (const d of days) {
    const visible = d.positions.filter(seen);
    if (!visible.length) continue;
    const doubt = d.doubt ?? (visible.some((p) => p.r === null) ? 'r' : null);
    if (doubt) { doubts[doubt]++; continue; }
    used++;
    if (d.positions.length > 1) multi++;
    if (d.bySecond) bySecond++;
    for (const p of visible) add(all, d.date, p);
    if (seen(d.first!)) add(first, d.date, d.first!);
  }
  const total = ({ n, byDay }: ReturnType<typeof side>): DaySide => {
    const netR = cleanR([...byDay.values()].reduce((s, r) => s + r, 0));
    return { n, netR, perDay: used ? netR / used : 0, drawdown: deepestDrop(byDay) };
  };
  return { days: used, multi, bySecond, unclear: doubts.clock + doubts.tie + doubts.r, doubts, all: total(all), first: total(first) };
}

/**
 * Günün ilk kararı zararla tamamen kapandıktan sonra açılan ikinci karar. Breakeven ve kazanç sonrası, üçüncü işlem ve ilki açıkken açılan
 * pozisyon girmez; ikinci işlemin açılmadığı gün yalnızca paydadadır. `pool`: havuzun seçili tarih aralığındaki bütün kayıtları, oran
 * bunlardan; `shown`: filtrelerden geçenler, katkı yalnızca bunlardan.
 */
export function afterLoss(days: readonly TradeDay[], shown: ReadonlySet<string>, pool: ReadonlySet<string> = shown): AfterLoss {
  let [known, used, unclear, open] = [0, 0, 0, 0];
  const second: { trade: Trade; r: number }[] = [];
  for (const { first, positions } of days) {
    if (!positions.some((p) => p.trades.some((t) => pool.has(t.id)))) continue;
    // Sıra bilinmese de günün hiçbir işlemi zarar değilse ilki de değildir
    if (first ? first.lost === false : positions.every((p) => p.lost === false)) continue;
    if (!first?.lost) { unclear++; continue; }
    const rest = positions.filter((p) => p !== first);
    if (!rest.length) { known++; continue; }
    // İkinci olabilecekler: kendisinden kesin olarak önce açılan başka giriş olmayanlar. Eşitlik varsa birden çoktur
    const next = rest.filter((q) => !rest.some((p) => before(p, q)));
    const end = first.closed;
    if (end && next.every((q) => q.opened![1] <= end[0])) { known++; open++; continue; }
    const [only] = next;
    // Kapanışı bilinmiyor, aynı dakikada kapanıp açılmış ya da ikincinin hangisi olduğu belirsiz: zarardan sonra olduğu varsayılmaz
    if (!end || next.length > 1 || only.opened![0] < end[1] || only.r === null) { unclear++; continue; }
    known++;
    used++;
    const trade = only.trades.find((t) => shown.has(t.id));
    if (trade) second.push({ trade, r: only.r });
  }
  const rs = second.map((x) => x.r);
  const edge = edgeFromR(rs);
  return { days: known, used, unclear, open, n: rs.length, netR: edge.netR, withoutBest: rs.length > 1 ? cleanR(edge.netR - Math.max(...rs)) : null, avgR: edge.expectancy, edge, trades: second.map((x) => x.trade) };
}

const clocks = new WeakMap<readonly Trade[], ReadonlyMap<string, string>>();
/**
 * Aynı havuzun aynı gününde aynı dakikada açılmış işlemlerin saati, saniyesiyle ("04:20:14"): sıranın nereden belli olduğu listede de
 * görünür. Platform saniyeyi yazmadıysa işlem burada yoktur
 */
export function exactClocks(all: readonly Trade[]): ReadonlyMap<string, string> {
  let out = clocks.get(all);
  if (!out) {
    const minutes = new Map<string, Trade[]>();
    for (const t of all) {
      if (!t.entryNy || !Number.isFinite(t.createdAt)) continue;
      const k = `${dayClusterKey(t)}|${t.entryNy}`;
      minutes.set(k, [...(minutes.get(k) ?? []), t]);
    }
    out = new Map([...minutes.values()].filter((g) => g.length > 1).flat().flatMap((t): [string, string][] => {
      const at = t.fill?.openedAt ?? 0;
      return at % MIN ? [[t.id, `${t.entryNy}:${String(Math.floor((at % MIN) / 1000)).padStart(2, '0')}`]] : [];
    }));
    clocks.set(all, out);
  }
  return out;
}
