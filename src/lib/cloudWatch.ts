/**
 * Yeniden deneyen bulut dinleyicisi. Site uzun aradan sonra ilk kez açılınca sunucu dinleyiciyi reddedebilir (oturum henüz
 * tazelenmemiştir) ve Firestore onu bir daha açmaz: sayfa yenilenene kadar başka cihazdaki değişiklikler gelmez.
 * Bu yüzden oturum reddi hemen hata sayılmaz: oturum tazelenir, dinleyici artan aralıklarla yeniden kurulur.
 */
export const RETRY_MS = [800, 3000, 10000];

export const isAuthDenial = (err: unknown): boolean =>
  /(^|\/)(permission-denied|unauthenticated)$/.test(String((err as { code?: unknown } | null)?.code ?? ''));

/**
 * @param open Dinleyiciyi kurar (onSnapshot), kapatma fonksiyonunu döner
 * @param onFail Bütün denemeler bittiğinde ya da başka türden bir hatada bir kez çağrılır
 */
export function watchCloud<S extends { metadata: { fromCache: boolean } }>(
  open: (next: (snap: S) => void, fail: (err: unknown) => void) => () => void,
  onNext: (snap: S) => void,
  onFail: (err: unknown) => void,
  refreshSession: () => Promise<unknown>,
): () => void {
  let stop: () => void = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let attempt = 0;

  const start = () => {
    stop = open(
      (snap) => {
        if (closed) return;
        // Yalnızca sunucudan gelen görüntü başarı sayılır: önbellek görüntüsü reddedilen dinleyicide de gelir
        if (!snap.metadata.fromCache) attempt = 0;
        onNext(snap);
      },
      (err) => {
        if (closed) return;
        if (!isAuthDenial(err) || attempt >= RETRY_MS.length) {
          onFail(err);
          return;
        }
        timer = setTimeout(() => {
          // Bağlantı yoksa tazeleme başarısız olur; dinleyici yine kurulur
          refreshSession()
            .catch(() => undefined)
            .then(() => {
              if (!closed) start();
            });
        }, RETRY_MS[attempt++]);
      },
    );
  };

  start();
  return () => {
    closed = true;
    clearTimeout(timer);
    stop();
  };
}
