import type { Trade } from '../types';
import { instrumentKey } from './market/names';
import { isPair } from './shotBasics';
import { likeness, oneOff, sameDigits, sameLots, sameNumber, samePrice, slipped, type Likeness } from './samePosition';
import { paysFrom, soundness } from './shotMoney';
import { cutRow, type CutRow, type ShotLeg } from './shotMt5';
import { withOpeners } from './shotOpeners';
import { cutOf, piecesOf } from './shotParts';
import type { ShotPosition, ShotResult } from './shotText';
import { factsOf } from './shotTime';

/**
 * Görüntülerin okumaları → tek liste. Üst üste binen görüntülerde aynı satır bir kez sayılır, kesik satır ötekindeki tam haliyle
 * tamamlanır. MT5'in İşlemler sekmesinden pozisyonlar kurulur (giriş, parça parça çıkış, ters dönüş), Emirler sekmesinden ilk stop ve hedef
 * alınır (shotOpeners). Görüntülerin sırası sonucu değiştirmez. Saf fonksiyonlar.
 */
export interface Gathered {
  positions: ShotPosition[];
  /** Giriş emirleri; stopu yazmayan da: kayıtlı bir işlemi açmış olabilirler */
  orders: ShotLeg[];
  /** Kapanışı görünmeyen ya da bir kısmı hâlâ açık pozisyon sayısı */
  open: number;
  /** Girişi görünmeyen kapanış sayısı */
  orphans: number;
}
interface Built { positions: ShotPosition[]; /** Kapanışı görünmeyenler */ open: Pick<Book, 'symbol' | 'type' | 'ins'>[]; orphans: ShotLeg[] }

/** Lotlar yüzde birin katıdır: bundan küçük fark yuvarlamadır */
const TINY = 0.005;
/** "EURUSD.x" bir görüntüde "EURUSD" okunabilir: aynı araçtır */
const samePair = (a: string, b: string): boolean => a === b || instrumentKey(a) === instrumentKey(b);
/** Açılan kutu listedeki bir satırın kendisidir: adı okunamadıysa saati ve fiyatı tutan satırınkidir */
const namedBy = <T extends { symbol: string; raw?: string; box?: true }>(a: T, b: T): [T, T] => {
  const like = (box: T, row: T): T => (box.box && !isPair(box.symbol) ? { ...box, symbol: row.symbol, raw: row.raw } : box);
  return [like(a, b), like(b, a)];
};
/** Boş alan ötekinden dolar */
const filled = <T extends object>(a: T, b: T): T => ({ ...b, ...Object.fromEntries(Object.entries(a).filter(([, v]) => v !== null && v !== undefined && v !== '')) }) as T;

/** Görüntüler seçildikleri sıraya bağlı olmayan bir düzende, asıl numaralarıyla: hangi sırayla seçilirse seçilsin sonuç aynıdır */
export const inOrder = <T>(images: readonly T[]): [T, number][] => {
  const keys = new Map(images.map((x) => [x, JSON.stringify(x)]));
  return images.map((x, i): [T, number] => [x, i]).sort(([a, i], [b, k]) => (keys.get(a)! < keys.get(b)! ? -1 : keys.get(a)! > keys.get(b)! ? 1 : i - k));
};

/**
 * Görüntülerin satırları, her biri bir kez. Bir görüntüdeki iki satır iki ayrı satırdır, birbirinin aynı olsa da; yalnızca açılmış kutu
 * (iPhone) listedeki satırın kendisidir. Her görüntü birikenlerle bire bir eşlenir: önce tıpatıp olanlar, sonra kalanlar içinde aynı satırın
 * yanlış okunmuş hali (`loose`)
 */
