import { useEffect } from 'react';

/** Ekran klavyesi en az bu kadar yer kaplar (adres çubuğunun açılıp kapanması sayılmaz) */
const KEYBOARD_MIN = 160;

/** Telefonda ekran klavyesi açıkken <html data-kb>: alt çubuk o sırada gizlenir (index.css), yazıya yer kalır */
export function useKeyboardFlag(on: boolean) {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!on || !vv) return;
    const root = document.documentElement;
    let width = 0;
    let tallest = 0;
    const read = () => {
      if (vv.width !== width) {
        width = vv.width;
        tallest = 0;
      }
      tallest = Math.max(tallest, vv.height);
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName));
      root.toggleAttribute('data-kb', typing && tallest - vv.height > KEYBOARD_MIN);
    };
    read();
    vv.addEventListener('resize', read);
    return () => {
      vv.removeEventListener('resize', read);
      root.removeAttribute('data-kb');
    };
  }, [on]);
}
