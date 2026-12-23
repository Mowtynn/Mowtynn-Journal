/**
 * Session'lar ve işlem günü New York saatine göredir; tarayıcı ise kullanıcının yerel saatinde çalışır. Bu yüzden gün ve saat
 * her yerde açıkça çevrilir (yaz / kış saati dahil).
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
   Giriş saati New York saatidir (grafikteki saat): Asia, London ve CRT mumları yıl boyu aynı saatte kalır, yaz / kış geçişi
   onları kaydırmaz. İşlemin günü piyasa günüdür: New York 17:00'de değişir (MT5'in günü ve TradingView'in günlük mumu gibi).
   `createdAt` bu günü ve gün içindeki sırayı taşır: nyDateKey(createdAt) = işlem günü, saat kısmı 17:00'den beri geçen süre.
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

/* ==========================================================================
   YEREL SAAT: not, yedek ve dosya damgaları kullanıcının duvar saatidir (Europe/Istanbul). İşlem günü ve giriş saati değil.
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

/** Şu an, Türkiye duvar saatiyle (dosya adı ve rapor tarihi). İşlem günü için marketNow */
export const trNow = (): Date => istanbulWallDate(Date.now());

/** Piyasa günü New York 17:00'de başlar: 7 saat eklenince 17:00 günün 00:00'ı olur */
const MARKET_SHIFT_MIN = 7 * 60;

/** Bir anın piyasa günü ve o gün içindeki sırası, "YYYY-MM-DDTHH:mm" (New York 17:00 → T00:00, 09:30 → T16:30) */
export function marketInput(ts: number): string {
  const p = getNyParts(ts) ?? getNyParts(Date.now())!;
  const [y, m, d] = p.date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, p.hour, p.minute + MARKET_SHIFT_MIN)).toISOString().slice(0, 16);
}

/** Yeni işlemin başlangıç günü: şu anki piyasa günü; hafta sonu piyasa kapalıyken son işlem günü (Cuma, günün sonu) */
export function newTradeInput(ts: number): string {
  const v = marketInput(ts);
  const d = new Date(`${v.slice(0, 10)}T00:00:00Z`);
  const past = [2, 0, 0, 0, 0, 0, 1][d.getUTCDay()];
  if (!past) return v;
  d.setUTCDate(d.getUTCDate() - past);
  return `${d.toISOString().slice(0, 10)}T23:59`;
}

/** Şu anki piyasa günü (yerel alanları o günü verir): formda, takvimde ve "bugün / bu hafta / bu ay"da kullanılır */
export function marketNow(now: number = Date.now()): Date {
  const [date, clock] = marketInput(now).split('T');
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = clock.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi);
}

/** Giriş saatinin piyasa günündeki sırası (dakika): 17:00 → 0, 09:30 → 990, 16:59 → 1439; saat yoksa ya da geçersizse null */
export function entryRank(clock?: string | null): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clock || '');
  return m ? (Number(m[1]) * 60 + Number(m[2]) + MARKET_SHIFT_MIN) % 1440 : null;
}

/** Seçilen işlem günü + giriş saati → kaydın zaman damgası: gün hep seçilen gündür, gece girişleri günün başında sıralanır */
export function entryTimestamp(dateKey: string, clock: string): number | null {
  const t = entryRank(clock);
  return t === null ? null : nyInputToTs(`${dateKey}T${pad(Math.floor(t / 60))}:${pad(t % 60)}`);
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
