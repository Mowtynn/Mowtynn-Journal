/**
 * Yeni sürüm: servis çalışanı yeni dosyaları arka planda indirip devralır, ama açık sayfa eski kodla çalışmayı sürdürür;
 * eskiden yeni sürüm ancak ikinci açılışta görünüyordu. Kullanıcı henüz bir şeye dokunmadıysa sayfa hemen yenilenir;
 * dokunduysa sekmeden ayrılınca yenilenir. Açık bir pencere ya da form varken hiç yenilenmez (bir sonraki ayrılışa kalır).
 */
import { reloadForNewVersion } from './chunkReload';

const CHECK_EVERY = 60 * 60 * 1000;

export function watchAppUpdate(): void {
  const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
  if (!sw) return;
  // Denetleyen yoksa ilk kurulumdur: sayfa zaten en yeni sürüm
  let installed = !!sw.controller;
  let touched = false;
  let waiting = false;
  let checkedAt = Date.now();
  const touch = () => { touched = true; };
  window.addEventListener('pointerdown', touch, { capture: true, passive: true });
  window.addEventListener('keydown', touch, { capture: true });

  const apply = () => {
    if (!waiting || (touched && document.visibilityState === 'visible')) return;
    if (document.querySelector('[role="dialog"], .form-modal[data-open]')) return;
    // Yenileme 30 saniyede en çok bir kez (döngü olmaz); yenilenemezse bir sonraki ayrılışta denenir
    if (reloadForNewVersion()) waiting = false;
  };
  sw.addEventListener('controllerchange', () => {
    if (!installed) {
      installed = true;
      return;
    }
    waiting = true;
    apply();
  });
  document.addEventListener('visibilitychange', () => {
    apply();
    // Günlerce açık kalan sekme: geri dönüldüğünde en çok saatte bir yeni sürüm sorulur
    if (document.visibilityState !== 'visible' || Date.now() - checkedAt < CHECK_EVERY) return;
    checkedAt = Date.now();
    sw.getRegistration().then((r) => r?.update()).catch(() => undefined);
  });
}