function onceEach<T extends { symbol: string; raw?: string; box?: true; shots?: number[] }>(images: readonly (readonly [readonly T[], number])[], same: (a: T, b: T) => boolean, join: (a: T, b: T) => T, loose: (a: T, b: T) => boolean = () => false): T[] {
  const out: T[] = [];
  images.forEach(([rows, shot]) => {
    const taken = new Set<number>();
    const match = (row: T, alike: (a: T, b: T) => boolean): boolean => {
      const i = out.findIndex((x, k) => (row.box || !taken.has(k)) && alike(...namedBy(x, row)));
      if (i < 0) return false;
      out[i] = { ...join(...namedBy(out[i], row)), shots: [...new Set([...out[i].shots!, shot])] };
      taken.add(i);
      return true;
    };
    const left = [...rows].sort((a, b) => +!!a.box - +!!b.box).filter((row) => row.box || !match(row, same));
    for (const row of left) if (!match(row, same) && !match(row, loose)) taken.add(out.push({ ...row, shots: [shot] }) - 1);
  });
  return out;
}

const alikeLegs = (a: ShotLeg, b: ShotLeg): boolean =>
  a.view === b.view && samePair(a.symbol, b.symbol) && a.side === b.side && a.dir === b.dir && a.at === b.at && (a.price === null || b.price === null ? a.price === b.price : samePrice(a.price, b.price)) && sameLots(a.lots, b.lots);
const disagree = (x: number | null, y: number | null): boolean => x !== null && y !== null && !samePrice(x, y);
/** Altında yazan numaraların (işlem, emir, pozisyon) en az ikisi başka: yanlış okuma değil, iki ayrı satırdır */
const apart = (a: ShotLeg, b: ShotLeg): boolean => (['id', 'order', 'position'] as const).filter((k) => a[k] && b[k] && a[k] !== b[k]).length > 1;
/** İki görüntüde stopu başka okunan emrin hangisinin doğru olduğu bilinmez: biri kuşkulu değilse ikisi de durur, sorulur (shotOpeners) */
const sameLeg = (a: ShotLeg, b: ShotLeg): boolean => alikeLegs(a, b) && !apart(a, b) && sameNumber(a.id, b.id, true) !== false && !(a.view === 'orders' && disagree(a.stop, b.stop) && !a.unsure === !b.unsure);
/** Yalnızca bir numarası başka ve hiçbir görüntüde yan yana görünmeyen iki satır: aynı anda kapanmış iki işlem de olabilir, numarası yanlış okunmuş bir tane de. İşaretlenir */
const doubled = (legs: ShotLeg[]): ShotLeg[] => legs.map((a) => (legs.some((b) => b !== a && alikeLegs(a, b) && !apart(a, b) && !a.shots!.some((s) => b.shots!.includes(s))) ? { ...a, unsure: true } : a));
/** Kuşkulu okunmamış olan geçerlidir, boşlarını öteki tamamlar */
const joinLegs = (a: ShotLeg, b: ShotLeg): ShotLeg => { const { box: _box, unsure: _u, ...leg } = a.unsure && !b.unsure ? filled(b, a) : filled(a, b); return a.unsure && b.unsure ? { ...leg, unsure: true } : leg; };

/**
 * Aynı satırın bir görüntüde yanlış okunmuş hali: anları aynı, sağlaması yalnızca birinde tutuyor ve ötekinde ya fiyatlardan biri başka ya da iki
 * fiyat da aynıyken lotu başka, kâr / zararı okunamamış
 */
const misread = (a: ShotPosition, b: ShotPosition): boolean => {
  const [entry, exit] = [samePrice(a.entry, b.entry), samePrice(a.exit, b.exit)];
  const [low, high] = [soundness(a), soundness(b)].sort((x, y) => x - y);
  return a.zone === b.zone && samePair(a.symbol, b.symbol) && a.type === b.type && a.closedAt === b.closedAt && (!a.openedAt || !b.openedAt || a.openedAt === b.openedAt)
    && sameNumber(a.ticket, b.ticket, !!a.openedAt && a.openedAt === b.openedAt) !== false && high >= 2 && ((low === 0 && (entry || exit)) || (entry && exit && (a.profit === null) !== (b.profit === null)));
};
const nearTo = (a: ShotPosition, b: ShotPosition): Likeness => { const [x, y] = [factsOf(a), factsOf(b)]; return x && y ? likeness(x, y) : 'other'; };
const alike = (a: ShotPosition, b: ShotPosition): boolean => nearTo(a, b) === 'same';
/** Kâr / zararı fiyatlarından ve lotundan çıkıyor: tek rakamı yanlış okunsa çıkmazdı */
const proven = (p: ShotPosition): boolean => soundness(p) >= 2;
/**
 * MT5 pozisyonu tamamı kapanınca tek satırda yazar: numarası ve açılışı aynı, kapanışları başka okunmuş iki satır bir pozisyondur, biri yanlış
 * okunmuştur. İkisinin de sayıları tutuyorsa yanlış okuma değil, iki ayrı kapanıştır. Giriş fiyatları da başkaysa biri kuşkulu olmalıdır
 * (İşlemler'de karışmış girişler)
 */
