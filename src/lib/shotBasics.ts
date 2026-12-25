import { instrumentName } from './market/names';

/** Ekran görüntüsünden okunan yazının ortak parçaları: satır, parite, sayı, tarih. Saf fonksiyonlar. */
export const p2 = (n: number | string) => String(n).padStart(2, '0');
export const linesOf = (text: string) => text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);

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

/** Yazılan sayının olası değerleri: "4,120.5" kesindir; noktası kaybolmuş "120560" 1.20560, "1420560" 1.20560 olabilir */
function valuesOf(token: string): number[] {
  if (/^(\d{1,3}(,\d{3})+(\.\d+)?|\d+\.\d+)$/.test(token)) return [Number(token.replace(/,/g, ''))];
  const d = token.replace(/\D/g, '');
  if (d.length < 5) return [Number(token.replace(/,/g, ''))].filter(Number.isFinite);
  const forms = [`${d[0]}.${d.slice(1)}`, ...(d[1] === '4' ? [`${d[0]}.${d.slice(2)}`, `${d[0]}.1${d.slice(2)}`] : [])];
  return [...forms.map(Number), Number(d)];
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
