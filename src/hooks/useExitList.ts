import { useEffect, useRef, useState } from 'react';
import { mergeLeaving, type ExitItem } from '../lib/exitList';

/** Satırın kapanış geçişi (index.css: .collapse-y) */
const EXIT_MS = 300;

/**
 * Silinen satır, veri hemen değişse de kapanışını oynatır (`leaving`), sonra listeden düşer. Satırlar `rowMotion` ile çizilir:
 * yükseklik kapanır, alttakiler zıplamadan yukarı gelir.
 */
export function useExitList<T>(items: readonly T[], keyOf: (item: T) => string): ExitItem<T>[] {
  const shown = useRef<ExitItem<T>[] | null>(null);
  const seen = useRef<readonly T[] | null>(null);
  const [, refresh] = useState(0);
  if (seen.current !== items) {
    shown.current = mergeLeaving(shown.current, items, keyOf);
    seen.current = items;
  }
  const list = shown.current ?? [];
  const leaving = list.some((x) => x.leaving);
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(() => {
      shown.current = (shown.current ?? []).filter((x) => !x.leaving);
      refresh((n) => n + 1);
    }, EXIT_MS);
    return () => window.clearTimeout(t);
  }, [leaving, items]);
  return list;
}

/** Satır sarmalayıcısının özellikleri */
export const rowMotion = (x: ExitItem<unknown>) => ({
  className: 'collapse-y',
  'data-open': x.leaving ? undefined : '',
  'data-still': x.still ? '' : undefined,
  inert: x.leaving,
});
