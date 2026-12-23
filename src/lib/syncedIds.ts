/**
 * Buluta ulaştığı bilinen kayıtların kimlikleri (cihazda, koleksiyon başına). Açılışta cihazda olup bulutta olmayan kayıt
 * iki anlama gelebilir: hiç gönderilmemiştir (yüklenir) ya da bu cihaz kapalıyken başka cihazda silinmiştir (geri yüklenmez).
 * İkisi yalnızca bu listeyle ayrılır.
 */
import { onlyStrings, readStoredArray } from './appStorage';

export type RecordCollection = 'trades' | 'notes' | 'journals';
export const SYNCED_KEYS: Record<RecordCollection, string> = {
  trades: 'tj_synced_trades',
  notes: 'tj_synced_notes',
  journals: 'tj_synced_journals',
};

/** Liste hiç tutulmamışsa (bu sürümün ilk açılışı, yeni giriş) boş küme: cihazdaki her kayıt gönderilmemiş sayılır */
export function loadSyncedIds(col: RecordCollection): Set<string> {
  const v = readStoredArray(SYNCED_KEYS[col]);
  return new Set(v ? onlyStrings(v) : []);
}

/** Sunucudan gelen görüntüdeki kimlikler: liste bununla yenilenir (başka cihazda silinenler de listeden düşer) */
export function saveSyncedIds(col: RecordCollection, ids: Iterable<string>): void {
  try {
    const next = JSON.stringify([...ids]);
    if (localStorage.getItem(SYNCED_KEYS[col]) !== next) localStorage.setItem(SYNCED_KEYS[col], next);
  } catch {
    /* depolama kapalı ya da dolu: açılışta yerelde kalan kayıt yeniden gönderilir, veri kaybolmaz */
  }
}

/** Yazımı onaylanan kayıtlar listeye eklenir (bir sonraki görüntü beklenmeden) */
export function markSynced(col: RecordCollection, ...ids: string[]): void {
  const known = loadSyncedIds(col);
  const before = known.size;
  ids.forEach((id) => known.add(id));
  if (known.size !== before) saveSyncedIds(col, known);
}
