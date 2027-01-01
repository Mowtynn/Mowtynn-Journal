import type { Trade } from '../types';
import { getTradeAccountKind } from '../constants/constants';
import { instrumentKey } from './market/names';
import { recordFacts, sameLots, sameMoment, sameNumber, samePrice, type PositionFacts } from './samePosition';
import { isConsistent, netOf, paidOut } from './shotMoney';
import type { ShotPosition } from './shotText';
import { momentsOf } from './shotTime';

/**
 * Parça parça kapanan pozisyon: bütünü, kapanışlarının toplamıdır. Bir ekran ya da kayıt bütünü, öteki kapanışlardan yalnızca birini yazabilir.
 * Hangisinin neyi yazdığı toplamlardan bulunur, hiçbir kapanış iki kez sayılmaz; kanıt yoksa toplanmaz, sorulur (shotImport). Saf fonksiyonlar.
 */
interface Closing { closedAt: number; exit: number; lots?: number | null; /** Hesaba geçen tutar, biliniyorsa */ net?: number | null }

/**
 * MT5'in ayrı görüntülerinde, lotu büyük olan ve ötekinden önce kapanmayan satır: onu da içeren bütün olabilir, pozisyonun başka bir kapanışı da.
 * Bütün, son parçasıyla aynı anda kapanır. Yan yana görünüyorlarsa iki ayrı kapanıştır
 */
export const mayContain = (whole: Pick<Closing, 'closedAt' | 'lots'> & { shots?: readonly number[] }, part: typeof whole): boolean =>
  (whole.lots ?? 0) > (part.lots ?? 0) + 0.005 && (whole.closedAt > part.closedAt || sameMoment(whole.closedAt, part.closedAt))
  && !whole.shots?.some((s) => part.shots?.includes(s));

/** Bundan çok kapanışın toplamları tek tek denenmez */
const MOST = 12;
/**
 * Toplamı `whole` olan kapanışlar: lotları, lotla ağırlıklı çıkışları ve sonuncusunun anı tutar. Birden çok yolu varsa `taken` olmayanlardan, tutarı da
 * tutan; hiçbiri tutmuyorsa null
 */
export function piecesOf<T extends Closing>(whole: Closing, closings: readonly T[], taken?: ReadonlyMap<T, unknown>): T[] | null {
  const sized = closings.filter((c) => !!c.lots);
  if (!whole.lots || sized.length > MOST) return null;
  let best: { list: T[]; off: number } | null = null;
  for (let mask = 1; mask < 1 << sized.length; mask++) {
    const list = sized.filter((_, i) => mask & (1 << i));
    const sum = (pick: (c: T) => number) => list.reduce((s, c) => s + pick(c), 0);
    const lots = sum((c) => c.lots!);
    if (!sameLots(lots, whole.lots) || !sameMoment(Math.max(...list.map((c) => c.closedAt)), whole.closedAt) || !samePrice(sum((c) => c.exit * c.lots!) / lots, whole.exit)) continue;
    const off = (list.some((c) => taken?.has(c)) ? 2 : 0) + (whole.net != null && !(Math.abs(sum((c) => c.net ?? NaN) - whole.net) < 0.011) ? 1 : 0);
    if (!best || off < best.off) best = { list, off };
  }
  return best?.list ?? null;
}
/**
 * Toplam, çıkışları ayrı kapanışların ortalaması: rastlantı değildir. Hepsi aynı fiyattansa o satır aynı saniyede gerçekleşmiş başka bir parça da
 * olabilir, bütün olduğu söylenemez
 */
export const telling = (whole: Pick<Closing, 'exit'>, pieces: readonly Pick<Closing, 'exit'>[]): boolean => pieces.some((c) => !samePrice(c.exit, whole.exit));

/** Aynı pozisyonun iki kapanışı: işlem numarası aynı ya da aynı saniyede aynı fiyattan açılmış. Aynı dakika yetmez; açılış saatleri başkaysa numara başka hesabındır */
const samePart = (a: ShotPosition, b: ShotPosition): boolean =>
  a.type === b.type && a.symbol === b.symbol && a.entry === b.entry
  && (a.ticket && b.ticket ? a.ticket === b.ticket && (!a.openedAt || !b.openedAt || a.openedAt === b.openedAt) : !!a.openedAt && a.openedAt === b.openedAt && !a.openedAt.endsWith(':00'));
interface Cut extends Closing { of: ShotPosition; shots?: readonly number[] }
export const cutOf = (p: ShotPosition): Cut => ({ of: p, closedAt: momentsOf(p).closedAt ?? 0, exit: p.exit, lots: p.lots, net: netOf(p), shots: p.shots });

