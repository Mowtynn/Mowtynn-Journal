import type { Trade } from '../types';
import { dayClusterKey, edgeFromR } from './edgeStats';
import { entryInstant } from './market/query';
import { instrumentKey } from './market/names';
import { cleanR, rOf } from './tradeModel';
import { nyDateKey } from './tradingTime';

/**
 * Günün sırası ve ondan çıkan iki soru: günde yalnızca ilk işlem alınsaydı ne değişirdi, ilk zarardan sonraki ikinci işlem ne kattı?
 *
 * Sıra filtrelerden önce, bütün kayıtlardan çıkarılır: filtre ilk işlemi gizleyince sonraki ilk sıraya yükselmez. İşlem günü açılışın
 * günüdür (journal'ın tarihi), dünden taşınan pozisyon bugünün sırasına girmez. Sırası kanıtlanamayan gün hesaba katılmaz, sayılır.
 * Kayıtlar yalnızca okunur. Saf fonksiyonlar.
 */

const MIN = 60_000;
/** Bir anın bilinen aralığı: platform saniyesini de yazdıysa bir saniye, yalnızca dakikası biliniyorsa bir dakika */
type Span = readonly [number, number];
const spanOf = (ts: number): Span => [ts, ts + (ts % MIN ? 1000 : MIN)];

/** Bir pozisyon: tek kayıt ya da parça parça kapanmış aynı pozisyonun kayıtları */
export interface Position {
  trades: Trade[];
  /** Kayıtların kimlikleri, sayılmayan kopyalarınkiyle: biri ekrandaysa pozisyon ekrandadır */
  ids: string[];
  /** Kayıtlı net R; parçalar toplanır */
  r: number;
  opened: Span | null;
  /** Tamamının kapandığı an; yalnızca platformdan geldiyse bilinir */
  closed: Span | null;
}

export interface TradeDay {
  /** YYYY-MM-DD */
  date: string;
  positions: Position[];
  /** Günün ilk pozisyonu; sıra kanıtlanamıyorsa null */
  first: Position | null;
}

/** Aynı kaydın kopyası: açılışı, kapanışı ve fiyatları birebir aynı */
const isCopy = (a: Trade, b: Trade): boolean => a.fill!.closedAt === b.fill!.closedAt && a.fill!.exit === b.fill!.exit;

/**
 * İki kayıt aynı pozisyon mu: işlem numarası aynı ya da aynı saniyede aynı fiyattan açılmış. Yalnızca dakikası bilinen iki pozisyon aynı
 * dakikada açıldı diye birleşmez; her alanı aynıysa kopyadır.
 */
function samePosition(a: Trade, b: Trade): boolean {
  const [f, g] = [a.fill, b.fill];
  if (!f || !g || a.type !== b.type || instrumentKey(a.asset) !== instrumentKey(b.asset)) return false;
  if (f.ticket && g.ticket) return f.ticket === g.ticket;
  return !!f.openedAt && f.openedAt === g.openedAt && f.entry === g.entry && (f.openedAt % MIN !== 0 || isCopy(a, b));
}

/** Kayıtların veriliş sırası sonucu değiştirmesin: açılış, numarası yazan, kapanış, kimlik */
const steady = (a: Trade, b: Trade): number =>
  (a.fill?.openedAt ?? 0) - (b.fill?.openedAt ?? 0) || Number(!a.fill?.ticket) - Number(!b.fill?.ticket) || (a.fill?.closedAt ?? 0) - (b.fill?.closedAt ?? 0) || (a.id < b.id ? -1 : 1);

function positionsOf(trades: readonly Trade[]): Position[] {
  const groups: { g: Trade[]; ids: string[] }[] = [];
  for (const t of [...trades].sort(steady)) {
    const same = groups.find((x) => samePosition(x.g[0], t));
    if (!same) { groups.push({ g: [t], ids: [t.id] }); continue; }
    same.ids.push(t.id);
    if (!same.g.some((x) => isCopy(x, t))) same.g.push(t);
  }
  return groups.map(({ g, ids }) => {
    const at = entryInstant(g[0]);
    const ends = g.map((t) => t.fill?.closedAt ?? null);
    return { trades: g, ids, r: cleanR(g.reduce((s, t) => s + rOf(t), 0)), opened: at === null ? null : spanOf(at), closed: ends.includes(null) ? null : spanOf(Math.max(...(ends as number[]))) };
  });
}

/** Ötekilerin hepsinden kesin olarak önce açılan. Biri saatsizse ya da aynı anda açılmışsa bilinmez */
const earliest = (list: readonly Position[]): Position | null =>
  list.length === 1 ? list[0] : list.find((p) => p.opened && list.every((q) => q === p || (q.opened && p.opened![1] <= q.opened[0]))) ?? null;

/** Kaydın hesabı; yalnızca eski kayıtlarda yazar. Yeni kayıtlarda Prop / Demo dışında bilgi yoktur */
const accountOf = (t: Trade): string => t.accountId || t.platform || (t.accountCategory === 'DEMO' ? '' : t.accountCategory) || '';
/** Açılışı ekranda görünmeyen pozisyon kapanış gününe yazılmıştır: hangi günün işlemi olduğu bilinmez */
const undated = (t: Trade): boolean => !!t.fill && entryInstant(t) === null;

