import type { MatchResult, MatchRow } from './market/match';
import { tablePositions } from './shotTable';
import type { ShotResult } from './shotText';
import { authFetch } from './api';

/** Uyuyan sunucunun açılması da bu sürenin içindedir */
const TIMEOUT_MS = 90_000;

/** Tanınmayan platformun tablosu: satırlar sunucuda gerçek fiyatla eşlenir. Sunucuya yalnızca parite, saat ve fiyatlar gider */
export async function matchTables(result: ShotResult): Promise<ShotResult> {
  const passes = result.tables;
  if (!passes?.length) return result;
  const rows: MatchRow[] = passes.flat().map(({ asset, stamps, numbers }) => ({ asset, stamps, numbers }));
  const res = await authFetch('/api/market/match', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }), signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Fiyatla eşlenemedi (${res.status})`);
  const matched = (await res.json()) as MatchResult;
  const positions = tablePositions(passes, matched);
  const seen = Math.max(...passes.map((p) => p.length));
  return { positions, skipped: result.skipped + Math.max(0, seen - positions.length), ...(positions.length ? {} : { unmatched: true }) };
}
