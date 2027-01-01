import { isPair, type Place } from './shotBasics';
import type { CutRow, Mt5View, ShotLeg } from './shotMt5';
import type { TableRow } from './shotTable';
import { soundness } from './shotMoney';
import type { ShotPosition, ShotResult } from './shotText';

/**
 * Aynı görüntünün okumalarından tek liste. Her okumada başka bir rakam yanlış çıkabilir; satırlar görüntüdeki yerinden eşlenir ve her
 * alan, okumaların çoğunun söylediğidir. Çoğunluk yoksa satır işaretlenir, öteki değerler saklanır (doğrusunu fiyat söyler). Saf fonksiyonlar.
 */
interface Row<T> { place: Place; reads: T[]; /** Satırı görüp çözemeyen okuma sayısı */ blind: number; /** Rakamlarını kesik gören okumalar */ cut: CutRow[]; /** Bütün ekranın okumalarından satırı tam görenler */ whole: number }

function rowsOf<T extends { place: Place }>(shots: readonly { found: readonly T[]; lost: readonly Place[]; cut?: readonly CutRow[]; near?: true }[]): Row<T>[] {
  const seen = shots.flatMap((s): { place: Place; p?: T; near?: true; half?: CutRow }[] => [
    ...s.found.map((p) => ({ place: p.place, p, near: s.near })), ...s.lost.map((place) => ({ place })), ...(s.cut ?? []).map((half) => ({ place: half.place, half })),
  ]).sort((a, b) => a.place.y - b.place.y);
  const rows: Row<T>[] = [];
  for (const { place, p, near, half } of seen) {
    let row = rows[rows.length - 1];
    if (!row || place.y - row.place.y > 0.8 * Math.max(place.h, row.place.h)) rows.push(row = { place, reads: [], blind: 0, cut: [], whole: 0 });
    row.place = { y: place.y, h: place.h, top: Math.min(row.place.top, place.top), bottom: Math.max(row.place.bottom, place.bottom) };
    if (p) { row.reads.push(p); if (!near) row.whole++; } else if (half) row.cut.push(half);
    else row.blind++;
  }
  return rows;
}
/**
 * Bütün ekranın okumalarından en az yarısı rakamları kesik gördü: yakından okununca da eksiktir. Komşu satırın yakın okumasına giren kesik satır
 * orada tam görünür (boyunu kıyaslayacak satır yoktur), o okuma sayılmaz
 */
const isCut = (r: Row<unknown>): boolean => r.cut.length > 0 && r.cut.length >= r.whole;

interface Tally<T> { top: T | null; /** Öteki değerler, çok söylenenden aza */ rest: T[]; votes: number; /** En çok söylenen tek */ clear: boolean }
/** Değerlerin oyu; okunamayan (null) oy sayılmaz, tahminle doldurulmuş okumanın oyu yarımdır */
function tally<T extends string | number, P>(reads: readonly P[], pick: (p: P) => T | null | undefined, half: (p: P) => boolean = () => false): Tally<T> {
  const votes = new Map<T, number>();
  for (const p of reads) { const v = pick(p); if (v != null && v !== '') votes.set(v, (votes.get(v) ?? 0) + (half(p) ? 0.5 : 1)); }
  const list = [...votes].sort((a, b) => b[1] - a[1]);
  return { top: list[0]?.[0] ?? null, rest: list.slice(1).map(([v]) => v), votes: list[0]?.[1] ?? 0, clear: list.length < 2 || list[0][1] > list[1][1] };
}

