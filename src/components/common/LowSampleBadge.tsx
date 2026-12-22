import { MIN_SAMPLE } from '../../lib/sampleSize';

/** "Az Veri" rozeti: bölümün tamamı (all) ya da tek satır MIN_SAMPLE işlemin altındaysa */
export function LowSampleBadge({ all = false, hint }: { all?: boolean; hint?: string }) {
  return (
    <span
      title={
        hint
          ? hint
          : all
          ? `Bu bölümdeki her satır ${MIN_SAMPLE} işlemin altında: sonuçlar yön gösterir, karar verdirmez`
          : `${MIN_SAMPLE} işlemden az: sonuç yön gösterir, karar verdirmez`
      }
      className="px-1.5 py-px rounded-md border border-zinc-700 bg-zinc-900 text-label font-bold text-zinc-400 uppercase tracking-wide whitespace-nowrap shrink-0"
    >
      Az Veri
    </span>
  );
}

/** Sonucun rengi; yuvarlama artığı (ör. 1e-16) nötr sayılır */
export const rTone = (v: number) => (v > 1e-9 ? 'text-emerald-400' : v < -1e-9 ? 'text-rose-400' : 'text-zinc-400');
