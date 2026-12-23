import { useLayoutEffect, useRef } from 'react';

const MOVE = { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', pseudoElement: '::before' };

/**
 * Seçimin zemini. Zemin, seçili öğenin ([data-on]) kendi ::before'udur (index.css: .slide-item): kenarları her ekranda ve her
 * yakınlaştırmada öğeyle birebir aynıdır, ölçüm gerekmez. Bu bileşen yalnızca geçişi oynatır: seçim değişince zemin önceki
 * öğenin yerinden ve renginden yenisine kayar; yarıda kesilirse kaldığı yerden sürer. Kapsayıcının doğrudan içine konur.
 */
export function SlideMark({ at }: { /** Seçili değer */ at: string | number | null | undefined }) {
  const ref = useRef<HTMLElement>(null);
  const shown = useRef<HTMLElement | null>(null);
  const move = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const to = ref.current?.parentElement?.querySelector<HTMLElement>(':scope > [data-on]') ?? null;
    const from = shown.current;
    shown.current = to;
    const running = move.current;
    move.current = null;
    if (!from?.isConnected || from === to || !from.offsetWidth || typeof from.animate !== 'function' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      running?.cancel();
      return;
    }
    // Önceki zeminin şu anki yeri (geçiş yarıdaysa arada bir yerdedir)
    const was = getComputedStyle(from, '::before');
    const at = (k: 'top' | 'right' | 'bottom' | 'left') => parseFloat(was[k]) || 0;
    const { backgroundColor, borderTopColor: borderColor } = was;
    const [top, right, bottom, left] = [at('top'), at('right'), at('bottom'), at('left')];
    running?.cancel();
    if (!to) {
      // Seçim kalktı: zemin yerinde solar
      from.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease-out', pseudoElement: '::before' });
      return;
    }
    const start = {
      top: `${from.offsetTop - to.offsetTop + top}px`,
      left: `${from.offsetLeft - to.offsetLeft + left}px`,
      right: `${to.offsetLeft + to.offsetWidth - from.offsetLeft - from.offsetWidth + right}px`,
      bottom: `${to.offsetTop + to.offsetHeight - from.offsetTop - from.offsetHeight + bottom}px`,
      backgroundColor,
      borderColor,
    };
    move.current = to.animate([start, { top: '0px', left: '0px', right: '0px', bottom: '0px' }], MOVE);
  }, [at]);
  return <i ref={ref} hidden />;
}
