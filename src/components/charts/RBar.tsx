/** 0 çizgisinden sağa kazanç, sola kayıp. `lo` / `max`: çubuğun sol ve sağ ucundaki R (ikisi de artı sayı). `mark`: kıyas çizgisi */
export function RBar({ r, lo = 1, max, mark = null }: { r: number | null; lo?: number; max: number; mark?: number | null }) {
  const span = lo + max || 1;
  const zero = (lo / span) * 100;
  const w = r === null ? 0 : (Math.min(Math.abs(r), r < 0 ? lo : max) / span) * 100;
  return (
    <span aria-hidden className="relative block h-[5px] w-full rounded-full bg-zinc-800/70">
      {!!r && <span className={`absolute inset-y-0 rounded-full ${r > 0 ? 'bg-emerald-400/75' : 'bg-rose-400/75'}`} style={{ left: `${r < 0 ? zero - w : zero}%`, width: `${Math.max(w, 1.5)}%` }} />}
      {lo > 0 && <span className="absolute -inset-y-[3px] w-px bg-zinc-600" style={{ left: `${zero}%` }} />}
      {mark !== null && <span className="absolute -inset-y-[4px] w-0.5 -ml-px rounded-full bg-zinc-100 ring-2 ring-zinc-900" style={{ left: `${((mark + lo) / span) * 100}%` }} />}
    </span>
  );
}
