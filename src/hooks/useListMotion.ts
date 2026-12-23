import { useLayoutEffect, useRef, type RefObject } from 'react';

const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const tops = (box: HTMLElement) => {
  const base = box.getBoundingClientRect().top;
  return new Map([...box.querySelectorAll<HTMLElement>('[data-id]')].map((el) => [el.dataset.id!, el.getBoundingClientRect().top - base]));
};

/**
 * İşlem listesi: bir iki satır eklenip silinince kalanlar yeni yerine kayar, yeni satır belirir (yalnızca transform ve saydamlık,
 * tablo yeniden dizilmez). Sıralama, sayfa ya da filtre değişince çok satır birden oynar; o zaman kaydırılmaz.
 * Satırlar `data-id` taşır; `ids` görünen satırların sırası.
 */
export function useListMotion(ref: RefObject<HTMLElement | null>, ids: readonly string[]) {
  const key = ids.join('|');
  const shown = useRef(key);
  const before = useRef<Map<string, number> | null>(null);
  // Çizim sırasında ekranda hâlâ eski liste durur: eski yerler burada ölçülür
  if (shown.current !== key && !before.current && ref.current && !document.hidden) before.current = tops(ref.current);
  useLayoutEffect(() => {
    const from = before.current;
    before.current = null;
    const old = shown.current;
    shown.current = key;
    const box = ref.current;
    if (!from || !box || old === key || reduced()) return;
    const was = new Set(old ? old.split('|') : []);
    const now = new Set(ids);
    const added = ids.filter((id) => !was.has(id)).length;
    const gone = [...was].filter((id) => !now.has(id)).length;
    if (!was.size || added > 2 || gone > 2) return;
    const to = tops(box);
    box.querySelectorAll<HTMLElement>('[data-id]').forEach((el) => {
      const id = el.dataset.id!;
      const a = from.get(id);
      const b = to.get(id)!;
      if (a === undefined) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 60, easing: 'ease-out', fill: 'backwards' });
      else if (Math.abs(a - b) > 1 && Math.abs(a - b) < window.innerHeight) el.animate([{ transform: `translateY(${a - b}px)` }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