const sameOpening = (a: ShotPosition, b: ShotPosition): boolean =>
  a.zone === 'mt5' && b.zone === 'mt5' && ((nearTo(a, b) === 'part' && !(proven(a) && proven(b))) || ((!!a.unsure || !!b.unsure) && !!a.ticket && a.ticket === b.ticket && !!a.openedAt && a.openedAt === b.openedAt && a.type === b.type && samePair(a.symbol, b.symbol)));
const sameRead = (a: ShotPosition, b: ShotPosition): boolean => alike(a, b) || misread(a, b) || sameOpening(a, b);
/**
 * Sağlaması tutan, eşitse ayrıntısı çok olan hali geçerlidir; boş alanları öteki tamamlar. `built`: ikincisi İşlemler'den kurulmuştur, eşitlikte
 * platformun yazdığı ilki kalır. Giderlerin sağlaması yoktur: iki hali başka yazıyorsa çok olanı yazılır, işaretlenir. Kapanışları ayrı,
 * hangisinin yanlış okunduğu da sayılarından belli olmayan iki satırdan biri de sessizce atılmaz
 */
function joinPositions(a: ShotPosition, b: ShotPosition, built = false): ShotPosition {
  const known = (p: ShotPosition) => [p.openedAt, p.stop, p.target, p.ticket, p.lots, p.profit].filter((v) => v !== null).length;
  const [main, other] = soundness(b) > soundness(a) || (!built && soundness(b) === soundness(a) && known(b) > known(a)) ? [b, a] : [a, b];
  const { box: _box, unsure, ...p } = filled(main, other);
  // MT5 kâr / zararı giderler hariç, paneller giderler düşülmüş yazar: tutarlar bir ekrandan alınır
  const money = main.zone === other.zone ? {} : { profit: main.profit, swap: main.swap, fees: main.fees, disputed: main.disputed };
  const own = a.zone === 'mt5' && b.zone === 'mt5' && !a.unsure && !b.unsure;
  // İşlemler'in her satırı kuruşa yuvarlıdır, toplamı birkaç kuruş kayabilir
  const split = (['swap', 'fees'] as const).filter((k) => own && a[k] != null && b[k] != null && Math.abs(a[k] - b[k]) > (built ? 0.031 : 0.011));
  const torn = own && nearTo(a, b) === 'part' && Math.min(soundness(a), soundness(b)) === 1;
  return { ...p, ...money, ...Object.fromEntries(split.map((k) => [k, Math.min(a[k]!, b[k]!)])), ...(split.length ? { disputed: true } : {}), ...(main.unsure && other.unsure ? { unsure } : torn ? { unsure: 'look' } : {}) };
}
/** Başka platformların ekranlarında da görünen pozisyonlar bir kez; saatler gerçek anlarıyla karşılaştırılır */
export const acrossZones = (lists: readonly (readonly ShotPosition[])[]): ShotPosition[] => {
  const shots = new Map(lists.flat().map((p) => [p, p.shots ?? []]));
  // Parça parça kapananı satır satır yazan panelin satırları, MT5'teki bütününün içindedir: ayrıca sayılmaz
  const within = (part: ShotPosition, whole: ShotPosition) => part.zone !== 'mt5' && whole.zone === 'mt5' && nearTo(whole, part) === 'part';
  const alone = lists.map((l) => l.filter((p) => !lists.flat().some((w) => within(p, w))));
  return onceEach(alone.map((l, i) => [l, i]), alike, joinPositions, misread).map((p) => ({ ...p, shots: [...new Set(lists.flat().filter((x) => x === p || sameRead(x, p) || within(x, p)).flatMap((x) => shots.get(x)!))] }));
};

