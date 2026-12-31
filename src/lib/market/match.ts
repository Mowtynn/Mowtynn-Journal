import { nyInputToTs } from '../tradingTime';
import { HOUR, MIN, type Candle } from './levels';
import { MAX_CHECKS, PRICES_KEPT } from './query';
import { carryFor, contractsFor, type LoadCandles } from './read';
import { fitted, M5 } from './series';
import { marketOf, type MarketSource } from './sources';

/**
 * Ekrandan okunan tablo satırlarının gerçek fiyatla eşlenmesi. Tablonun saat dilimi yazmaz ama doğru dilimde her işlemin giriş fiyatı açıldığı
 * dakikanın, çıkış fiyatı kapandığı dakikanın mumunun içindedir. Satırların çoğunu açıklayan tek dilim aranan dilimdir; hangi sayının
 * giriş, hangisinin çıkış olduğu da böyle bulunur.
 */
export interface MatchRow {
  asset: string;
  /** Olası açılış ve kapanış saatleri, ekrandaki haliyle ("YYYY-MM-DDTHH:mm:ss"); gün / ay sırası belli değilse iki tane */
  stamps: [string, string][];
  /** Satırdaki sayıların olası değerleri, soldan sağa */
  numbers: number[][];
}
export interface Matched {
  open: number;
  close: number;
  entry: number;
  exit: number;
  /** Girişin ve çıkışın satırdaki sırası */
  used: [number, number];
  /** Tarihin hangi okunuşu (`stamps` sırası) */
  order: number;
}
export interface MatchResult {
  rows: (Matched | null)[];
  /** Tek bir dilim açıklıyor. Değilse en yaygın dilim alınmıştır, saat kontrol edilmeli */
  sure: boolean;
}

const wallOf = (stamp: string): number => Date.parse(`${stamp}Z`);
type Zone = (wall: number) => number | null;
/** New York'a göre sabit ilerideki sunucu saati: MT5 ve cTrader sunucuları New York'tan 7 saat ileridedir */
const fromNy = (ahead: number): Zone => (wall) => { const ts = nyInputToTs(new Date(wall - ahead * HOUR).toISOString().slice(0, 16)); return ts === null ? null : ts + (wall % MIN); };
const fixed = (h: number): Zone => (wall) => wall - h * HOUR;
/** Denenen dilimler, yaygından seyreğe: sunucu saati, UTC, Türkiye, New York; ardından bütün tam saatler */
const COMMON: readonly Zone[] = [fromNy(7), fixed(0), fixed(3), fromNy(0)];
const ZONES: readonly Zone[] = [...COMMON, ...Array.from({ length: 27 }, (_, i) => fixed(i - 12))];

interface Prices { m5: Candle[]; h1: Candle[]; /** Fiyatın mumdan taşabileceği oran (`MarketSource.stray`) */ slack: number }
async function pricesFor(source: MarketSource, load: LoadCandles, from: number, to: number, now: number): Promise<Prices> {
  const recent = Math.max(from, now - PRICES_KEPT);
  const rate = carryFor(source, load, from, to, now);
  const get = async (step: '5m' | '1h', since: number) => {
    if (since >= to) return [];
    const [own, spot, contracts, rateAt] = await Promise.all([load(source.series, step, since, to), source.spot ? load(source.spot, step, since, to) : null, contractsFor(source, load, step, since, to, now), rate]);
    return fitted(source, own, spot, step === '5m' ? M5 : HOUR, contracts, rateAt);
  };
  // 1 saatlikler yalnızca 5M'nin yetişmediği eski günler için indirilir
  const [m5, h1] = await Promise.all([get('5m', recent), from < recent ? get('1h', from) : []]);
  return { m5, h1, slack: source.stray };
}

/** O anda ya da ondan önce başlayan son mumun sırası; yoksa -1 */
function before(bars: readonly Candle[], t: number): number {
  let lo = -1;
  let hi = bars.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (bars[mid].t <= t) lo = mid; else hi = mid - 1; }
  return lo;
}
/** O anı içine alan mum: 5M, daha eskiyse 1 saatlik */
function barAt({ m5, h1 }: Prices, t: number): Candle | null {
  for (const [bars, ms] of [[m5, M5], [h1, HOUR]] as const) {
    const b = bars[before(bars, t)];
    if (b && t < b.t + ms) return b;
  }
  return null;
}

