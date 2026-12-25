import type { Trade, TradeFill } from '../types';
import { canonicalAsset, entryTimestamp, entryRank, nyDateKey, nyInputToTs, toNyInput, trInput } from './tradingTime';
import { sessionForEntry } from './sessions';
import { roundR, statusOfR } from './tradeModel';
import { isConsistent, resultR, SYMBOL, type ShotPosition, type ShotZone } from './shotText';

/** Ekran görüntüsünden okunan pozisyonların journal kaydına çevrilmesi. Saf fonksiyonlar. */

/** MT5 sunucusu New York'tan 7 saat ileridedir (günlük mum New York 17:00'de kapanır) */
const SERVER_AHEAD_H = 7;

/** Ekrandaki saat → gerçek an */
function toTs(stamp: string, zone: ShotZone): number | null {
  const wall = Date.parse(`${stamp}Z`);
  if (!Number.isFinite(wall)) return null;
  if (zone === 'utc') return wall;
  // Türkiye yıl boyu UTC+3
  if (zone === 'tr') return wall - 3 * 3_600_000;
  return nyInputToTs(new Date(wall - SERVER_AHEAD_H * 3_600_000).toISOString().slice(0, 16));
}

/** Parite ekranda görünmüyorsa (yana kaydırılmış tablo) fiyattan: 2026–27 fiyat bantları, birbirine karışmayan pariteler */
const BANDS: [string, number, number][] = [
  ['EURUSD', 0.95, 1.24], ['GBPUSD', 1.24, 1.5], ['USDCHF', 0.75, 0.92], ['AUDUSD', 0.6, 0.75], ['USDJPY', 120, 190], ['XAGUSD', 20, 95],
  ['XAUUSD', 2200, 5600], ['SPX500', 5600, 9000], ['NAS100', 17000, 40000],
];
const assetByPrice = (price: number): string => BANDS.find(([, lo, hi]) => price >= lo && price < hi)?.[0] ?? '';

/** Birkaç harfi yanlış okunan parite, tanımlı pariteye oturtulur ("XAUUS0" → "XAUUSD") */
function matchAsset(raw: string, names: readonly string[]): string {
  const exact = names.find((n) => raw === n) ?? names.find((n) => n.length >= 5 && raw.startsWith(n));
  if (exact || raw.length < 6 || SYMBOL.test(raw)) return exact ?? raw;
  const off = (n: string) => (n.length === raw.length ? [...n].filter((c, i) => c !== raw[i]).length : 9);
  return names.find((n) => off(n) === 1) ?? raw;
}

export interface ShotDraft {
  /** Liste anahtarı */
  key: string;
  trade: Partial<Trade> & { asset: string; type: Trade['type']; createdAt: number };
  fill: TradeFill;
  /** Stoptan hesaplanan sonuç; stop ekranda yoksa ya da taşınmışsa null (elle yazılır) */
  r: number | null;
  /** Rakamlar kâr / zararla tutmuyor: kaydetmeden önce bakılmalı */
  suspect: boolean;
  /** Journal'da zaten olan aynı işlem */
  existing: Trade | null;
}

/** Elle girilmiş işlemde saat birkaç dakika farklı yazılmış olabilir; iki hesapta birden açılan işlemde saatler neredeyse aynıdır */
const SAME_ENTRY_MIN = 10;
const SAME_ACCOUNTS_MIN = 2;
/** Saati girilmemiş eski işlem sonucundan tanınır: elle yazılan R bu kadar farklı olabilir */
const SAME_RESULT_R = 0.3;

type Read = Omit<ShotDraft, 'existing' | 'key'>;
const dayGap = (a: number, b: number) => Math.abs(Date.parse(nyDateKey(a)) - Date.parse(nyDateKey(b))) / 86_400_000;

/** Journal'daki aynı işlem: işlem numarasından, yoksa parite, yön, gün ve giriş saatinden */
function findExisting(d: Read, trades: readonly Trade[]): Trade | null {
  const rank = entryRank(d.trade.entryNy);
  const same = trades.filter((t) => canonicalAsset(t.asset) === d.trade.asset && t.type === d.trade.type);
  const byNumber = d.fill.ticket ? same.find((t) => t.fill?.ticket === d.fill.ticket) : undefined;
  if (byNumber) return byNumber;
  return same.find((t) => {
    if (dayGap(t.createdAt, d.trade.createdAt)) return false;
    const other = entryRank(t.entryNy);
    return rank !== null && other !== null && Math.abs(rank - other) <= (d.fill.ticket && t.fill?.ticket ? SAME_ACCOUNTS_MIN : SAME_ENTRY_MIN);
  }) ?? null;
}