interface Book { symbol: string; raw?: string; type: Trade['type']; ins: ShotLeg[]; outs: ShotLeg[]; /** Kapanmamış lot */ left: number; doubt?: true }
const total = (legs: readonly ShotLeg[]): number => legs.reduce((s, l) => s + l.lots!, 0);
/** Lotla ağırlıklı ortalama fiyat */
const average = (legs: readonly ShotLeg[]): number => (legs.length === 1 ? legs[0].price! : Number((legs.reduce((s, l) => s + l.price! * l.lots!, 0) / total(legs)).toFixed(6)));

/** Bu çıkış o pozisyonunsa kâr / zararı bu olmalıydı: 1 tutuyor, 0 bilinmiyor, -1 tutmuyor */
const pays = (b: Book, out: ShotLeg, lots: number): -1 | 0 | 1 => paysFrom(b.symbol, b.type, average(b.ins), out.price!, lots, out.profit);
/** Girişlerin altında yazan pozisyon numarası; açan emrinki de odur */
const numbersOf = (b: Pick<Book, 'ins'>): string[] => b.ins.flatMap((l) => [l.order, l.position]).filter((x): x is string => !!x);
/** Çıkışın altında yazan numara bu pozisyonun mu: 1 evet, 0 ikisinden biri yazmıyor, -1 başkasının */
const owns = (b: Book, out: ShotLeg): -1 | 0 | 1 => { const own = numbersOf(b); return !out.position || !own.length ? 0 : own.some((x) => sameDigits(x, out.position!)) ? 1 : -1; };
/** Pozisyonun numarası girişinde iki, her çıkışında bir kez yazar: iki yerde aynı okunan doğrudur */
const ticketOf = (b: Book): string | null => {
  const list = [...numbersOf(b), ...b.outs.flatMap((l) => l.position ?? [])];
  return list.find((x, i) => list.indexOf(x) < i) ?? list[0] ?? null;
};

/** Numarası da tutarı da tutuyor: iki hesapta aynı numara çıkabilir, numara tek başına yetmez */
const surely = (b: Book, out: ShotLeg, lots = out.lots!): boolean => owns(b, out) > 0 && pays(b, out, lots) >= 0;
/** Birkaç parçada gerçekleşen emrin girişleri tek pozisyondur: emir numarası aynı, anı ve fiyatı yakındır */
const samePart = (a: ShotLeg, b: ShotLeg): boolean => !a.unsure && !b.unsure && !!a.order && a.order === b.order && Math.abs(Date.parse(`${a.at}Z`) - Date.parse(`${b.at}Z`)) < 60_000 && slipped(a.price!, b.price!);

/**
 * İşlemler → pozisyonlar. Alış satış tek başına yön değildir: "out" yazan satış, uzun pozisyonu kapatır. Çıkışın altında pozisyonun numarası
 * yazıyorsa numarası ve kâr / zararı tutan pozisyonundur; numarası başka olana yazılmaz, girişi görünmüyordur. Yazmıyorsa kâr / zararının
 * tuttuğuna yazılır; birden çoğuna uyuyorsa lotu tam kapatana, sonra ilk açılana. Tutarın da ayıramadığı pozisyonların kapanışları birbirinden
 * farklıysa hangisinin hangisine ait olduğu bilinmez: hepsi işaretlenir. Son lotu da kapanan pozisyon tamamdır, ilk parça tek başına kapanış
 * sayılmaz. Ters dönüşte (netting hesap) açık lot kapanır, kalanı yeni pozisyondur.
 */
