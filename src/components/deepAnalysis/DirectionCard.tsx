import { formatPct, rnum } from '../../lib/format';
import type { Adverse, DirectionReading, DirectionStat } from '../../lib/market/insights';
import { MIN_SAMPLE } from '../../lib/sampleSize';

/** Çubuğun üstündeki beyaz çizgi: rastgele girişin oranı */
const Mark = ({ at }: { at: number }) => <span className="absolute -inset-y-1 w-0.5 -ml-px rounded-full bg-zinc-100 ring-2 ring-zinc-900" style={{ left: `${at}%` }} />;

/**
 * Yön ve stop: girişten 12 saat sonra fiyat işlemin yönünde miydi? Yanındaki çizgi, aynı günlerde rastgele girilseydi çıkacak
 * orandır; trendin payı böyle ayrılır. Stoplar da ikiye ayrılır: yön doğruysa giriş erkendi, değilse yön yanlıştı;
 * rastgele girip aynı uzaklıkta stop olanların oranı orada da yazar. En altta kazananların ters gidişi: stop dar mı, boşa mı geniş?
 */
function Line({ name, s }: { name: string; s: DirectionStat }) {
  const pct = s.total ? (s.right / s.total) * 100 : 0;
  const base = s.random * 100;
  return (
    <div>
      <p className="flex items-baseline justify-between gap-4">
        <span className="text-sm font-medium text-zinc-200">{name} <span className="ml-1.5 text-label font-normal text-zinc-500 tabular-nums">{s.right} / {s.total}</span></span>
        <b className="text-xl font-semibold text-zinc-50 tabular-nums">{formatPct(pct)}</b>
      </p>
      <span className="relative block mt-2.5 h-2 rounded-full bg-zinc-800" aria-hidden>
        <span className="bar-grow absolute inset-y-0 left-0 rounded-full bg-blue-400/80" style={{ width: `${pct}%` }} />
        <Mark at={base} />
      </span>
      <span className="relative block h-5 mt-1.5 text-label text-zinc-400">
        <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `clamp(3rem, ${base}%, calc(100% - 3rem))` }}>Rastgele {formatPct(base)}</span>
      </span>
    </div>
  );
}

export function DirectionCard({ data, adverse }: { data: DirectionReading; adverse: Adverse | null }) {
  const { short, long, stops } = data;
  const n = stops.early + stops.wrong;
  return (
    <section className="card overflow-hidden" aria-label="Yön ve Stop">
      <div className="card-head">
        <h3 className="heading-1">Yön ve Stop</h3>
        <span className="text-label text-zinc-500">{short.total + long.total} İşlem</span>
      </div>
      <div className="card-body pt-0! grid gap-5 sm:grid-cols-2 sm:gap-10">
        <p className="sm:col-span-2 -mt-1 text-sm text-zinc-400">Girişten 12 saat sonra fiyat senin yönünde miydi? Beyaz çizgi, aynı günlerde rastgele girilseydi çıkacak oran.</p>
        {short.total > 0 && <Line name="Short" s={short} />}
        {long.total > 0 && <Line name="Long" s={long} />}
      </div>
      {n > 0 && (
        <div className="card-body border-t border-zinc-800">
          <p className="flex items-baseline justify-between gap-4">
            <span className="text-sm font-medium text-zinc-200">Stop Olan {n} İşlem</span>
            {stops.random !== null && <span className="text-label text-zinc-400 tabular-nums">Rastgele {formatPct(stops.random * 100)}</span>}
          </p>
          <span className="relative flex gap-1 mt-3 h-2" aria-hidden>
            {stops.early > 0 && <span className="bar-grow rounded-full bg-amber-300/75" style={{ flexGrow: stops.early }} />}
            {stops.wrong > 0 && <span className="bar-grow rounded-full bg-rose-400/75" style={{ flexGrow: stops.wrong }} />}
            {stops.random !== null && <Mark at={stops.random * 100} />}
          </span>
          <div className="mt-2.5 flex justify-between gap-6 text-sm text-zinc-400">
            <span><b className="font-semibold text-amber-200 tabular-nums">{stops.early}</b> Yön Doğru, Giriş Erken</span>
            <span className="text-right"><b className="font-semibold text-rose-300 tabular-nums">{stops.wrong}</b> Yön Yanlış</span>
          </div>
        </div>
      )}
      {adverse && adverse.worst.length >= MIN_SAMPLE && (
        <div className="card-body border-t border-zinc-800">
          <p className="flex items-baseline justify-between gap-4">
            <span className="text-sm font-medium text-zinc-200">Kazananlar Stopa Ne Kadar Yaklaştı</span>
            <span className="text-label text-zinc-500">{adverse.worst.length} İşlem</span>
          </p>
          {/* Her nokta bir kazanan işlem: solda giriş, sağda stop */}
          <span className="relative block mt-3.5 mx-[5px] h-2 before:absolute before:inset-y-0 before:-inset-x-[5px] before:rounded-full before:bg-zinc-800" aria-hidden>
            {adverse.worst.map((w, i) => <span key={i} className="absolute top-1/2 w-2.5 h-2.5 -ml-[5px] -mt-[5px] rounded-full bg-emerald-400/45" style={{ left: `${w * 100}%` }} />)}
          </span>
          <span className="mt-2 flex justify-between text-label text-zinc-500" aria-hidden><span>Giriş</span><span>Stop</span></span>
          <p className="mt-1 text-sm text-zinc-400">Yarısı en çok {rnum(adverse.median, 1)}R, %80’i en çok {rnum(adverse.most, 1)}R ters gitti.</p>
        </div>
      )}
    </section>
  );
}
