/**
 * Okuma boyutu: Normal ya da Rahat (bütün yazılar ve boşluklar ~%6, küçük etiketler ~%9 büyür).
 * Bu cihazda saklanır; açılışta ilk çizimden önce uygulanır (titreme olmaz).
 */
export type ReadingSize = 'normal' | 'rahat';
const KEY = 'tj.readingSize';

export function getReadingSize(): ReadingSize {
  try {
    return localStorage.getItem(KEY) === 'rahat' ? 'rahat' : 'normal';
  } catch {
    return 'normal';
  }
}

export function applyReadingSize(size: ReadingSize = getReadingSize()): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (size === 'rahat') root.dataset.reading = 'rahat';
  else delete root.dataset.reading;
}

export function setReadingSize(size: ReadingSize): void {
  try {
    if (size === 'rahat') localStorage.setItem(KEY, size);
    else localStorage.removeItem(KEY);
  } catch { /* yok say */ }
  applyReadingSize(size);
}
