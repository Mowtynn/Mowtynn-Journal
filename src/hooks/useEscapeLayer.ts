import { useEffect, useRef } from 'react';

/**
 * Pencere içindeki küçük katmanlar (tarih / saat seçici, açılır liste, menü): Escape yalnızca açık katmanı kapatır.
 * Tuş yakalama aşamasında durdurulur; arkadaki pencereye (ör. yarım doldurulmuş işlem formu) ulaşıp onu kapatmaz.
 */
export function useEscapeLayer(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);
}
