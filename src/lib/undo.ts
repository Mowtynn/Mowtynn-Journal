import { useSyncExternalStore, type ReactNode } from 'react';

/**
 * Geri alma: hemen olan her değişiklik (işlem, not, payout, tanım silme; haftayı işaretleme) onay sormaz, alttaki tek çubuktan
 * birkaç saniye içinde geri alınır. Uygulamada tek çubuk vardır: yeni değişiklik öncekinin yerini alır.
 */
export interface Undo {
  token: number;
  text: ReactNode;
  run: () => void;
}

let current: Undo | null = null;
let last = 0;
const subs = new Set<() => void>();
const set = (u: Undo | null) => {
  current = u;
  subs.forEach((f) => f());
};

/** Çubuğu açar; dönen numara, aynı çubuk hâlâ açıksa art arda silinenleri birleştirmek için */
export function offerUndo(text: ReactNode, run: () => void): number {
  last += 1;
  set({ token: last, text, run });
  return last;
}
export const isUndoOpen = (token: number) => current?.token === token;
export const closeUndo = (token?: number) => {
  if (current && (token === undefined || current.token === token)) set(null);
};

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
export const useUndo = () => useSyncExternalStore(subscribe, () => current, () => null);