export function fromDeals(deals: readonly ShotLeg[]): Built {
  const books: Book[] = [];
  const orphans: ShotLeg[] = [];
  const rows = [...deals].sort((a, b) => a.at.localeCompare(b.at) || +(a.dir !== 'in') - +(b.dir !== 'in'));
  /** Numarası yazan ve sırası gelmemiş çıkışlar: lotları kendi pozisyonlarına ayrılmıştır */
  const waiting = new Set(rows.filter((l) => l.dir !== 'in' && !!l.position && l.lots !== null));
  /** Bir çıkışın eşit uyduğu pozisyonlar */
  const ties: Book[][] = [];
  const live = (symbol: string, type: Trade['type']) => books.filter((b) => samePair(b.symbol, symbol) && b.type === type && b.left > TINY);
  const closeOut = (l: ShotLeg, lots: number) => {
    waiting.delete(l);
    const all = live(l.symbol, l.side === 'sell' ? 'LONG' : 'SHORT');
    const sure = all.filter((b) => surely(b, l, lots));
    const claims = sure.length ? [] : [...waiting];
    const room = new Map(all.map((b) => [b, b.left - total(claims.filter((o) => surely(b, o)))]));
    /** Tek hanesi başka numara: tutarı da tutuyorsa onun çıkışı olabilir, işaretlenir */
    const near = (b: Book) => numbersOf(b).some((x) => oneOff(x, l.position!)) && pays(b, l, lots) > 0;
    const list = sure.length ? sure : all.filter((b) => room.get(b)! > TINY && (owns(b, l) >= 0 || near(b)));
    const ranked = list.filter((b) => room.get(b)! >= lots - TINY).map((b) => ({ b, fit: pays(b, l, lots), whole: +(Math.abs(room.get(b)! - lots) < TINY) })).sort((x, y) => y.fit - x.fit || y.whole - x.whole);
    let book = ranked[0]?.b;
    if (!book && list.length && list.reduce((s, b) => s + room.get(b)!, 0) >= lots - TINY) {
      // Tek pozisyonun lotunu aşan çıkış: hesap netting'dir, girişler tek pozisyonun parçasıdır. Kâr / zararı bunu doğrulamıyorsa işaretlenir
      book = { ...list[0], ins: list.flatMap((b) => b.ins), outs: list.flatMap((b) => b.outs), left: list.reduce((s, b) => s + b.left, 0) };
      if (pays(book, l, lots) < 1 || list.some((b) => b.doubt || ties.flat().includes(b))) book.doubt = true;
      books.splice(books.indexOf(list[0]), 1, book);
      for (const b of list.slice(1)) books.splice(books.indexOf(b), 1);
    }
    if (!book) return void orphans.push(l);
    const equal = ranked.filter((x) => x.fit === ranked[0].fit).map((x) => x.b);
    if (equal.length > 1) ties.push(equal);
    if (pays(book, l, lots) < 0 || owns(book, l) < 0) book.doubt = true;
    book.outs.push({ ...l, lots });
    book.left -= lots;
  };
  for (const l of rows) {
    if (l.lots === null) { orphans.push(l); continue; }
    const type = l.side === 'buy' ? 'LONG' : 'SHORT';
    if (l.dir === 'out') { closeOut(l, l.lots); continue; }
    const home = l.dir === 'in' ? live(l.symbol, type).find((b) => b.ins.every((i) => samePart(i, l))) : undefined;
    if (home) { home.ins.push(l); home.left += l.lots; continue; }
    const against = l.dir === 'flip' ? live(l.symbol, type === 'LONG' ? 'SHORT' : 'LONG').reduce((s, b) => s + b.left, 0) : 0;
    if (against > TINY) closeOut(l, Math.min(against, l.lots));
    if (l.lots - against > TINY) books.push({ symbol: l.symbol, ...(l.raw ? { raw: l.raw } : {}), type, ins: [{ ...l, lots: l.lots - against, ...(against > TINY ? { profit: null, swap: 0, fees: 0 } : {}) }], outs: [], left: l.lots - against });
  }
  const closings = (b: Book) => JSON.stringify(b.outs.map((o) => [o.at, o.price, o.lots]));
  for (const t of ties) if (t.some((b) => closings(b) !== closings(t[0]))) for (const b of t) b.doubt = true;
  const done = books.filter((b) => b.left <= TINY && b.outs.length);
  return {
    orphans,
    open: books.filter((b) => !done.includes(b)),
    positions: done.map((b): ShotPosition => {
      const [first, last] = [b.ins[0], b.outs[b.outs.length - 1]];
      const legs = [...b.ins, ...b.outs];
      const sum = (list: readonly ShotLeg[], pick: (l: ShotLeg) => number | null) => (list.some((l) => pick(l) === null) ? null : Math.round(list.reduce((s, l) => s + pick(l)!, 0) * 100) / 100);
      const levels = { stop: first.stop, target: first.target };
      const p: ShotPosition = {
        zone: 'mt5', symbol: b.symbol, ...(b.raw ? { raw: b.raw } : {}), type: b.type, lots: Math.round(total(b.ins) * 100) / 100, entry: average(b.ins), exit: average(b.outs),
        stop: last.by === 'sl' ? last.level : null, target: last.by === 'tp' ? last.level : null, ...(levels.stop || levels.target ? { first: levels } : {}), ...(last.by ? { by: last.by } : {}),
        profit: sum(b.outs, (l) => l.profit), swap: sum(legs, (l) => l.swap), fees: sum(legs, (l) => l.fees),
        openedAt: first.at, closedAt: last.at, ticket: ticketOf(b), place: last.place, shots: [...new Set(legs.flatMap((l) => l.shots ?? []))],
        ...(b.doubt || legs.some((l) => l.unsure) ? { unsure: 'look' as const } : {}),
      };
      if (b.outs.length < 2) return p;
      // Giriş işleminin gideri ilk kapanışa yazılır: kapanışların toplamı pozisyonun kendisidir
      const costs = (o: ShotLeg, i: number) => (i ? [o] : [...b.ins, o]);
      return { ...p, complete: true, parts: b.outs.map((o, i): ShotPosition => ({
        ...p, lots: o.lots, exit: o.price!, by: o.by ?? undefined, profit: o.profit, swap: sum(costs(o, i), (l) => l.swap), fees: sum(costs(o, i), (l) => l.fees), closedAt: o.at, place: o.place,
      })) };
    }),
  };
}

