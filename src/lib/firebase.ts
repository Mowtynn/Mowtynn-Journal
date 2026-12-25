import { initializeApp } from 'firebase/app';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import config from '../../firebase-applet-config.json';

const app = initializeApp(config);

export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
}, config.firestoreDatabaseId);

/**
 * Oturum tek yerde, localStorage'da durur. Sonradan yeri değiştirilmez (`getAuth` + `setPersistence`): öyleyken oturum her açılışta iki
 * depo arasında taşınıyor, sayfa tam o sırada yenilenirse (yeni sürüm gelince olur) kayboluyordu. IndexedDB'de kalmış eski oturum da okunur.
 */
export const auth = initializeAuth(app, {
  persistence: [browserLocalPersistence, indexedDBLocalPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
});
auth.languageCode = 'tr';

/** Oturum anahtarını tazeler; aynı anda gelen istekler tek çağrıyı paylaşır */
let refreshing: Promise<unknown> | null = null;
export const refreshSession = (): Promise<unknown> => {
  refreshing ??= Promise.resolve(auth.currentUser?.getIdToken(true)).finally(() => {
    refreshing = null;
  });
  return refreshing;
};

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account'
});

const isInIframe = () => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
};

const codeOf = (err: unknown) => String((err as { code?: unknown } | null)?.code ?? '');

/** Kullanıcı giriş penceresini kapattı ya da vazgeçti: hata sayılmaz */
export const isLoginCancelled = (err: unknown): boolean =>
  ['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'].includes(codeOf(err));

/**
 * Google girişi, telefonda da açılır pencereyle. Yönlendirmeyle giriş (signInWithRedirect) kullanılmaz: site ile Firebase'in giriş
 * adresi ayrı alan adlarında durduğu için güncel tarayıcılar sonucu siteye geri vermez, oturum açılmadan geri dönülür.
 * Dönen değer: oturum açıldı mı (false: açılır pencere hiç desteklenmiyor, sayfa Google'a gidiyor).
 */
export const loginWithGoogle = async (): Promise<boolean> => {
  try {
    await signInWithPopup(auth, googleProvider);
    return true;
  } catch (err) {
    if (codeOf(err) === 'auth/operation-not-supported-in-this-environment' && !isInIframe()) {
      await signInWithRedirect(auth, googleProvider);
      return false;
    }
    // Kullanıcıya bildirimi giriş penceresi (AuthModal) gösterir
    throw err;
  }
};

export const logout = async () => {
  try {
    await signOut(auth);
  } catch (error) {
    console.error('Logout error:', error);
  }
};
