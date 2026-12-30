/**
 * Ortak sayı biçimleri — bütün ekranlarda aynı görünüm için tek kaynak.
 * R değeri: işaretli, gereksiz sıfırsız, birim bitişik → "+2R", "+2.1R", "-0.5R", "0R".
 */

/**
 * Ondalığa yuvarlama, hesap makinesindeki gibi: yarım sıfırdan uzağa gider (1.005 → 1.01, −0.125 → −0.13). `toFixed` ve düz
 * `Math.round` sayının ikilik karşılığını yuvarlar ve 1.005'i 1.00 yazar; 20 ya da 40 işlemlik ortalamalarda bu sık olur.
 * Bütün ekranlar ve dosyalar buradan yuvarlar. Eksi sıfır dönmez; geçersiz sayı 0 sayılır.
 */
export const roundTo = (v: number, d = 2): number => {
  if (!Number.isFinite(v)) return 0;
  const m = 10 ** d;
  return (Math.sign(v) * Math.round(Math.abs(v) * m + 1e-9)) / m || 0;
};

/** Sabit ondalık; yuvarlanınca sıfır olan değer işaret taşımaz ("-0.00" yazılmaz). Geçersiz sayı 0 sayılır. */
export const fixed = (v: number, d = 2): string => roundTo(v, d).toFixed(d);

/** Yüzde, Türkçe yazımla: "%92", "%91.7" */
export const formatPct = (v: number, d = 0): string => `%${fixed(v, d)}`;

/**
 * Payın paydadaki yüzdesi. Tam sayıya yuvarlanınca hepsi ya da hiçbiri gibi görünecek oran öyle yazılmaz: 3990 / 4000 "%99.8",
 * 3999 / 4000 ">%99.9", 1 / 4000 "<%0.1". "%100" yalnızca hepsi, "%0" yalnızca hiçbiri demektir. Payda yoksa "—"
 */
export const formatShare = (n: number, of: number): string => {
  if (!(of > 0)) return '—';
  const v = (n / of) * 100;
  if (n <= 0 || n >= of) return formatPct(v);
  if (v < 0.1) return '<%0.1';
  if (v > 99.9) return '>%99.9';
  return formatPct(v, v < 1 || v > 99 ? 1 : 0);
};

/** İşaretli sabit ondalık: "+1.85", "-0.50", "0.00" */
export const signed = (v: number, d = 2): string => {
  const s = fixed(v, d);
  return Number(s) > 0 ? `+${s}` : s;
};

/** R sayısı, gereksiz sıfırsız: 2 → "2", 2.10 → "2.1", 0.375 → "0.38" (işlem R'si tek ondalık, ortalamalar en çok iki) */
export const rnum = (v: number, d = 2): string => String(Number(fixed(v, d)));

/** İşaretli R sayısı: "+2", "+2.1", "-0.5", "0" */
export const rsigned = (v: number, d = 2): string => {
  const s = rnum(v, d);
  return Number(s) > 0 ? `+${s}` : s;
};

/** İşaretli R: "+2R", "+2.1R", "-1R", "0R" */
export const formatR = (v: number, d = 2): string => `${rsigned(v, d)}R`;

/** Dolar: tam sayıysa kuruşsuz, değilse iki hane ("$55,517.50"); eksi işaret başta ("-$540") */
export const formatMoney = (v: number, signed = false): string => {
  const x = Number.isFinite(v) ? v : 0;
  const cents = Math.round(Math.abs(x) * 100);
  const whole = cents % 100 === 0;
  const body = (cents / 100).toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
  // signed: kazançta da işaret yazılır (+$750), sıfırda işaret yok
  const sign = cents === 0 ? '' : x < 0 ? '-' : signed ? '+' : '';
  return `${sign}$${body}`;
};

/**
 * Sayıdan sonra gelen iyelik eki (Türkçe okunuşa göre): %80'i, %92'si, %100'ü, %30'u, %40'ı.
 * Yalnızca tam sayının son hanesine (sıfırsa onlar / yüzler basamağına) bakar.
 */
export const trPossessive = (n: number): string => {
  const x = Math.abs(Math.round(Number.isFinite(n) ? n : 0));
  const ones = ['', 'i', 'si', 'ü', 'ü', 'i', 'sı', 'si', 'i', 'u'];
  const tens = ['', 'u', 'si', 'u', 'ı', 'si', 'ı', 'i', 'i', 'ı'];
  if (x === 0) return 'ı'; // sıfır-ı
  if (x % 10 !== 0) return ones[x % 10];
  if (x % 100 !== 0) return tens[(x % 100) / 10];
  if (x % 1000 !== 0) return 'ü'; // yüz-ü
  if (x % 1_000_000 !== 0) return 'i'; // bin-i
  return 'u'; // milyon-u
};
