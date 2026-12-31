import type { Place, ShotLine } from './shotBasics';
import { bandStart, closeUps, cutBand, inkMap, inkRender, quarterTurn, readPlan, splitBands, toneIn, type InkMap, type ReadPass } from './shotImage';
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
/** Kaydırarak alınmış uzun görüntü bu boyda (px) şeritlere bölünür: rakamlar küçülmez, okuyucunun boy sınırı aşılmaz */
const BAND_HEIGHT = 5000;

/** Resmin kenarına bundan yakın biten yazının (px) bir parçası dışarıda kalmıştır; kalmadıysa da boşluksuz rakam yanlış okunur */
const EDGE = 1.5;

const isEmpty = (r: ShotResult) => !r.positions.length && !r.tables && !r.legs?.length && !r.open?.length;

/** Satırın çevresiyle birlikte şeridi */
const around = ({ top, bottom, h }: Place, height: number): [number, number] => [Math.max(0, Math.floor(top - 0.7 * h)), Math.min(height, Math.ceil(bottom + 0.7 * h))];

/** Yazıdaki fiyat, tutar ve saatler ("1.10200", "14:22"): yan duran ekranda neredeyse hiç çıkmaz */
const legible = (lines: readonly ShotLine[]): number => lines.reduce((n, l) => n + (l.text.match(/(?<![\d.,:])\d{1,5}[.,:]\d{2,5}(?![\d.,])/g)?.length ?? 0), 0);
/** Düz duran işlem ekranında ya da grafikte en az bu kadarı okunur */
const UPRIGHT = 6;

/** Görüntüyü okur. Hiçbir satır çıkmadıysa ve sayıları da okunmuyorsa ekran yan duruyordur: iki yöne çevrilip yeniden bakılır */
export async function readPicture(picture: Picture, lanes: number, recognize: Recognize, progress: (p: number) => void, pace: Pace): Promise<ShotResult> {
  const { result, figures } = await readUpright(picture, lanes, recognize, progress, pace);
  const { px, map: { w, h } } = picture;
  if (!isEmpty(result) || figures >= UPRIGHT) return result;
  for (const right of [true, false]) {
    const turned = quarterTurn(px, w, h, right);
    const again = await readUpright({ px: turned, map: await pace(inkMap(turned, h, w)) }, lanes, recognize, () => {}, pace);
    if (!isEmpty(again.result)) return again.result;
  }
  return result;
}

async function readUpright({ px, map }: Picture, lanes: number, recognize: Recognize, progress: (p: number) => void, pace: Pace): Promise<{ result: ShotResult; figures: number }> {
  const { w, h } = map;
  // Bilgisayarda iki okuma aynı anda, şeritlere bölünerek
  const atOnce = Math.min(2, lanes);
  const bands = splitBands(map, Math.max(lanes / atOnce, Math.ceil(h / BAND_HEIGHT)));

  const readBand = async (band: [number, number], pass: ReadPass, lane: number, at: (p: number) => void): Promise<ShotLine[]> => {
    const ink = await pace(inkRender(cutBand(map, band), pass));
    const lines = linesFrom(await recognize(ink.bytes, lane, at), pass.scale, bandStart(band[0]), (box) => toneIn(px, map, box));
    return lines.map((l) => (l.top <= EDGE || l.bottom >= h - EDGE ? { ...l, edge: true } : l));
  };
  /** İşleri okuyuculara dağıtır; sonuçlar iş sırasıyla döner */
  const spread = async <T, R>(jobs: readonly T[], run: (job: T, lane: number, i: number) => Promise<R>): Promise<R[]> => {
    const out: R[] = [];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(lanes, jobs.length) }, async (_, lane) => { while (next < jobs.length) { const i = next++; out[i] = await run(jobs[i], lane, i); } }));
    return out;
  };

  const shots: ShotResult[] = [];
  let figures = 0;
  const full = async (passes: readonly ReadPass[], from: number, to: number) => {
    const part = passes.flatMap(() => bands.map(() => 0));
    const tell = (i: number, p: number) => { part[i] = p; progress(from + ((to - from) * part.reduce((a, b) => a + b, 0)) / part.length); };
    const lines = await spread(passes.flatMap((pass) => bands.map((band) => ({ pass, band }))), async ({ pass, band }, lane, i) => {
      const read = await readBand(band, pass, lane, (p) => tell(i, p));
      tell(i, 1);
      return read;
    });
    passes.forEach((_, k) => {
      const all = lines.slice(k * bands.length, (k + 1) * bands.length).flat();
      figures = Math.max(figures, legible(all));
      shots.push(parseShot(all));
    });
  };

  const plan = readPlan(w, h);
  progress(0);
  for (let k = 0; k < 2; k += atOnce) await full(plan.slice(k, k + atOnce), (FULL_SHARE * k) / 2, (FULL_SHARE * (k + atOnce)) / 2);
  // İşleme benzeyen satırlar var ama hiçbiri çözülemedi: öteki büyütmeler de denenir
  if (shots.every((s) => !s.positions.length && !s.tables && !s.legs) && shots.some((s) => s.lost.length)) await full(plan.slice(2), FULL_SHARE, 0.95);

  let { result, open } = voteShots(shots);
  const close = closeUps(w, h);
  for (let k = 0; k < close.length && open.length && (result.positions.length || result.tables || result.legs?.length); k++) {
    const read = await spread(open.slice(0, MOST_CLOSE), (row, lane) => readBand(around(row, h), close[k], lane, () => {}));
    // Tek satırdan hangi sekme olduğu anlaşılmaz
    for (const lines of read) shots.push({ ...parseShot(lines, undefined, result.view), near: true });
    progress(FULL_SHARE + ((1 - FULL_SHARE) * (k + 1)) / close.length);
    ({ result, open } = voteShots(shots));
  }
  progress(1);
  return { result, figures };
}
