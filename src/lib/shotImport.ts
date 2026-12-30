import type { Trade, TradeFill } from '../types';
import { instrumentKey, instrumentName, pairName } from './market/names';
import { canonicalAsset, entryTimestamp, entryRank, nyDateKey, nyInputToTs, toNyInput, trInput } from './tradingTime';
import { sessionForEntry } from './sessions';
import { roundR, statusOfR } from './tradeModel';
import { assetByPrice, priceFits, SYMBOL } from './shotBasics';
import { isConsistent, resultR, type ShotPosition, type ShotZone } from './shotText';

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

/** Aracın journal'daki adı ("US100.cash" → "NAS100"). Bir harfi yanlış okunan parite de tanımlı pariteye oturtulur ("XAUUS0" → "XAUUSD") */
function matchAsset(raw: string, names: readonly string[]): string {
  const name = pairName(raw, names);
  if (names.includes(name) || instrumentName(raw)) return name;
  const longer = names.find((n) => n.length >= 5 && name.startsWith(n));
  if (longer || name.length < 6 || SYMBOL.test(name)) return longer ?? name;
  const off = (n: string) => (n.length === name.length ? [...n].filter((c, i) => c !== name[i]).length : 9);
  return names.find((n) => off(n) === 1) ?? name;
}

export interface ShotDraft {
  /** Liste anahtarı */
  key: string;
  trade: Partial<Trade> & { asset: string; type: Trade['type']; createdAt: number };
  fill: TradeFill;
  /** Stoptan hesaplanan sonuç; stop ekranda yoksa ya da taşınmışsa null (elle yazılır) */
  r: number | null;
  /** Kaydetmeden önce bakılmalı. `price`: o dakikada bu fiyat yoktu; `read`: rakamlar birbirini ya da kâr / zararı tutmuyor */
  suspect: 'price' | 'read' | null;
  /** Journal'da zaten olan aynı işlem */
  existing: Trade | null;
  /** Aynı günün benzer kaydı, saati başka: elle yanlış yazılmış aynı işlem olabilir. Kendiliğinden düzeltilmez de eklenmez de, sorulur */
  similar: Trade | null;
  /** Aynı fikrin kaç pozisyonu var (iki hesap, parça parça giriş) */
  count: number;
}

type Read = Omit<ShotDraft, 'existing' | 'similar' | 'count'>;

/** Elle girilmiş işlemde saat birkaç dakika farklı yazılmış olabilir */
const SAME_ENTRY_MIN = 10;
/** Saati girilmemiş eski işlem komşu günde aranırken elle yazılan R en çok bu kadar farklı olabilir */
const SAME_RESULT_R = 0.3;

const dayGap = (a: number, b: number) => Math.abs(Date.parse(nyDateKey(a)) - Date.parse(nyDateKey(b))) / 86_400_000;
const within = (a: number, b: number, min: number) => Math.abs(a - b) <= min * 60_000;

/**
 * İki pozisyon aynı fikir mi: aynı anda açık ve ya girişleri 15 dakika içinde (iki hesap, parça parça giriş) ya da birlikte kapatılmış
 * (sonradan ekleme). Biri kapandıktan sonra açılan, yeni bir işlemdir.
 */
function sameIdea(a: TradeFill, b: TradeFill): boolean {
  const closed = within(a.closedAt, b.closedAt, 3);
  if (!a.openedAt || !b.openedAt) return closed;
  const together = a.openedAt < b.closedAt && b.openedAt < a.closedAt;
  return together && (within(a.openedAt, b.openedAt, 15) || (closed && within(a.openedAt, b.openedAt, 90)));
}

/** Fiyat bu orandan az gittiyse (EURUSD'de 1.6 pip) işlem yerinde kapanmıştır */
const FLAT = 1.5e-4;
/** Fiyatın işleme göre gittiği yer: 1 kâr, -1 zarar, 0 yerinde */
const outcome = ({ trade, fill }: Pick<ShotDraft, 'trade' | 'fill'>): number => {
  const move = ((fill.exit - fill.entry) / fill.entry) * (trade.type === 'LONG' ? 1 : -1);
  return Math.abs(move) < FLAT ? 0 : Math.sign(move);
};
/** Stop yazmayan ekranda sonuç önerisi: zarar stoptur, yerinde kapanan breakeven'dır; kazancın kaç R olduğu bilinemez. Elle değiştirilebilir */
export const guessR = (d: Pick<ShotDraft, 'trade' | 'fill' | 'r'>): number | null => (d.r !== null || outcome(d) > 0 ? null : outcome(d));

