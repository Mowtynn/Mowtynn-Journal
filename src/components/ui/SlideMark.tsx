import { useLayoutEffect, useRef } from 'react';

/**
 * Seçimin altındaki zemin: kapsayıcının içinde seçili öğenin ([data-on]) yerini ölçer, seçim değişince oraya kayar. İlk çizimde ve
 * gizliyken (kapalı sekme, kapalı pencere) kaymaz, yerinde belirir. Kapsayıcı `position: relative` olmalı.
 */
export function SlideMark({ at, tone, className = '' }: { /** Seçili değer: değişince yeniden ölçülür */ at: string | number | null | undefined; tone?: 'win' | 'loss'; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.parentElement;
    if (!el || !box) return;
    const place = () => {
      const on = box.querySelector<HTMLElement>(':scope > [data-on]');
      if (!on || !on.offsetWidth) {
        el.style.opacity = '0';
        return;
      }
      const jump = el.style.opacity !== '1';
      if (jump) el.style.transition = 'none';
      el.style.width = `${on.offsetWidth}px`;
      el.style.height = `${on.offsetHeight}px`;
      el.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
      el.style.opacity = '1';
      if (jump) {
        void el.offsetWidth;
        el.style.transition = '';
      }
    };
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(place);
    ro.observe(box);
    const on = box.querySelector(':scope > [data-on]');
    if (on) ro.observe(on);
    return () => ro.disconnect();
  }, [at]);
  return <span ref={ref} aria-hidden data-tone={tone} className={`slide-mark ${className}`} style={{ opacity: 0 }} />;
}
