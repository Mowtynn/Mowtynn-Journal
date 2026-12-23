import { useSyncExternalStore } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

/**
 * Tarayıcı yükleme iznini sayfa açılırken bir kez bildirir; ayarlar menüsü ise sonradan açılır. Bu yüzden olay modül
 * yüklenir yüklenmez dinlenir ve saklanır, düğme ne zaman çizilirse çizilsin durumu görür.
 */
let prompt: BeforeInstallPromptEvent | null = null;
let installed = false;
let snapshot = { isInstallable: false, isInstalled: false };
const listeners = new Set<() => void>();

const update = () => {
  snapshot = { isInstallable: !!prompt, isInstalled: installed };
  listeners.forEach((l) => l());
};

if (typeof window !== 'undefined') {
  installed = window.matchMedia?.('(display-mode: standalone)').matches || (window.navigator as { standalone?: boolean }).standalone === true;
  snapshot = { isInstallable: false, isInstalled: installed };
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    prompt = e as BeforeInstallPromptEvent;
    update();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    prompt = null;
    update();
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const install = async (): Promise<void> => {
  const event = prompt;
  if (!event) return;
  try {
    await event.prompt();
    const { outcome } = await event.userChoice;
    // İzin tek kullanımlık: kabulde yüklendi sayılır, vazgeçilirse tarayıcı uygun görünce yeniden bildirir
    if (outcome === 'accepted') installed = true;
    prompt = null;
    update();
  } catch (e) {
    console.error('PWA install prompt error:', e);
  }
};

export function usePWAInstall() {
  const state = useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
  const isIOS = typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);
  return { ...state, isIOS, install };
}
