import type { Trade } from '../types';
import { likeness, orderFit, sameFacts, sameLots, sameMoment, samePrice, type OrderFacts, type PositionFacts } from './samePosition';
import { priceFits } from './shotBasics';
import { FAR_LEVEL, type ShotLeg } from './shotMt5';
import { mayContain } from './shotParts';
import type { ShotPosition } from './shotText';
import { factsOf, instantOf } from './shotTime';
import { serverStamp } from './tradingTime';

/**
 * Hangi emir hangi pozisyonu açmış. Bir emir tek pozisyon açar ama numarası iki hesapta aynı olabilir: uyduğu bütün pozisyonlara
 * (görüntüdeki satırlar ve kayıtlı işlemler) birlikte bakılır, en yakını onundur. Hangisi olduğu belli değilse kimseye bağlanmaz. Saf
 * fonksiyonlar.
 */

/** Emrin açmış olabileceği pozisyon. `first`: bilinen ilk stopu ve hedefi; `kept`: kayıtlı işlem */
export interface Opened extends PositionFacts { first?: { stop?: number | null; target?: number | null; at?: number }; kept?: true }
/** Pozisyonun açılış emri. `at`: emrin gerçek anı, pozisyondan önce verilmişse (bekleyen emir) `early`; `numbered`: numarası da tutuyor */
export interface Opener { order: ShotLeg; at: number | null; early: boolean; fit: 'same' | 'unsure'; numbered: boolean }
interface Pair extends Opener {
  p: Opened;
  /** Emrin anında açılmış */
  onTime: boolean;
  /** Uzaklığı, önemine göre: çelişki, numara, an, fiyat, lot */
  gap: readonly number[];
}

/** Zarar tarafındaki stop, kâr tarafındaki hedef: tersinde ya da çok uzakta duran seviye emrin planı değildir */
export const plannedLevels = (type: Trade['type'], entry: number, { stop, target }: Pick<ShotLeg, 'stop' | 'target'>): { stop: number | null; target: number | null } | null => {
  const sign = type === 'LONG' ? 1 : -1;
  const beyond = (v: number | null, side: number) => (v && (v - entry) * side > 0 && Math.abs(v / entry - 1) < FAR_LEVEL ? v : null);
  const out = { stop: beyond(stop, -sign), target: beyond(target, sign) };
  return out.stop || out.target ? out : null;
};

/** Emrin karşılaştırılan bilgileri. `drift`: sunucunun saati beklenenden bu kadar ayrı bulundu */
function asOrder(o: ShotLeg, drift: number): OrderFacts {
  const at = instantOf(o.at, 'mt5');
  const level = o.price ?? o.stop ?? o.target;
  return { asset: o.symbol, misnamed: !!level && !priceFits(o.symbol, level), type: o.side === 'buy' ? 'LONG' : 'SHORT', at: at === null ? null : at + drift, price: o.price, lots: o.lots, ticket: o.id };
}

/**
 * Emrin lotu bütününündür, parça parça kapananın satırı ise yalnızca kendi kapanışınınkini yazabilir: numarası emrinki olan satırların toplamı, bir
 * kez. Başkasının içinde olabilen satır sayılmaz; hepsinin toplamı emrin lotuysa onlar da ayrı kapanışlardır
 */
function lotsOf(o: OrderFacts, p: Opened, positions: readonly Opened[]): PositionFacts['lots'] {
  if (!p.lots || !p.ticket || o.ticket !== p.ticket) return p.lots;
  const rows = positions.filter((x) => x.ticket === p.ticket && !x.kept === !p.kept && !!x.lots && ['same', 'part'].includes(likeness(x, p))).filter((x, i, all) => !all.slice(0, i).some((y) => sameFacts(x, y)));
  const sum = (list: readonly Opened[]) => list.reduce((s, x) => s + x.lots!, 0);
  const outer = sum(rows.filter((x) => !rows.some((y) => mayContain(y, x))));
  return sameLots(sum(rows), o.lots) ? sum(rows) : outer;
}
function pairOf(order: ShotLeg, o: OrderFacts, p: Opened, positions: readonly Opened[]): Pair[] {
  const size = lotsOf(o, p, positions);
  const fit = orderFit(o, { ...p, lots: size });
  if (fit === 'other') return [];
  // Açılışı ekranda yazmayan pozisyonda an karşılaştırılamaz: tutanın gerisinde, tutmayanın önündedir
  const wait = p.openedAt && o.at !== null ? (sameMoment(p.openedAt, o.at) ? 0 : Math.abs(p.openedAt - o.at)) : 1;
  const numbered = !!o.ticket && o.ticket === p.ticket;
  const [price, lots] = [o.price === null ? 0 : Math.abs(o.price / p.entry - 1), size && o.lots ? Math.abs(o.lots - size) : 0];
  return [{ order, at: o.at, early: wait > 0 && !!p.openedAt && o.at! < p.openedAt, p, fit, numbered, onTime: !wait, gap: [+(fit !== 'same'), +!numbered, wait, price, lots] }];
}
/** `x` her bakımdan `y` kadar yakın, en az birinde daha yakın */
const nearer = (x: Pair, y: Pair): boolean => x.gap.every((v, i) => v <= y.gap[i]) && x.gap.some((v, i) => v < y.gap[i]);
/** Aynı pozisyonun iki hali: görüntüdeki satırı ile kaydı ya da parça parça kapananın parçaları */
const oneOpening = (x: Pair, y: Pair): boolean => ((x.numbered && y.numbered) || !x.p.kept !== !y.p.kept) && ['same', 'part'].includes(likeness(x.p, y.p));
/** Emrin stopunu ve hedefini zaten taşıyor: daha önce ona bağlanmış */
const holds = ({ order, p }: Pair): boolean => {
  const plan = plannedLevels(p.type, p.entry, order);
  const has = (x: number | null, y: number | null | undefined) => !x || (!!y && samePrice(x, y));
  return !!plan && has(plan.stop, p.first?.stop) && has(plan.target, p.first?.target);
};

