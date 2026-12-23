import { useEffect, useRef, type RefObject } from 'react';

/** Bu kadar aşağı çekilince ya da bu hızla savrulunca pencere kapanır */
const CLOSE_PX = 120;
const CLOSE_SPEED = 0.5; // px / ms

const isPhone = () => window.matchMedia('(max-width: 639px)').matches;
/** Parmağın altındaki, en başında olmayan kaydırma alanı varsa hareket kaydırmadır */
function scrolledAbove(target: Element | null, panel: Element): boolean {
  for (let el = target; el && el !== panel; el = el.parentElement) {
    if (el.scrollTop > 0 && el.scrollHeight > el.clientHeight) return true;
  }
  return false;
}

/**
 * Telefonda alttan gelen pencere aşağı çekilerek kapanır. Tutamaçtan, başlıktan ya da içerik en baştayken herhangi bir yerinden
 * çekilebilir. Parmak gecikmesiz izlenir (yalnızca transform); bırakınca ya yerine oturur ya da kaldığı yerden aşağı iner.
 * `canClose` false dönerse (yarım kalmış form) pencere direnir ve yerine döner.
 */
export function useSheetDrag({ rootRef, panelRef, open, onClose, canClose }: { rootRef: RefObject<HTMLElement | null>; panelRef: RefObject<HTMLElement | null>; open: boolean; onClose: () => void; canClose?: () => boolean }) {
  const cb = useRef({ onClose, canClose });
  cb.current = { onClose, canClose };
  useEffect(() => {
    const root = rootRef.current;
    const panel = panelRef.current;
    if (!open || !root || !panel) return;
    let start: { x: number; y: number; target: Element } | null = null;
    let from = 0;
    let dragging = false;
    let free = true;
    let track: { y: number; t: number }[] = [];

    const put = (px: number) => {
      root.style.setProperty('--drag', `${px}px`);
      root.style.setProperty('--dim', String(Math.max(0.25, 1 - px / Math.max(1, panel.offsetHeight))));
    };
    const release = () => {
      dragging = false;
      start = null;
      root.removeAttribute('data-drag');
      root.style.removeProperty('--drag');
      root.style.removeProperty('--dim');
    };
    const onStart = (e: TouchEvent) => {
      const el = e.target as Element;
      if (e.touches.length !== 1 || !isPhone() || el.closest('[data-no-drag], input, textarea, select, [role="slider"]')) {
        if (dragging) release();
        start = null;
        return;
      }
      start = { x: e.touches[0].clientX, y: e.touches[0].clientY, target: el };
      // Dokunma anı da ölçüye girer: çok kısa savurmada tarayıcı tek hareket bildirebilir
      track = [{ y: start.y, t: e.timeStamp }];
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const { clientX: x, clientY: y } = e.touches[0];
      if (!dragging) {
        const dx = Math.abs(x - start.x);
        const dy = y - start.y;
        if (dy < -6 || (dx > 8 && dx > dy)) {
          start = null;
          return;
        }
        if (dy < 8) return;
        if (scrolledAbove(start.target, panel)) {
          start = null;
          return;
        }
        dragging = true;
        free = cb.current.canClose?.() ?? true;
        from = y;
        root.setAttribute('data-drag', '');
      }
      e.preventDefault();
      const d = Math.max(0, y - from);
      put(free ? d : Math.sqrt(d) * 3.2);
      track.push({ y, t: e.timeStamp });
      if (track.length > 5) track.shift();
    };
    const onEnd = () => {
      if (!dragging) {
        start = null;
        return;
      }
      const last = track[track.length - 1];
      const first = track[0];
      const d = last ? Math.max(0, last.y - from) : 0;
      const speed = last && last.t > first.t ? (last.y - first.y) / (last.t - first.t) : 0;
      const close = free && (d > Math.min(CLOSE_PX, panel.offsetHeight * 0.3) || (speed > CLOSE_SPEED && d > 20));
      if (!close) {
        release();
        return;
      }
      // Kapanış parmağın bıraktığı yerden sürer: --drag, pencere tamamen inince temizlenir
      dragging = false;
      start = null;
      root.removeAttribute('data-drag');
      root.style.removeProperty('--dim');
      cb.current.onClose();
    };
    panel.addEventListener('touchstart', onStart, { passive: true });
    panel.addEventListener('touchmove', onMove, { passive: false });
    panel.addEventListener('touchend', onEnd);
    panel.addEventListener('touchcancel', onEnd);
    return () => {
      panel.removeEventListener('touchstart', onStart);
      panel.removeEventListener('touchmove', onMove);
      panel.removeEventListener('touchend', onEnd);
      panel.removeEventListener('touchcancel', onEnd);
      window.setTimeout(release, 0);
    };
  }, [open, rootRef, panelRef]);
}