/** Kapanışların toplamı: çıkışı lotla ağırlıklı ortalamaları, kapanışı sonuncusununki */
function summed(g: readonly ShotPosition[]): ShotPosition {
  if (g.length === 1) return g[0];
  const lots = g.reduce((s, p) => s + p.lots!, 0);
  const last = g.reduce((a, b) => (b.closedAt > a.closedAt ? b : a));
  // Her parça kendi kapanışındaki stopu yazar; yolda taşınmış olabilir, başlangıçtakine en yakını ilk kapananınki
  const early = [...g].sort((a, b) => a.closedAt.localeCompare(b.closedAt)).find((p) => p.stop !== null);
  const sum = (pick: (p: ShotPosition) => number | null | undefined) => (g.some((p) => pick(p) == null) ? null : g.reduce((s, p) => s + pick(p)!, 0));
  return { ...last, lots, exit: Number((g.reduce((s, p) => s + p.exit * p.lots!, 0) / lots).toFixed(6)), profit: sum((p) => p.profit), swap: sum((p) => p.swap), fees: sum((p) => p.fees), stop: early?.stop ?? null };
}
/** Aynı görüntüde yan yana: her şeyleri aynı olsa da iki ayrı satırdır */
const beside = (a: ShotPosition, b: ShotPosition): boolean => !!a.shots?.some((s) => b.shots?.includes(s));
const shotsOf = (g: readonly ShotPosition[]): Pick<ShotPosition, 'shots'> => { const shots = [...new Set(g.flatMap((p) => p.shots ?? []))]; return shots.length ? { shots } : {}; };

/**
 * Her parçasını ayrı satırda yazan tabloda parça parça kapanan pozisyon tek satırdır. Lotu görünmeyen ya da sayıları tutmayan satır birleşmez; iki kez
 * gelen satır bir kez sayılır. Bütünü de görünen parçalar onun içindedir; bütün olabilecek ama olduğu belli olmayan satırla toplanmazlar
 */
export function joinParts(positions: readonly ShotPosition[]): ShotPosition[] {
  const joins = new Set(positions.filter((p) => !p.parts && !!p.lots && isConsistent(p)));
  const [inside, wholes] = [new Set<ShotPosition>(), new Map<ShotPosition, readonly ShotPosition[]>()];
  // Bütünün çıkışı ortalamadır: o dakikanın mumunda olmaması yanlış okunduğunu göstermez, parçaları sınanmıştır
  for (const p of positions.filter((x) => isConsistent({ ...x, priced: undefined }))) {
    const set = piecesOf(cutOf(p), [...joins].filter((q) => q !== p && samePart(p, q)).map(cutOf));
    if (!set || !telling(p, set)) continue;
    wholes.set(p, set.map((c) => c.of));
    for (const c of set) inside.add(c.of);
  }
  const groups: ShotPosition[][] = [];
  for (const p of positions) {
    if (inside.has(p)) continue;
    const mine = cutOf(p);
    const parts = wholes.get(p);
    if (parts) { groups.push([{ ...p, ...shotsOf([p, ...parts]), priced: parts[0].priced, parts, complete: true }]); continue; }
    const g = joins.has(p) ? groups.find((list) => joins.has(list[0]) && samePart(list[0], p) && (p.zone !== 'mt5' || !list.map(cutOf).some((c) => mayContain(c, mine) || mayContain(mine, c)))) : undefined;
    if (!g) groups.push([p]);
    else if (!g.some((q) => q.closedAt === p.closedAt && q.exit === p.exit && q.lots === p.lots && !beside(p, q))) g.push(p);
  }
  return groups.map((g) => (g.length > 1 ? { ...summed(g), ...shotsOf(g), parts: g } : g[0]));
}

/** Pozisyonun yalnızca bu kapanışları; açılışı, numarası, yazmıyorsa stopu ve hedefi bütününkidir */
function only(p: ShotPosition, cuts: readonly Cut[]): ShotPosition {
  if (cuts.length === p.parts!.length) return p;
  const { lots, exit, closedAt, profit, swap, fees, disputed, stop, target, by, at, priced, place } = summed(cuts.map((c) => c.of));
  return { ...p, parts: undefined, lots, exit, closedAt, profit, swap, fees, disputed, stop: stop ?? p.stop, target: target ?? p.target, by, at, priced, place };
}

/** Kaydın girişi bu pozisyonunki; yazmıyorsa numarası ve açılışı çelişmez. Pozisyonun kapanışlarını da yazıyorsa onun kaydıdır (split) */
const sameEntry = (f: PositionFacts, p: Pick<PositionFacts, 'asset' | 'type' | 'entry' | 'openedAt' | 'ticket'>): boolean =>
  f.type === p.type && instrumentKey(f.asset) === instrumentKey(p.asset) && samePrice(f.entry, p.entry) && (!f.openedAt || !p.openedAt || sameMoment(f.openedAt, p.openedAt))
  && sameNumber(f.ticket, p.ticket, !!f.openedAt && f.openedAt === p.openedAt) !== false;