/**
 * Emrin uyduğu pozisyonlardan açtığı: ötekilerin hepsinden yakın olan. Bilgileri tutan, emrin anında açılmışsa, lotu bir parçası kadar olsa da
 * başka saatte açılandan yakındır. Böyle biri yoksa emrin stopunu zaten taşıyandır. O da yoksa bilinmez: numarası tutanların hepsi çelişen
 * sayılır
 */
function ownersOf(list: readonly Pair[]): Pair[] {
  const beats = (x: Pair, y: Pair) => nearer(x, y) || (x.fit === 'same' && x.onTime && !y.onTime);
  const above = (x: Pair, rivals: readonly Pair[], wins: (y: Pair) => boolean) => rivals.every((y) => x === y || oneOpening(x, y) || wins(y));
  const held = list.filter(holds);
  const owner = list.find((x) => above(x, list, (y) => beats(x, y))) ?? held.find((x) => above(x, held, () => false));
  return owner ? list.filter((x) => x === owner || oneOpening(owner, x)) : list.filter((x) => x.numbered).map((x) => ({ ...x, fit: 'unsure', gap: [1, ...x.gap.slice(1)] }));
}
/**
 * Pozisyonun emirlerinden açanı: çelişmeyen, numarası tutan, anı, fiyatı ve lotu en yakın olan. Her bakımdan en yakın olan yoksa (biri
 * fiyatıyla, öteki lotuyla daha yakın ya da ikisi eşit) ve söyledikleri başkaysa (stop, hedef; açılışı ekranda yazmayan pozisyonda emrin anı)
 * hangisinin doğru olduğu bilinmez, çelişen sayılır
 */
function chosen(list: readonly Pair[]): Opener | null {
  const said = ({ p, order: { stop, target, at } }: Pair): string => [stop, target, ...(p.openedAt ? [] : [at])].join('|');
  const [best, ...rest] = [...list].sort((a, b) => a.gap.reduce((d, v, i) => d || v - b.gap[i], 0) || (said(a) < said(b) ? -1 : 1));
  if (!best) return null;
  const tie = rest.some((x) => x.fit === best.fit && !nearer(best, x) && said(x) !== said(best));
  const { order, at, early, fit, numbered } = best;
  return { order, at, early, fit: tie ? 'unsure' : fit, numbered };
}
/**
 * Kayda bekleyen emirden yazılmış planın asıl sahibi: tam emrin anında, onun fiyatından ve lotuyla açılmış pozisyon görüldüyse emir onu açmıştır.
 * Numarası yazıyorsa o da tutmalıdır
 */
function rightful({ first, ticket, type, asset, entry, lots }: Opened, positions: readonly Opened[]): Pair[] {
  if (!first?.at || !ticket) return [];
  const order: ShotLeg = {
    view: 'orders', symbol: asset, side: type === 'LONG' ? 'buy' : 'sell', dir: null, lots: lots ?? null, price: entry, at: serverStamp(first.at), stop: first.stop ?? null, target: first.target ?? null,
    profit: null, swap: null, fees: null, id: ticket, order: null, by: null, level: null, place: { y: 0, h: 0, top: 0, bottom: 0 },
  };
  const o = asOrder(order, 0);
  return positions.flatMap((p) => pairOf(order, o, p, positions)).filter((x) => x.fit === 'same' && x.onTime);
}
/**
 * Pozisyonların açılış emirleri ve (`lent`) bekleyen sanılan emri başka bir işleminki çıkan kayıtlar: ya o emrin anında açılmış pozisyon ya da
 * kaydın kendi anındaki emri görülmüştür. Emirlerin ve pozisyonların sırası sonucu değiştirmez
 */
