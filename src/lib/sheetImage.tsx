import type { ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { saveBlob, waitForPaint, withExportSafeText } from './download';

/** Tarayıcıların çizebildiği en büyük kenar (px) */
const MAX_CANVAS = 16000;

/** Sayfa tek görsele sığmayacak kadar uzun */
export class SheetTooTall extends Error {}

/**
 * Görsel indirmenin tek yolu (işlem detayı, takvim, rapor). Görsel ekrandaki pencereden değil, bu iş için ekran dışında çizilen
 * sabit genişlikteki sayfadan alınır: indirirken pencere kıpırdamaz, telefondan da bilgisayardan da aynı görsel iner.
 * Sayfalar ekran genişliğine göre değişen sınıf (sm:, lg:) kullanmaz; gerekiyorsa kâğıdın genişliğine bakar (@xl:).
 */
export async function saveSheet(sheet: ReactElement, width: number, filename: string): Promise<void> {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;pointer-events:none';
  const page = document.createElement('div');
  page.className = '@container bg-zinc-950 text-zinc-200';
  page.style.width = `${width}px`;
  host.append(page);
  document.body.append(host);
  const root = createRoot(page);
  try {
    flushSync(() => root.render(sheet));
    await Promise.all(Array.from(page.querySelectorAll('img'), (img) => img.decode().catch(() => {})));
    await waitForPaint();
    const height = page.offsetHeight;
    if (height > MAX_CANVAS) throw new SheetTooTall();
    // Görsel kütüphanesi yalnızca indirme anında yüklenir (açılış paketinde yok)
    const { toBlob } = await import('html-to-image');
    const blob = await withExportSafeText(page, () => toBlob(page, { backgroundColor: '#0B0C10', pixelRatio: Math.min(2, MAX_CANVAS / height) }));
    if (!blob) throw new Error('Görsel oluşmadı');
    await saveBlob(blob, filename);
  } finally {
    root.unmount();
    host.remove();
  }
}
