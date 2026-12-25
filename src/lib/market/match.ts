import { nyInputToTs } from '../tradingTime';
import { HOUR, type Candle } from './levels';
import { PRICES_KEPT } from './query';
import type { LoadCandles } from './read';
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

const wallOf = (stamp: string): number => Date.parse(`${stamp.slice(0, 16)}Z`);
type Zone = (wall: number) => number | null;
/** New York'a göre sabit ilerideki sunucu saati: MT5 ve cTrader sunucuları New York'tan 7 saat ileridedir */
const fromNy = (ahead: number): Zone => (wall) => nyInputToTs(new Date(wall - ahead * HOUR).toISOString().slice(0, 19));
const fixed = (h: number): Zone => (wall) => wall - h * HOUR;
/** Denenen dilimler, yaygından seyreğe: sunucu saati, UTC, Türkiye, New York; ardından bütün tam saatler */
const COMMON: readonly Zone[] = [fromNy(7), fixed(0), fixed(3), fromNy(0)];
const ZONES: readonly Zone[] = [...COMMON, ...Array.from({ length: 27 }, (_, i) => fixed(i - 12))];

interface Prices { m5: Candle[]; h1: Candle[]; /** Aracı kurumun fiyatı kaynağın mumundan bu kadar taşabilir (oran): dövizde ~2 pip, altında ~2.5 dolar */ slack: number }
async function pricesFor(source: MarketSource, load: LoadCandles, from: number, to: number, now: number): Promise<Prices> {
  const recent = Math.max(from, now - PRICES_KEPT);
  const get = async (step: '5m' | '1h', since: number) => {
    if (since >= to) return [];
    const [own, spot] = await Promise.all([load(source.series, step, since, to), source.spot ? load(source.spot, step, since, to) : null]);
    return fitted(source, own, spot, step === '5m' ? M5 : HOUR);
  };
  const [m5, h1] = await Promise.all([get('5m', recent), get('1h', from)]);
  return { m5, h1, slack: source.carry || source.pip === 1 ? 6e-4 : 2e-4 };
}

/** O anı içine alan mum: 5M, daha eskiyse 1 saatlik */
function barAt({ m5, h1 }: Prices, t: number): Candle | null {
  for (const [bars, ms] of [[m5, M5], [h1, HOUR]] as const) {
    let lo = 0;
    let hi = bars.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (bars[mid].t <= t) lo = mid; else hi = mid - 1; }
    const b = bars[lo];
    if (b && b.t <= t && t < b.t + ms) return b;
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

/** Tabloyu açıklayan dilim ve satırların gerçek hali. Fiyatı bilinmeyen paritenin satırı null kalır */
export async function matchRows(rows: readonly MatchRow[], load: LoadCandles, now: number): Promise<MatchResult> {
  const markets = rows.map((r) => marketOf(r.asset));
  const prices = new Map<string, Prices>();
  await Promise.all([...new Set(markets.flatMap((m) => (m ? [m.name] : [])))].map(async (name) => {
    const walls = rows.filter((_, i) => markets[i]?.name === name).flatMap((r) => r.stamps.flat().map(wallOf)).filter((t) => t < now + 15 * HOUR);
    if (!walls.length) return;
    // En uzak dilimler de içeride kalır
    prices.set(name, await pricesFor(marketOf(name)!.source, load, Math.min(...walls) - 15 * HOUR, Math.min(now, Math.max(...walls) + 13 * HOUR), now));
  }));
  const orders = Math.max(...rows.map((r) => r.stamps.length), 1);
  const seen = new Set<string>();
  const tries: { score: number; common: boolean; list: Matched[][] }[] = [];
  for (let order = 0; order < orders; order++) for (const [z, zone] of ZONES.entries()) {
    // Bu tabloda aynı anları veren dilimler birdir (kışın sunucu saati UTC+2'dir)
    const key = rows.map((r) => (r.stamps[order] ?? r.stamps[0]).map((s) => zone(wallOf(s))).join()).join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    const list = rows.map((r, i) => { const p = markets[i] && prices.get(markets[i]!.name); return p ? fits(r, p, Math.min(order, r.stamps.length - 1), zone) : []; });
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

const STAMP = /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d$/;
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