/** Paritenin adı: tanınan ad, yanlış okunmuş olanın önündedir */
const nameIn = (reads: readonly { symbol: string }[]): string => tally(reads.filter((x) => isPair(x.symbol)), (x) => x.symbol).top ?? tally(reads, (x) => x.symbol).top ?? '';
/** Swap'ın silik eksisi bir okumada kaybolabilir; olmayan eksi okunmaz: iki işareti de söylenen tutar eksidir */
const swapOf = (reads: readonly { swap?: number | null }[]): number | null => { const { top, rest } = tally(reads, (x) => x.swap); return top !== null && top > 0 && rest.includes(-top) ? -top : top; };
/** Okumaların ikiye bölündüğü gider yazılmaz: eksik ya da yanlış tutar, bilinmeyenden kötüdür */
const feesOf = (reads: readonly { fees?: number | null }[]): number | null => { const t = tally(reads, (x) => x.fees); return t.clear ? t.top : null; };
/** Lotun noktası bir okumada kaybolabilir, olmayan nokta okunmaz: "15" ile "1.5" söyleniyorsa 1.5'tir */
const lotsOf = (reads: readonly { lots: number | null }[]): Tally<number> => {
  const t = tally(reads, (x) => x.lots);
  const dotted = t.top === null ? undefined : t.rest.find((v) => v % 1 && [10, 100].some((k) => Math.abs(v * k - t.top!) < 1e-6));
  return dotted === undefined ? t : { ...t, top: dotted, clear: true, votes: Math.max(2, t.votes) };
};
const dealKey = (p: ShotPosition) => `${p.type}|${p.entry}|${p.exit}`;
/** Sonu okunamamış sayının ("4120") bir başka okumadaki devamı ("4120.55") */
const longer = (v: number, list: readonly number[]): number => list.find((x) => `${x}`.length > `${v}`.length && `${x}`.startsWith(`${v}`)) ?? v;

/** Açılan kutuyu bir okuma bile tanıdıysa kutudur: tanınmazsa listedeki satırıyla iki ayrı işlem sanılır */
const boxed = (reads: readonly { box?: true }[]): boolean => reads.some((x) => x.box);
/** Açılan kutunun başlığı gölgelidir: paritesi okunamadıysa yakından bakılır */
const unnamed = (x: { box?: true; symbol: string }): boolean => !!x.box && !isPair(x.symbol);

interface Settled { p: ShotPosition; /** Yeniden okunmalı: okumalar ayrı ya da satır tek okumaya dayanıyor */ open: boolean }

function settle({ place, reads: all }: Row<ShotPosition>): Settled {
  // Yönü yazısından okuyan varsa o bilir: işaretten bulunan ters yön, yandaki sütunun eksisinden çıkmıştır
  const written = tally(all.filter((p) => p.named), (p) => p.type).top;
  const facing = written ? all.filter((p) => p.type === written) : all;
  const [entries, exits] = [facing.map((p) => p.entry), facing.map((p) => p.exit)];
  // Sonu kesilmiş sayı, uzunuyla sağlaması tutuyorsa (ya da ikisi de kanıtlanamıyorsa) uzunudur
  const reads = facing.map((p) => { const full = { ...p, entry: longer(p.entry, entries), exit: longer(p.exit, exits) }; return soundness(full) >= soundness(p) && soundness(p) < 2 ? full : p; });
  // Yön, giriş, çıkış, lot ve kâr / zarar birbirini doğrular: sağlaması tutan ve en çok okumanın söylediği takım seçilir
  const deals = tally(reads, dealKey);
  const count = (p: ShotPosition) => reads.filter((x) => dealKey(x) === dealKey(p)).length;
  const [base, ...others] = [...reads].sort((a, b) => soundness(b) - soundness(a) || count(b) - count(a) || +(b.lots !== null) - +(a.lots !== null));
  const rival = others.find((p) => dealKey(p) !== dealKey(base) && soundness(p) === soundness(base));
  const split = !!rival && count(rival) >= count(base);

  const opened = tally(reads, (p) => p.openedAt, (p) => !!p.unsure);
  const closed = tally(reads, (p) => p.closedAt, (p) => !!p.unsure);
  const stop = tally(reads, (p) => p.stop);
  const guessed = reads.every((p) => p.unsure);
  // Yönü ve stopu yalnızca göz ayırır; saati ve fiyatı gerçek fiyat da ayırabilir
  const look = !stop.clear || (split && rival!.type !== base.type);
  const unsure = look ? 'look' : split || !opened.clear || !closed.clear || guessed ? 'price' : null;
  const other = (pick: (p: ShotPosition) => number) => [...new Set(others.map(pick))].filter((v) => v !== pick(base));
  const rivals = { openedAt: opened.rest, closedAt: closed.rest, entry: other((p) => p.entry), exit: other((p) => p.exit) };
  const p: ShotPosition = {
    ...base, place, openedAt: opened.top, closedAt: closed.top ?? base.closedAt, stop: stop.top,
    symbol: nameIn(reads), target: tally(reads, (x) => x.target).top, ticket: tally(reads, (x) => x.ticket).top,
    lots: base.lots ?? tally(reads, (x) => x.lots).top, ...(written ? { named: true } : {}), ...(boxed(reads) ? { box: true as const } : {}),
  };
  if (p.zone === 'mt5') [p.swap, p.fees] = [swapOf(reads), feesOf(reads)];
  else if (base.swap == null) { const paid = reads.find((x) => x.swap != null && dealKey(x) === dealKey(base) && x.lots === p.lots && x.profit === p.profit); if (paid) [p.swap, p.fees] = [paid.swap, paid.fees]; }
  if (base.at) p.at = { open: (reads.find((x) => x.openedAt === p.openedAt) ?? base).at!.open, close: (reads.find((x) => x.closedAt === p.closedAt) ?? base).at!.close };
  const raw = tally(reads.filter((x) => x.symbol === p.symbol), (x) => x.raw).top;
  if (raw) p.raw = raw;
  else delete p.raw;
  delete p.unsure;
  if (unsure) p.unsure = unsure;
  if (Object.values(rivals).some((v) => v.length)) p.rivals = rivals;
  if (count(base) >= 3 && count(base) >= 0.75 * reads.length) p.agreed = true;
  const sound = soundness(p);
  const alone = Math.min(count(base), opened.votes, closed.votes) < 2;
  // Stopu hep yazan ekranda (Atlas) stop okunamadıysa da yakından bakılır
  const bare = p.zone === 'utc' && p.stop === null;
  // MT5 kâr / zararı her satırda yazar: hiçbir okumada yoksa okunamamıştır
  const costs = p.zone === 'mt5' && (p.profit === null || !tally(reads, (x) => x.fees).clear);
  return { p, open: !!unsure || !sound || alone || bare || costs || unnamed(p) || (sound < 2 && deals.votes < 2) };
}

