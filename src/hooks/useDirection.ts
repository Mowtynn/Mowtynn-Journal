import { useRef } from 'react';

/** Sekme, ay ya da hafta hangi yöne değişti: 1 sonrakine, -1 öncekine, 0 ilk açılış. Yeni içerik o yönden gelir (index.css: paneIn) */
export function useDirection(index: number): 0 | 1 | -1 {
  const prev = useRef(index);
  const dir = useRef<0 | 1 | -1>(0);
  if (prev.current !== index) {
    dir.current = index > prev.current ? 1 : -1;
    prev.current = index;
  }
  return dir.current;
}
