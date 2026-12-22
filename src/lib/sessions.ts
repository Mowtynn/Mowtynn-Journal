/**
 * Bilinen session adlarının New York saatiyle aralıkları (ICT kill zone'ları). Tanımlarda özel ad verilmiş
 * session'lar eşleşmez: onlara otomatik öneri yapılmaz.
 */
const SESSION_WINDOWS_NY: { re: RegExp; from: number; to: number }[] = [
  { re: /^asia/i, from: 20 * 60, to: 24 * 60 },
  { re: /^london/i, from: 2 * 60, to: 5 * 60 },
  { re: /^(ny|new york)\s*am/i, from: 7 * 60, to: 10 * 60 },
  { re: /^(ny\s*)?lunch/i, from: 12 * 60, to: 13 * 60 },
  { re: /^(ny|new york)\s*pm/i, from: 13 * 60 + 30, to: 16 * 60 },
];

const windowOf = (name: string) => SESSION_WINDOWS_NY.find((w) => w.re.test(name.trim()));

/**
 * NY saati "HH:mm" hangi tanımlı session'ın aralığına düşüyorsa onun adı (tanım listesindeki yazımıyla).
 * Aralık dışı, geçersiz saat ya da eşleşen tanım yoksa null.
 */
export function sessionForNyTime(hhmm: string, sessions: string[]): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return null;
  const t = Number(m[1]) * 60 + Number(m[2]);
  if (!(t >= 0 && t < 24 * 60)) return null;
  for (const s of sessions) {
    const w = windowOf(s);
    if (w && t >= w.from && t < w.to) return s;
  }
  return null;
}

/**
 * Session giriş saatinden otomatik çıkarılır (formda değiştirilebilir). Önce kill zone aralığına bakılır
 * (sessionForNyTime); aralık dışında kalan saatler (05:30, 10:45 …) session'ın geniş bloğuna düşer:
 * Asia 17:00–00:00 · London 00:00–07:00 · NY AM 07:00–12:00 · Lunch 12:00–13:30 · NY PM 13:30–17:00 (NY saati; piyasanın
 * günü 17:00'de kapanıp açılır, o saatten sonraki gece işlemi Asia'dır).
 * Saat tanımlı bir session'a düşmüyorsa null.
 */
const SESSION_BLOCKS_NY: { re: RegExp; from: number; to: number; name: string }[] = [
  { re: /^asia/i, from: 17 * 60, to: 24 * 60, name: 'Asia' },
  { re: /^london/i, from: 0, to: 7 * 60, name: 'London' },
  { re: /^(ny|new york)\s*am/i, from: 7 * 60, to: 12 * 60, name: 'NY AM' },
  { re: /^(ny\s*)?lunch/i, from: 12 * 60, to: 13 * 60 + 30, name: 'NY Lunch' },
  { re: /^(ny|new york)\s*pm/i, from: 13 * 60 + 30, to: 17 * 60, name: 'NY PM' },
];

export function autoSessionForNyTime(hhmm: string, sessions: string[]): string | null {
  const exact = sessionForNyTime(hhmm, sessions);
  if (exact) return exact;
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return null;
  const t = Number(m[1]) * 60 + Number(m[2]);
  if (!(t >= 0 && t < 24 * 60)) return null;
  for (const s of sessions) {
    const b = SESSION_BLOCKS_NY.find((w) => w.re.test(s.trim()));
    if (b && t >= b.from && t < b.to) return s;
  }
  return null;
}

/**
 * Formun Session'ı: tanım listesindeki uygun session; listede o saatin session'ı yoksa (ör. liste London · NY AM, giriş
 * gece) bilinen adı. Böylece giriş saati seçilince Session hiç boş kalmaz; yeni ad kaydedilince listeye eklenir.
 */
export function sessionForEntry(nyClock: string | null, sessions: string[]): string {
  if (!nyClock) return '';
  const known = autoSessionForNyTime(nyClock, sessions);
  if (known) return known;
  const m = /^(\d{2}):(\d{2})$/.exec(nyClock);
  if (!m) return '';
  const t = Number(m[1]) * 60 + Number(m[2]);
  return SESSION_BLOCKS_NY.find((b) => t >= b.from && t < b.to)?.name || '';
}
