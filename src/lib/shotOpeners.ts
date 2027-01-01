import type { Trade } from '../types';
import { likeness, orderFit, sameMoment, sameNumber, samePrice, type OrderFacts, type PositionFacts } from './samePosition';
import { FAR_LEVEL, type ShotLeg } from './shotMt5';
import type { ShotPosition } from './shotText';
import { factsOf, instantOf } from './shotTime';

/**
 * Hangi emir hangi pozisyonu açmış. Bir emir tek pozisyon açar ama numarası iki hesapta aynı olabilir: uyduğu bütün pozisyonlara
 * (görüntüdeki satırlar ve kayıtlı işlemler) birlikte bakılır, en yakını onundur. Hangisi olduğu belli değilse kimseye bağlanmaz. Saf
 * fonksiyonlar.
 */

/** Emrin açmış olabileceği pozisyon. `first`: bilinen ilk stopu ve hedefi; `kept`: kayıtlı işlem */
export interface Opened extends PositionFacts { first?: { stop?: number | null; target?: number | null }; kept?: true }
/** Pozisyonun açılış emri. `numbered`: numarası da tutuyor */
export interface Opener { order: ShotLeg; fit: 'same' | 'unsure'; numbered: boolean }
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

const solved = new WeakMap<ShotLeg, OrderFacts>();
/** Emrin karşılaştırılan bilgileri; her pozisyonla karşılaştırıldığından bir kez çözülür */
function asOrder(o: ShotLeg): OrderFacts {
  const x = solved.get(o) ?? { asset: o.symbol, type: o.side === 'buy' ? 'LONG' : 'SHORT', at: instantOf(o.at, 'mt5'), price: o.price, lots: o.lots, ticket: o.id };
  solved.set(o, x);
  return x;
}

function pairOf(order: ShotLeg, p: Opened): Pair[] {
  const o = asOrder(order);
  const fit = order.lots ? orderFit(o, p) : 'other';
  if (fit === 'other') return [];
  // Açılışı ekranda yazmayan pozisyonda an karşılaştırılamaz: tutanın gerisinde, tutmayanın önündedir
  const wait = p.openedAt && o.at !== null ? (sameMoment(p.openedAt, o.at) ? 0 : Math.abs(p.openedAt - o.at)) : 1;
  const numbered = sameNumber(o.ticket, p.ticket, wait <= 1) === true;
  const [price, lots] = [o.price === null ? 0 : Math.abs(o.price / p.entry - 1), p.lots ? Math.abs(order.lots! - p.lots) : 0];
  return [{ order, p, fit, numbered, onTime: !wait, gap: [+(fit !== 'same'), +!numbered, wait, price, lots] }];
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
  return { order: best.order, fit: tie ? 'unsure' : best.fit, numbered: best.numbered };
}
/** Pozisyonların açılış emirleri. Emirlerin ve pozisyonların sırası sonucu değiştirmez */
function openersOf(orders: readonly ShotLeg[], positions: readonly Opened[]): Map<Opened, Opener> {
  const pairs = new Map<Opened, Pair[]>();
  for (const order of orders) for (const x of ownersOf(positions.flatMap((p) => pairOf(order, p)))) pairs.set(x.p, [...(pairs.get(x.p) ?? []), x]);
  return new Map([...pairs].flatMap(([p, list]) => { const x = chosen(list); return x ? [[p, x]] : []; }));
}

/** Satır, açılış emrinin söyledikleriyle. Numarası tutup gerisi çelişen emir bağlanmaz, satırda söylenir */
function opened(p: ShotPosition, { order, fit, numbered }: Opener): ShotPosition {
  if (fit === 'unsure') return numbered ? { ...p, odd: order } : p;
  const plan = plannedLevels(p.type, p.entry, order);
  const out: ShotPosition = { ...p, ...(p.openedAt ? {} : { openedAt: order.at, ticket: p.ticket ?? order.id }), opener: { order, before: { first: p.first, openedAt: p.openedAt, ticket: p.ticket } } };
  // İlk stopu İşlemler sekmesinin yazdığından başka çıkan emir de çelişir
  if (plan?.stop && p.first?.stop && !samePrice(plan.stop, p.first.stop)) return { ...out, first: undefined, odd: order };
  return plan ? { ...out, first: plan } : out;
}
/** Satırın emirden önceki hali */
function bare({ opener, odd: _odd, ...p }: ShotPosition): ShotPosition {
  if (!opener) return p;
  const { first, openedAt, ticket } = opener.before;
  return { ...p, first, ...(!openedAt && p.openedAt === opener.order.at ? { openedAt, ticket } : {}) };
}

/**
 * MT5 satırları, açılış emirleriyle; yalnızca öteki ekranlarda görünen satır adaydır, tamamlanmaz. Daha önce bağlanmış emir, kayıtlı işlemler
 * (`kept`) de görülünce yeniden değerlendirilir: onlardan birini açmışsa satırdan alınır. `openers`: kayıtlı işlemlerin emirleri de
 */
export function withOpeners(read: readonly ShotPosition[], orders: readonly ShotLeg[], kept: readonly Opened[] = []): { positions: ShotPosition[]; openers: ReadonlyMap<Opened, Opener> } {
  const all = [...new Set([...orders, ...read.flatMap((p) => p.opener?.order ?? [])])];
  if (!all.length) return { positions: [...read], openers: new Map() };
  const rows = read.map((x) => { const p = bare(x); const facts = factsOf(p); return { p, mt5: x.zone === 'mt5' || !!x.opener || !!x.odd, facts: facts && ({ ...facts, first: p.first } as Opened) }; });
  const openers = openersOf(all, [...rows.flatMap(({ facts }) => facts ?? []), ...kept]);
  return { openers, positions: rows.map(({ p, mt5, facts }) => { const x = facts && mt5 ? openers.get(facts) : undefined; return x ? opened(p, x) : p; }) };
}
