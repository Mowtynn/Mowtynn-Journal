import type { Place } from './shotBasics';
import type { TableRow } from './shotTable';
import { soundness, type ShotPosition, type ShotResult } from './shotText';

/**
 * Aynı görüntünün okumalarından tek liste. Her okumada başka bir rakam yanlış çıkabilir; satırlar görüntüdeki yerinden eşlenir ve her
 * alan, okumaların çoğunun söylediğidir. Çoğunluk yoksa satır işaretlenir, öteki değerler saklanır (doğrusunu fiyat söyler). Saf fonksiyonlar.
 */
interface Row { place: Place; reads: ShotPosition[]; /** Satırı görüp çözemeyen okuma sayısı */ blind: number }

function rowsOf(shots: readonly ShotResult[]): Row[] {
  const seen = shots.flatMap((s) => [...s.positions.map((p) => ({ place: p.place, p })), ...s.lost.map((place) => ({ place, p: null }))]).sort((a, b) => a.place.y - b.place.y);
  const rows: Row[] = [];
  for (const { place, p } of seen) {
    let row = rows[rows.length - 1];
    if (!row || place.y - row.place.y > 0.8 * Math.max(place.h, row.place.h)) rows.push(row = { place, reads: [], blind: 0 });
    row.place = { y: place.y, h: place.h, top: Math.min(row.place.top, place.top), bottom: Math.max(row.place.bottom, place.bottom) };
    if (p) row.reads.push(p);
    else row.blind++;
  }
  return rows;
}

interface Tally<T> { top: T | null; /** Öteki değerler, çok söylenenden aza */ rest: T[]; votes: number; /** En çok söylenen tek */ clear: boolean }
/** Değerlerin oyu; okunamayan (null) oy sayılmaz, tahminle doldurulmuş okumanın oyu yarımdır */
function tally<T extends string | number>(reads: readonly ShotPosition[], pick: (p: ShotPosition) => T | null, half: (p: ShotPosition) => boolean = () => false): Tally<T> {
  const votes = new Map<T, number>();
  for (const p of reads) { const v = pick(p); if (v !== null && v !== '') votes.set(v, (votes.get(v) ?? 0) + (half(p) ? 0.5 : 1)); }
  const list = [...votes].sort((a, b) => b[1] - a[1]);
  return { top: list[0]?.[0] ?? null, rest: list.slice(1).map(([v]) => v), votes: list[0]?.[1] ?? 0, clear: list.length < 2 || list[0][1] > list[1][1] };
}

const dealKey = (p: ShotPosition) => `${p.type}|${p.entry}|${p.exit}`;
/** Sonu okunamamış sayının ("4120") bir başka okumadaki devamı ("4120.55") */
const longer = (v: number, list: readonly number[]): number => list.find((x) => `${x}`.length > `${v}`.length && `${x}`.startsWith(`${v}`)) ?? v;

interface Settled { p: ShotPosition; /** Yeniden okunmalı: okumalar ayrı ya da satır tek okumaya dayanıyor */ open: boolean }

function settle({ place, reads: all }: Row): Settled {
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
    symbol: tally(reads, (x) => x.symbol).top ?? '', target: tally(reads, (x) => x.target).top, ticket: tally(reads, (x) => x.ticket).top,
    lots: base.lots ?? tally(reads, (x) => x.lots).top, ...(written ? { named: true } : {}),
  };
  if (base.at) p.at = { open: (reads.find((x) => x.openedAt === p.openedAt) ?? base).at!.open, close: (reads.find((x) => x.closedAt === p.closedAt) ?? base).at!.close };
  delete p.unsure;
  if (unsure) p.unsure = unsure;
  if (Object.values(rivals).some((v) => v.length)) p.rivals = rivals;
  if (count(base) >= 3 && count(base) >= 0.75 * reads.length) p.agreed = true;
  const sound = soundness(p);
  const alone = Math.min(count(base), opened.votes, closed.votes) < 2;
  // Stopu hep yazan ekranda (Atlas) stop okunamadıysa da yakından bakılır
  const bare = p.zone === 'utc' && p.stop === null;
  return { p, open: !!unsure || !sound || alone || bare || (sound < 2 && deals.votes < 2) };
}

const DAY = 86_400_000;
const time = (stamp: string) => Date.parse(`${stamp}Z`);
/** Aynı saat, başka gün; kapanıştan sonraya düşmüyorsa */
const onDay = (stamp: string, day: string) => `${day}${stamp.slice(10)}`;
/** Bundan uzun açık kalmış görünen işlemin açılış ayı yanlış okunmuştur */
const LONGEST = 40 * DAY;

/**
 * Tablolar tarihe göre dizilidir (The5ers açılışa, ötekiler kapanışa göre): komşularının arasına düşmeyen gün yanlış okunmuştur. Komşu günler
 * aday olarak eklenir, doğrusunu fiyat söyler; söyleyemezse satır işaretli kalır. Açılış da kapanıştan haftalarca önce olamaz.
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
    if (p.openedAt && (time(p.closedAt) - time(p.openedAt) > LONGEST || p.openedAt > p.closedAt)) {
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

/** Okumaların ortak sonucu ve yakından yeniden okunacak satırlar. Aynı satırı okuyamayan tek okuma varsa o satır gürültü olabilir, sayılmaz */
export function voteShots(shots: readonly ShotResult[]): { result: ShotResult; open: Place[] } {
  const rows = rowsOf(shots);
  const settled = rows.filter((r) => r.reads.length).map(settle);
  datedByNeighbours(settled);
  const blind = rows.filter((r) => !r.reads.length);
  const positions = settled.map((s) => s.p).sort((x, y) => y.closedAt.localeCompare(x.closedAt));
  const tables = shots.flatMap((s) => s.tables ?? []);
  const lost = blind.filter((r) => r.blind > 1 || shots.length === 1).map((r) => r.place);
  const result: ShotResult = tables.length && !positions.length ? { positions, lost, tables } : { positions, lost };
  return { result, open: [...settled.filter((s) => s.open || s.p.unsure).map((s) => s.p.place), ...(result.tables ? splitRows(tables) : []), ...blind.map((r) => r.place), ...hidden(rows.map((r) => r.place))] };
}