function openersOf(orders: readonly ShotLeg[], positions: readonly Opened[], drift: number): { openers: Map<Opened, Opener>; lent: Set<Opened> } {
  const pairs = new Map<Opened, Pair[]>();
  const add = (x: Pair) => void pairs.set(x.p, [...(pairs.get(x.p) ?? []), x]);
  for (const order of orders) if (order.lots) { const o = asOrder(order, drift); ownersOf(positions.flatMap((p) => pairOf(order, o, p, positions))).forEach(add); }
  const given = new Set(positions.filter((p) => { const own = rightful(p, positions); own.forEach(add); return own.length > 0; }));
  const openers = new Map([...pairs].flatMap(([p, list]): [Opened, Opener][] => { const x = chosen(list); return x ? [[p, x]] : []; }));
  const own = (p: Opened): boolean => { const x = openers.get(p); return !!p.first?.at && x?.fit === 'same' && !x.early; };
  return { openers, lent: new Set(positions.filter((p) => given.has(p) || own(p))) };
}

/** Satır, açılış emrinin söyledikleriyle. Çelişen emir bağlanmaz, satırda söylenir; seviyesi yoksa söyleyecek bir şeyi de yoktur */
function opened(p: ShotPosition, { order, at, early, fit, numbered }: Opener): ShotPosition {
  const plan = plannedLevels(p.type, p.entry, order);
  if (fit === 'unsure') return plan && (numbered || (order.id && p.ticket)) ? { ...p, odd: order } : p;
  const out: ShotPosition = {
    ...p, ...(p.openedAt ? {} : { openedAt: order.at, ticket: p.ticket ?? order.id, ...(p.at && at ? { at: { ...p.at, open: at } } : {}) }), opener: { order, before: { first: p.first, openedAt: p.openedAt, ticket: p.ticket } },
  };
  // İlk stopu İşlemler sekmesinin yazdığından başka çıkan emir de çelişir
  if (plan?.stop && p.first?.stop && !samePrice(plan.stop, p.first.stop)) return { ...out, first: undefined, odd: order };
  return plan ? { ...out, first: { ...plan, ...(early && at ? { at } : {}) } } : out;
}
/** Satırın emirden önceki hali */
function bare({ opener, odd: _odd, ...p }: ShotPosition): ShotPosition {
  if (!opener) return p;
  const { first, openedAt, ticket } = opener.before;
  return { ...p, first, ...(!openedAt && p.openedAt === opener.order.at ? { openedAt, ticket } : {}) };
}

/**
 * MT5 satırları, açılış emirleriyle; yalnızca öteki ekranlarda görünen satır adaydır, tamamlanmaz. Daha önce bağlanmış emir, kayıtlı işlemler
 * (`kept`) de görülünce yeniden değerlendirilir: onlardan birini açmışsa satırdan alınır. `openers`: kayıtlı işlemlerin emirleri de; `lent`: ilk
 * stopunu başka bir işlemin emrinden almış kayıtlar (openersOf)
 */
export function withOpeners(read: readonly ShotPosition[], orders: readonly ShotLeg[], kept: readonly Opened[] = []): { positions: ShotPosition[]; openers: ReadonlyMap<Opened, Opener>; lent: ReadonlySet<Opened> } {
  const all = [...new Set([...orders, ...read.flatMap((p) => p.opener?.order ?? [])])];
  if (!all.length && !kept.some((p) => p.first?.at)) return { positions: [...read], openers: new Map(), lent: new Set() };
  const rows = read.map((x) => { const p = bare(x); const facts = factsOf(p); return { p, mt5: x.zone === 'mt5' || !!x.opener || !!x.odd, facts: facts && ({ ...facts, first: p.first } as Opened) }; });
  // Saati fiyattan başka bulunan sunucunun emirleri de o kadar kayar
  const moved = read.find((p) => p.zone === 'mt5' && p.at);
  const { openers, lent } = openersOf(all, [...rows.flatMap(({ facts }) => facts ?? []), ...kept], moved ? moved.at!.close - (instantOf(moved.closedAt, 'mt5') ?? moved.at!.close) : 0);
  return { openers, lent, positions: rows.map(({ p, mt5, facts }) => { const x = facts && mt5 ? openers.get(facts) : undefined; return x ? opened(p, x) : p; }) };
}
