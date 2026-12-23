import { useLayoutEffect, useRef, type RefObject } from 'react';

/** Ana sekmelerin kayma payı (index.css: --from) */
const SLIDE = 18;

/**
 * Sayfanın içindeki bölüm değişince (alt sekme, ay, hafta, açılan not, liste sayfası) yeni içerik geldiği yönden kısa bir kaymayla
 * belirir: `index` artınca sağdan, azalınca soldan. Ana sekmelerin hareketiyle aynıdır (index.css: paneIn) ama ana sekme
 * değişirken oynamaz: iki hareket üst üste binmez, içerik yeniden kurulmaz.
 */
export function usePaneMotion<T extends HTMLElement = HTMLDivElement>(index: number, { on = true, slide = SLIDE }: { on?: boolean; slide?: number } = {}): RefObject<T | null> {
  const ref = useRef<T>(null);
  const prev = useRef(index);
  useLayoutEffect(() => {
    const dir = Math.sign(index - prev.current);
    prev.current = index;
    const el = ref.current;
    if (!dir || !on || !el || document.hidden || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const move = el.animate([{ opacity: 0, transform: `translateX(${dir * slide}px)` }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    return () => move.cancel();
  }, [index, on, slide]);
  return ref;
}
