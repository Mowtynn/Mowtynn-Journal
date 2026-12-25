import { isHttpLink, normalizeChartLink } from './chartUrls';

/**
 * Uygulamanın dışarıdan açılışı: telefonda simgeye uzun basınca çıkan kısayollar (`/?ac=islem`) ve "Paylaş" (`share_target`, vite.config).
 * Paylaşılan grafik linkiyle yeni işlem formu, ekran görüntüsüyle Görüntüden Kayıt açılır.
 */
export type LaunchTab = 'deep-analysis' | 'notes' | 'prop';
export type Launch = { trade: true; chart: string | null } | { tab: LaunchTab } | { shots: true };

const TABS: Record<string, LaunchTab> = { analiz: 'deep-analysis', notlar: 'notes', prop: 'prop' };

export function readLaunch(href: string): Launch | null {
  let q: URLSearchParams;
  try {
    q = new URL(href, 'https://x.invalid').searchParams;
  } catch {
    return null;
  }
  // Paylaşan uygulama linki çoğunlukla metnin içinde gönderir ("EURUSD … https://www.tradingview.com/x/abc/")
  for (const key of ['paylas_link', 'paylas_metin', 'paylas_baslik']) {
    const raw = /https?:\/\/[^\s"'<>]+/i.exec(q.get(key) || '')?.[0];
    const link = raw ? normalizeChartLink(raw) : '';
    if (link && isHttpLink(link)) return { trade: true, chart: link };
  }
  const go = q.get('ac') || '';
  if (go === 'islem') return { trade: true, chart: null };
  if (go === 'goruntu') return { shots: true };
  return Object.hasOwn(TABS, go) ? { tab: TABS[go] } : null;
}

/** Paylaşılan görüntüleri servis çalışanı buraya bırakır (public/paylas.js) */
const SHARED = 'paylasilan-goruntuler';
export async function takeSharedShots(): Promise<Blob[]> {
  try {
    const box = await caches.open(SHARED);
    const files = await Promise.all((await box.keys()).map(async (k) => (await box.match(k))?.blob()));
    await caches.delete(SHARED);
    return files.filter((f): f is Blob => !!f);
  } catch {
    return [];
  }
}

interface LaunchQueue {
  setConsumer: (cb: (p: { targetURL?: string }) => void) => void;
}

/** Açılış adresini bir kez işler; uygulama açıkken gelen paylaşımı da dinler (destekleyen tarayıcıda sayfa yenilenmeden) */
export function watchLaunch(on: (l: Launch) => void): void {
  const first = window.location.href;
  const launch = readLaunch(first);
  if (launch) {
    // Adres temizlenir: sayfa yenilenince form yeniden açılmasın
    window.history.replaceState(window.history.state, '', window.location.pathname);
    on(launch);
  }
  let opening = true;
  (window as Window & { launchQueue?: LaunchQueue }).launchQueue?.setConsumer((p) => {
    // İlk çağrı sayfayı açan adrestir, yukarıda işlendi
    const repeat = opening && p.targetURL === first;
    opening = false;
    if (repeat || !p.targetURL) return;
    const next = readLaunch(p.targetURL);
    if (next) on(next);
  });
}
