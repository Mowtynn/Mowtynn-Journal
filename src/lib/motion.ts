/**
 * Proje genelinde tek hareket sistemi.
 * Hareket "ne değişti" sorusuna cevap verir: pencere aşağıdan yerine oturur, seçim göstergesi seçeneğe kayar, sayı yeni
 * değerine sayar, yeni kayıt bir kez parlar. Kısa (≤260 ms), kısa mesafeli (≤14 px), yaylanmasız; yazılar büyüyüp küçülmez
 * (ölçek değişirse açılış boyunca bulanıklaşır). Kapanış açılıştan hızlıdır. "Hareketi azalt" ayarına uyulur.
 * CSS tarafındaki karşılığı: index.css içindeki --ease-out-expo, .form-modal ve .pane-content-in.
 */
export const EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

export const SPRING = {
  /** Kayan göstergeler (sekme, filtre/segment vurgusu): kritik sönümlü, hedefi aşıp geri sekmez */
  indicator: { type: 'spring', stiffness: 520, damping: 46 },
} as const;

/** Pencere (modal) açılış / kapanışı: bütün pencereler bunu kullanır. Yalnızca saydamlık + kısa kayma (ana iş parçacığını yormaz) */
const EASE_IN: [number, number, number, number] = [0.4, 0, 1, 1];

export const MODAL_BACKDROP = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.2, ease: 'easeOut' } },
  exit: { opacity: 0, transition: { duration: 0.15, ease: EASE_IN } },
} as const;

export const MODAL_PANEL = {
  // Erişilebilirlik: her pencere ekran okuyuculara modal diyalog olarak bildirilir
  role: 'dialog',
  'aria-modal': true,
  initial: { opacity: 0, y: 14 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.26, ease: EASE } },
  exit: { opacity: 0, y: 8, transition: { duration: 0.15, ease: EASE_IN } },
} as const;

/** Açılır menü / popover (tarih seçici, hesap menüsü): pencerenin küçük kardeşi */
export const POPOVER = {
  initial: { opacity: 0, y: -6 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.18, ease: EASE } },
  exit: { opacity: 0, transition: { duration: 0.1, ease: EASE_IN } },
} as const;

/** Yukarı doğru açılan menü (tarih seçicideki saat / dakika menüleri): aynı hareketin aynası */
export const POPOVER_UP = {
  initial: { opacity: 0, y: 4 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.15, ease: EASE } },
  exit: { opacity: 0, transition: { duration: 0.1, ease: EASE_IN } },
} as const;

/** Pencere kapanırken çıkış animasyonu bitene kadar bileşeni bağlı tutar (koşullu mount çıkışı yok etmesin). */
export const MODAL_EXIT_MS = 220;