export interface Piece {
  p: ShotPosition;
  /** Satırın kaydı; kapanışlarından bir kısmı ya da hepsi (`whole`) `also` kaydında da duruyor: iki kez sayılıyor */
  twice?: { trade: Trade; also: Trade; whole: boolean };
}
/**
 * Kapanışları tek tek bilinen pozisyon, kayıtlardaki bölünüşüyle: her kayıt kendi kapanışlarının satırını alır, hiçbir kayıtta olmayan kapanışlar yeni
 * satırdır. Bir kapanış aynı hesap türünün iki kaydında birden duruyorsa büyüğünün satırı yalnızca kalan kapanışlarıdır; bunu söylemek için
 * kapanışların hepsi bilinmelidir. Ne yazdığı belli olmayan kayıt satır almaz, onunla çelişen satır sorulur. `own`: seçili hesap türünün kaydı
 */
export function split(p: ShotPosition, asset: string, trades: readonly Trade[], own: (t: Trade) => boolean): Piece[] {
  if (!p.parts || !isConsistent(p)) return [{ p }];
  const cuts = p.parts.map(cutOf);
  const entry = { ...p, asset, openedAt: momentsOf(p).openedAt };
  const kin = trades.filter((t) => !!t.fill && own(t) && sameEntry(recordFacts(t)!, entry)).sort((a, b) => (a.fill!.lots ?? 0) - (b.fill!.lots ?? 0) || a.fill!.closedAt - b.fill!.closedAt || (a.id < b.id ? -1 : 1));
  const pools = new Map<string, Map<Cut, Trade>>();
  /** Kayıtların tutarları, düzeltilecek olanınki düzeltilmiş haliyle */
  const nets = new Map<Trade, number | undefined>();
  const out: { p: ShotPosition; t?: Trade; twice?: Piece['twice'] }[] = [];
  for (const t of kin) {
    const kind = getTradeAccountKind(t);
    const taken = pools.get(kind) ?? new Map<Cut, Trade>();
    pools.set(kind, taken);
    const mine = piecesOf(t.fill!, cuts, taken);
    const others = [...new Set(mine?.flatMap((c) => taken.get(c) ?? []))];
    if (!mine || (others.length && !p.complete)) continue;
    const left = mine.filter((c) => !taken.has(c));
    for (const c of left) taken.set(c, t);
    nets.set(t, t.fill!.net);
    if (!others.length) { out.push({ p: only(p, mine), t }); continue; }
    const rest = only(p, left.length ? left : mine);
    // Kaydın tutarından içindeki öteki kayıtlarınki düşülür: toplamları değişmez. Biri bilinmiyorsa kapanışların kendi yazdığıdır
    const inside = others.every((x) => [...taken].every(([c, y]) => y !== x || mine.includes(c)));
    const net = left.length && inside ? others.reduce<number | undefined>((s, x) => { const n = nets.get(x); return s === undefined || n === undefined ? undefined : s - n; }, t.fill!.net) : undefined;
    const p1 = net === undefined || rest.profit === null ? rest : { ...rest, swap: 0, fees: paidOut(net, -rest.profit, 0) };
    nets.set(t, netOf(p1) ?? undefined);
    out.push({ p: p1, t, twice: { trade: t, also: others[0], whole: !left.length } });
  }
  const fresh = cuts.filter((c) => ![...pools.values()].some((taken) => taken.has(c)));
  // Pozisyonun ilk stopu tektir: ne bu görüntülerde ne parçanın kendi kaydında yazıyorsa kayıtlı öteki parçasınınkidir. Girişin ötesine çekilmiş stop ilk stop değildir
  const known = out.map((x) => x.t!.fill!);
  const guards = (stop: number | null | undefined): boolean => !!stop && (p.entry - stop) * (p.type === 'LONG' ? 1 : -1) > 0;
  const stop = known.find((f) => guards(f.stop))?.stop;
  const first = known.find((f) => f.first?.stop)?.first;
  return [...out, ...(fresh.length ? [{ p: only(p, fresh) }] : [])].map(({ p: x, t, twice }: (typeof out)[number]): Piece => ({
    p: { ...x, ...(stop && !guards(x.stop) ? { stop } : {}), ...(first && !x.first?.stop && !t?.fill!.first?.stop ? { first: { stop: null, target: null, ...first } } : {}) }, ...(twice ? { twice } : {}),
  }));
}
