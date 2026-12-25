import { instrumentName } from './market/names';

/** Ekran görüntüsünden okunan yazının ortak parçaları: satır, parite, sayı, tarih. Saf fonksiyonlar. */
export const p2 = (n: number | string) => String(n).padStart(2, '0');

/** Satırın görüntüdeki yeri (px): `y` ortası, `h` yazının boyu. İşlem birkaç satıra yayılıyorsa hepsi `top` ile `bottom` arasındadır */
export interface Place { y: number; h: number; top: number; bottom: number }
export interface ShotLine extends Place { text: string }
/** Okunan yazı: yeri bilinen satırlar ya da düz yazı (satırın yeri sırasıdır) */
export type ShotText = string | readonly ShotLine[];

export const linesOf = (read: ShotText): ShotLine[] =>
  (typeof read === 'string' ? read.split(/\r?\n/).map((text, i): ShotLine => ({ text, y: i * 10, h: 6, top: i * 10 - 3, bottom: i * 10 + 3 })) : read)
    .map((l) => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() })).filter((l) => l.text);
/** Birkaç satıra yayılan işlemin yeri: ortası `main` satırıdır */
export const placeOf = (main: Place, rows: readonly Place[] = []): Place => ({
  y: main.y, h: main.h, top: Math.min(main.top, ...rows.map((r) => r.top)), bottom: Math.max(main.bottom, ...rows.map((r) => r.bottom)),
});

/** İki sayı aynı paritenin fiyatı olabilir mi */
export const near = (a: number, b: number) => Math.abs(a / b - 1) < 0.05;

const CCY = 'EUR|GBP|USD|JPY|CHF|AUD|NZD|CAD';
export const SYMBOL = new RegExp(String.raw`\b((?:XAU|XAG|${CCY})(?:${CCY})|NAS100|US100|USTEC|NDX100|SPX500|US500|US30|GER40|USOIL|UKOIL|XTIUSD)\b`);

/** Satırdaki parite: iki para birimi ya da bilinen bir aracın herhangi bir adı ("US Tech 100" değil "USTECH100") */
export const symbolIn = (text: string): string => SYMBOL.exec(text)?.[1] ?? text.split(/[^A-Za-z0-9.&]+/).find((w) => w.length > 3 && instrumentName(w)) ?? '';

/** Parite ekranda görünmüyorsa (yana kaydırılmış tablo) fiyattan: 2026–27 fiyat bantları, birbirine karışmayan pariteler */
const BANDS: [string, number, number][] = [
  ['EURUSD', 0.95, 1.24], ['GBPUSD', 1.24, 1.5], ['USDCHF', 0.75, 0.92], ['AUDUSD', 0.6, 0.75], ['USDJPY', 120, 190], ['XAGUSD', 20, 95],
  ['XAUUSD', 2200, 5600], ['SPX500', 5600, 9000], ['NAS100', 17000, 40000],
];
export const assetByPrice = (price: number): string => BANDS.find(([, lo, hi]) => price >= lo && price < hi)?.[0] ?? '';
/** Bu fiyat o paritenin olabilir mi: iki paranın oranı 250'yi geçmez, metaller ve endeksler ise bandının çok uzağına düşmez */
export function priceFits(symbol: string, price: number): boolean {
  const name = instrumentName(symbol) ?? symbol;
  const band = BANDS.find(([n]) => n === name);
  if (band) return price > band[1] * 0.6 && price < band[2] * 1.6;
  return !new RegExp(`^(${CCY})(${CCY})$`).test(name) || price < 250;
}

/**
 * Yazılan sayının olası değerleri: "4,120.5" kesindir. Noktası kaybolmuş sayı, bilinen bir paritenin fiyatı olabildiği her yerden bölünür:
 * "120560" 1.20560, "161293" 161.293, "44198" 44.198 ya da 4419.8; nokta 4 de sanılabilir ("1420560").
 */
function valuesOf(token: string): number[] {
  // Hiçbir fiyat beş basamaktan uzun yazılmaz: fazlası yandaki işaretin rakam sanılmasıdır ("1.0965208")
  if (/^(\d{1,3}(,\d{3})+(\.\d+)?|\d+\.\d+)$/.test(token)) return [Number(token.replace(/,/g, '').replace(/(\.\d{5})\d+$/, '$1'))];
  const d = token.replace(/\D/g, '');
  if (d.length < 5) return [Number(token.replace(/,/g, ''))].filter(Number.isFinite);
  const cut = (at: number) => Number(`${d.slice(0, at)}.${d.slice(at, at + 5)}`);
  const known = [1, 2, 3, 4, 5].filter((at) => at < d.length).map(cut).filter((v) => assetByPrice(v));
  const four = d[1] === '4' ? [Number(`${d[0]}.${d.slice(2, 7)}`), Number(`${d[0]}.1${d.slice(2, 6)}`)] : [];
  return [...new Set([...known, cut(1), ...four, Number(d)])].slice(0, 6);
}
/** Bir sayı: olası değerleri ve yazıldığı basamak sayısı ("1.20000" → 1.2, 6 basamak). `whole`: noktasız yazılmış */
export interface Token { values: number[]; digits: number; whole: boolean }
export const tokens = (s: string): Token[] => [...s.matchAll(/\d[\d.,]*\d|\d/g)].map((m) => ({ values: valuesOf(m[0]), digits: m[0].replace(/\D/g, '').length, whole: !/\D/.test(m[0]) }));

/** Yılı yazmayan tarih: bugünden ileri düşmeyen en yakın yıl */
export function stampAt(month: number, day: number, time: string, now: number): string {
  const year = new Date(now).getUTCFullYear();
  const at = (y: number) => `${y}-${p2(month)}-${p2(day)}T${time}`;
  return Date.parse(`${at(year)}Z`) <= now + 86_400_000 ? at(year) : at(year - 1);
}
