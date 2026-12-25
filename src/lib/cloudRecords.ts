/** Kayıtların (işlem, not, haftalık değerlendirme) buluta yazılması ve silinmesi. Red ve yeniden deneme kuralları: cloudWrite */
import { deleteDoc, doc, setDoc, updateDoc, type WriteBatch, writeBatch } from 'firebase/firestore';
import { cleanForFirestore } from './appStorage';
import { createCloudWriter, retryDenied } from './cloudWrite';
import { db, refreshSession } from './firebase';
import { markSynced, type RecordCollection } from './syncedIds';

const writer = createCloudWriter(refreshSession);

/** Yazımı süren ya da buluta ulaşmamış kayıtlar: bulut görüntüsü bunların cihazdaki halini değiştirmez */
export const heldRecords: ReadonlySet<string> = writer.held;
/** Kayıt yalnızca bu cihazda (buluta hiç ulaşmadı) */
export const isOnlyOnDevice = (id: string): boolean => writer.isUnsent(id);
export const isBeingWritten = (id: string): boolean => writer.isRunning(id);

/** Kaydın tamamını yazar. Kayıt yazmadan önce hazırlanacaksa (görsel yükleme) fonksiyon verilir */
export async function saveRecord<T extends object>(
  uid: string,
  col: RecordCollection,
  id: string,
  record: T | (() => Promise<T>),
  opts?: { isNew?: boolean },
): Promise<void> {
  const written = await writer.write(
    id,
    async () => {
      const data = typeof record === 'function' ? await record() : record;
      await setDoc(doc(db, col, id), cleanForFirestore({ ...data, id, userId: uid }));
    },
    opts,
  );
  if (written) markSynced(col, id);
}

export const removeRecord = (col: RecordCollection, id: string): Promise<void> => writer.remove(id, () => deleteDoc(doc(db, col, id)));

/** Kayıtların yalnızca verilen alanlarını yazar. Her kayıt ayrı gider: biri reddedilirse (başka cihazda silinmişse) ötekiler etkilenmez */
export const patchRecord = (col: RecordCollection, id: string, patch: object): Promise<boolean> =>
  retryDenied(() => updateDoc(doc(db, col, id), cleanForFirestore({ ...patch })), refreshSession);

/** Toplu yazım, Firestore sınırının altında (400) parçalarla */
export async function batchWrite<T>(items: readonly T[], add: (batch: WriteBatch, item: T) => void): Promise<void> {
  for (let i = 0; i < items.length; i += 400) {
    // Toplu yazım bir kez gönderilebilir: yeniden denemede baştan kurulur
    await retryDenied(() => {
      const batch = writeBatch(db);
      items.slice(i, i + 400).forEach((item) => add(batch, item));
      return batch.commit();
    }, refreshSession);
  }
}
