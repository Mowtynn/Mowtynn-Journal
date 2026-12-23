import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useEscapeLayer } from './useEscapeLayer';

/**
 * Bir alana bağlı açılır katman (tarih ve saat seçici). Katman gerçek yüksekliğiyle ölçülür: altta yer yoksa üste açılır,
 * hiçbir ekranda dışarı taşmaz. Dışarı tıklama ve Escape yalnızca katmanı kapatır (arkadaki pencere açık kalır).
 */
export function useAnchoredPopup({
  open,
  close,
  anchorRef,
  popupRef,
  width,
  estimate,
  align = 'left',
}: {
  open: boolean;
  close: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  popupRef: RefObject<HTMLElement | null>;
  width: number;
  /** Katman henüz çizilmemişken kullanılacak yükseklik */
  estimate: number;
  align?: 'left' | 'right';
}) {
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const closeRef = useRef(close);
  closeRef.current = close;

  const place = useCallback(() => {
    const a = anchorRef.current?.getBoundingClientRect();
    if (!a) return;
    const w = Math.min(width, window.innerWidth - 16);
    const h = popupRef.current?.offsetHeight || estimate;
    const below = window.innerHeight - a.bottom - 14;
    const above = a.top - 14;
    const fitsBelow = below >= h;
    const fitsAbove = above >= h;
    let raw = fitsBelow || (!fitsAbove && below >= above) ? a.bottom + 6 : a.top - h - 6;
    let x = align === 'right' ? a.right - w : a.left;
    // Altta da üstte de yer yoksa alanın yanına açılır: yazılan değer katmanın altında kalmaz (telefonda yan yer yok, üstüne açılır)
    if (!fitsBelow && !fitsAbove) {
      const right = a.right + 6;
      const leftSide = a.left - w - 6;
      if (right + w <= window.innerWidth - 8) [x, raw] = [right, a.top];
      else if (leftSide >= 8) [x, raw] = [leftSide, a.top];
    }
    const top = Math.round(Math.max(8, Math.min(raw, window.innerHeight - h - 8)));
    const left = Math.round(Math.max(8, Math.min(x, window.innerWidth - w - 8)));
    setPos((p) => (p && p.top === top && p.left === left && p.width === w ? p : { top, left, width: w }));
  }, [anchorRef, popupRef, width, estimate, align]);

  // İki adımda, ikisi de boyamadan önce: önce tahmini yükseklikle yer bulunur, katman çizilince gerçek yükseklikle düzeltilir
  useLayoutEffect(() => {
    if (open) place();
  }, [open, pos, place]);

  useEscapeLayer(open, close);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (popupRef.current?.contains(t) || anchorRef.current?.contains(t)) return;
      closeRef.current();
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', place, { passive: true });
    window.addEventListener('scroll', place, { capture: true, passive: true });
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place, anchorRef, popupRef]);

  return pos;
}
