import { useLayoutEffect, useRef, useState } from 'react';

/** Kutunun ölçüsü (px): grafikler SVG'yi kendi genişliğinde çizer, yazı ve çizgi esnemez */
export function useBoxSize<T extends HTMLElement>() {
  const box = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => {
      const [w, h] = [el.clientWidth, el.clientHeight];
      // Sekme gizliyken ölçü 0 gelir: son ölçü kalır, sekmeye dönünce eğri yeniden kurulmaz
      if (w && h) setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { box, size };
}