/** Bütün kayıtlardan günler: işlem günü × hesap. Bilinen iki hesabın işlemleri birbirinin devamı sayılmaz */
export function tradeDays(all: readonly Trade[]): TradeDay[] {
  const days = new Map<string, Trade[]>();
  for (const t of all) {
    if (!Number.isFinite(t.createdAt)) continue;
    const k = dayClusterKey(t);
    const list = days.get(k);
    if (list) list.push(t);
    else days.set(k, [t]);
  }
  return [...days.values()].flatMap((list) => {
    const accounts = [...new Set(list.map(accountOf))];
    // Aynı günde hesabı bilinen ve bilinmeyen işlem varsa kimin kimden sonra geldiği söylenemez
    const mixed = accounts.length > 1 && accounts.includes('');
    return (mixed ? [list] : accounts.map((a) => list.filter((t) => accountOf(t) === a))).map((trades): TradeDay => {
      const positions = positionsOf(trades);
      return { date: nyDateKey(trades[0].createdAt), positions, first: mixed || trades.some(undated) ? null : earliest(positions) };
    });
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
  /** Pozisyon sayısı; sıfırsa ötekiler gözlem değildir, ekranda "—" yazar */
  n: number;
  netR: number;
  /** Karşılaştırılan günlerin hepsine bölünür */
  perDay: number;
  drawdown: number;
}
export interface OneADay {
  /** Karşılaştırılan günler; iki yan aynı günlerdir */
  days: number;
  /** Sırası kanıtlanamadığı için dışarıda kalan günler */
  unclear: number;
  all: DaySide;
  first: DaySide;
}

export interface AfterLoss {
  /** İlk işlemi zararla kapanan, sonrası bilinen günler */
  days: number;
  unclear: number;
  /** İkinci işlemin ilki daha açıkken açıldığı günler: gün sayılır, işlem sayılmaz */
  open: number;
  /** İlk zarar tamamen kapandıktan sonra açılan ikinci işlemler */
  n: number;
  netR: number;
  avgR: number;
  /** Ortalamanın %95 aralığı */
  lo: number;
  hi: number;
  trades: Trade[];
}

/** `shown`: ekranda sayılan işlemler (başlangıç günü ve filtreler uygulanmış). Sıra `days`'ten gelir, toplamlara yalnızca bunlar girer */
export function oneADay(days: readonly TradeDay[], shown: ReadonlySet<string>): OneADay {
  const seen = (p: Position) => p.ids.some((id) => shown.has(id));
  let [used, unclear] = [0, 0];
  const side = () => ({ n: 0, byDay: new Map<string, number>() });
  const [all, first] = [side(), side()];
  const add = (s: ReturnType<typeof side>, date: string, p: Position) => { s.n++; s.byDay.set(date, (s.byDay.get(date) ?? 0) + p.r); };
  for (const d of days) {
    const visible = d.positions.filter(seen);
    if (!visible.length) continue;
    if (!d.first) { unclear++; continue; }
    used++;
    for (const p of visible) add(all, d.date, p);
    if (seen(d.first)) add(first, d.date, d.first);
  }
  const total = ({ n, byDay }: ReturnType<typeof side>): DaySide => {
    const netR = cleanR([...byDay.values()].reduce((s, r) => s + r, 0));
    return { n, netR, perDay: used ? netR / used : 0, drawdown: deepestDrop(byDay) };
  };
  return { days: used, unclear, all: total(all), first: total(first) };
}

/**
 * Günün ilk işlemi zararla tamamen kapandıktan sonra açılan ikinci işlem. Breakeven ve kazanç sonrası, üçüncü işlem ve ilki açıkken açılan
 * pozisyon girmez; ikinci işlemin açılmadığı gün yalnızca paydadadır.
 */
export function afterLoss(days: readonly TradeDay[], shown: ReadonlySet<string>): AfterLoss {
  const seen = (p: Position) => p.ids.some((id) => shown.has(id));
  let [known, unclear, open] = [0, 0, 0];
  const second: Position[] = [];
  for (const d of days) {
    if (!d.positions.some(seen)) continue;
    // Sıra bilinmese de günün hiçbir işlemi zarar değilse ilki de değildir
    if (!d.first) { if (d.positions.some((p) => p.r < 0)) unclear++; continue; }
    if (d.first.r >= 0) continue;
    const rest = d.positions.filter((p) => p !== d.first);
    if (!rest.length) { known++; continue; }
    const next = earliest(rest);
    if (!next) { unclear++; continue; }
    if (!seen(next)) continue;
    const [end, start] = [d.first.closed, next.opened];
    if (end && start && start[0] >= end[1]) { known++; second.push(next); }
    else if (end && start && start[1] <= end[0]) { known++; open++; }
    // Kapanışı bilinmiyor ya da aynı dakikada kapanıp açılmış: zarardan sonra olduğu varsayılmaz
    else unclear++;
  }
  const rs = second.map((p) => p.r);
  const e = edgeFromR(rs);
  return { days: known, unclear, open, n: rs.length, netR: cleanR(rs.reduce((s, r) => s + r, 0)), avgR: e.expectancy, lo: e.expLo, hi: e.expHi, trades: second.flatMap((p) => p.trades) };
}

/** Challenge ve Funded ancak kayıtta aşaması yazan (eski) işlemlerde ayrılır; "Prop" tek başına aşama değildir */
export type Stage = 'Challenge' | 'Funded';
export function stageOf(d: TradeDay): Stage | null {
  const stages = new Set(d.positions.flatMap((p) => p.trades).map((t): Stage | null =>
    t.accountStage === 0 || t.accountCategory === 'FUNDED' ? 'Funded' : t.accountStage || t.accountCategory === 'CHALLENGE' ? 'Challenge' : null));
  return stages.size === 1 ? [...stages][0] : null;
}
