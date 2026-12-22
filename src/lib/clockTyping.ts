/**
 * Klavyeyle saat yazımı ("HH:mm"): kullanıcı yalnızca rakam yazar, iki nokta kendiliğinden gelir.
 * Kayıt biçimi değişmez; burada yalnızca yazılan metin yorumlanır.
 */

/** Yazılan metni alanda gösterilecek biçime getirir: "1320" → "13:20", "9:0" → "9:0", harf ve fazlası atılır */
export function formatClockTyping(raw: string): string {
  const clean = raw.replace(/[.,;\s]/g, ':').replace(/[^\d:]/g, '');
  const colon = clean.indexOf(':');
  // İki noktayı kullanıcı koyduysa saat kısmı tek haneli olabilir (9:05)
  if (colon > 0) {
    const h = clean.slice(0, colon).slice(0, 2);
    const m = clean.slice(colon + 1).replace(/:/g, '').slice(0, 2);
    return `${h}:${m}`;
  }
  const digits = clean.replace(/:/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
}

/** Yazım tamamsa saat ve dakika; değilse null. Üç rakam "H:mm" sayılır (905 → 09:05), tek ya da iki rakam eksiktir. */
export function parseClockTyping(text: string): { h: number; m: number } | null {
  const t = text.trim();
  const own = /^(\d{1,2}):(\d{2})$/.exec(t);
  const digits = t.replace(/\D/g, '');
  const [h, m] = own ? [Number(own[1]), Number(own[2])] : digits.length === 3 ? [Number(digits[0]), Number(digits.slice(1))] : [NaN, NaN];
  return h >= 0 && h < 24 && m >= 0 && m < 60 ? { h, m } : null;
}
