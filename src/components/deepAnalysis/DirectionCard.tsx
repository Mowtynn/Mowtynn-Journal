import { formatPct, formatShare, rnum } from '../../lib/format';
import type { AfterStop, Reached } from '../../lib/market/afterStop';
import { lackText } from '../../lib/market/left';
import type { Adverse, DirectionReading, DirectionStat } from '../../lib/market/insights';
import { MIN_SAMPLE } from '../../lib/sampleSize';

/** Çubuğun üstündeki beyaz çizgi: rastgele girişin oranı */
const Mark = ({ at }: { at: number }) => <span className="absolute -inset-y-1 w-0.5 -ml-px rounded-full bg-zinc-100 ring-2 ring-zinc-900" style={{ left: `${at}%` }} />;

/**
 * Yön ve stop: girişten 12 saat sonra fiyat işlemin yönünde miydi? Yanındaki çizgi rastgele girişin oranıdır (önceki ve sonraki 10 günün her
 * saatinde, aynı yönde); trendin payı böyle ayrılır. İsabet (kaçında lehte) ile kapsam (kaçının fiyatı biliniyor) ayrı yazar. Stop olanlarda yalnızca
 * görülen yazar, neden stop olunduğu buradan çıkmaz: stoptan sonra, 12. saatte fiyat girişin hangi yanındaydı ve o ana kadar hedefe değdi mi.
 * En altta kazananların ters gidişi: stop dar mı, boşa mı geniş?
 */
function Line({ name, s }: { name: string; s: DirectionStat }) {
  const pct = s.total ? (s.right / s.total) * 100 : 0;
  const base = s.random * 100;
  return (
    <div>
      <p className="flex items-baseline justify-between gap-4">
        <span className="text-sm font-medium text-zinc-200">{name}</span>
        <b className={`text-xl font-semibold tabular-nums ${s.total ? 'text-zinc-50' : 'text-zinc-600'}`}>{s.total ? formatPct(pct) : '—'}</b>
      </p>
      <p className="flex gap-x-4 text-label text-zinc-500 tabular-nums">
        {s.total > 0 && <span>İsabet {s.right}/{s.total}</span>}
        <span>Kapsam {s.total}/{s.all}</span>
      </p>
      {s.total > 0 && (
        <>
          <span className="relative block mt-2.5 h-2 rounded-full bg-zinc-800" aria-hidden>
            <span className="bar-grow absolute inset-y-0 left-0 rounded-full bg-blue-400/80" style={{ width: `${pct}%` }} />
            <Mark at={base} />
          </span>
          <span className="relative block h-5 mt-1.5 text-label text-zinc-400">
            <span className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `clamp(3rem, ${base}%, calc(100% - 3rem))` }}>Rastgele {formatPct(base)}</span>
          </span>
        </>
      )}
    </div>
  );
}

/** Stoptan sonra hedefe varanlar; değerlendirilebilen yoksa "—" */
const Reach = ({ name, s: { hit, total } }: { name: string; s: Reached }) => (
  <div className="flex items-baseline justify-between gap-4">
    <dt className="text-sm text-zinc-400">{name}</dt>
    <dd className="tabular-nums"><b className={`font-semibold ${total ? 'text-zinc-100' : 'text-zinc-600'}`}>{total ? formatShare(hit, total) : '—'}</b>{total > 0 && <span className="ml-2 text-label text-zinc-500">{hit}/{total}</span>}</dd>
  </div>
);

