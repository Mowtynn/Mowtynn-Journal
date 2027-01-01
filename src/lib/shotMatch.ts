import type { CheckResult, CheckRow, KnownZone, MatchResult, MatchRow } from './market/match';
import { MAX_CHECKS } from './market/query';
import { authFetch } from './api';
import { assetByPrice, priceFits } from './shotBasics';
import { acrossZones, gather, halfRows, inOrder } from './shotLegs';
import type { CutRow, ShotLeg } from './shotMt5';
import { tablePositions, type TableRow } from './shotTable';
import type { ShotPosition, ShotResult } from './shotText';
import { instantOf } from './shotTime';
import { voteShots } from './shotVote';

/**
 * Okunan işlemlerin gerçek fiyatla sınanması. Fiyatı sunucu bilir; ona yalnızca parite, saat ve fiyatlar gider, görüntü cihazda kalır.
 */
const post = async <T>(path: string, body: unknown, ms: number): Promise<T> => {
  const res = await authFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`Fiyatla eşlenemedi (${res.status})`);
  return (await res.json()) as T;
};

/** Uyuyan sunucunun açılması da bu sürenin içindedir */
const MATCH_MS = 90_000;
/** Bilinen platformda sınama şart değildir: bu sürede gelmezse satırlar okunduğu gibi listelenir */
const CHECK_MS = 40_000;
/** Okuma sürerken sunucu uyandırılır; sınamaya sıra geldiğinde hazırdır */
export const wakeServer = (): void => void fetch('/api/health').catch(() => {});

/** Tanınmayan platformun tablosu: saat dilimi, giriş ve çıkış gerçek fiyattan bulunur, sonra okumalar oylanır */
async function matchTables(passes: readonly TableRow[][]): Promise<Pick<ShotResult, 'positions' | 'lost'>> {
  // Okumaların aynı söylediği satır bir kez sorulur
  const key = ({ asset, stamps, numbers }: MatchRow) => JSON.stringify({ asset, stamps, numbers });
  const asked = [...new Set(passes.flat().map(key))];
  const { rows, sure } = await post<MatchResult>('/api/market/match', { rows: asked.map((k) => JSON.parse(k) as MatchRow) }, MATCH_MS);
  const found = new Map(asked.map((k, i) => [k, rows[i]]));
  return voteShots(tablePositions(passes, { rows: passes.flat().map((r) => found.get(key(r)) ?? null), sure })).result;
}

const some = <T>(first: T | null, rest: readonly T[] | undefined): T[] => (first === null ? [] : [first, ...(rest ?? [])]).slice(0, 6);
/** Parça parça kapanan pozisyonun çıkışı ortalamadır, o dakikada böyle bir fiyat olmayabilir: son kapanışınki sınanır */
export const checkRow = (p: ShotPosition): CheckRow => ({
  asset: p.symbol && priceFits(p.symbol, p.entry) ? p.symbol : assetByPrice(p.entry), opens: some(p.openedAt, p.rivals?.openedAt), closes: some(p.closedAt, p.rivals?.closedAt), entries: some(p.entry, p.rivals?.entry), exits: some(p.parts?.[p.parts.length - 1].exit ?? p.exit, p.rivals?.exit),
});

/** Sınamanın sonucu satıra işlenir: okumaların ayrı söylediği saat ve fiyatın doğrusu alınır, tutmayan satır işaretlenir */
export function priced(positions: readonly ShotPosition[], { rows, moved }: CheckResult): ShotPosition[] {
  return positions.map((p, i) => {
    const seen = rows[i];
    if (!seen) return p;
    const { opens, closes, entries, exits } = checkRow(p);
    const ok = !!seen.close && (!opens.length || !!seen.open);
    if (!ok) return { ...p, priced: false };
    const out: ShotPosition = seen.half ? { ...p } : { ...p, priced: true };
    [out.closedAt, out.exit] = [closes[seen.close![0]], p.parts ? p.exit : exits[seen.close![1]]];
    if (seen.open) [out.openedAt, out.entry] = [opens[seen.open[0]], entries[seen.open[1]]];
    if (out.unsure === 'price' && !seen.half) delete out.unsure;
    if (moved && seen.at.close !== null) out.at = { open: seen.at.open ?? seen.at.close, close: seen.at.close };
    const wall = (x: ShotPosition) => instantOf(x.closedAt, x.zone) ?? 0;
    if (p.parts) out.parts = p.parts.map((x) => ({ ...x, priced: out.priced, ...(out.at ? { at: { open: out.at.open, close: out.at.close + wall(x) - wall(p) } } : {}) }));
    return out;
  });
}

/** Bilinen platformun satırları; sunucuya ulaşılamazsa okunduğu gibi kalırlar */
async function checked(positions: ShotPosition[], zone: KnownZone): Promise<ShotPosition[]> {
  try {
    return priced(positions, await post<CheckResult>('/api/market/check', { zone, rows: positions.slice(0, MAX_CHECKS).map(checkRow) }, CHECK_MS));
  } catch (e) {
    console.warn('Okunan işlemler fiyatla sınanamadı:', e);
    return positions;
  }
}

/** Seçilen görüntülerin hepsinden çıkanlar */
export interface ShotsRead {
  positions: ShotPosition[];
  /** Kayıtlı bir işlemi açmış olabilecek emirler: ilk stop ve hedef bunlarda yazar */
  orders: ShotLeg[];
  /** Görüntü başına okunamayan satır sayısı */
  lost: number[];
  /** Görüntü başına, kenarda kesik kalan ve tamamı ötekilerde de görünmeyen satırlar */
  cut: CutRow[][];
  /** Kapanışı görünmeyen ya da hâlâ açık pozisyon; girişi görünmeyen kapanış */
  open: number;
  orphans: number;
  /** Görüntülerin hepsi MT5'in Emirler sekmesi: emir tek başına işlem değildir */
  ordersOnly?: boolean;
  /** Tablonun satırları okundu ama hiçbiri fiyatla tutmadı: saat dilimi bulunamadı */
  unmatched?: boolean;
}

/** Okunan görüntüler → fiyatla sınanmış işlemler, her pozisyon bir kez. Aynı platformun görüntüleri tek istekte sınanır */
export async function checkShots(reads: readonly ShotResult[]): Promise<ShotsRead> {
  const { positions: read, orders, open, orphans } = gather(reads);
  const lost = reads.map((r) => r.lost.length);
  const lists: ShotPosition[][] = [];
  let unmatched = false;
  for (const zone of new Set(read.map((p) => p.zone))) {
    const rows = read.filter((p) => p.zone === zone);
    lists.push(zone === 'table' ? rows : await checked(rows, zone));
  }
  for (const [{ tables }, i] of inOrder(reads)) {
    if (!tables?.length) continue;
    try {
      const found = await matchTables(tables);
      lists.push(found.positions.map((p) => ({ ...p, shots: [i] })));
      lost[i] += found.lost.length;
      if (!found.positions.length) unmatched = true;
    } catch (e) {
      // Öteki görüntülerin işlemleri kaybolmaz; bu tablonun satırları okunamamış sayılır
      if (!lists.some((l) => l.length)) throw e;
      lost[i] += tables[0].length;
    }
  }
  return { positions: acrossZones(lists), orders, lost, cut: halfRows(reads), open, orphans, ordersOnly: reads.every((r) => r.view === 'orders'), unmatched };
}
