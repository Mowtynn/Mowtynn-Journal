import type { Worker } from 'tesseract.js';
import { readPicture } from './shotFlow';
import { inkMap } from './shotImage';
import type { ReadBlock } from './shotLines';
import type { ShotResult } from './shotText';

/**
 * Ekran görüntüsündeki yazıyı telefonun ya da bilgisayarın içinde okur; görüntü hiçbir yere gönderilmez. Okuyucu (~4 MB) yalnızca ilk görüntüde
 * iner ve tarayıcıda saklanır.
 */
export interface ReaderPaths {
  worker: string;
  core: string;
  lang: string;
}

const own = (file: string) => new URL(`okuyucu/${file}`, document.baseURI).href;
const defaults = (): ReaderPaths => ({ worker: own('worker.min.js'), core: own('tesseract-core-simd-lstm.wasm.js'), lang: own('').replace(/\/$/, '') });

/** Bundan geniş görüntü önce küçültülür */
const MAX_WIDTH = 4000;

/** Okuyucunun iki büyük dosyası (bayt): ilk indirmenin ilerlemesi buna göre gösterilir */
const CORE_BYTES = 3_899_472;
const LANG_BYTES = 1_976_314;
/** Bu süre boyunca hiç veri gelmezse indirme durmuş sayılır */
const STALL_MS = 20_000;
const START_MS = 30_000;

/** 'load': okuyucu iniyor (yalnızca ilk kez), 'read': görüntü okunuyor. `p` 0..1 */
export type ReadStep = 'load' | 'read';
export type OnProgress = (p: number, step: ReadStep) => void;

/** Bir okuyucu: ayrı iş parçacığında çalışır, aynı anda bir şerit okur */
interface Slot { ready: Promise<Worker>; at: (p: number) => void }
const slots: (Slot | null)[] = [];
let onLoad: (p: number) => void = () => {};
/** Aynı anda çalışacak okuyucu sayısı: telefonda bir, bilgisayarda çekirdeğe göre en çok altı */
const laneCount = () => {
  const cores = window.matchMedia('(min-width: 900px)').matches ? navigator.hardwareConcurrency ?? 2 : 1;
  return cores < 4 ? 1 : cores < 8 ? 2 : cores < 12 ? 4 : 6;
};
/** Boşta kalan fazla okuyucular bu kadar sonra kapanır (belleği bırakır); biri hep hazır bekler */
const IDLE_MS = 60_000;
let idle = 0;
const rest = () => {
  window.clearTimeout(idle);
  idle = window.setTimeout(() => { for (const s of slots.splice(1)) void s?.ready.then((w) => w.terminate()).catch(() => {}); }, IDLE_MS);
};

function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let timer = 0;
  const limit = new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error('Zaman aşımı')), ms); });
  return Promise.race([work, limit]).finally(() => window.clearTimeout(timer));
}

/** Dosyayı ilerlemesiyle indirir; okuyucu aynı adresi istediğinde tarayıcının önbelleğinden gelir */
async function download(url: string, onBytes: (n: number) => void): Promise<void> {
  const res = await within(STALL_MS, fetch(url));
  if (!res.ok) throw new Error(`Okuyucu inmedi (${res.status})`);
  const body = res.body?.getReader();
  if (!body) return void (await res.arrayBuffer());
  for (;;) {
    const { done, value } = await within(STALL_MS, body.read());
    if (done) return;
    onBytes(value.length);
  }
}

let files: Promise<void> | null = null;
function fetchFiles(paths: ReaderPaths): Promise<void> {
  files ??= (async () => {
    let bytes = 0;
    const add = (n: number) => { bytes += n; onLoad(Math.min(1, bytes / (CORE_BYTES + LANG_BYTES))); };
    await Promise.all([download(paths.core, add), download(`${paths.lang}/eng.traineddata.gz`, add)]);
  })();
  // İnmezse bir sonraki denemede yeniden başlar
  files.catch(() => { files = null; });
  return files;
}

function slot(i: number, paths: ReaderPaths): Slot {
  const known = slots[i];
  if (known) return known;
  const s: Slot = { at: () => {}, ready: Promise.resolve(null as never) };
  s.ready = (async () => {
    await fetchFiles(paths);
    const { createWorker } = await import('tesseract.js');
    const w = await within(START_MS, createWorker('eng', 1, {
      workerPath: paths.worker,
      corePath: paths.core,
      langPath: paths.lang,
      gzip: true,
      logger: (m: { status: string; progress: number }) => {
        if (m.status === 'recognizing text') s.at(m.progress);
      },
    }));
    // Satır satır düz metin: her satır soldan sağa bir bütün okunur
    await w.setParameters({ tessedit_pageseg_mode: '6' as never });
    return w;
  })();
  s.ready.catch(() => { slots[i] = null; });
  slots[i] = s;
  return s;
}

/** Okuyucuyu önceden hazırlar: görüntü seçilirken iner, okuma beklemeden başlar */
export const warmReader = (paths: ReaderPaths = defaults()): void => {
  for (let i = 0; i < laneCount(); i++) slot(i, paths).ready.catch(() => {});
  rest();
};

/** Uzun hesabı ekranı kilitlemeden yürütür: ~10 ms'de bir sırayı tarayıcıya bırakır */
async function smoothly<T>(steps: Generator<void, T>): Promise<T> {
  let t = performance.now();
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
    if (performance.now() - t < 10) continue;
    await new Promise<void>((next) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); next(); }; c.port2.postMessage(0); });
    t = performance.now();
  }
}

/** Resim öğesiyle açma: aktarılırken sonu eksik kalmış görüntüyü de (okunabilen kısmıyla) gösterir */
const loadImage = (file: Blob) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Görüntü açılamadı')); };
    img.src = url;
  });

async function pixels(file: Blob): Promise<{ data: Uint8ClampedArray; w: number; h: number }> {
  const img = await loadImage(file);
  const k = Math.min(1, MAX_WIDTH / img.naturalWidth);
  const w = Math.round(img.naturalWidth * k);
  const h = Math.round(img.naturalHeight * k);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  return { data: ctx.getImageData(0, 0, w, h).data, w, h };
}

/** Görüntü → işlemler (lib/shotFlow). Okuyucular ayrı iş parçacıklarında çalışır, aynı anda okunabilen şeritler onlara dağıtılır */
export async function readShot(file: Blob, progress: OnProgress = () => {}, paths: ReaderPaths = defaults()): Promise<ShotResult> {
  window.clearTimeout(idle);
  onLoad = (p) => progress(p, 'load');
  const first = slot(0, paths).ready;
  const { data, w, h } = await pixels(file);
  const map = await smoothly(inkMap(data, w, h));
  await first;
  try {
    return await readPicture({ px: data, map }, w > h ? laneCount() : 1, async (bytes, lane, at) => {
      const s = slot(lane, paths);
      const worker = await s.ready;
      s.at = at;
      return (await worker.recognize(bytes as never, {}, { text: false, blocks: true })).data.blocks as ReadBlock[] | null;
    }, (p) => progress(p, 'read'), smoothly);
  } finally {
    rest();
  }
}