/** Satırın bu saatlerde tutan okunuşları: açılış mumundaki sayı giriş, kapanış mumundaki çıkış. Soldaki giriş ve ondan sonraki çıkış önce gelir */
function fits(row: MatchRow, prices: Prices, order: number, zone: Zone): Matched[] {
  const [open, close] = row.stamps[order].map((s) => zone(wallOf(s)));
  if (open === null || close === null) return [];
  const [a, b] = [barAt(prices, open), barAt(prices, close)];
  if (!a || !b) return [];
  const { slack } = prices;
  const inside = (bar: Candle) => row.numbers.flatMap((values, i) => { const v = values.find((x) => x >= bar.l * (1 - slack) && x <= bar.h * (1 + slack)); return v === undefined ? [] : [{ i, v }]; });
  const exits = inside(b);
  return inside(a).flatMap(({ i, v }) => exits.filter((x) => x.i !== i).sort((x, y) => +(x.i < i) - +(y.i < i)).map((x) => ({ open, close, entry: v, exit: x.v, used: [i, x.i] as [number, number], order })));
}

/**
 * Stop ya da hedef de kapanış mumunun içinde olabilir; sütunların sırası tablonun her satırında aynıdır, en çok satırı açıklayan sıra
 * doğrudur. Tek satırda sıra bilinmez, ilk uyan alınır.
 */
function settle(list: readonly Matched[][], rows: readonly MatchRow[]): { rows: (Matched | null)[]; open: boolean } {
  const votes = new Map<string, number>();
  const key = (m: Matched, i: number) => `${m.used}/${rows[i].numbers.length}`;
  list.forEach((fit, i) => fit.forEach((m) => votes.set(key(m, i), (votes.get(key(m, i)) ?? 0) + 1)));
  let open = false;
  const out = list.map((fit, i) => {
    const [best, next] = [...fit].sort((a, b) => votes.get(key(b, i))! - votes.get(key(a, i))!);
    if (best && next && next.exit !== best.exit && votes.get(key(next, i)) === votes.get(key(best, i))) open = true;
    return best ?? null;
  });
  return { rows: out, open };
}

/** Satırların paritelerinin fiyatları; en uzak saat dilimleri de içeride kalır */
async function pricesOfRows(rows: readonly { asset: string; walls: number[] }[], load: LoadCandles, now: number): Promise<(Prices | null)[]> {
  const names = rows.map((r) => marketOf(r.asset)?.name ?? null);
  const prices = new Map<string | null, Prices>();
  await Promise.all([...new Set(names)].map(async (name) => {
    const walls = name ? rows.filter((_, i) => names[i] === name).flatMap((r) => r.walls).filter((t) => t < now + 15 * HOUR) : [];
    if (walls.length) prices.set(name, await pricesFor(marketOf(name)!.source, load, Math.min(...walls) - 15 * HOUR, Math.min(now, Math.max(...walls) + 13 * HOUR), now));
  }));
  return names.map((name) => prices.get(name) ?? null);
}

/** Tabloyu açıklayan dilim ve satırların gerçek hali. Fiyatı bilinmeyen paritenin satırı null kalır */
export async function matchRows(rows: readonly MatchRow[], load: LoadCandles, now: number): Promise<MatchResult> {
  const markets = rows.map((r) => marketOf(r.asset));
  const prices = await pricesOfRows(rows.map((r) => ({ asset: r.asset, walls: r.stamps.flat().map(wallOf) })), load, now);
  const orders = Math.max(...rows.map((r) => r.stamps.length), 1);
  const seen = new Set<string>();
  const tries: { score: number; common: boolean; list: Matched[][] }[] = [];
  for (let order = 0; order < orders; order++) for (const [z, zone] of ZONES.entries()) {
    // Bu tabloda aynı anları veren dilimler birdir (kışın sunucu saati UTC+2'dir)
    const key = rows.map((r) => (r.stamps[order] ?? r.stamps[0]).map((s) => zone(wallOf(s))).join()).join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    const list = rows.map((r, i) => { const p = prices[i]; return p ? fits(r, p, Math.min(order, r.stamps.length - 1), zone) : []; });
    tries.push({ score: list.filter((x) => x.length).length, common: z < COMMON.length, list });
  }
  tries.sort((a, b) => b.score - a.score);
  const priced = rows.filter((_, i) => markets[i]).length;
  const [best, second] = tries;
  const none = { rows: rows.map(() => null), sure: false };
  if (!best || best.score < Math.max(1, priced * 0.4)) return none;
  const tied = best.score === (second?.score ?? 0);
  // Birden çok dilim aynı sayıda satırı açıklıyorsa yaygın olanlardan yalnızca biri alınır, kontrol edilmek üzere
  const usual = tries.filter((t) => t.score === best.score && t.common);
  const pick = !tied ? best : usual.length === 1 ? usual[0] : null;
  if (!pick) return none;
  const done = settle(pick.list, rows);
  return { rows: done.rows, sure: !tied && !done.open };
}

