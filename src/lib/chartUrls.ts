/**
 * Grafik linki için saf yardımcılar (ağ, depolama ya da Firebase kullanmaz; testlerde doğrudan çağrılır).
 * TradingView (tradingview.com/x/…) ve OpenMarket (share.openmarket.xyz/… ya da eski k6a.ai/…) paylaşım linkleri birer sayfadır.
 */

/** Yapıştırılan metni temizler: boşluklar atılır, şemasız "www.…" / "tradingview.com/…" https ile tamamlanır */
export function normalizeChartLink(raw: string): string {
  const v = (raw || '').trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v) || v.startsWith('data:image')) return v;
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+\//i.test(v)) return `https://${v}`;
  return v;
}

export const isTradingViewShare = (url: string) => /tradingview\.com\/x\//i.test(url);
// OpenMarket: eski kısa link k6a.ai/<kimlik>, yeni paylaşım linki share.openmarket.xyz/<kimlik>
export const isOpenMarketShare = (url: string) =>
  /^https?:\/\/(www\.)?k6a\.ai\/[^\s/?#]+/i.test(url) || /^https?:\/\/share\.openmarket\.xyz\/[^\s/?#]+/i.test(url);

/** Sayfa olarak paylaşılan, görseli sunucuda çözülen grafik linki mi (TradingView / OpenMarket) */
export const isChartShareLink = (url: string) => isTradingViewShare(url) || isOpenMarketShare(url);

export const isHttpLink = (url: string) => /^https?:\/\/[^\s]+\.[^\s]+/i.test(url);

/**
 * TradingView paylaşım linkinin görsel adresi linkin kendisinden çıkar:
 * tradingview.com/x/AbC123xy/ → https://s3.tradingview.com/snapshots/a/AbC123xy.png (klasör: kimliğin ilk harfi, küçük).
 * Sayfanın og:image etiketiyle aynı adrestir; sunucuya sormadan, sunucu uykudayken de görsel hemen yüklenir.
 */
export function tvSnapshotUrl(url: string): string | null {
  const m = /tradingview\.com\/x\/([A-Za-z0-9]{4,32})(?=[/?#]|$)/i.exec((url || '').trim());
  if (!m) return null;
  const id = m[1];
  return `https://s3.tradingview.com/snapshots/${id[0].toLowerCase()}/${id}.png`;
}