/** Journal'daki aynı işlem: işlem numarasından, okunmuş fiyatlarından ya da parite, yön, gün ve giriş saatinden */
function findExisting(d: Read, trades: readonly Trade[]): Trade | null {
  const rank = entryRank(d.trade.entryNy);
  const same = trades.filter((t) => instrumentKey(t.asset) === instrumentKey(d.trade.asset) && t.type === d.trade.type);
  const byNumber = d.fill.ticket ? same.find((t) => t.fill?.ticket === d.fill.ticket) : undefined;
  return byNumber ?? same.find((t) => {
    if (t.fill) return sameIdea(t.fill, d.fill);
    const other = entryRank(t.entryNy);
    return !dayGap(t.createdAt, d.trade.createdAt) && rank !== null && other !== null && Math.abs(rank - other) <= SAME_ENTRY_MIN;
  }) ?? null;
}

/** Satırların kayıtlarla eşleşmesi, en yakından başlayarak: her kayıt en çok bir satırındır. `cost` null ise ikisi aynı işlem olamaz */
function pairUp(groups: Read[][], trades: readonly Trade[], cost: (d: Read, t: Trade) => number | null): Map<Read[], Trade> {
  const pairs = groups.flatMap((g) => trades.flatMap((t) => {
    if (instrumentKey(t.asset) !== instrumentKey(g[0].trade.asset) || t.type !== g[0].trade.type) return [];
    const costs = g.flatMap((d) => cost(d, t) ?? []);
    return costs.length ? [{ g, t, cost: Math.min(...costs) }] : [];
  })).sort((a, b) => a.cost - b.cost);
  const out = new Map<Read[], Trade>();
  const used = new Set<string>();
  for (const { g, t } of pairs) {
    if (out.has(g) || used.has(t.id)) continue;
    out.set(g, t);
    used.add(t.id);
  }
  return out;
}

/** Ekrandaki sonucun kayıttakinden farkı (R); ekranda stop yoksa bilinmez */
const resultGap = (d: Read, t: Trade): number => (d.r === null ? SAME_RESULT_R / 2 : Math.abs(d.r - t.rr));
const wonBy = (d: Read): number => (d.r === null ? outcome(d) : Math.sign(d.r));

/**
 * Giriş saatinin sorulmadığı dönemin (23 Aralık 2026 öncesi) işlemi: aynı gün, ikisi de kazanç ya da ikisi de kayıp; birden çoksa R'si en
 * yakın olan. Gece açılan işlem bir gün farkla yazılmış olabilir, o zaman R de tutmalıdır.
 */
const clockless = (d: Read, t: Trade): number | null => {
  if (t.entryNy || t.fill) return null;
  const days = dayGap(t.createdAt, d.trade.createdAt);
  const [off, won] = [resultGap(d, t), wonBy(d)];
  const alike = won === Math.sign(t.rr) || (off <= SAME_RESULT_R && (!won || !t.rr));
  return days > 1 || !alike || (days && off > SAME_RESULT_R) ? null : days * 10 + off;
};

/** Elle girilmiş (fiyatı olmayan) aynı günün aynı sonuçlu işlemi, giriş saati tutmuyor. Sonucu aynıysa saati yakın olan önce gelir */
const looksLike = (d: Read, t: Trade): number | null => {
  const [rank, other] = [entryRank(d.trade.entryNy), entryRank(t.entryNy)];
  const off = resultGap(d, t);
  return t.fill || other === null || dayGap(t.createdAt, d.trade.createdAt) || wonBy(d) !== Math.sign(t.rr) || off > 2 * SAME_RESULT_R ? null : off + Math.abs((rank ?? other) - other) / 1e4;
};

/** İşlemin paritesi; ekranda görünmüyor ve fiyattan da anlaşılmıyorsa boş. Fiyatı o paritenin olamayacak ad yanlış okunmuştur ("CADUSD", 3647) */
const pairOf = (p: ShotPosition, names: readonly string[]) => matchAsset(p.symbol && priceFits(p.symbol, p.entry) ? p.symbol : assetByPrice(p.entry) || p.symbol, names);
/** Paritesi anlaşılmayan satır listeye giremez: "okunamadı" sayılır */
export const unknownPairs = (positions: readonly ShotPosition[]): number => positions.filter((p) => !pairOf(p, [])).length;

/** Aynı pozisyonun iki kapanışı: işlem numarası aynı ya da aynı saniyede aynı fiyattan açılmış. Aynı dakika yetmez */
const samePart = (a: ShotPosition, b: ShotPosition): boolean =>
  a.type === b.type && a.symbol === b.symbol && a.entry === b.entry
  && (a.ticket && b.ticket ? a.ticket === b.ticket : !!a.openedAt && a.openedAt === b.openedAt && !a.openedAt.endsWith(':00'));

/**
 * Parça parça kapanan pozisyon tek satırdır: çıkışı parçaların lotla ağırlıklı ortalaması, kapanışı son parçanınkidir. Lotu görünmeyen ya da
 * sayıları tutmayan satır birleşmez; iki görüntüde de duran satır bir kez sayılır.
 */