export function DirectionCard({ data, all, adverse, after }: { data: DirectionReading; /** Sayılan bütün işlemler */ all: number; adverse: Adverse | null; after: AfterStop | null }) {
  const { short, long, stops } = data;
  const n = stops.ahead + stops.behind;
  const { late = 0, wait = 0, unsure = 0 } = after?.skipped ?? {};
  const left = late + wait + unsure;
  const lacks = after ? lackText(after.lacks, 'stopun') : [];
  const why = [late && 'süreden sonra gelmiş', wait && 'fiyatı eksik ya da süresi dolmamış', unsure && 'hedef aynı mumda görülmüş'].filter(Boolean).join(', ');
  return (
    <section className="card overflow-hidden" aria-label="Yön ve Stop">
      <div className="card-head">
        <h3 className="heading-1">Yön ve Stop</h3>
        <span className="text-label text-zinc-500 tabular-nums">{short.total + long.total}/{all} İşlem</span>
      </div>
      <div className="card-body pt-0! grid gap-5 sm:grid-cols-2 sm:gap-10">
        <p className="sm:col-span-2 -mt-1 text-sm text-zinc-400">Girişten 12 saat sonra fiyat senin yönünde miydi? Beyaz çizgi rastgele giriş: önceki ve sonraki 10 gün, saatte bir, aynı yön.</p>
        {short.all > 0 && <Line name="Short" s={short} />}
        {long.all > 0 && <Line name="Long" s={long} />}
      </div>
      {n > 0 && (
        <div className="card-body border-t border-zinc-800">
          <p className="flex items-baseline justify-between gap-4">
            <span className="text-sm font-medium text-zinc-200">Stop Olanlar, Girişten 12 Saat Sonra</span>
            <span className="shrink-0 text-label text-zinc-500 tabular-nums">{n}/{stops.all} İşlem</span>
          </p>
          <span className="relative flex gap-1 mt-3 h-2" aria-hidden>
            {stops.ahead > 0 && <span className="bar-grow rounded-full bg-blue-400/80" style={{ flexGrow: stops.ahead }} />}
            {stops.behind > 0 && <span className="bar-grow rounded-full bg-zinc-600" style={{ flexGrow: stops.behind }} />}
            {stops.random !== null && <Mark at={stops.random * 100} />}
          </span>
          <div className="mt-2.5 flex justify-between gap-6 text-sm text-zinc-400">
            <span><b className="font-semibold text-zinc-100 tabular-nums">{stops.ahead}</b> Fiyat Lehte</span>
            <span className="text-right"><b className="font-semibold text-zinc-100 tabular-nums">{stops.behind}</b> Fiyat Aleyhte</span>
          </div>
          <p className="mt-1 text-label text-zinc-500">Yalnızca stopu platformda yazan ve 12 saat dolmadan değen işlemler.{stops.random !== null && ` Beyaz çizgi: aynı rastgele girişlerden stop olanların ${formatPct(stops.random * 100)} kadarında fiyat lehteydi.`}</p>
        </div>
      )}
      {after && (
        <div className="card-body border-t border-zinc-800">
          <p className="flex items-baseline justify-between gap-4">
            <span className="text-sm font-medium text-zinc-200">Stop Sonrası Hedef</span>
            <span className="shrink-0 text-label text-zinc-500 tabular-nums">{after.stops} Stop</span>
          </p>
          <dl className="mt-2 grid gap-1.5">
            <Reach name="Kendi TP'ne Varan" s={after.tp} />
            <Reach name="Referans Hedefe Varan" s={after.ref} />
          </dl>
          <p className="mt-2 text-label text-zinc-500">Girişten sonraki ilk 12 saatte, stop sonrası.{after.noTp > 0 && ` ${after.noTp} stopun emirdeki ilk TP'si bilinmiyor.`}{lacks.length > 0 && ` Referansta sayılmayan: ${lacks.join(', ')}.`}{left > 0 && ` ${left} stop ölçülemedi: ${why}.`}</p>
        </div>
      )}
      {adverse && adverse.worst.length >= MIN_SAMPLE && (
        <div className="card-body border-t border-zinc-800">
          <p className="flex items-baseline justify-between gap-4">
            <span className="text-sm font-medium text-zinc-200">Kazananlar Stopa Ne Kadar Yaklaştı</span>
            <span className="text-label text-zinc-500 tabular-nums">{adverse.worst.length}/{adverse.all} İşlem</span>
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
