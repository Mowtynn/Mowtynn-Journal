import toast from 'react-hot-toast';

/**
 * Firebase (Firestore / Storage / Auth) hatalarını kullanıcıya anlaşılır Türkçe mesajla bildirir.
 * Aynı türden hata kısa sürede tekrar gelirse (ör. her snapshot'ta) tek bildirim gösterilir.
 */

const MESSAGES: Record<string, string> = {
  'permission-denied': 'Buluta erişilemedi. Çıkış yapıp yeniden gir. Sürerse Firebase kurallarını kontrol et.',
  'unauthenticated': 'Oturumun kapandı. Verilerin buluta yazılması için yeniden giriş yap.',
  'unavailable': 'Buluta şu an ulaşılamıyor. Değişiklikler cihazda tutuluyor, bağlantı gelince eşitlenecek.',
  'deadline-exceeded': 'Bulut yanıt vermedi. Bağlantı gelince tekrar denenecek.',
  'resource-exhausted': 'Firebase kotası doldu. Bir süre sonra tekrar dene.',
  'invalid-argument': 'Bulut bu kaydı kabul etmedi: not ya da görsel çok büyük olabilir.',
  'failed-precondition': 'Başka bir sekme ya da cihazla çakışma oldu. Sayfayı yenile.',
  'storage/unauthorized': 'Görsel yüklenemedi. En fazla 5 MB olabilir.',
  'storage/quota-exceeded': 'Görsel depolama kotası doldu.',
  'storage/retry-limit-exceeded': 'Görsel yüklenemedi. Bağlantı yavaş ya da kesik.',
  'storage/canceled': 'Görsel yükleme iptal edildi.',
};

const lastShown = new Map<string, number>();
let authErrorsMutedUntil = 0;

/** Çıkış / hesap değişimi sırasında kapanan dinleyicilerin "erişim reddedildi" hataları bildirim göstermez */
export function muteAuthErrors(ms = 5000): void {
  authErrorsMutedUntil = Date.now() + ms;
}
const DEDUPE_MS = 15_000;

/** Hata kodunu (Firestore: "permission-denied", Storage: "storage/unauthorized") ayıklar */
function cloudErrorCode(err: unknown): string {
  const raw = (err as { code?: unknown })?.code;
  if (typeof raw !== 'string') return 'unknown';
  return raw.replace(/^firestore\//, '');
}

/** Kullanıcıya gösterilecek açıklama */
function describeCloudError(err: unknown, fallback = 'Bulut işlemi başarısız oldu.'): string {
  return MESSAGES[cloudErrorCode(err)] ?? fallback;
}

/**
 * Hata kaydı + (gerekirse) bildirim. `context` konsolda nerede olduğunu gösterir.
 * Bağlantı yokluğu (unavailable) çevrimdışı kullanımın doğal hâli olduğu için bildirim göstermez.
 */
export function reportCloudError(context: string, err: unknown, fallback?: string): void {
  console.error(`[cloud] ${context}:`, err);
  const code = cloudErrorCode(err);
  if (code === 'unavailable' || code === 'cancelled') return;
  const now = Date.now();
  if ((code === 'permission-denied' || code === 'unauthenticated') && now < authErrorsMutedUntil) return;
  const prev = lastShown.get(code) ?? 0;
  if (now - prev < DEDUPE_MS) return;
  lastShown.set(code, now);
  toast.error(describeCloudError(err, fallback), { id: `cloud-${code}` });
}

/** Kaydın durumundan sonra eklenen kısa çözüm (kod biliniyorsa) */
const WRITE_ADVICE: Record<string, string> = {
  'permission-denied': 'Çıkış yapıp yeniden gir.',
  'unauthenticated': 'Çıkış yapıp yeniden gir.',
  'resource-exhausted': 'Firebase kotası doldu.',
  'invalid-argument': 'Metin ya da görsel çok büyük olabilir.',
};

/**
 * Az önce yapılan kayıt ya da silme buluta yazılamadı. `outcome` kaydın ne olduğunu söyler ("bu cihazda duruyor",
 * "geri alındı"); tek bildirim gösterilir, tekrarı aynı bildirimin yerine geçer.
 */
export function reportWriteError(context: string, err: unknown, outcome: string): void {
  console.error(`[cloud] ${context}:`, err);
  const code = cloudErrorCode(err);
  if (code === 'cancelled') return;
  if ((code === 'permission-denied' || code === 'unauthenticated') && Date.now() < authErrorsMutedUntil) return;
  toast.error([outcome, WRITE_ADVICE[code]].filter(Boolean).join(' '), { id: `cloud-write-${context}`, duration: 7000 });
}
