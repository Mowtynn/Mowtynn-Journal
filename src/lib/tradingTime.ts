/**
 * Tarih ve gün Türkiye takvimidir, giriş saati ve session New York saatidir. Tarayıcının kendi saat dilimine hiç güvenilmez:
 * ikisi de her yerde açıkça çevrilir (yaz / kış saati dahil).
 */
const NY_ZONE = 'America/New_York';

let nyFormatter: Intl.DateTimeFormat | null = null;
const getNyFormatter = (): Intl.DateTimeFormat => {
  if (!nyFormatter) {
    nyFormatter = new Intl.DateTimeFormat('en-US', {
      timeZone: NY_ZONE,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
    });
  }
  return nyFormatter;
};

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
export const WEEKDAY_NAMES_TR = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];

interface NyParts {
  date: string;     // YYYY-MM-DD (NY calendar date)
  hour: number;     // 0-23
  minute: number;   // 0-59
  weekday: number;  // 0 = Sunday ... 6 = Saturday
}

const nyCache = new Map<number, NyParts | null>();

/**
 * Hızlı yol: ABD yaz saati kuralı (2007'den beri) — Mart'ın 2. Pazarı 02:00 yerel (07:00 UTC) başlar,
 * Kasım'ın 1. Pazarı 02:00 yerel (06:00 UTC) biter. Intl.formatToParts işlem başına pahalı olduğu için
 * 2007–2099 arası aritmetikle çözülür (Intl ile birebir aynı sonuç, testte doğrulanır); diğer yıllar Intl'e düşer.
 */
const pad2f = (n: number) => (n < 10 ? `0${n}` : String(n));
const dstBounds = new Map<number, [number, number]>();
function fastNyParts(ts: number): NyParts | null {
  const year = new Date(ts).getUTCFullYear();
  if (year < 2007 || year > 2099) return null;
  let b = dstBounds.get(year);
  if (!b) {
    const marDow = new Date(Date.UTC(year, 2, 1)).getUTCDay();
    const novDow = new Date(Date.UTC(year, 10, 1)).getUTCDay();
    b = [Date.UTC(year, 2, 1 + ((7 - marDow) % 7) + 7, 7), Date.UTC(year, 10, 1 + ((7 - novDow) % 7), 6)];
    dstBounds.set(year, b);
  }
  const offsetH = ts >= b[0] && ts < b[1] ? 4 : 5;
  const d = new Date(ts - offsetH * 3_600_000);
  return {
    date: `${d.getUTCFullYear()}-${pad2f(d.getUTCMonth() + 1)}-${pad2f(d.getUTCDate())}`,
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    weekday: d.getUTCDay(),
  };
}

export function getNyParts(timestamp: number): NyParts | null {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return null;
  const cached = nyCache.get(timestamp);
  if (cached !== undefined) return cached;

  let result: NyParts | null = fastNyParts(timestamp);
  if (result) {
    if (nyCache.size > 5000) nyCache.clear();
    nyCache.set(timestamp, result);
    return result;
  }
  try {
    const parts = getNyFormatter().formatToParts(new Date(timestamp));
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
    let hour = parseInt(get('hour'), 10);
    if (hour === 24) hour = 0;
    const minute = parseInt(get('minute'), 10);
    const weekday = WEEKDAY_INDEX[get('weekday')];
    if (Number.isFinite(hour) && Number.isFinite(minute) && weekday !== undefined) {
      result = { date: `${get('year')}-${get('month')}-${get('day')}`, hour, minute, weekday };
    }
  } catch {
    result = null;
  }

  if (nyCache.size > 5000) nyCache.clear();
  nyCache.set(timestamp, result);
  return result;
}

/**
 * Paritenin projedeki TEK biçimi: harf/rakam dışı her şey atılır, büyük harf.
 * "EUR/USD", "eurusd", "EUR-USD", "EUR USD" -> "EURUSD". Kayıtlar, filtreler ve tüm analizler bunu kullanır.
 */
