import { useState, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';

let lastQuotaToastAt = 0;
function notifyStorageFull(key: string, err: unknown) {
  console.error(`Failed to save ${key} to localStorage:`, err);
  const now = Date.now();
  if (now - lastQuotaToastAt < 30000) return; // aynı uyarı arka arkaya yığılmasın
  lastQuotaToastAt = now;
  toast.error('Tarayıcı hafızası dolu, değişiklik bu cihaza kaydedilemedi. Google ile girersen veriler bulutta saklanır.');
}

/** Son değişiklikten bu kadar sonra yazılır (art arda gelen değişiklikler tek yazımda birleşir) */
const WRITE_DELAY_MS = 300;
/** Eski biçimden çevrilen kayıt, açılışın işleri bittikten sonra yazılır */
const UPGRADE_DELAY_MS = 4000;

/**
 * State'i localStorage ile eşler. Yazma gecikmeli (debounce) yapılır; sekme kapanırken,
 * gizlenirken veya yenilenirken bekleyen yazma anında tamamlanır, böylece son değişiklik kaybolmaz.
 * Kayıt/silme fonksiyonları kendileri localStorage'a yazmaz; tek yazım noktası burasıdır.
 */
export function useLocalStorageState<T>(
  key: string,
  defaultValue: T,
  /** Depodan okunan değeri güncel modele dönüştürür (eski alanların temizlenmesi vb.) */
  revive: (value: unknown) => T,
) {
  const readRef = useRef(false);
  const [state, setState] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key);
      if (stored) {
        const value = revive(JSON.parse(stored));
        readRef.current = true;
        return value;
      }
    } catch (err) {
      console.error(`Failed to load ${key} from localStorage:`, err);
      // Okunamayan ham veriyi yedekle; sonraki ilk yazma onu geri dönülmez şekilde ezmesin.
      try {
        const raw = localStorage.getItem(key);
        if (raw && !localStorage.getItem(`${key}__corrupt_backup`)) {
          localStorage.setItem(`${key}__corrupt_backup`, raw);
          setTimeout(() => toast.error('Bu cihazdaki verinin bir kısmı okunamadı, kopyası saklandı.'), 0);
        }
      } catch {
        /* yedekleme de başarısızsa yapacak bir şey yok */
      }
    }
    return defaultValue;
  });

  const latestRef = useRef(state);
  latestRef.current = state;
  const dirtyRef = useRef(false);
  const firstRunRef = useRef(true);

  const write = () => {
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    try {
      localStorage.setItem(key, JSON.stringify(latestRef.current));
    } catch (err) {
      notifyStorageFull(key, err);
    }
  };

  useEffect(() => {
    // İlk çizimde değer zaten depodan okundu: yalnızca okunurken eski biçimden çevrildiyse bir kez yeni haliyle yazılır
    if (firstRunRef.current) {
      firstRunRef.current = false;
      if (!readRef.current) return;
      const timer = setTimeout(() => {
        if (JSON.stringify(latestRef.current) === localStorage.getItem(key)) return;
        dirtyRef.current = true;
        write();
      }, UPGRADE_DELAY_MS);
      return () => clearTimeout(timer);
    }
    dirtyRef.current = true;
    const timer = setTimeout(write, WRITE_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, key]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') write();
    };
    window.addEventListener('pagehide', write);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', write);
      document.removeEventListener('visibilitychange', onVisibility);
      write();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return [state, setState] as const;
}
