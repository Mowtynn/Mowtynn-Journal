import { useEffect, useRef } from 'react';

/** Açık katmanlar, açılış sırasıyla: Escape yalnızca en üsttekini kapatır */
const layers: object[] = [];

/**
 * Pencere, menü ve pencere içindeki küçük katmanlar (tarih / saat seçici, açılır liste): Escape her basışta yalnızca en
 * üstteki katmanı kapatır. Tuş yakalama aşamasında durdurulur; arkadaki pencereye (ör. yarım doldurulmuş form) ulaşmaz.
 */
export function useEscapeLayer(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const me = {};
    layers.push(me);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || layers[layers.length - 1] !== me) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      layers.splice(layers.indexOf(me), 1);
    };
  }, [open]);
}