/** Stopta kapanış, haberde ya da hafta açılışında emrin yazdığından bu kadar (oran) uzakta olabilir */
const GAP = 5e-3;
/** Pozisyonu kapatan emir: aynı anda, ters yönde, aynı lotta ve fiyatta. Parça parça kapananın son emri ondan küçüktür, fiyatı ortalamayı tutmaz */
const closes = (o: ShotLeg, p: ShotPosition): boolean =>
  !!o.lots && !!o.by && samePair(o.symbol, p.symbol) && (p.type === 'LONG') === (o.side === 'sell') && o.at === p.closedAt && (sameLots(o.lots, p.lots) ? o.price === null || slipped(o.price, p.exit, GAP) : o.lots < p.lots!);
export function gather(reads: readonly ShotResult[]): Gathered {
  const images = inOrder(reads);
  const legs = (view: ShotLeg['view']) => onceEach(images.map(([r, i]) => [(r.legs ?? []).filter((l) => l.view === view), i]), sameLeg, joinLegs);
  const built = fromDeals(doubled(legs('deals')));
  const orders = legs('orders');
  const rows = onceEach(images.map(([r, i]) => [r.positions, i]), alike, joinPositions, sameRead);
  // Kapanışlarından yalnızca bir kısmını yazan satır, İşlemler'in bütününü söylediği pozisyonun içindedir: ayrıca sayılmaz, stopu ondan alınır
  const inside = (p: ShotPosition, b: ShotPosition) => p.zone === 'mt5' && !b.unsure && p.type === b.type && samePair(p.symbol, b.symbol) && !!p.openedAt && p.openedAt === b.openedAt && samePrice(p.entry, b.entry)
    && sameNumber(p.ticket, b.ticket, true) !== false && !!p.lots && p.lots < b.lots! - TINY && !!piecesOf(cutOf(p), (b.parts ?? []).map(cutOf));
  const seen = rows.filter((p) => !built.positions.some((b) => inside(p, b)));
  // İşlemlerden kurulan, Pozisyonlar sekmesinde de görünüyorsa aynı pozisyondur
  const spare = built.positions.map((b) => {
    const parts = rows.filter((p) => inside(p, b)).sort((x, y) => x.closedAt.localeCompare(y.closedAt));
    // Her parça kendi kapanışındaki stopu yazar: başlangıçtakine en yakını ilk kapananınki
    return parts.length ? { ...b, stop: parts.find((p) => p.stop !== null)?.stop ?? b.stop, target: b.target ?? parts.find((p) => p.target !== null)?.target ?? null, shots: [...new Set([...b.shots!, ...parts.flatMap((p) => p.shots!)])] } : b;
  });
  const merged = seen.map((p) => {
    const k = spare.findIndex((b) => sameRead(p, b) || nearTo(p, b) === 'part');
    if (k < 0) return p;
    const [b] = spare.splice(k, 1);
    // Kapanışı karışmış olabilecek kurulum yalnızca açılışı tamamlar
    const whole = b.unsure && !p.unsure ? { ...p, openedAt: p.openedAt ?? b.openedAt, ticket: p.ticket ?? b.ticket } : sameRead(p, b) ? joinPositions(p, b, true) : { ...p, unsure: 'look' as const };
    return { ...whole, shots: [...new Set([...p.shots!, ...b.shots!])] };
  });
  const shut = [...merged, ...spare].map((p) => {
    if (p.zone !== 'mt5') return p;
    const off = ({ price }: ShotLeg) => (price === null ? 1 : Math.abs(price / p.exit - 1));
    const exit = orders.filter((o) => closes(o, p)).sort((a, b) => off(a) - off(b))[0];
    return exit ? { ...p, ...(exit.by && !p.by ? { by: exit.by } : {}), ...(exit.by === 'sl' && p.stop === null ? { stop: exit.level } : {}) } : p;
  });
  // Yorumunda "[sl …]" ya da "[tp …]" yazan emir kapanışındır
  const openings = orders.filter((o) => !o.by && !!o.lots);
  const { positions } = withOpeners(shut, openings);
  // Pozisyonlar sekmesinde de görünen işlemin eksik parçası eksik değildir; altında başka pozisyonun numarası yazan onun parçası değildir
  const known = (symbol: string, type: Trade['type'], at: string, numbers: readonly string[]) => positions.some((p) => samePair(p.symbol, symbol) && p.type === type
    && (!p.ticket || !numbers.length || numbers.some((x) => sameDigits(x, p.ticket!) || oneOff(x, p.ticket!)))
    && (p.openedAt === at || p.closedAt === at || (!!p.openedAt && p.openedAt < at && at < p.closedAt)));
  return {
    positions,
    orders: openings,
    open: built.open.filter((b) => !known(b.symbol, b.type, b.ins[0].at, numbersOf(b))).length + reads.reduce((s, r) => s + (r.open?.length ?? 0), 0),
    orphans: built.orphans.filter((l) => !known(l.symbol, l.side === 'sell' ? 'LONG' : 'SHORT', l.at, l.position ? [l.position] : [])).length,
  };
}

/** Kesik satırın kendisi mi: rakamlarından biri yanlış okunmuş olabilir, saati ya da fiyatları tutması yeter */
const sameRow = (a: CutRow, b: CutRow): boolean =>
  a.view === b.view && (a.buy === null || b.buy === null || a.buy === b.buy) && (!a.symbol || !b.symbol || samePair(a.symbol, b.symbol))
  && (a.at.some((t) => b.at.includes(t)) || (a.prices.length > 0 && a.prices.every((v, i) => b.prices[i] !== undefined && samePrice(v, b.prices[i]))));

/** Görüntü başına, kenarda kesik kalan ve tamamı hiçbir görüntüde görünmeyen satırlar. İki görüntüde de kesikse bir kez alınır */
export function halfRows(reads: readonly ShotResult[]): CutRow[][] {
  const seen = reads.flatMap((r) => [...r.positions, ...(r.legs ?? [])]).map(cutRow);
  return reads.map((r) => (r.cut ?? []).filter((c) => !seen.some((x) => sameRow(c, x)) && seen.push(c)));
}