/* ---------- bilinen platformlar ---------- */
/** Ekrandaki saatin dilimi bilinen platformlar: MT5 sunucusu, UTC (Atlas), Türkiye (The5ers) */
export type KnownZone = 'mt5' | 'utc' | 'tr';
const KNOWN: Record<KnownZone, Zone> = { mt5: fromNy(7), utc: fixed(0), tr: fixed(3) };

/** Sınanacak satır: okumaların söylediği saatler ve fiyatlar, en olası önce */
export interface CheckRow { asset: string; opens: string[]; closes: string[]; entries: number[]; exits: number[] }
/** `open`, `close`: o anın mumunun içinde olan [saat, fiyat] sırası; hiçbiri değilse (ya da açılış yazmıyorsa) null */
export interface Checked {
  open: [number, number] | null;
  close: [number, number] | null;
  /** Yalnızca bir ucu sınanabildi (az önce kapanan işlem) */
  half?: boolean;
  at: { open: number | null; close: number | null };
}
export interface CheckResult {
  rows: (Checked | null)[];
  /** Platformun saati beklenen dilimde değil: gerçek anlar `at`'tedir */
  moved: boolean;
}

/** Saniyeler mumun kenarındaysa komşu mum da sayılır: iki kaynağın saati birebir aynı değildir */
const EDGE_MS = 45_000;
const touches = (prices: Prices, t: number, price: number): boolean =>
  [t, t - EDGE_MS, t + EDGE_MS].map((x) => barAt(prices, x)).some((b) => b && price >= b.l * (1 - prices.slack) && price <= b.h * (1 + prices.slack));
/** Kaynağın son fiyatları birkaç dakika geriden gelir: bu kadar yeni an, mumu tamamlanmadıysa sınanamaz */
const LATE = 60 * MIN;
/** Piyasanın en uzun kapalı kaldığı süre (Noel ile birleşen hafta sonu); daha uzun boşluk kaynağın eksiğidir */
const LONGEST_CLOSE = 4 * 24 * HOUR;

/**
 * Okunan işlemler gerçek fiyatla sınanır: giriş fiyatı açıldığı dakikanın, çıkış fiyatı kapandığı dakikanın mumunda mı? Okumalar ayrı
 * söylediyse tutan alınır. Satırların çoğu tutmuyor ama hepsini aynı kayma açıklıyorsa platformun saati başka bir dilimdedir.
 */
