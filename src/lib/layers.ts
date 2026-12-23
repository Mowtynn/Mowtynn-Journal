/**
 * Açık katmanlar (pencere, menü, tarih / saat seçici), açılış sırasıyla. Escape ve telefonun geri tuşu her basışta yalnızca en
 * üsttekini kapatır; arkadaki pencereye (ör. yarım doldurulmuş form) ulaşmaz.
 *
 * Geri tuşu: bir katman açıkken tarayıcı geçmişine tek bir bekçi kaydı konur. Geri basılınca o kayıt harcanır, sayfadan
 * çıkılmaz, üstteki katman kapanır. Katman başka yoldan kapanırsa bekçi kendimiz geri alırız: kullanıcı çıkmak için iki kez
 * basmak zorunda kalmaz. Yalnızca dokunmatik cihazda ve ana ekrana eklenmiş uygulamada çalışır (bilgisayarda geri, geri kalır).
 */
export interface Layer {
  close: () => void;
  /** Pencere değil, sayfa: yalnızca geri tuşu kullanır (başka sekmeden Ana Panel'e dönüş); Escape ve hasLayer görmez */
  page?: boolean;
}

const stack: Layer[] = [];
const top = () => stack.filter((l) => !l.page).pop();
const isBrowser = typeof window !== 'undefined';
const usesBack = () => isBrowser && !!window.matchMedia?.('(pointer: coarse), (display-mode: standalone)').matches;

/** Geçmişte bizim bekçi kaydımız var mı (sayfa o kaydın üstünde yenilenmiş olabilir) */
let guard = isBrowser && !!(window.history.state as { tjGuard?: boolean } | null)?.tjGuard;
/** Kendi geri çağrımızın popstate olayı sayılmaz */
let own = 0;
let timer = 0;

function sync() {
  timer = 0;
  if (stack.length && !guard) {
    if (!usesBack()) return;
    window.history.pushState({ tjGuard: true }, '');
    guard = true;
  } else if (!stack.length && guard) {
    guard = false;
    own++;
    window.history.back();
  }
}
/** Bir katman kapanırken yenisi açılabilir (detay → düzenle): kısa süre beklenir, geçmişe boşuna dokunulmaz */
const schedule = () => {
  if (!isBrowser) return;
  window.clearTimeout(timer);
  timer = window.setTimeout(sync, stack.length ? 0 : 60);
};

export function pushLayer(layer: Layer): () => void {
  stack.push(layer);
  schedule();
  return () => {
    const i = stack.indexOf(layer);
    if (i >= 0) stack.splice(i, 1);
    schedule();
  };
}

/** Açık bir pencere ya da menü var mı */
export const hasLayer = () => !!top();

if (isBrowser) {
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      const layer = top();
      if (!layer) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      layer.close();
    },
    true,
  );
  window.addEventListener('popstate', () => {
    if (own > 0) {
      own--;
      return;
    }
    guard = false;
    (top() ?? stack[stack.length - 1])?.close();
    schedule();
  });
  if (usesBack()) {
    // Bekçi kaydı alınıp verilirken tarayıcı sayfayı eski kaydırma yerine zıplatmasın
    try {
      window.history.scrollRestoration = 'manual';
    } catch {
      /* desteklemeyen tarayıcı */
    }
    schedule();
  }
}
