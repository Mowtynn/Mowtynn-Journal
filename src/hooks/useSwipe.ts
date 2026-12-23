import { useRef } from 'react';

/** Parmakla yatay kaydırma: sola 1 (sonraki), sağa -1 (önceki). Dikey kaydırma ve yavaş sürükleme etkilenmez */
export function useSwipe(onSwipe: (dir: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  return {
    onTouchStart: (e: React.TouchEvent) => {
      const p = e.touches[0];
      start.current = e.touches.length === 1 && !(e.target as Element).closest('[data-no-drag]') ? { x: p.clientX, y: p.clientY, t: e.timeStamp } : null;
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const s = start.current;
      start.current = null;
      if (!s) return;
      const p = e.changedTouches[0];
      const dx = p.clientX - s.x;
      if (e.timeStamp - s.t > 600 || Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(p.clientY - s.y) * 1.6) return;
      onSwipe(dx < 0 ? 1 : -1);
    },
  };
}