export async function checkRows(rows: readonly CheckRow[], zone: KnownZone, load: LoadCandles, now: number): Promise<CheckResult> {
  const prices = await pricesOfRows(rows.map((r) => ({ asset: r.asset, walls: [...r.opens, ...r.closes].map(wallOf) })), load, now);
  const at = (z: Zone, stamp: string) => z(Date.parse(`${stamp}Z`));
  // Aralıkta olup mumu olmayan an piyasanın kapalı olduğu andır; orada da, gelecekte de işlem olamaz
  const covered = ({ m5, h1 }: Prices, t: number) => [m5, h1].some((bars) => {
    const [last, next] = [bars[before(bars, t)], bars[before(bars, t) + 1]];
    return !!last && (next ? next.t - last.t < LONGEST_CLOSE : t > now + LATE || (t < now - LATE && t - last.t < LONGEST_CLOSE));
  });
  /** Bu saatlerin mumu biliniyor mu (sınanabilir mi) */
  const known = (z: Zone, i: number, list: readonly string[]) => !!prices[i] && list.some((s) => { const t = at(z, s); return t !== null && covered(prices[i]!, t); });
  const holds = (z: Zone, i: number, stamp: string, price: number) => { const t = at(z, stamp); return t !== null && touches(prices[i]!, t, price); };
  /** İki ucu da sınanabilen satırlar ve ilk okunuşuyla tutanlar */
  const whole = (z: Zone) => rows.flatMap((r, i) => (known(z, i, r.closes) && (!r.opens.length || known(z, i, r.opens)) ? [{ r, i }] : []));
  const score = (z: Zone) => whole(z).filter(({ r, i }) => holds(z, i, r.closes[0], r.exits[0]) && (!r.opens.length || holds(z, i, r.opens[0], r.entries[0]))).length;
  let pick = KNOWN[zone];
  const total = whole(pick).length;
  if (total >= 3 && score(pick) < total * 0.5) {
    const best = ZONES.map((z) => ({ z, n: score(z) })).sort((a, b) => b.n - a.n)[0];
    if (best.n >= 3 && best.n >= total * 0.7) pick = best.z;
  }
  /** En olası saat ve fiyat önce; ayrı okunanlar arasında ilk tutan. Mumu bilinmiyorsa okunduğu gibi kalır */
  const first = (i: number, stamps: string[], list: number[], fits: (t: number) => boolean): [number, number] | null => {
    if (!known(pick, i, stamps)) return [0, 0];
    const pairs = stamps.flatMap((s, a) => list.map((p, b) => ({ s, p, a, b }))).sort((x, y) => x.a + x.b - (y.a + y.b));
    const hit = pairs.find(({ s, p }) => { const t = at(pick, s); return t !== null && fits(t) && touches(prices[i]!, t, p); });
    return hit ? [hit.a, hit.b] : null;
  };
  return {
    moved: pick !== KNOWN[zone],
    rows: rows.map((r, i) => {
      const seen = [r.closes, r.opens].map((list) => known(pick, i, list));
      if (!seen[0] && !seen[1]) return null;
      const close = first(i, r.closes, r.exits, () => true);
      const end = at(pick, r.closes[close?.[0] ?? 0]);
      const open = r.opens.length ? first(i, r.opens, r.entries, (t) => end === null || t <= end) : null;
      return { open, close, ...(r.opens.length && seen[0] !== seen[1] ? { half: true } : {}), at: { open: r.opens.length ? at(pick, r.opens[open?.[0] ?? 0]) : null, close: end } };
    }),
  };
}

const STAMP = /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d$/;
const stamps = (v: unknown, least: number): v is string[] => Array.isArray(v) && v.length >= least && v.length <= 6 && v.every((s) => typeof s === 'string' && STAMP.test(s) && Number.isFinite(wallOf(s)));
const numbers = (v: unknown): v is number[] => Array.isArray(v) && v.length >= 1 && v.length <= 6 && v.every((n) => typeof n === 'number' && n > 0 && n < 1e7);
/** Sunucuya gelen sınama isteği; biçimi bozuksa null */
export function readCheckRows(body: unknown): { rows: CheckRow[]; zone: KnownZone } | null {
  const { rows, zone } = (body ?? {}) as { rows?: unknown; zone?: unknown };
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_CHECKS || typeof zone !== 'string' || !Object.hasOwn(KNOWN, zone)) return null;
  if (!rows.every((r) => r && typeof r.asset === 'string' && r.asset.length <= 20 && stamps(r.opens, 0) && stamps(r.closes, 1) && numbers(r.entries) && numbers(r.exits))) return null;
  return { zone: zone as KnownZone, rows: rows.map(({ asset, opens, closes, entries, exits }) => ({ asset, opens, closes, entries, exits })) };
}

/** Sunucuya gelen istek; biçimi bozuksa null */
export function readMatchRows(body: unknown): MatchRow[] | null {
  const rows = (body as { rows?: unknown } | null)?.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > 240) return null;
  const ok = rows.every((r) =>
    r && typeof r.asset === 'string' && r.asset.length <= 20
    && Array.isArray(r.stamps) && r.stamps.length >= 1 && r.stamps.length <= 2 && r.stamps.every((s: unknown) => Array.isArray(s) && s.length === 2 && s.every((x) => typeof x === 'string' && STAMP.test(x) && Number.isFinite(wallOf(x))))
    && Array.isArray(r.numbers) && r.numbers.length <= 16 && r.numbers.every((n: unknown) => Array.isArray(n) && n.length <= 6 && n.every((v) => typeof v === 'number' && v > 0 && v < 1e7)));
  return ok ? rows.map(({ asset, stamps, numbers }) => ({ asset, stamps, numbers })) : null;
}
