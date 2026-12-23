import { useEffect } from 'react';

let locks = 0;
let prevHtmlOverflow = '';
let prevBodyPaddingRight = '';

/** Kilit, kapanış geçişi (index.css: .dlg) bittikten sonra açılır */
const RELEASE_MS = 300;

/**
 * Pencere açıkken arka plan kaydırmasını kilitler.
 * - Sayaç sayesinde üst üste açılan pencereler sorunsuz çalışır.
 * - <body> kaydırma kabı yapılmaz: üst çubuk (sticky) pencere açıkken de yerinde kalır.
 * - Kaydırma çubuğu kaybolunca sayfa genişleyip içerik kaymasın: `scrollbar-gutter: stable` (index.css) yoksa çubuk genişliği
 *   kadar padding-right ile telafi edilir.
 * - Kilidin açılması bütün sayfayı yeniden dizdirir. Kapanış geçişinin sonuna bırakılır ki pencere takılmadan kapansın; bir
 *   pencereden ötekine geçerken (detay → düzenle) kilit hiç açılmaz.
 */
export function useBodyScrollLock(isOpen: boolean = true) {
  useEffect(() => {
    if (!isOpen) return;

    locks++;
    if (locks === 1) {
      const html = document.documentElement;
      const body = document.body;

      prevHtmlOverflow = html.style.overflow;
      prevBodyPaddingRight = body.style.paddingRight;

      const supportsGutter =
        typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('scrollbar-gutter: stable');
      const scrollbarWidth = window.innerWidth - html.clientWidth;

      if (!supportsGutter && scrollbarWidth > 0) {
        const current = parseFloat(getComputedStyle(body).paddingRight) || 0;
        body.style.paddingRight = `${current + scrollbarWidth}px`;
      }

      // Yalnızca <html> kilitlenir. <body>'ye overflow verilirse body kendi kaydırma kabı olur ve
      // `position: sticky` üst çubuk kaydırılmış sayfada görünümden kaybolur.
      html.style.overflow = 'hidden';
    }

    return () => {
      window.setTimeout(() => {
        locks--;
        if (locks > 0) return;
        document.documentElement.style.overflow = prevHtmlOverflow;
        document.body.style.paddingRight = prevBodyPaddingRight;
      }, RELEASE_MS);
    };
  }, [isOpen]);
}
