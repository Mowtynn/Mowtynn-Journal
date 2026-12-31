import { readFileSync } from 'node:fs';
import { createWorker, type Worker } from 'tesseract.js';
import { readPicture } from '../src/lib/shotFlow';
import { finish, inkMap } from '../src/lib/shotImage';
import type { ReadBlock } from '../src/lib/shotLines';
import type { ShotResult } from '../src/lib/shotText';
import { decodePng } from './png';

/** Görüntü testlerinin ortak araçları: tests/gorsel içindeki PNG'ler uygulamanın kendi okuyucusuyla, pikselden okunur */
let worker: Promise<Worker> | null = null;
const reader = () => (worker ??= createWorker('eng', 1, { langPath: 'public/okuyucu', gzip: true, cacheMethod: 'none' }).then(async (w) => { await w.setParameters({ tessedit_pageseg_mode: '6' as never }); return w; }));
export const closeReader = async (): Promise<void> => { await (await worker)?.terminate(); };

export interface Shot { w: number; h: number; px: Uint8Array }
export const shot = (name: string): Shot => decodePng(readFileSync(new URL(`./gorsel/${name}.png`, import.meta.url)));
export async function readPixels({ w, h, px }: Shot): Promise<ShotResult> {
  const recognize = async (bytes: Uint8Array) => (await (await reader()).recognize(Buffer.from(bytes) as never, {}, { text: false, blocks: true })).data.blocks as ReadBlock[] | null;
  return readPicture({ px, map: finish(inkMap(px, w, h)) }, 1, recognize, () => {}, async (steps) => finish(steps));
}
/** Ekranın bir parçası */
export const crop = ({ w, px }: Shot, top: number, bottom: number): Shot => ({ w, h: bottom - top, px: px.slice(top * w * 4, bottom * w * 4) });
