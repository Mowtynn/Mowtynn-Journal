/**
 * Ekran görüntüsünü yazı okumaya hazırlar: zemini çıkarır, geriye yalnızca yazıyı koyu bırakır ve büyütür. Koyu / açık tema,
 * renkli yazı (yeşil, kırmızı) ve renkli satır zemini fark etmez. Saf fonksiyonlar: pikselleri alır, gri görsel (PGM) verir.
 * 4K görüntüde yarım saniyeyi bulur; bu yüzden adım adım ilerler (`function*`), çağıran arada ekrana nefes aldırabilir.
 */
const BLOCK = 16;

export interface ReadPass { scale: number; lo: number; hi: number }

/** Yazı en iyi bu genişlikte okunur: 720 px'lik telefon görüntüsü 2 kat büyür, 4K bilgisayar ekranı olduğu gibi kalır */
const TARGET_WIDTH = { tall: 1440, wide: 3840 };
/** Her okumanın büyütme çarpanı ve yazının zeminden en az, en çok kaç kat ayrılacağı. Birinde kaçan rakam ötekinde okunur */
const PASSES: [number, number, number][] = [[1, 2, 2], [1.25, 1.5, 3], [0.75, 1.5, 3], [1.5, 2, 2]];

/** Kuşkulu satırın yakından okunduğu büyütmeler: tek satır küçüktür, büyük ölçekte de hızlı okunur */
const CLOSE_UPS: [number, number, number][] = [[1.5, 2, 2], [2, 1.5, 3], [1.75, 2, 3], [2.5, 2, 2]];

const planned = (list: typeof PASSES, w: number, h: number, most: number): ReadPass[] => {
  const base = Math.min(2, Math.max(1, TARGET_WIDTH[w > h ? 'wide' : 'tall'] / w));
  return list.map(([k, lo, hi]) => ({ scale: Math.min(most, Math.max(1, Math.round(base * k * 4) / 4)), lo, hi }));
};
/** Görüntünün okunma planı, sırayla. Çoğu görüntüde ilk iki okuma yeter */
export const readPlan = (w: number, h: number): ReadPass[] => planned(PASSES, w, h, 3);
export const closeUps = (w: number, h: number): ReadPass[] => planned(CLOSE_UPS, w, h, 4);

/** Bloğun en sık rengi (zemin). Yazı, zeminden her zaman daha az yer kaplar */
function blockColor(px: ArrayLike<number>, w: number, x0: number, y0: number, x1: number, y1: number, bins: Uint16Array): [number, number, number] {
  bins.fill(0);
  let best = 0;
  let top = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0, i = (y * w + x0) * 4; x < x1; x++, i += 4) {
      const k = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4);
      if (++bins[k] > top) { top = bins[k]; best = k; }
    }
  }
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0, i = (y * w + x0) * 4; x < x1; x++, i += 4) {
      if ((((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4)) !== best) continue;
      r += px[i]; g += px[i + 1]; b += px[i + 2]; n++;
    }
  }
  return [r / n, g / n, b / n];
}

const median = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1];

/** Zemin haritası: her blokta zemin rengi, komşularıyla ortancalanır (yazının çok yer kapladığı blok düzelir) */
function* background(px: ArrayLike<number>, w: number, h: number): Generator<void, { map: Float32Array; cols: number; rows: number }> {
  const cols = Math.ceil(w / BLOCK);
  const rows = Math.ceil(h / BLOCK);
  const raw: [number, number, number][] = [];
  const bins = new Uint16Array(4096);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) raw.push(blockColor(px, w, c * BLOCK, r * BLOCK, Math.min(w, (c + 1) * BLOCK), Math.min(h, (r + 1) * BLOCK), bins));
    yield;
  }
  const out = new Float32Array(cols * rows * 3);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      for (let ch = 0; ch < 3; ch++) {
        const near: number[] = [];
        // Yazı satırları yatay uzanır: yana daha geniş bakılır
        for (let dr = -1; dr <= 1; dr++) for (let dc = -2; dc <= 2; dc++) {
          const rr = r + dr, cc = c + dc;
          if (rr >= 0 && rr < rows && cc >= 0 && cc < cols) near.push(raw[rr * cols + cc][ch]);
        }
        out[(r * cols + c) * 3 + ch] = median(near);
      }
    }
  }
  return { map: out, cols, rows };
}

/** Zemini çıkarılmış yazı: her pikselin zeminden uzaklığı ve her bloğun en koyu yazısı. Bütün okumalar aynı haritayı kullanır */
export interface InkMap { ink: Uint8Array; peak: Uint8Array; w: number; h: number; cols: number; rows: number }

