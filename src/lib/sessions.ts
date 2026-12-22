/**
 * Session adlarını tanıma. Tanım listesindeki yazım serbesttir: "LON" · "London" · "Londra", "NY" · "New York",
 * "ASIA" · "Asya" aynı session sayılır; otomatik seçim her zaman listedeki adı verir (yanına ikinci bir ad eklenmez).
 * Tanınmayan özel adlara otomatik öneri yapılmaz.
 */
const NAMES = {
  asia: /^(asian?|asya)\b/i,
  london: /^(london|londra|lon|ldn)\b/i,
  nyAm: /^(ny|nyc|new\s*york)\s*am\b/i,
  lunch: /^((ny|nyc|new\s*york)\s*)?lunch\b/i,
  nyPm: /^(ny|nyc|new\s*york)\s*pm\b/i,
  /** Bölünmemiş New York: AM / Lunch / PM listede yoksa o saatlerin hepsi buraya düşer */
  ny: /^(ny|nyc|new\s*york)(\s*session)?$/i,
};

/** Bilinen session'ların New York saatiyle dar aralıkları (ICT kill zone'ları) */
const SESSION_WINDOWS_NY: { re: RegExp; from: number; to: number }[] = [
  { re: NAMES.asia, from: 20 * 60, to: 24 * 60 },
  { re: NAMES.london, from: 2 * 60, to: 5 * 60 },
  { re: NAMES.nyAm, from: 7 * 60, to: 10 * 60 },
  { re: NAMES.lunch, from: 12 * 60, to: 13 * 60 },
  { re: NAMES.nyPm, from: 13 * 60 + 30, to: 16 * 60 },
];

/** "HH:mm" → günün dakikası; geçersizse null */
const minutesOf = (hhmm: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return null;
  const t = Number(m[1]) * 60 + Number(m[2]);
  return t >= 0 && t < 24 * 60 ? t : null;
};

/** Listede, verilen aralıklardan birine düşen ilk session (tanım listesindeki yazımıyla) */
const findIn = (ranges: { re: RegExp; from: number; to: number }[], t: number, sessions: string[]): string | null =>
  sessions.find((s) => ranges.some((r) => t >= r.from && t < r.to && r.re.test(s.trim()))) ?? null;

/**
 * NY saati "HH:mm" hangi tanımlı session'ın aralığına düşüyorsa onun adı (tanım listesindeki yazımıyla).
 * Aralık dışı, geçersiz saat ya da eşleşen tanım yoksa null.
 */
export function sessionForNyTime(hhmm: string, sessions: string[]): string | null {
  const t = minutesOf(hhmm);
  return t === null ? null : findIn(SESSION_WINDOWS_NY, t, sessions);
}

/**
 * Session giriş saatinden otomatik çıkarılır (formda değiştirilebilir). Önce kill zone aralığına bakılır
 * (sessionForNyTime); aralık dışında kalan saatler (05:30, 10:45 …) session'ın geniş bloğuna düşer:
 * Asia 17:00–00:00 · London 00:00–07:00 · NY AM 07:00–12:00 · Lunch 12:00–13:30 · NY PM 13:30–17:00 (NY saati; piyasanın
 * günü 17:00'de kapanıp açılır, o saatten sonraki gece işlemi Asia'dır). Listede yalnızca "NY" varsa 07:00–17:00 onundur.
 * Saat tanımlı bir session'a düşmüyorsa null.
 */
const SESSION_BLOCKS_NY: { re: RegExp; from: number; to: number; name: string }[] = [
  { re: NAMES.asia, from: 17 * 60, to: 24 * 60, name: 'Asia' },
  { re: NAMES.london, from: 0, to: 7 * 60, name: 'London' },
  { re: NAMES.nyAm, from: 7 * 60, to: 12 * 60, name: 'NY AM' },
  { re: NAMES.lunch, from: 12 * 60, to: 13 * 60 + 30, name: 'NY Lunch' },
  { re: NAMES.nyPm, from: 13 * 60 + 30, to: 17 * 60, name: 'NY PM' },
];
const WHOLE_NY = [{ re: NAMES.ny, from: 7 * 60, to: 17 * 60 }];

export function autoSessionForNyTime(hhmm: string, sessions: string[]): string | null {
  const t = minutesOf(hhmm);
  if (t === null) return null;
  return findIn(SESSION_WINDOWS_NY, t, sessions) ?? findIn(SESSION_BLOCKS_NY, t, sessions) ?? findIn(WHOLE_NY, t, sessions);
}

/**
 * Formun Session'ı: tanım listesindeki uygun session; listede o saatin session'ı yoksa (ör. liste London · NY AM, giriş
 * gece) bilinen adı. Böylece giriş saati seçilince Session hiç boş kalmaz; yeni ad kaydedilince listeye eklenir.
 */
export function sessionForEntry(nyClock: string | null, sessions: string[]): string {
  if (!nyClock) return '';
  const known = autoSessionForNyTime(nyClock, sessions);
  if (known) return known;
  const t = minutesOf(nyClock);
  return t === null ? '' : SESSION_BLOCKS_NY.find((b) => t >= b.from && t < b.to)?.name || '';
}
