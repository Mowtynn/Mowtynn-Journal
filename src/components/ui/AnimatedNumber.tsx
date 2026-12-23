import { useLayoutEffect, useRef } from 'react';

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);

/**
 * Değer değişince eskisinden yenisine kısa bir sayımla geçer (işlem kaydedilince toplamın büyüdüğü görülür). İlk çizimde 0'dan
 * başlar. Metin doğrudan yazılır, bileşen kare kare yeniden çizilmez. "Hareketi azalt" açıksa değer hemen yazılır.
 */
export function AnimatedNumber({ value, format, className, ms = 650 }: { value: number; format: (v: number) => string; className?: string; ms?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);
  const formatRef = useRef(format);
  formatRef.current = format;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const from = shown.current;
    const put = (v: number) => {
      shown.current = v;
      el.textContent = formatRef.current(v);
    };
    if (from === value || document.hidden || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      put(value);
      return;
    }
    put(from);
    let raf = 0;
    let start = 0;
    const step = (now: number) => {
      if (!start) start = now;
      const t = Math.min(1, (now - start) / ms);
      put(t < 1 ? from + (value - from) * easeOut(t) : value);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    // Sekme arkaya alınırsa kareler durur: değer yarım kalmasın
    const done = window.setTimeout(() => put(value), ms + 400);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(done);
    };
  }, [value, ms]);
  return (
    <span ref={ref} className={className}>
      {format(value)}
    </span>
  );
}