export function* inkMap(px: ArrayLike<number>, w: number, h: number): Generator<void, InkMap> {
  const { map, cols, rows } = yield* background(px, w, h);
  const ink = new Uint8Array(w * h);
  const peak = new Uint8Array(cols * rows);
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(rows - 1, (y + 0.5) / BLOCK - 0.5));
    const r0 = Math.floor(fy), r1 = Math.min(rows - 1, r0 + 1), ty = fy - r0;
    const row = Math.floor(y / BLOCK) * cols;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(cols - 1, (x + 0.5) / BLOCK - 0.5));
      const c0 = Math.floor(fx), c1 = Math.min(cols - 1, c0 + 1), tx = fx - c0;
      const a = (r0 * cols + c0) * 3, b = (r0 * cols + c1) * 3, c = (r1 * cols + c0) * 3, d = (r1 * cols + c1) * 3;
      const i = (y * w + x) * 4;
      let m = 0;
      for (let ch = 0; ch < 3; ch++) {
        const bg = (map[a + ch] * (1 - tx) + map[b + ch] * tx) * (1 - ty) + (map[c + ch] * (1 - tx) + map[d + ch] * tx) * ty;
        const v = Math.abs(px[i + ch] - bg);
        if (v > m) m = v;
      }
      ink[y * w + x] = m;
      const k = row + Math.floor(x / BLOCK);
      if (m > peak[k]) peak[k] = m;
    }
    if (y % BLOCK === 0) yield;
  }
  return { ink, peak, w, h, cols, rows };
}

/** Yazı haritası → beyaz zeminde koyu yazı, `scale` kat büyük, PGM (P5) baytları */
export function* inkRender({ ink, peak, w, h, cols, rows }: InkMap, { scale, lo, hi }: ReadPass): Generator<void, { bytes: Uint8Array; w: number; h: number }> {
  // Soluk yazı (gri tarih, renkli satırdaki gri) çevresindeki en koyu yazıya göre belirginleştirilir. `hi`: boş zemindeki
  // sıkıştırma izleri yazıya dönüşmesin
  const gain = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let top = 0;
      for (let rr = Math.max(0, r - 1); rr <= Math.min(rows - 1, r + 1); rr++) for (let cc = Math.max(0, c - 3); cc <= Math.min(cols - 1, c + 3); cc++) top = Math.max(top, peak[rr * cols + cc]);
      gain[r * cols + c] = Math.min(hi, Math.max(lo, 255 / Math.max(1, top)));
    }
  }
  const strong = (y: number, x: number) => Math.min(255, ink[y * w + x] * gain[Math.floor(y / BLOCK) * cols + Math.floor(x / BLOCK)]);
  // Küsuratlı büyütmede de (1.25, 1.5) ölçü tam sayı olmalı
  const W = Math.round(w * scale), H = Math.round(h * scale);
  const head = new TextEncoder().encode(`P5\n${W} ${H}\n255\n`);
  const bytes = new Uint8Array(head.length + W * H);
  bytes.set(head);
  // Sütunların karşılığı her satırda aynıdır: bir kez hesaplanır
  const at = (i: number, max: number) => { const s = Math.max(0, (i + 0.5) / scale - 0.5); const a = Math.min(max - 1, Math.floor(s)); return [a, Math.min(max - 1, a + 1), s - a] as const; };
  const X0 = new Uint16Array(W), X1 = new Uint16Array(W), TX = new Float32Array(W);
  for (let X = 0; X < W; X++) [X0[X], X1[X], TX[X]] = at(X, w);
  // İki kaynak satır bellekte tutulur, büyütülmüş satır onlardan karışır
  const line = (y: number) => { const row = new Float32Array(W); for (let X = 0; X < W; X++) { const t = TX[X]; row[X] = strong(y, X0[X]) * (1 - t) + strong(y, X1[X]) * t; } return row; };
  let upper: Float32Array | null = null, lower: Float32Array | null = null, uy = -1, ly = -1;
  let o = head.length;
  for (let Y = 0; Y < H; Y++) {
    const [y0, y1, ty] = at(Y, h);
    if (uy !== y0) { upper = ly === y0 ? lower : line(y0); uy = y0; }
    if (ly !== y1) { lower = uy === y1 ? upper : line(y1); ly = y1; }
    for (let X = 0; X < W; X++) bytes[o++] = 255 - (upper![X] * (1 - ty) + lower![X] * ty);
    if (Y % BLOCK === 0) yield;
  }
  return { bytes, w: W, h: H };
}

/** Satır aralığı önce bu sütunlarda aranır: iki tablonun da (Atlas, The5ers) içinde kalır, yan menünün yazısına takılmaz */
const GAP_FROM = 0.55, GAP_TO = 0.88;
/** Kesim yazıdan en az bu kadar uzak olmalı (px) */
const CLEAR = 4;

/**
 * Görüntüyü yatay şeritlere böler: her şerit ayrı okuyucuda, aynı anda okunur. Kesim yeri hep satır arasıdır. Aralık orta sütunlarda
 * bulunur, kesimin yeri bütün genişliğe bakılarak: hücresi birkaç satır olan tabloda satır ortadan bölünmez, sağı boş tabloda da
 */