export function canonicalAsset(asset: unknown): string {
  if (typeof asset !== 'string') return '';
  return asset.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

/** Analizlerde gruplama anahtarı: boş parite "BELİRSİZ" */
export function normalizePair(asset?: string | null): string {
  return canonicalAsset(asset) || 'BELİRSİZ';
}

/* ==========================================================================
   İŞLEM GÜNÜ VE GİRİŞ SAATİ
   Gün, Türkiye takvimindeki gündür: "bugün", bu hafta ve bu ay Türkiye'de gece yarısı değişir. Giriş saati New York saatidir
   (grafikteki saat): Asia, London ve CRT mumları yıl boyu aynı saatte kalır, yaz / kış geçişi onları kaydırmaz.
   `createdAt` ikisini taşır: nyDateKey(createdAt) = seçilen gün; saat kısmı girişin Türkiye saatidir ve yalnızca aynı günün
   işlemlerini dizer (kayıtların biçimi baştan beri budur, eski kayıtlar olduğu gibi okunur).
   ========================================================================== */
const pad = (n: number) => String(n).padStart(2, '0');

/** Zaman damgasının NY duvar saatini "YYYY-MM-DDTHH:mm" olarak verir (form alanı biçimi) */
export function toNyInput(ts: number): string {
  const p = getNyParts(ts);
  if (!p) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  return `${p.date}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** MT5 sunucusu New York'tan 7 saat ileridedir (günlük mum New York 17:00'de kapanır) */
export const SERVER_AHEAD_H = 7;
/** Gerçek an → MT5 sunucusunun ekranda yazdığı saat, "YYYY-MM-DDTHH:mm:ss" */
export const serverStamp = (at: number): string => new Date(Date.parse(`${toNyInput(at)}Z`) + SERVER_AHEAD_H * 3_600_000 + (at % 60_000)).toISOString().slice(0, 19);

/* ==========================================================================
   TÜRKİYE SAATİ (Europe/Istanbul): işlem günü, "bugün", not, yedek ve dosya damgaları
   ========================================================================== */
const IST_FMT = (() => {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
  } catch {
    return null;
  }
})();

/** Türkiye duvar saati parçaları; dönüşüm olmazsa tarayıcının yerel saati */
function istanbulParts(ts: number): { date: string; hour: number; minute: number } {
  if (IST_FMT) {
    const parts = IST_FMT.formatToParts(new Date(ts));
    const get = (t: string) => parts.find((p) => p.type === t)?.value;
    const y = get('year'), m = get('month'), d = get('day'), h = get('hour'), mi = get('minute');
    if (y && m && d && h && mi) return { date: `${y}-${m}-${d}`, hour: Number(h) % 24, minute: Number(mi) };
  }
  const d = new Date(ts);
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, hour: d.getHours(), minute: d.getMinutes() };
}

/** Yerel alanları Türkiye duvar saatine eşit bir Date (getDate/getDay/getHours Türkiye değerlerini verir) */
export function istanbulWallDate(ts: number): Date {
  const p = istanbulParts(ts);
  const [y, m, d] = p.date.split('-').map(Number);
  return new Date(y, m - 1, d, p.hour, p.minute);
}

/** Bir an, Türkiye duvar saatiyle: "YYYY-MM-DDTHH:mm" (form alanı biçimi) */
export function trInput(ts: number = Date.now()): string {
  const p = istanbulParts(ts);
  return `${p.date}T${pad(p.hour)}:${pad(p.minute)}`;
}
/** Bugün, Türkiye takvimiyle: "YYYY-MM-DD" */
export const trToday = (now: number = Date.now()): string => istanbulParts(now).date;
/** Şu an, Türkiye duvar saatiyle (yerel alanları Türkiye'nin gününü ve saatini verir): takvim, "bugün", dosya adı, rapor tarihi */
export const trNow = (now: number = Date.now()): Date => istanbulWallDate(now);

/** "YYYY-MM-DD" + gün (takvim üzerinde, saat diliminden bağımsız) */
export function shiftDay(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days)).toISOString().slice(0, 10);
}
/** Bugün dahil son `days` günün başlangıcı, kaydın zaman damgası ölçüsünde (createdAt ile karşılaştırılır) */
export const recentSince = (days: number, now: number = Date.now()): number => nyInputToTs(`${shiftDay(trToday(now), 1 - days)}T00:00`) ?? 0;

/** Saatin işlem gününün akışındaki sırası (dakika): 17:00 → 0, 09:30 → 990, 16:59 → 1439 (ASIA → LON → NY). Saat yoksa ya da geçersizse null */
export function entryRank(clock?: string | null): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock || '');
  return m ? (Number(m[1]) * 60 + Number(m[2]) + 7 * 60) % 1440 : null;
}

/**
 * New York saatinin o Türkiye gününde denk geldiği Türkiye saati: "05:20" → kışın "13:20", yazın "12:20". Türkiye günü iki New York
 * gününe yayılır (22 Aralık 18:30 New York, 23 Aralık 02:30 Türkiye'dir); ikisi de denenir. Geçersizse null.
 */
export function nyClockToTr(dateKey: string, clock: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey || '') || entryRank(clock) === null) return null;
  for (const day of [dateKey, shiftDay(dateKey, -1)]) {
    const ts = nyInputToTs(`${day}T${clock}`);
    if (ts === null || toNyInput(ts) !== `${day}T${clock}`) continue;
    const tr = trInput(ts);
    if (tr.slice(0, 10) === dateKey) return tr.slice(11);
  }
  // Saatlerin değiştiği Pazar gecesi o günde hiç yaşanmayan saat (piyasa kapalı): yaz farkıyla
  const t = entryRank(clock)!;
  return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`;
}

/** Seçilen gün + giriş saati (New York) → kaydın zaman damgası: gün hep seçilen gündür, aynı günün işlemleri giriş sırasıyla dizilir */
export function entryTimestamp(dateKey: string, clock: string): number | null {
  const tr = nyClockToTr(dateKey, clock);
  return tr === null ? null : nyInputToTs(`${dateKey}T${tr}`);
}

/** Türkiye 2016'dan beri yıl boyu UTC+3 (yaz saati yok) */
const IST_OFFSET_H = 3;

/**
 * Yalnızca eski kayıtlar için: giriş saati kısa bir süre Türkiye saatiyle tutuldu (`entryClock`). O günün New York saatine
 * çevrilir (kışın 8, yazın 7 saat geri; geçiş haftaları dahil gerçek andan hesaplanır). Geçersizse null.
 */
export function trClockToNy(dateKey: string, clock: string): string | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey || '');
  const c = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock || '');
  if (!d || !c) return null;
  const ts = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(c[1]) - IST_OFFSET_H, Number(c[2]));
  const ny = getNyParts(ts);
  return ny ? `${pad(ny.hour)}:${pad(ny.minute)}` : null;
}

