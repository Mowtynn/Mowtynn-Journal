import { useEffect, useRef, useState } from 'react';
import { ImageDown } from 'lucide-react';

const imagesOf = (d: DataTransfer | null) => Array.from(d?.files ?? []).filter((f) => f.type.startsWith('image/'));
/** Sürüklenen şey görüntü mü (yedek dosyası gibi başka dosyalara karışılmaz) */
const hasImage = (e: DragEvent) => Array.from(e.dataTransfer?.items ?? []).some((i) => i.kind === 'file' && i.type.startsWith('image/'));

/**
 * Bilgisayarda görüntü vermenin kısa yolu: sayfanın herhangi bir yerinde Ctrl+V ya da sürükleyip bırakma. Yazı ve link
 * yapıştırmaya karışmaz. Dönen değer, sayfanın üstünde görüntü sürükleniyor mu.
 */
export function useShotInput(onImages: (files: Blob[]) => void): boolean {
  const [over, setOver] = useState(false);
  const latest = useRef(onImages);
  useEffect(() => { latest.current = onImages; });
  useEffect(() => {
    let depth = 0;
    const paste = (e: ClipboardEvent) => {
      const files = imagesOf(e.clipboardData);
      const el = e.target as HTMLElement | null;
      // Tablo programları yazının yanına resmini de koyar: yazı alanında yazı yapıştırılır
      const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName)) && !!e.clipboardData?.getData('text/plain');
      if (!files.length || typing) return;
      e.preventDefault();
      latest.current(files);
    };
    const enter = (e: DragEvent) => { if (hasImage(e)) { depth++; setOver(true); } };
    const leave = (e: DragEvent) => { if (hasImage(e) && --depth <= 0) { depth = 0; setOver(false); } };
    const move = (e: DragEvent) => { if (hasImage(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!hasImage(e)) return;
      e.preventDefault();
      depth = 0;
      setOver(false);
      const files = imagesOf(e.dataTransfer);
      if (files.length) latest.current(files);
    };
    document.addEventListener('paste', paste);
    document.addEventListener('dragenter', enter);
    document.addEventListener('dragleave', leave);
    document.addEventListener('dragover', move);
    document.addEventListener('drop', drop);
    return () => {
      document.removeEventListener('paste', paste);
      document.removeEventListener('dragenter', enter);
      document.removeEventListener('dragleave', leave);
      document.removeEventListener('dragover', move);
      document.removeEventListener('drop', drop);
    };
  }, []);
  return over;
}

/** Görüntü sürüklenirken sayfanın üstüne gelen yumuşak perde */
export const DropVeil = ({ show }: { show: boolean }) => (
  <div aria-hidden={!show} className={`fixed inset-0 z-[4000] grid place-items-center bg-zinc-950/92 pointer-events-none transition-opacity duration-200 ${show ? 'opacity-100' : 'opacity-0'}`}>
    <p className="flex flex-col items-center gap-4 text-lg font-semibold text-zinc-100"><ImageDown size={34} strokeWidth={1.6} className="text-blue-300" /> Görüntüyü Bırak</p>
  </div>
);
