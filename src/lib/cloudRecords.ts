/** Kayıtların (işlem, not, haftalık değerlendirme) buluta yazılması ve silinmesi. Red ve yeniden deneme kuralları: cloudWrite */
import { collection, deleteDoc, doc, getDocsFromServer, limit, query, setDoc, updateDoc, where, type WriteBatch, writeBatch } from 'firebase/firestore';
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

/** Bağlantı gelince ya da bir süre sonra */
const online = () => new Promise<void>((done) => {
  const go = () => { window.removeEventListener('online', go); clearTimeout(timer); done(); };
  const timer = setTimeout(go, 20_000);
  window.addEventListener('online', go);
});

/** Kaydın sunucudaki hali; yoksa ya da bakılamıyorsa null. Bağlantı yokken beklenir */
async function inCloud(uid: string, col: RecordCollection, id: string): Promise<object | null> {
  for (;;) {
    try {
      const found = await getDocsFromServer(query(collection(db, col), where('userId', '==', uid), where('id', '==', id), limit(1)));
      return found.empty ? null : found.docs[0].data();
    } catch (err) {
      if ((err as { code?: string })?.code !== 'unavailable') return null;
      await online();
    }
  }
}

/**
 * Kimliği içeriğinden çıkan yeni kayıt (ekran görüntüsünden eklenen işlem): aynısı başka cihazdan eklenmiş, notu ya da sonucu düzeltilmiş
 * olabilir. Buluttaki hali varsa ezilmez, o döner
 */
export async function createRecord<T extends object>(uid: string, col: RecordCollection, id: string, record: T): Promise<object | null> {
  let there: object | null = null;
  const written = await writer.write(
    id,
    async () => {
      there = await inCloud(uid, col, id);
      if (!there) await setDoc(doc(db, col, id), cleanForFirestore({ ...record, id, userId: uid }));
    },
    { isNew: true },
  );
  if (written) markSynced(col, id);
  return there;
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
