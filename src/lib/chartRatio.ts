import { normalizeChartLink } from './chartUrls';

/**
 * Grafik görsellerinin en/boy oranı. Bir kez görülen görselin oranı hatırlanır (sayfa yenilense de): işlem penceresi ve satır
 * önizlemesi görsel inmeden doğru boyda açılır, sonradan büyüyüp küçülmez.
 */
const KEY = 'tj_chart_ratio_v1';
const MAX = 400;
/** Bundan uzun metin link değildir (gömülü görsel): anahtar olarak saklanmaz */
const MAX_LINK = 300;

/** Oranı bilinmeyen görsel için: TradingView ekran görüntüsü (gerçek görseller 1,44–1,73) */
export const DEFAULT_CHART_RATIO = 1.55;

let store: Record<string, number> | null = null;
const read = (): Record<string, number> => {
  if (store) return store;
  store = {};
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.entries(v).forEach(([k, n]) => {
        if (typeof n === 'number' && Number.isFinite(n) && n > 0) store![k] = n;
      });
    }
  } catch {
    /* depolama kapalı ya da bozuk: boş başlar */
  }
  return store;
};
const keyOf = (link?: string | null) => (link && link.length <= MAX_LINK ? normalizeChartLink(link) || link : '');

/** Görselin bilinen oranı (en / boy); hiç görülmediyse null */
export const chartRatio = (link?: string | null): number | null => read()[keyOf(link)] ?? null;

export function rememberChartRatio(link: string | null | undefined, width: number, height: number) {
  const key = keyOf(link);
  if (!key || !(width > 0) || !(height > 0)) return;
  const c = read();
  const ratio = Math.round((width / height) * 1000) / 1000;
  if (c[key] === ratio) return;
  c[key] = ratio;
  const keys = Object.keys(c);
  if (keys.length > MAX) keys.slice(0, keys.length - MAX).forEach((k) => delete c[k]);
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* depolama dolu / kapalı: bellekteki yeter */
  }
}

/**
 * İşlem penceresinin çerçevesi, gezilen listedeki grafiklerin ortanca oranına göre kurulur: ekran görüntüsünün boyu zamanla
 * değişse de (yeni monitör, başka yerleşim) pencere ortada durur. Aşırı değerler çerçeveyi bozmasın diye sınırlıdır.
 */
export function frameRatioOf(links: (string | null | undefined)[]): number {
  const known = links
    .map(chartRatio)
    .filter((r): r is number => r !== null)
    .map((r) => Math.min(2.1, Math.max(1.35, r)))
    .sort((a, b) => a - b);
  return known.length ? known[Math.floor(known.length / 2)] : DEFAULT_CHART_RATIO;
}

/**
 * Çerçeve ölçüleri: hepsi yalnızca ekrana ve başvuru oranına bağlı, işlemden işleme değişmez (pencerenin genişliği ve üst
 * kenarı sabit kalsın, oklar imlecin altından kaymasın).
 * maxW / maxH: grafik kutusuna kalan en çok yer · chrome: kutunun dışında kalan yükseklik (başlık, boşluklar) · room: pencerenin
 * tümü için yükseklik · tallest: grafikten bağımsız en yüksek pencere (sol sütun dolu); o da bu üst kenarla sığmalı.
 */
export function chartFrame({ ratio, maxW, maxH, chrome, room, tallest = 0 }: { ratio: number; maxW: number; maxH: number; chrome: number; room: number; tallest?: number }) {
  const w = Math.floor(Math.min(maxW, maxH * ratio));
  // Ortancadan biraz daha uzun görsele de yer ayrılır; daha uzunu bu yüksekliğe sığacak kadar küçülür
  const h = Math.floor(Math.min(maxH, w / (ratio * 0.93)));
  const top = Math.max(0, Math.min(Math.round((room - Math.max(chrome + w / ratio, tallest)) / 2), room - chrome - h));
  return { w, h, top };
}

/** Görselin çerçeveye sığan en büyük ölçüsü, kendi oranında */
export function fitChart(frame: { w: number; h: number }, ratio: number) {
  const w = Math.floor(Math.min(frame.w, frame.h * ratio));
  return { w, h: Math.floor(w / ratio) };
}
