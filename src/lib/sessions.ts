/**
 * Session'lar sabittir: ASIA, LON, NY. Formdaki seçim giriş saatinden gelir (kullanıcı başka birine dokunabilir).
 *
 * New York saatiyle: ASIA 17:00–00:00 (piyasanın açılışından gece yarısına), LON 02:00–05:00, NY 07:00–17:00 (kapanışa
 * kadar). Bunların arasına düşen saat en yakın session'a yazılır; ara tam ortadan bölünür (00:00–02:00 → 01:00, 05:00–07:00
 * → 06:00). Aşağıdaki tablo bu kuralın sonucudur, günün her dakikası bir session'a düşer.
 */
export const SESSIONS = ['ASIA', 'LON', 'NY'] as const;
export type SessionName = (typeof SESSIONS)[number];

const BLOCKS: { name: SessionName; from: number; to: number }[] = [
  { name: 'ASIA', from: 17 * 60, to: 24 * 60 },
  { name: 'ASIA', from: 0, to: 1 * 60 },
  { name: 'LON', from: 1 * 60, to: 6 * 60 },
  { name: 'NY', from: 6 * 60, to: 17 * 60 },
];

/** Giriş saatinin ("HH:mm", New York) session'ı; saat yoksa ya da geçersizse boş */
export function sessionForEntry(clock?: string | null): SessionName | '' {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock || '');
  if (!m) return '';
  const t = Number(m[1]) * 60 + Number(m[2]);
  return BLOCKS.find((b) => t >= b.from && t < b.to)!.name;
}

/** Eski kayıtlardaki adlar (London, Londra, NY AM, New York PM, Lunch, Asya …) */
const OLD_NAMES: [RegExp, SessionName][] = [
  [/^(asian?|asya)\b/i, 'ASIA'],
  [/^(london|londra|lon|ldn)\b/i, 'LON'],
  [/^(ny|nyc|new\s*york|lunch)\b/i, 'NY'],
];

/** Kayıttaki session'ın bugünkü adı. Tanınmayan eski ad: giriş saati biliniyorsa ondan bulunur, yoksa olduğu gibi kalır */
export function canonicalSession(name: string, clock?: string | null): string {
  const v = name.trim();
  if (!v) return '';
  return OLD_NAMES.find(([re]) => re.test(v))?.[1] ?? (sessionForEntry(clock) || v);
}
