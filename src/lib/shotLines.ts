import type { ShotLine } from './shotBasics';

/**
 * Okuyucunun kelimeleri → görüntüdeki yeri bilinen satırlar. Kâr / zararın işareti rengindedir: yeşil (MT5'te mavi) kazanç, kırmızı kayıp.
 * Yön çoğu tabloda yalnızca bu işaretten bilinir; silik okunan ya da kaybolan + ve − renge göre yerine konur. Saf fonksiyonlar.
 */
export interface Box { x0: number; y0: number; x1: number; y1: number }
export interface Word { text: string; bbox: Box }
export interface ReadBlock { paragraphs: { lines: { words: Word[] }[] }[] }
export type Tone = 'up' | 'down' | null;

/** Tutar: en az iki rakam ya da para işaretli */
const AMOUNT = /\d.*\d|[$§]\s?\d/;
/** Tutar satırın sonundadır; ardından en çok iki sayı daha gelebilir (puan, simge) */
const FROM_END = 3;

function signed(words: readonly Word[], toneAt: (box: Box) => Tone): string {
  const out = words.map((w) => w.text);
  let seen = 0;
  for (let i = words.length - 1; i >= 0 && seen < FROM_END; i--) {
    if (!AMOUNT.test(out[i])) continue;
    seen++;
    const tone = toneAt(words[i].bbox);
    if (!tone) continue;
    // MT5'te "sell 1.00" da renklidir: o sayı lottur
    if (/^(buy|sell)\W*$/i.test(out[i - 1] ?? '')) break;
    // "3 619.50": binliği ayrı kelimedir, işaret onun önüne gelir
    let k = i;
    while (/^\d{3}(?!\d)/.test(out[k]) && /^[+\-−–—]?\d{1,3}$/.test(out[k - 1] ?? '') && toneAt(words[k - 1].bbox) === tone) k--;
    out[k] = (tone === 'up' ? '+' : '-') + out[k].replace(/^[^\d$§]+/, '');
    if (/^[^A-Za-z0-9$§]+$/.test(out[k - 1] ?? '')) out[k - 1] = '';
    break;
  }
  return out.join(' ');
}

const middle = (list: number[]): number => list.sort((a, b) => a - b)[list.length >> 1];

/** Bir okumanın satırları. `scale`: okunan görselin büyütmesi, `from`: şeridin görüntüdeki başlangıcı (px); `toneAt` görüntü ölçüsüyle sorulur */
export function linesFrom(blocks: readonly ReadBlock[] | null | undefined, scale: number, from: number, toneAt: (box: Box) => Tone): ShotLine[] {
  const source = (b: Box): Box => ({ x0: b.x0 / scale, y0: b.y0 / scale + from, x1: b.x1 / scale, y1: b.y1 / scale + from });
  return (blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines)).flatMap(({ words: list }) => {
    const words = list.map((w) => ({ text: w.text, bbox: source(w.bbox) }));
    if (!words.length) return [];
    // Satırın yerini rakamlar söyler: kenardaki simge ve lekeler satırı şişirir
    const digits = words.filter((w) => /\d/.test(w.text));
    const boxes = (digits.length ? digits : words).map((w) => w.bbox);
    const h = middle(boxes.map((k) => k.y1 - k.y0));
    const y = middle(boxes.map((k) => (k.y0 + k.y1) / 2));
    // Sayıların boyu satırın başındaki ikisinden: sondaki kâr / zarar daha büyük yazılabilir. Kesik rakam harf sanılabilir ("1.9U"), sayıyla başlaması yeter.
    // Tek başına duran rakamın kutusu güvenilmez ("4 190.10" fiyatında binlik "4" yarı boy uzun ölçülebilir), başka sayı varsa kullanılmaz
    const counted = words.filter((w) => /^[+\-−–—]?\d/.test(w.text));
    const steady = counted.filter((w) => /\d.*\d/.test(w.text));
    const numbers = (steady.length ? steady : counted).slice(0, 2).map(({ bbox: k }) => k.y1 - k.y0);
    return [{ text: signed(words, toneAt), y, h, top: y - h / 2, bottom: y + h / 2, ...(numbers.length ? { digits: middle(numbers) } : {}) }];
  });
}
