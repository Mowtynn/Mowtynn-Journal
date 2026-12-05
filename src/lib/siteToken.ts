/**
 * Site erişim jetonu "<bitiş_ms>.<HMAC>" biçimindedir (server.ts). Bitiş zamanı jetonun içinde açıkça yazılıdır;
 * imza yalnızca sunucuda doğrulanır. Tarayıcı bitişi okuyarak süresi dolmuş jetonu beklemeden atar,
 * süresi dolmamış jetonla uygulamayı hemen açıp doğrulamayı arka planda yaptırır.
 */

/** Jetonun bitiş zamanı (ms). Biçim tanınmazsa null (eski / bozuk jeton: sunucu kararı beklenir). */
export function siteTokenExpiry(token: string | null | undefined): number | null {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !/^\d{10,16}$/.test(parts[0]) || !parts[1]) return null;
  const exp = Number(parts[0]);
  return Number.isFinite(exp) ? exp : null;
}

/** Açılışta ne yapılır: jeton yok / süresi dolmuş → giriş ekranı; süresi dolmamış → hemen aç; biçim tanınmıyor → sunucuya sor */
export type GateStart = 'login' | 'open' | 'verify';

export function gateStart(token: string | null | undefined, now: number): GateStart {
  if (!token) return 'login';
  const exp = siteTokenExpiry(token);
  if (exp === null) return 'verify';
  return exp > now ? 'open' : 'login';
}
