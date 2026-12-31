import { inflateSync } from 'node:zlib';

/** Test görüntüleri için küçük PNG çözücü (8 bit: gri, RGB, paletli, RGBA; geçmeli değil) → RGBA pikseller */
export function decodePng(file: Uint8Array): { w: number; h: number; px: Uint8Array } {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  let [w, h, depth, color] = [0, 0, 8, 6];
  let palette = new Uint8Array();
  const parts: Uint8Array[] = [];
  for (let at = 8; at < file.length;) {
    const size = view.getUint32(at);
    const name = String.fromCharCode(...file.subarray(at + 4, at + 8));
    const body = file.subarray(at + 8, at + 8 + size);
    if (name === 'IHDR') [w, h, depth, color] = [view.getUint32(at + 8), view.getUint32(at + 12), body[8], body[9]];
    if (name === 'PLTE') palette = body;
    if (name === 'IDAT') parts.push(body);
    at += 12 + size;
  }
  const raw = new Uint8Array(inflateSync(Buffer.concat(parts)));
  const channels = { 0: 1, 2: 3, 3: 1, 6: 4 }[color]!;
  const [row, step] = [Math.ceil((w * channels * depth) / 8), Math.max(1, (channels * depth) >> 3)];
  const lines = new Uint8Array(row * h);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const i = y * row + x;
      const [a, b, c] = [x >= step ? lines[i - step] : 0, y ? lines[i - row] : 0, x >= step && y ? lines[i - row - step] : 0];
      const p = a + b - c;
      const near = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      lines[i] = raw[y * (row + 1) + 1 + x] + [0, a, b, (a + b) >> 1, near][filter];
    }
  }
  const px = new Uint8Array(w * h * 4).fill(255);
  for (let i = 0; i < w * h; i++) {
    const s = Math.floor(i / w) * row + ((i % w) * channels * depth) / 8;
    if (color === 3) {
      const k = (lines[Math.floor(s)] >> (8 - depth - (s % 1) * 8)) & ((1 << depth) - 1);
      px.set(palette.subarray(k * 3, k * 3 + 3), i * 4);
    } else px.set(color === 0 ? [lines[s], lines[s], lines[s]] : lines.subarray(s, s + 3), i * 4);
  }
  return { w, h, px };
}