export function splitBands({ ink, w, h }: InkMap, count: number): [number, number][] {
  if (count < 2) return [[0, h]];
  const inked = (x0: number, x1: number, y: number) => { let n = 0; for (let x = y * w + x0, end = y * w + x1; x < end; x += 2) if (ink[x] > 48) n++; return n; };
  const [left, right] = [Math.floor(w * GAP_FROM), Math.floor(w * GAP_TO)];
  const whole = Uint16Array.from({ length: h }, (_, y) => inked(0, w, y));
  /** Kesim burada olursa yazının ne kadarına değer */
  const touched = (y: number) => Math.max(...whole.subarray(Math.max(0, y - CLEAR), y + CLEAR + 1));
  const part = h / count;
  const gaps: { from: number; to: number }[] = [];
  let from = -1;
  for (let y = 0; y <= h; y++) {
    if (y < h && inked(left, right, y) < 4) { if (from < 0) from = y; }
    else if (from >= 0) { if (y - from >= 8) gaps.push({ from, to: y }); from = -1; }
  }
  const cuts: number[] = [];
  for (let i = 1; i < count; i++) {
    const want = part * i;
    const found = gaps.flatMap(({ from, to }) => {
      // Dar aralığın ortası, sütunu boş kalan geniş alanda eşit bölünmeye en yakın yer
      const aim = to - from < part * 0.15 ? (from + to) >> 1 : Math.min(to - 1, Math.max(from, Math.round(want)));
      const reach = Math.min(to - from, Math.round(part * 0.15));
      const near = Array.from({ length: 2 * reach + 1 }, (_, k) => aim + (k % 2 ? (k + 1) / 2 : -k / 2)).filter((y) => y >= from && y < to);
      const at = near.reduce((a, b) => (touched(b) < touched(a) ? b : a), aim);
      return Math.abs(at - want) < part * 0.45 && at > (cuts[cuts.length - 1] ?? 0) + part * 0.3 ? [{ at, score: Math.min(to - from, 40) - (Math.abs(at - want) / part) * 60 - touched(at) * 0.5 }] : [];
    }).sort((a, b) => b.score - a.score)[0];
    if (found) cuts.push(found.at);
  }
  return [0, ...cuts].map((y, i) => [y, cuts[i] ?? h]);
}

/** Şeridin haritadaki başlangıcı: blok hizası bozulmasın diye 16'nın katına çekilir */
export const bandStart = (y0: number): number => Math.floor(y0 / BLOCK) * BLOCK;
/** Haritanın bir şeridi */
export function cutBand(m: InkMap, [y0, y1]: [number, number]): InkMap {
  if (y0 === 0 && y1 === m.h) return m;
  const from = bandStart(y0), r0 = from / BLOCK, rows = Math.ceil((y1 - from) / BLOCK);
  const ink = m.ink.slice(from * m.w, y1 * m.w);
  // Hizalama için alınan fazladan satırlar öteki şeridin yazısını taşımasın
  ink.fill(0, 0, (y0 - from) * m.w);
  return { ink, peak: m.peak.slice(r0 * m.cols, (r0 + rows) * m.cols), w: m.w, h: y1 - from, cols: m.cols, rows };
}

/**
 * Yazının rengi, kutunun içindeki en koyu yazı piksellerinden: yeşil ve mavi kazanç, kırmızı kayıp. Zemin renkli olabilir (seçili satır),
 * bu yüzden yalnızca zeminden en çok ayrılan pikseller sayılır. Renksiz (beyaz, gri, siyah) yazıda null.
 */
export function toneIn(px: ArrayLike<number>, { ink, w, h }: InkMap, { x0, y0, x1, y1 }: { x0: number; y0: number; x1: number; y1: number }): 'up' | 'down' | null {
  const [a, b, c, d] = [Math.max(0, Math.floor(x0)), Math.max(0, Math.floor(y0)), Math.min(w, Math.ceil(x1)), Math.min(h, Math.ceil(y1))];
  let top = 0;
  for (let y = b; y < d; y++) for (let x = a; x < c; x++) top = Math.max(top, ink[y * w + x]);
  if (top < 40) return null;
  const sum = [0, 0, 0];
  let n = 0;
  for (let y = b; y < d; y++) for (let x = a; x < c; x++) {
    if (ink[y * w + x] < top * 0.7) continue;
    for (let k = 0; k < 3; k++) sum[k] += px[(y * w + x) * 4 + k];
    n++;
  }
  const [r, g, u] = sum.map((v) => v / n);
  const clear = 0.22 * Math.max(r, g, u, 90);
  if (r - Math.max(g, u) > clear) return 'down';
  if (g - r > clear && g - u > clear / 3) return 'up';
  return u - r > 1.5 * clear && u - g > clear / 2 ? 'up' : null;
}

/** Adımları ara vermeden sonuna kadar yürütür */
export function finish<T>(steps: Generator<void, T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/** Çeyrek tur döndürülmüş RGBA pikseller: `right` saat yönünde */
export function quarterTurn(px: ArrayLike<number>, w: number, h: number, right: boolean): Uint8Array {
  const out = new Uint8Array(px.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const from = (y * w + x) * 4;
    const to = ((right ? x : w - 1 - x) * h + (right ? h - 1 - y : y)) * 4;
    for (let c = 0; c < 4; c++) out[to + c] = px[from + c];
  }
  return out;
}
