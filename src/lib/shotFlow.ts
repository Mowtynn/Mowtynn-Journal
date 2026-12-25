import type { Place, ShotLine } from './shotBasics';
import { bandStart, closeUps, cutBand, inkRender, readPlan, splitBands, toneIn, type InkMap, type ReadPass } from './shotImage';
import { linesFrom, type ReadBlock } from './shotLines';
import { parseShot, type ShotResult } from './shotText';
import { voteShots } from './shotVote';

/**
 * Görüntünün okunma akışı: iki kez okunur, alanlar oylanır; okumaların ayrı söylediği, sağlaması tutmayan ya da çözülemeyen satırlar yakından,
 * başka büyütmelerle yeniden okunur. Okuyucunun kendisi dışarıdan verilir (tarayıcıda lib/shotReader).
 */
export interface Picture { px: ArrayLike<number>; map: InkMap }
/** Hazırlanmış görseli okur; `lane` okuyucunun sırası, `at` ilerlemesi (0..1) */
export type Recognize = (bytes: Uint8Array, lane: number, at: (p: number) => void) => Promise<ReadBlock[] | null | undefined>;
/** Uzun hesabın yürütülüşü: tarayıcıda ekranı kilitlemeden */
export type Pace = <T>(steps: Generator<void, T>) => Promise<T>;

/** Bir turda yakından okunacak en çok satır: gürültülü görüntüde okuma uzayıp gitmez */
const MOST_CLOSE = 24;
/** İlk iki tam okumanın ilerleme çizgisindeki payı; kalanı kuşkulu satırlarındır */
const FULL_SHARE = 0.85;

/** Satırın çevresiyle birlikte şeridi */
const around = ({ top, bottom, h }: Place, height: number): [number, number] => [Math.max(0, Math.floor(top - 0.7 * h)), Math.min(height, Math.ceil(bottom + 0.7 * h))];

export async function readPicture({ px, map }: Picture, lanes: number, recognize: Recognize, progress: (p: number) => void, pace: Pace): Promise<ShotResult> {
  const { w, h } = map;
  // Bilgisayarda iki okuma aynı anda, şeritlere bölünerek
  const atOnce = Math.min(2, lanes);
  const bands = splitBands(map, lanes / atOnce);

  const readBand = async (band: [number, number], pass: ReadPass, lane: number, at: (p: number) => void): Promise<ShotLine[]> => {
    const ink = await pace(inkRender(cutBand(map, band), pass));
    return linesFrom(await recognize(ink.bytes, lane, at), pass.scale, bandStart(band[0]), (box) => toneIn(px, map, box));
  };
  /** İşleri okuyuculara dağıtır; sonuçlar iş sırasıyla döner */
  const spread = async <T, R>(jobs: readonly T[], run: (job: T, lane: number, i: number) => Promise<R>): Promise<R[]> => {
    const out: R[] = [];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(lanes, jobs.length) }, async (_, lane) => { while (next < jobs.length) { const i = next++; out[i] = await run(jobs[i], lane, i); } }));
    return out;
  };

  const shots: ShotResult[] = [];
  const full = async (passes: readonly ReadPass[], from: number, to: number) => {
    const part = passes.flatMap(() => bands.map(() => 0));
    const tell = (i: number, p: number) => { part[i] = p; progress(from + ((to - from) * part.reduce((a, b) => a + b, 0)) / part.length); };
    const lines = await spread(passes.flatMap((pass) => bands.map((band) => ({ pass, band }))), async ({ pass, band }, lane, i) => {
      const read = await readBand(band, pass, lane, (p) => tell(i, p));
      tell(i, 1);
      return read;
    });
    passes.forEach((_, k) => shots.push(parseShot(lines.slice(k * bands.length, (k + 1) * bands.length).flat())));
  };

  const plan = readPlan(w, h);
  progress(0);
  for (let k = 0; k < 2; k += atOnce) await full(plan.slice(k, k + atOnce), (FULL_SHARE * k) / 2, (FULL_SHARE * (k + atOnce)) / 2);
  // İşleme benzeyen satırlar var ama hiçbiri çözülemedi: öteki büyütmeler de denenir
  if (shots.every((s) => !s.positions.length && !s.tables) && shots.some((s) => s.lost.length)) await full(plan.slice(2), FULL_SHARE, 0.95);

  let { result, open } = voteShots(shots);
  const close = closeUps(w, h);
  for (let k = 0; k < close.length && open.length && (result.positions.length || result.tables); k++) {
    const read = await spread(open.slice(0, MOST_CLOSE), (row, lane) => readBand(around(row, h), close[k], lane, () => {}));
    for (const lines of read) shots.push(parseShot(lines));
    progress(FULL_SHARE + ((1 - FULL_SHARE) * (k + 1)) / close.length);
    ({ result, open } = voteShots(shots));
  }
  progress(1);
  return result;
}