const DAY = 86_400_000;
const time = (stamp: string) => Date.parse(`${stamp}Z`);
/** Aynı saat, başka gün; kapanıştan sonraya düşmüyorsa */
const onDay = (stamp: string, day: string) => `${day}${stamp.slice(10)}`;
/** Bundan uzun açık kalmış görünen işlemin açılış ayı yanlış okunmuştur */
const LONGEST = 40 * DAY;

/**
 * Tablolar tarihe göre dizilidir (The5ers açılışa, ötekiler kapanışa göre): komşularının arasına düşmeyen gün yanlış okunmuştur. Komşu günler
 * aday olarak eklenir, doğrusunu fiyat söyler; söyleyemezse satır işaretli kalır. Açılış da kapanıştan haftalarca önce olamaz, sonra da:
 * günü küçük yazan tablolarda önceki gün aranır, MT5'te satır olduğu gibi kalır ve sorulur (shotTime · momentsOf).
 */
function datedByNeighbours(rows: Settled[]): void {
  const list = [...rows].sort((a, b) => a.p.place.y - b.p.place.y).map((s) => s.p);
  const key = list[0]?.zone === 'tr' ? 'openedAt' : 'closedAt';
  const day = (p: ShotPosition | undefined) => p?.[key]?.slice(0, 10);
  const steps = list.slice(1).map((p, i) => (day(p) && day(list[i]) ? Math.sign(day(p)!.localeCompare(day(list[i])!)) : 0));
  const [down, up] = [steps.filter((s) => s < 0).length, steps.filter((s) => s > 0).length];
  const way = down >= 2 && down >= 2 * up ? -1 : up >= 2 && up >= 2 * down ? 1 : 0;
  const doubt = (p: ShotPosition, key: 'openedAt' | 'closedAt', options: string[]) => {
    p.unsure ??= 'price';
    p.rivals ??= { openedAt: [], closedAt: [], entry: [], exit: [] };
    p.rivals[key] = [...new Set([...options, ...p.rivals[key]])].filter((v) => v !== p[key]);
  };
  list.forEach((p, i) => {
    const [own, before, after] = [p[key], day(list[i - 1]), day(list[i + 1])];
    const between = (d: string) => way * d.localeCompare(before!) >= 0 && way * after!.localeCompare(d) >= 0;
    // Komşular kendi aralarında sıradaysa yanlış olan bu satırdır
    if (way && own && before && after && way * after.localeCompare(before) >= 0 && !between(own.slice(0, 10))) {
      const options = [...(p.rivals?.[key] ?? []), onDay(own, after), onDay(own, before)].filter((v) => between(v.slice(0, 10)));
      // Açılışla kapanış aynı gün okunduysa ikisi birlikte kayar
      const other = key === 'openedAt' ? 'closedAt' : 'openedAt';
      const pair = p[other];
      if (pair && pair.slice(0, 10) === own.slice(0, 10)) {
        const moved = options.map((v) => onDay(pair, v.slice(0, 10)));
        p[other] = moved[0];
        doubt(p, other, [...moved, pair]);
      }
      p[key] = options[0];
      doubt(p, key, [...options, own]);
    }
    if (p.openedAt && (time(p.closedAt) - time(p.openedAt) > LONGEST || (p.openedAt > p.closedAt && p.zone !== 'mt5'))) {
      const same = onDay(p.openedAt, p.closedAt.slice(0, 10));
      const options = [...(p.rivals?.openedAt ?? []), same, onDay(p.openedAt, new Date(time(p.closedAt) - DAY).toISOString().slice(0, 10))].filter((v) => v <= p.closedAt && time(p.closedAt) - time(v) < LONGEST);
      const old = p.openedAt;
      if (options.length) p.openedAt = options[0];
      doubt(p, 'openedAt', [...options, old]);
    }
  });
}

