import { DAY_FULL_NAMES, DAY_NAMES, rangeText, type DayTotals, type Weekdays } from '../../lib/calendarMonth';
import { formatR } from '../../lib/format';
import { MIN_SAMPLE } from '../../lib/sampleSize';
import { rTone } from '../../lib/tone';

/**
 * Takvimin altında haftanın günleri: görünen aydan değil, aralıktaki bütün işlemlerden; aralık başlığın yanında yazar. En iyi gün çıkarılınca
 * kalan toplam, sonucun tek bir güne dayanıp dayanmadığını gösterir. Az gözlem soluktur, gün eleme önerisi yoktur. Geniş ekranda sütunlar
 * takvimle aynı hizada, dar ekranda günler satırdır.
 */
const rest = (d: DayTotals) => (d.rest === null ? '—' : formatR(d.rest));
const tone = (d: DayTotals, v: number) => (d.days < MIN_SAMPLE ? 'text-zinc-400' : rTone(v));

export function WeekdayStats({ data, columns }: { data: Weekdays; /** Takvimin gün sütunu sayısı */ columns: number }) {
  const shown = data.rows.slice(5).some((d) => d.days) ? 7 : columns;
  const list = [...data.rows.slice(0, shown).map((d, i) => ({ ...d, name: DAY_NAMES[i], full: DAY_FULL_NAMES[i] })), { ...data.all, name: 'Hepsi', full: 'Bütün Günler' }];
  const last = list.length - 1;
  return (
    <div className="border-t border-zinc-800 py-4 sm:py-5">
      <div className="card-x flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
        <h4 className="text-sm font-semibold text-zinc-200">Haftanın Günleri</h4>
        <span className="text-label text-zinc-300 tabular-nums">{rangeText(data.from, data.to)}</span>
        <p className="max-lg:w-full lg:ml-auto text-label text-zinc-500">
          Görünen ay değil, bu aralıktaki bütün işlemler.<span className="max-lg:hidden"> Büyük sayı, işlem yapılan gün başına ortalama.</span>
        </p>
      </div>

      <div className="max-lg:hidden mt-3 px-[calc(var(--card-x)-1rem)] grid gap-1.5" style={{ gridTemplateColumns: `repeat(${shown}, minmax(0, 1fr)) minmax(0, 0.9fr)` }}>
        {list.map((d, i) => (
          <div key={d.name} role="group" aria-label={d.days ? `${d.full}: ${d.days} İşlem Günü, Toplam ${formatR(d.netR)}, Gün Başına ${formatR(d.avgR)}, En İyi Gün Hariç ${rest(d)}` : `${d.full}: İşlem Yok`} className={`min-w-0 px-4 flex flex-col ${i === last ? 'items-end text-right' : ''}`}>
            <span className="text-label text-zinc-500">{d.name}</span>
            <span className={`mt-0.5 text-lg font-semibold leading-tight ${d.days ? tone(d, d.avgR) : 'text-zinc-600'}`}>{d.days ? formatR(d.avgR) : '—'}</span>
            {d.days > 0 && (
              <>
                <span className="text-label text-zinc-500 tabular-nums">{d.days} Gün, {formatR(d.netR)}</span>
                <span className="text-label text-zinc-500 tabular-nums">En İyi Gün Hariç {rest(d)}</span>
              </>
            )}
          </div>
        ))}
      </div>

      <div className="lg:hidden card-x mt-3">
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="align-bottom text-label text-zinc-500 [&>th]:pb-1.5 [&>th]:pl-3 [&>th]:font-normal [&>th]:text-right">
              <td />
              {['Gün', 'Net R', 'Ort.'].map((x) => <th key={x} scope="col">{x}</th>)}
              <th scope="col" className="w-[5.5rem]">En İyi Gün Hariç</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/80">
            {list.map((d, i) => (
              <tr key={d.name} className="[&>td]:py-2 [&>td]:pl-3 [&>td]:text-right">
                <th scope="row" className={`py-2 text-left ${i === last ? 'font-medium text-zinc-200' : 'font-normal text-zinc-400'}`}>{d.name}</th>
                <td className="text-zinc-300">{d.days || '—'}</td>
                <td className={d.days ? 'text-zinc-300' : 'text-zinc-600'}>{d.days ? formatR(d.netR) : '—'}</td>
                <td className={`font-semibold ${d.days ? tone(d, d.avgR) : 'text-zinc-600'}`}>{d.days ? formatR(d.avgR) : '—'}</td>
                <td className={d.rest === null ? 'text-zinc-600' : 'text-zinc-300'}>{rest(d)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