/** Tablolarda saat diliminin kısa hali: "05:00–06:00" → "05–06"; tanınmazsa aynısı */
export const shortHour = (bucket: string): string => bucket.replace(/^(\d{2}):00\D+(\d{2}):00$/, '$1–$2');

/**
 * NY duvar saati "YYYY-MM-DDTHH:mm" → gerçek zaman damgası. Yaz/kış saati geçişlerine karşı korumalı:
 * - Normal saat: tek karşılığı vardır.
 * - Belirsiz saat (kasımda saat geri alınınca 01:00–01:59 iki kez yaşanır): İLK geçiş (yaz saati, EDT) seçilir.
 * - Var olmayan saat (martta saat ileri alınınca 02:00–02:59 hiç yaşanmaz): geçiş öncesi farkla ileri kaydırılır
 *   (02:30 → 03:30 EDT). O saatler Pazar gecesidir, piyasa kapalıdır.
 */
export function nyInputToTs(input: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(input || '');
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const wallAsUtc = Date.UTC(y, mo - 1, d, h, mi);
  if (!Number.isFinite(wallAsUtc)) return null;
  const offsetAt = (ts: number) => {
    const p = getNyParts(ts);
    if (!p) return 0;
    const [py, pm, pd] = p.date.split('-').map(Number);
    return Date.UTC(py, pm - 1, pd, p.hour, p.minute) - ts;
  };
  const DAY = 86400000;
  const wanted = input.slice(0, 16);
  // O gün geçerli olabilecek iki fark (geçişten önce / sonra); her biri için aday an
  const offsets = Array.from(new Set([offsetAt(wallAsUtc - DAY), offsetAt(wallAsUtc + DAY)]));
  const matches = offsets.map((o) => wallAsUtc - o).filter((ts) => toNyInput(ts) === wanted).sort((x, z) => x - z);
  if (matches.length) return matches[0];
  // Var olmayan saat: geçiş öncesi farkla (daha büyük UTC farkı) ileri kaydır
  return wallAsUtc - Math.min(...offsets);
}

/**
 * Yerel alanları NY duvar saatine eşit bir Date: getDate/getDay/getHours ve toLocale* (saat dilimi
 * vermeden) NY değerlerini verir. Gruplama ve görüntüleme kodu bu sayede değişmeden NY'ye göre çalışır.
 */
export function nyWallDate(ts: number): Date {
  const p = getNyParts(ts);
  if (!p) return new Date(ts);
  const [y, m, d] = p.date.split('-').map(Number);
  return new Date(y, m - 1, d, p.hour, p.minute);
}

/** NY takvim günü "YYYY-MM-DD" */
export function nyDateKey(ts: number): string {
  const p = getNyParts(ts);
  if (p) return p.date;
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