/**
 * Giriş saatinin sorulmadığı dönemin (23 Aralık 2026 öncesi) işlemleri: aynı gün, aynı parite ve yön, sonucu en yakın olan. Gece açılan
 * işlem bir gün farkla yazılmış olabilir. Her kayıt en çok bir satırla eşleşir.
 */
function matchClockless(drafts: Read[], trades: readonly Trade[]): Map<Read, Trade> {
  const pairs = drafts.flatMap((d) => trades.flatMap((t) => {
    if (t.entryNy || t.fill || canonicalAsset(t.asset) !== d.trade.asset || t.type !== d.trade.type) return [];
    const days = dayGap(t.createdAt, d.trade.createdAt);
    const moved = (d.fill.exit - d.fill.entry) * (d.trade.type === 'LONG' ? 1 : -1);
    const off = d.r !== null ? Math.abs(d.r - t.rr) : Math.sign(moved) === Math.sign(t.rr) || t.rr === 0 ? SAME_RESULT_R / 2 : Infinity;
    return days <= 1 && off <= SAME_RESULT_R ? [{ d, t, cost: days + off }] : [];
  })).sort((a, b) => a.cost - b.cost);
  const out = new Map<Read, Trade>();
  const used = new Set<string>();
  for (const { d, t } of pairs) {
    if (out.has(d) || used.has(t.id)) continue;
    out.set(d, t);
    used.add(t.id);
  }
  return out;
}

/** İşlemin paritesi; ekranda görünmüyor ve fiyattan da anlaşılmıyorsa boş */
const pairOf = (p: ShotPosition, names: readonly string[]) => matchAsset(canonicalAsset(p.symbol) || assetByPrice(p.entry), names);
/** Paritesi anlaşılmayan satır listeye giremez: "okunamadı" sayılır */
export const unknownPairs = (positions: readonly ShotPosition[]): number => positions.filter((p) => !pairOf(p, [])).length;

/** Pozisyonlar → kaydedilmeye hazır işlemler, yeniden eskiye. Parite, tanımlı listedeki adıyla yazılır ("EURUSD.r" → "EURUSD") */
export function toDrafts(positions: readonly ShotPosition[], trades: readonly Trade[], assets: readonly string[]): ShotDraft[] {
  const names = assets.map((a) => canonicalAsset(a)).filter(Boolean);
  const drafts = positions.flatMap((p) => {
    const closedAt = toTs(p.closedAt, p.zone);
    const openedAt = p.openedAt ? toTs(p.openedAt, p.zone) : null;
    if (closedAt === null) return [];
    const at = openedAt ?? closedAt;
    const asset = pairOf(p, names);
    if (!asset) return [];
    const entryNy = openedAt === null ? undefined : toNyInput(openedAt).slice(11);
    const day = trInput(at).slice(0, 10);
    const createdAt = (entryNy && entryTimestamp(day, entryNy)) || nyInputToTs(trInput(at)) || at;
    const exact = resultR(p);
    const r = exact === null ? null : roundR(exact);
    const base: Read = {
      trade: { asset, type: p.type, createdAt, entryNy, session: sessionForEntry(entryNy) || undefined, ...(r === null ? {} : { rr: r, status: statusOfR(r) }) },
      fill: { entry: p.entry, exit: p.exit, stop: p.stop ?? undefined, target: p.target ?? undefined, openedAt: openedAt ?? undefined, closedAt, ticket: p.ticket ?? undefined },
      r,
      suspect: !isConsistent(p),
    };
    return [{ ...base, key: p.ticket ?? `${asset}-${p.closedAt}-${p.entry}` }];
  });
  // Aynı pozisyon iki görüntüde de varsa bir kez
  const once = [...new Map(drafts.map((d) => [d.key, d])).values()].sort((a, b) => (b.fill.openedAt ?? b.fill.closedAt) - (a.fill.openedAt ?? a.fill.closedAt));
  const found = new Map(once.map((d) => [d, findExisting(d, trades)] as const));
  const old = matchClockless(once.filter((d) => !found.get(d)), trades);
  return once.map((d) => ({ ...d, existing: found.get(d) ?? old.get(d) ?? null }));
}

/** Kayıtlı işleme ekranın bildikleri: gerçek giriş saati ve fiyatlar. İşlemin geri kalanı olduğu gibi durur */
export const fillPatch = (d: ShotDraft): Partial<Trade> | null =>
  d.existing && !d.existing.fill && d.fill.openedAt
    ? { id: d.existing.id, createdAt: d.trade.createdAt, entryNy: d.trade.entryNy, session: d.trade.session ?? d.existing.session, fill: d.fill }
    : null;
