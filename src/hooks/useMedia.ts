import { useCallback, useSyncExternalStore } from 'react';

/** Medya sorgusu: yalnızca sonuç değişince yeniden çizer */
export function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (cb: () => void) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

/** Telefon genişliği (Tailwind `sm` altı) */
export const usePhone = () => useMedia('(max-width: 639px)');
