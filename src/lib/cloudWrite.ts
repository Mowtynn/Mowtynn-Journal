import { isAuthDenial, RETRY_MS } from './cloudWatch';

/**
 * Bulut yazımı. Site uzun aradan sonra açılınca sunucu ilk yazımı "yetki yok" diye reddedebilir (oturum henüz
 * tazelenmemiştir; dinleyicilerde de aynısı olur, bkz. cloudWatch). Reddedilen yazım oturum tazelenip yeniden denenir.
 * Buluta hiç ulaşamamış yeni kayıt da kaybolmaz: `held` içinde kalır, bulut görüntüsü onu cihazdaki listeden silmez ve
 * bir sonraki açılışta yeniden gönderilir.
 *
 * Bağlantı yokken Firestore yazımı kendi sırasında bekletir; burada yalnızca reddedilen yazım ele alınır.
 */
export interface CloudWriter {
  /** Cihazdaki hali geçerli kayıtlar: yazımı sürenler ve buluta ulaşmamış yeniler. Bulut görüntüsü bunları ezmez, silmez */
  readonly held: ReadonlySet<string>;
  /** Kayıt hiç buluta ulaşmadı (yalnızca bu cihazda) */
  isUnsent(id: string): boolean;
  /** Yazımı şu an sürüyor ya da yeniden deneniyor */
  isRunning(id: string): boolean;
  /**
   * `run` kaydın tamamını yazar ve gerekirse yeniden çağrılır. Beklerken aynı kayıt yeniden yazıldıysa eskisi bırakılır
   * (yenisini ezmesin) ve hata sayılmaz. Dönen değer: kayıt buluta ulaştı mı (bırakılan yazımda false).
   */
  write(id: string, run: () => Promise<unknown>, opts?: { isNew?: boolean }): Promise<boolean>;
  /** Kaydı buluttan siler. Buluta hiç ulaşmamış kayıtta silinecek bir şey yoktur: sunucunun reddi hata sayılmaz */
  remove(id: string, run: () => Promise<unknown>): Promise<void>;
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Tek seferlik yazım (toplu yazım gibi): oturum reddinde oturum tazelenir, artan aralıklarla yeniden denenir */
export async function retryDenied(run: () => Promise<unknown>, refreshSession: () => Promise<unknown>, replaced: () => boolean = () => false): Promise<boolean> {
  for (let attempt = 0; ; attempt++) {
    try {
      await run();
      return true;
    } catch (err) {
      if (replaced()) return false;
      if (!isAuthDenial(err) || attempt >= RETRY_MS.length) throw err;
      await wait(RETRY_MS[attempt]);
      if (replaced()) return false;
      // Bağlantı yoksa tazeleme başarısız olur; yazım yine denenir
      await refreshSession().catch(() => undefined);
      if (replaced()) return false;
    }
  }
}

export function createCloudWriter(refreshSession: () => Promise<unknown>): CloudWriter {
  const held = new Set<string>();
  const running = new Map<string, number>();
  const newest = new Map<string, number>();
  const unsent = new Set<string>();
  let seq = 0;

  const settle = (id: string) => {
    if (running.has(id) || unsent.has(id)) held.add(id);
    else held.delete(id);
  };

  const write: CloudWriter['write'] = async (id, run, { isNew = false } = {}) => {
    const me = ++seq;
    newest.set(id, me);
    running.set(id, (running.get(id) ?? 0) + 1);
    if (isNew) unsent.add(id);
    settle(id);
    try {
      return await retryDenied(
        async () => {
          await run();
          unsent.delete(id);
        },
        refreshSession,
        () => newest.get(id) !== me,
      );
    } finally {
      const left = (running.get(id) ?? 1) - 1;
      if (left > 0) running.set(id, left);
      else {
        running.delete(id);
        newest.delete(id);
      }
      settle(id);
    }
  };

  return {
    held,
    isUnsent: (id) => unsent.has(id),
    isRunning: (id) => running.has(id),
    write,
    remove: async (id, run) => {
      if (unsent.has(id) && !running.has(id)) {
        unsent.delete(id);
        settle(id);
        return;
      }
      try {
        await write(id, run);
      } catch (err) {
        if (!unsent.has(id)) throw err;
        unsent.delete(id);
        settle(id);
      }
    },
  };
}