/** Satırlar eşit aralıklıysa aradaki belirgin boşlukta okunamamış bir satır vardır */
function hidden(places: readonly Place[]): Place[] {
  if (places.length < 3) return [];
  const gaps = places.slice(1).map((p, i) => p.y - places[i].y);
  const usual = [...gaps].sort((a, b) => a - b)[gaps.length >> 1];
  return gaps.flatMap((g, i) => {
    if (g < 1.6 * usual || g > 6 * usual) return [];
    const [a, b] = [places[i], places[i + 1]];
    return Array.from({ length: Math.round(g / usual) - 1 }, (_, k) => { const y = a.y + (k + 1) * (g / Math.round(g / usual)); return { y, h: Math.max(a.h, b.h), top: y - usual / 2, bottom: y + usual / 2 }; });
  });
}

/** Tanınmayan tabloda iki okumanın aynı saatleri ve sayıları söylemediği satırlar */
function splitRows(tables: readonly (readonly TableRow[])[]): Place[] {
  const groups: TableRow[][] = [];
  for (const r of tables.flat().sort((a, b) => a.place.y - b.place.y)) {
    const last = groups[groups.length - 1];
    if (last && r.place.y - last[last.length - 1].place.y <= 0.8 * r.place.h) last.push(r);
    else groups.push([r]);
  }
  const alike = (a: TableRow, b: TableRow) => a.type === b.type && a.asset === b.asset && a.stamps.some((s) => b.stamps.some((k) => `${s}` === `${k}`)) && `${a.numbers.map((n) => n[0])}` === `${b.numbers.map((n) => n[0])}`;
  return groups.filter((g) => !g.some((a, i) => g.some((b, k) => k > i && alike(a, b)))).map((g) => g[0].place);
}

