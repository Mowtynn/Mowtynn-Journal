import { isImageRef, loadImage } from './imageStore';
import { authFetch } from './api';
import { normalizeChartLink, isChartShareLink, isHttpLink, isTradingViewShare, isOpenMarketShare, tvSnapshotUrl } from './chartUrls';
import { rememberChartRatio } from './chartRatio';

export { normalizeChartLink, isChartShareLink, isHttpLink };

/**
 * Grafik linki yardımcıları — işlem formu önizlemesi, işlem detayı ve listedeki önizleme aynı çözümlemeyi kullanır.
 * TradingView görsel adresi linkten doğrudan çıkar (sunucu gerekmez; ilk açılışta, sunucu uykudayken de hemen yüklenir).
 * OpenMarket görseli sunucudaki /api/chart-image ile alınır (o da olmazsa /api/resolve-tv sayfanın og:image etiketini bulur).
 */

const cache = new Map<string, Promise<string>>();
/** Adresi linkten tahmin edilmiş (sunucuya doğrulatılmamış) TradingView linkleri: görsel açılmazsa bir kez sunucuya sorulur */
const guessed = new Set<string>();

/* ---- Kalıcı önbellek: paylaşım linki → doğrudan görsel adresi (TradingView). Sayfa yenilense de çözümleme beklenmez. ---- */
const URL_CACHE_KEY = 'tj_chart_url_cache_v1';
const URL_CACHE_MAX = 400;
let urlCache: Record<string, string> | null = null;
const readUrlCache = (): Record<string, string> => {
  if (urlCache) return urlCache;
  try {
    const raw = localStorage.getItem(URL_CACHE_KEY);
    const v = raw ? JSON.parse(raw) : null;
    urlCache = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    urlCache = {};
  }
  return urlCache!;
};
const rememberUrl = (link: string, image: string) => {
  if (!/^https:\/\//i.test(image) || image === link) return;
  const c = readUrlCache();
  if (c[link] === image) return;
  c[link] = image;
  const keys = Object.keys(c);
  if (keys.length > URL_CACHE_MAX) keys.slice(0, keys.length - URL_CACHE_MAX).forEach((k) => delete c[k]);
  try {
    localStorage.setItem(URL_CACHE_KEY, JSON.stringify(c));
  } catch {
    /* depolama dolu / kapalı: bellek önbelleği yeter */
  }
};

/* ---- CORS kipi: CORS başlığı göndermeyen görsel sunucusu bir kez hatırlanır; sonraki açılışlarda görsel tek istekte gelir ---- */
const NO_CORS_KEY = 'tj_chart_nocors_hosts_v1';
let noCorsHosts: Set<string> | null = null;
const hostOf = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return '';
  }
};
const readNoCors = (): Set<string> => {
  if (noCorsHosts) return noCorsHosts;
  try {
    const v = JSON.parse(localStorage.getItem(NO_CORS_KEY) || '[]');
    noCorsHosts = new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  } catch {
    noCorsHosts = new Set();
  }
  return noCorsHosts!;
};
/** Görselin crossOrigin kipi: blob / data adresi ya da CORS'suz bilinen sunucu → yok; diğerleri "anonymous" (PNG indirmede grafik görünsün) */
export function chartCrossOrigin(src: string): 'anonymous' | undefined {
  if (!/^https?:\/\//i.test(src)) return undefined;
  return readNoCors().has(hostOf(src)) ? undefined : 'anonymous';
}
/** Görsel CORS ile yüklenemedi: sunucusu hatırlanır */
export function markChartNoCors(src: string) {
  const h = hostOf(src);
  if (!h) return;
  const set = readNoCors();
  if (set.has(h)) return;
  set.add(h);
  try {
    localStorage.setItem(NO_CORS_KEY, JSON.stringify([...set].slice(-50)));
  } catch {
    /* yok say */
  }
}

/** Paylaşım sayfasındaki görsel adresini sunucuya buldurur (hata olursa fırlatır) */
const resolveViaPage = (url: string): Promise<string> =>
  authFetch(`/api/resolve-tv?url=${encodeURIComponent(url)}`)
    .then((res) => res.json())
    .then((data) => {
      const image = data && typeof data.url === 'string' && data.url ? data.url : url;
      rememberUrl(url, image);
      return image;
    });

const imageBlob = async (res: Response): Promise<Blob> => {
  if (!res.ok) throw new Error('chart-image ' + res.status);
  const blob = await res.blob();
  if (!/^image\//i.test(blob.type)) throw new Error('chart-image tür');
  return blob;
};

/** Görseli sunucudan (/api/chart-image) alıp aynı kökenli blob adresine çevirir (hata olursa fırlatır) */
const fetchViaProxy = (url: string): Promise<string> =>
  authFetch(`/api/chart-image?url=${encodeURIComponent(url)}`).then(imageBlob).then((blob) => URL.createObjectURL(blob));

/** Önizlenecek görsel adresi (TradingView / OpenMarket linki çözülür; OpenMarket görseli sunucudan blob olarak alınır; sonuç bellekte tutulur, hata olursa link aynen döner) */
export function resolveChartImage(url: string): Promise<string> {
  // Kayıtlı görsel (eski kayıtlardan) Firestore'dan okunur
  if (isImageRef(url)) return loadImage(url).then((v) => v || '');
  if (!isChartShareLink(url)) return Promise.resolve(url);
  let p = cache.get(url);
  if (!p && isTradingViewShare(url)) {
    // TradingView: sunucunun daha önce doğruladığı adres, yoksa linkten çıkan adres — ikisinde de sunucu beklenmez
    const known = readUrlCache()[url];
    const fast = known || tvSnapshotUrl(url);
    if (fast) {
      if (!known) guessed.add(url);
      p = Promise.resolve(fast);
      cache.set(url, p);
    }
  }
  if (!p) {
    // OpenMarket görsel sunucusu CORS başlığı göndermez: görsel sunucumuzdan alınıp aynı kökenli blob adresine çevrilir
    // (indirilen PNG'de grafik görünsün diye). Olmazsa sayfadaki doğrudan görsel adresine, o da olmazsa linke düşülür.
    const first = isOpenMarketShare(url) ? fetchViaProxy(url).catch(() => resolveViaPage(url)) : resolveViaPage(url);
    p = first.catch(() => {
      cache.delete(url); // geçici ağ hatası kalıcı olmasın
      return url;
    });
    cache.set(url, p);
  }
  return p;
}

/**
 * Görsel yüklenemedi (her iki CORS kipinde de). Adres linkten tahmin edildiyse asıl adres bir kez sunucuya sorulur:
 * farklı bir adres bulunursa o döner (ve kalıcı önbelleğe yazılır), bulunmazsa null — çağıran hata gösterir.
 * Bağlantı, çözümlemede kullanılan link metniyle aynı verilmelidir.
 */
export function recoverChartImage(link: string, failedSrc: string): Promise<string | null> {
  if (!guessed.has(link)) return Promise.resolve(null);
  guessed.delete(link);
  const p = resolveViaPage(link)
    .then((img) => (img && img !== failedSrc && img !== link ? img : null))
    .catch(() => null);
  cache.set(link, p.then((v) => v || failedSrc));
  return p;
}

/**
 * Grafiğin kendisi, data adresi olarak: indirilen görsele gömülür. Önce görselin adresinden alınır; o sunucu izin vermiyorsa
 * (CORS) paylaşım linki kendi sunucumuzdan geçirilir. Hiçbiri olmazsa null.
 */
export async function chartAsData(link: string): Promise<string | null> {
  const src = await resolveChartImage(link).catch(() => '');
  if (!src || /^data:/i.test(src)) return src || null;
  const read = (blob: Blob) =>
    new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  try {
    return await read(await imageBlob(await fetch(src, { referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(15_000) })));
  } catch {
    if (!isChartShareLink(link)) return null;
  }
  try {
    return await read(await imageBlob(await authFetch(`/api/chart-image?url=${encodeURIComponent(link)}`, { signal: AbortSignal.timeout(30_000) })));
  } catch {
    return null;
  }
}

/* ---- Ön yükleme: açılması muhtemel grafikler (listede üzerine gelinen, detayda önceki / sonraki işlem) arka planda indirilir ---- */
const preloaded = new Map<string, HTMLImageElement>();
const PRELOAD_MAX = 24;
export function prefetchChart(link?: string | null) {
  const url = normalizeChartLink(link || '');
  if (!url || typeof window === 'undefined' || typeof Image === 'undefined') return;
  if (!isChartShareLink(url) && !isHttpLink(url)) return;
  resolveChartImage(url)
    .then((src) => {
      if (!src || preloaded.has(src)) return;
      const img = new Image();
      const co = chartCrossOrigin(src);
      if (co) img.crossOrigin = co;
      img.referrerPolicy = 'no-referrer';
      img.decoding = 'async';
      img.onload = () => rememberChartRatio(url, img.naturalWidth, img.naturalHeight);
      img.src = src;
      preloaded.set(src, img);
      if (preloaded.size > PRELOAD_MAX) preloaded.delete(preloaded.keys().next().value as string);
    })
    .catch(() => {});
}