export function joinParts(positions: readonly ShotPosition[]): ShotPosition[] {
  const groups: ShotPosition[][] = [];
  for (const p of positions) {
    const whole = !!p.lots && isConsistent(p);
    const g = whole ? groups.find(([q]) => !!q.lots && isConsistent(q) && samePart(q, p)) : undefined;
    if (!g) groups.push([p]);
    else if (!g.some((q) => q.closedAt === p.closedAt && q.exit === p.exit)) g.push(p);
  }
  return groups.map((g) => {
    if (g.length === 1) return g[0];
    const lots = g.reduce((s, p) => s + p.lots!, 0);
    const last = g.reduce((a, b) => (b.closedAt > a.closedAt ? b : a));
    const profit = g.every((p) => p.profit !== null) ? g.reduce((s, p) => s + p.profit!, 0) : null;
    return { ...last, lots, exit: g.reduce((s, p) => s + p.exit * p.lots!, 0) / lots, profit, stop: g.find((p) => p.stop !== null)?.stop ?? null };
  });
}

/** Pozisyonlar → kaydedilmeye hazır işlemler, yeniden eskiye. Parite, tanımlı listedeki adıyla yazılır ("EURUSD.r" → "EURUSD") */
export function toDrafts(positions: readonly ShotPosition[], trades: readonly Trade[], assets: readonly string[]): ShotDraft[] {
  const names = assets.map((a) => canonicalAsset(a)).filter(Boolean);
  const drafts = joinParts(positions).flatMap((p) => {
    const closedAt = p.at?.close ?? toTs(p.closedAt, p.zone);
    const openedAt = p.at?.open ?? (p.openedAt ? toTs(p.openedAt, p.zone) : null);
    if (closedAt === null) return [];
    const at = openedAt ?? closedAt;
    const asset = pairOf(p, names);
    if (!asset) return [];
    const entryNy = openedAt === null ? undefined : toNyInput(openedAt).slice(11);
    const day = trInput(at).slice(0, 10);
    const createdAt = (entryNy && entryTimestamp(day, entryNy)) || nyInputToTs(trInput(at)) || at;
    const exact = resultR(p);
    // Girişe çekilmiş stop, işlemin stopu değildir: saklanmaz, yeri sonuçtan bulunur (lib/market/read)
    const r = exact === null ? null : roundR(exact);
    return [{
      key: p.ticket ?? `${asset}-${p.type}-${p.closedAt}-${p.entry}`,
      trade: { asset, type: p.type, createdAt, entryNy, session: sessionForEntry(entryNy) || undefined, ...(r === null ? {} : { rr: r, status: statusOfR(r) }) },
      fill: { entry: p.entry, exit: p.exit, stop: r === null ? undefined : p.stop ?? undefined, target: p.target ?? undefined, openedAt: openedAt ?? undefined, closedAt, ticket: p.ticket ?? undefined },
      r,
      suspect: p.priced === false ? 'price' : isConsistent(p) ? null : 'read',
    } satisfies Read];
  });
  // Aynı pozisyon iki görüntüde de varsa bir kez; aynı fikrin pozisyonları (iki hesap) tek işlemdir
  const once = [...new Map(drafts.map((d) => [d.key, d])).values()].sort((a, b) => (b.fill.openedAt ?? b.fill.closedAt) - (a.fill.openedAt ?? a.fill.closedAt));
  const groups: Read[][] = [];
  for (const d of once) {
    const g = groups.find((x) => x.some((m) => m.trade.asset === d.trade.asset && m.trade.type === d.trade.type && sameIdea(m.fill, d.fill)));
    if (g) g.push(d);
    else groups.push([d]);
  }
  const found = new Map(groups.map((g) => [g, g.map((d) => findExisting(d, trades)).find(Boolean) ?? null] as const));
  const old = pairUp(groups.filter((g) => !found.get(g)), trades, clockless);
  const taken = new Set([...found.values(), ...old.values()].map((t) => t?.id));
  const near = pairUp(groups.filter((g) => !found.get(g) && !old.has(g)), trades.filter((t) => !taken.has(t.id)), looksLike);
  return groups.map((g) => {
    const existing = found.get(g) ?? old.get(g) ?? null;
    // Sayıları tutan, stopu bilinen (kayıtlı işlemde sonucu en yakın olan) pozisyon; yoksa ilk açılan
    const score = (d: Read) => (d.suspect ? 100 : 0) + (d.r === null ? 50 : existing ? Math.min(20, Math.abs(d.r - existing.rr)) : 0);
    const lead = [...g].reverse().sort((a, b) => score(a) - score(b))[0];
    return { ...lead, existing, similar: near.get(g) ?? null, count: g.length };
  });
}

/** Kayıtlı işleme (benzeriyse saati düzeltilerek) ekranın bildikleri: gerçek giriş saati ve fiyatlar. İşlemin geri kalanı olduğu gibi durur */
export const fillPatch = (d: ShotDraft): Partial<Trade> | null => {
  const t = d.existing ?? d.similar;
  return t && !t.fill && d.fill.openedAt ? { id: t.id, createdAt: d.trade.createdAt, entryNy: d.trade.entryNy, session: d.trade.session ?? t.session, fill: d.fill } : null;
};