/** MT5 işlem ya da emir satırının okumalarından tek satır: her alanda çoğunluk. Yönü, lotu, fiyatı, saati ya da kârı ayrı okunan satır işaretlenir */
function settleLeg({ place, reads }: Row<ShotLeg>): { leg: ShotLeg; open: boolean } {
  const of = <T extends string | number>(pick: (l: ShotLeg) => T | null | undefined) => tally(reads, pick);
  const [side, dir, lots, price, at] = [of((l) => l.side), of((l) => l.dir), lotsOf(reads), of((l) => l.price ?? 0), of((l) => l.at)];
  const vital = [side, dir, lots, price, at];
  const profit = of((l) => l.profit);
  const split = [...vital, profit].some((t) => !t.clear);
  const leg: ShotLeg = {
    ...reads[0], place, side: side.top!, dir: dir.top, lots: lots.top, price: price.top || null, at: at.top!, symbol: nameIn(reads), profit: profit.top, swap: swapOf(reads), fees: feesOf(reads),
    stop: of((l) => l.stop).top, target: of((l) => l.target).top, id: of((l) => l.id).top, order: of((l) => l.order).top, position: of((l) => l.position).top, by: of((l) => l.by).top, level: of((l) => l.level).top,
  };
  if (boxed(reads)) leg.box = true;
  const raw = tally(reads.filter((l) => l.symbol === leg.symbol), (l) => l.raw).top;
  if (raw) leg.raw = raw;
  else delete leg.raw;
  const guessed = reads.every((l) => l.unsure);
  delete leg.unsure;
  if (split || guessed) leg.unsure = true;
  const alone = Math.min(...vital.filter((t) => t.top !== null).map((t) => t.votes)) < 2;
  // Giderde ve seviyede ayrılan okumalar da yakından bakılınca çoğunluk bulur
  const unclear = [of((l) => l.swap), of((l) => l.fees), of((l) => l.stop), of((l) => l.target)].some((t) => !t.clear);
  return { leg, open: split || guessed || alone || unclear || unnamed(leg) || leg.lots === null || (leg.dir === 'out' && leg.profit === null) };
}

/** Okumaların ortak sonucu ve yakından yeniden okunacak satırlar. Aynı satırı okuyamayan tek okuma varsa o satır gürültü olabilir, sayılmaz */
export function voteShots(shots: readonly ShotResult[]): { result: ShotResult; open: Place[] } {
  const view = tally(shots, (s) => s.view).top as Mt5View | null;
  if (view === 'deals' || view === 'orders') return voteLegs(shots, view);
  const all = rowsOf(shots.map((s) => ({ found: s.positions, lost: s.lost, cut: s.cut, near: s.near })));
  const rows = all.filter((r) => !isCut(r));
  const settled = rows.filter((r) => r.reads.length).map(settle);
  // Açılan kutu listenin sırasında durmaz
  datedByNeighbours(settled.filter((s) => !s.p.box));
  const blind = rows.filter((r) => !r.reads.length);
  const positions = settled.map((s) => s.p).sort((x, y) => y.closedAt.localeCompare(x.closedAt));
  const tables = shots.flatMap((s) => s.tables ?? []);
  const lost = blind.filter((r) => r.blind > 1 || shots.length === 1).map((r) => r.place);
  // Kapanmamış pozisyon, iki okumanın da öyle gördüğüdür; bir okumada kapanışı okunduysa kapanmıştır
  const running = rowsOf(shots.map((s) => ({ found: (s.open ?? []).map((place) => ({ place })), lost: s.positions.map((p) => p.place) }))).filter((r) => r.reads.length > r.blind).map((r) => r.place);
  const result: ShotResult = { positions, lost, ...(tables.length && !positions.length ? { tables } : {}), ...(view ? { view } : {}), ...(running.length ? { open: running } : {}), ...halves(all) };
  return { result, open: [...settled.filter((s) => s.open || s.p.unsure).map((s) => s.p.place), ...(result.tables ? splitRows(tables) : []), ...blind.map((r) => r.place), ...hidden(rows.map((r) => r.place))] };
}

const halves = (rows: readonly Row<unknown>[]): Pick<ShotResult, 'cut'> => {
  const cut = rows.filter(isCut).map((r) => r.cut[0]);
  return cut.length ? { cut } : {};
};

function voteLegs(shots: readonly ShotResult[], view: Mt5View): { result: ShotResult; open: Place[] } {
  const all = rowsOf(shots.map((s) => ({ found: (s.legs ?? []).filter((l) => l.view === view), lost: s.lost, cut: s.cut, near: s.near })));
  const rows = all.filter((r) => !isCut(r));
  const settled = rows.filter((r) => r.reads.length).map(settleLeg);
  const blind = rows.filter((r) => !r.reads.length);
  return {
    result: { positions: [], legs: settled.map((s) => s.leg), view, lost: blind.filter((r) => r.blind > 1 || shots.length === 1).map((r) => r.place), ...halves(all) },
    open: [...settled.filter((s) => s.open).map((s) => s.leg.place), ...blind.map((r) => r.place)],
  };
}
