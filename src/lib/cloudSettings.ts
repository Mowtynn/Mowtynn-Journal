/** Kullanıcının bulut ayar belgesi (settings/{uid}): tanım listeleri, başlıklar, zorunlu alanlar, payout'lar, ad */
import { doc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { cleanForFirestore } from './appStorage';
import { reportCloudError } from './cloudErrors';

export const settingsDoc = (uid: string) => doc(db, 'settings', uid);

/** Ayar belgesine birleştirerek yazar (diğer alanlara dokunmaz) */
export const writeSettings = (uid: string, patch: Record<string, unknown>): Promise<void> =>
  setDoc(settingsDoc(uid), cleanForFirestore({ ...patch, userId: uid }), { merge: true });

/** Arka planda yazar: hata bildirilir, değişiklik cihazda kalır (bağlantı gelince yeniden yazılabilir) */
export const saveSettings = (
  uid: string,
  patch: Record<string, unknown>,
  context = 'ayar kaydı',
  message = 'Tanımlamalar buluta kaydedilemedi; cihazda tutuluyor.',
): void => {
  writeSettings(uid, patch).catch((err) => reportCloudError(context, err, message));
};
