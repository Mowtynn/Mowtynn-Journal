import { useMemo } from 'react';
import type { Closing } from '../../lib/closeOrder';
import type { EdgeStats } from '../../lib/edgeStats';
import { fixed, formatPct, formatR } from '../../lib/format';
import { recentWindow, WINDOW } from '../../lib/recentWindow';
import { rTone } from '../../lib/tone';
import { RollingLine } from '../charts/RollingLine';

/**
 * Son 20 İşlem: Toplam R panelinin devamı. Solda işlem başı R, öncekilere göre farkı ve kayan ortalama; sağda iki dönemin ölçüleri. Kısa bir
 * düşüş rejim değişikliği sayılmaz: art arda iki pencere 19 işlemi paylaşır, uyarı eşiği bilerek yok. Yirmi işleme kadar tek satırdır.
 */
const ROWS: readonly [string, (e: EdgeStats) => string][] = [
  ['Kazanma Oranı', (e) => formatPct(e.winRate, 1)],
  ['Ortalama Kazanç', (e) => (e.wins ? formatR(e.avgWin) : '—')],
  ['Ortalama Kayıp', (e) => (e.losses ? formatR(-Math.abs(e.avgLoss)) : '—')],
  ['Profit Factor', (e) => (e.profitFactor === null ? '—' : fixed(e.profitFactor))],
];

export function RecentPanel({ list, byResult }: { /** Kapanış sırasıyla */ list: readonly Closing[]; /** Sonuç filtresi açık */ byResult: boolean }) {
  const { n, dayOnly, points, last, past, diff, unclear } = useMemo(() => recentWindow(list), [list]);
  if (n < WINDOW) {
    return (
      <div className="lg:col-span-2 border-t border-zinc-800 card-x py-3.5 flex items-baseline justify-between gap-4 text-sm">
        <span className="text-zinc-400">Son {WINDOW} İşlem</span>
        <span className="text-right text-zinc-300 tabular-nums"><b className="font-semibold">{n}/{WINDOW}</b><span className="text-label text-zinc-500"> · İlk Değer İçin {WINDOW - n} İşlem Daha</span></span>
      </div>
    );
  }
  const older = n - WINDOW;
  const note = [
    byResult && 'Sonuç filtreli: yalnızca seçilen sonuçlar kıyaslanıyor, beklenti değil.',
    unclear && `Son ${WINDOW} işlemin sınırında aynı gün kapanan işlemlerin sırası bilinmiyor, ortalama iki türlü çıkabilir.`,
    dayOnly > 0 && `${dayOnly} işlemin kapanış saati yazmıyor, yalnızca günüyle sıralandı.`,
  ].filter(Boolean).join(' ');
  return (
    <>
      <div className="card-body min-w-0 border-t border-zinc-800">
        <dl className="flex items-start justify-between gap-5">
          <div>
            <dt className="heading-2">Son {WINDOW} · İşlem Başı</dt>
            <dd className={`mt-0.5 text-xl font-semibold tabular-nums ${last ? rTone(last.expectancy, 'text-zinc-100') : 'text-zinc-600'}`}>{last ? formatR(last.expectancy) : '—'}</dd>
          </div>
          {older >= WINDOW && (
            <div className="text-right">
              <dt className="text-sm text-zinc-400">Önceki {older} İşleme Göre</dt>
              <dd className={`mt-0.5 text-lg font-semibold tabular-nums ${diff === null ? 'text-zinc-600' : rTone(diff, 'text-zinc-100')}`}>{diff === null ? '—' : formatR(diff)}</dd>
              {past && <dd className="text-label text-zinc-500 tabular-nums">Öncekiler {formatR(past.expectancy)}</dd>}
            </div>
          )}
        </dl>
        <RollingLine points={points} className="mt-3" />
        {note && <p className="mt-2 text-label text-zinc-500">{note}</p>}
      </div>
      <div className="border-t max-lg:border-zinc-800/80 lg:border-l border-zinc-800 card-x py-3 sm:py-4 flex flex-col justify-center">
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="text-label text-zinc-500">
              <td />
              <th scope="col" className="pb-1.5 pl-3 text-right font-normal">Son {WINDOW}</th>
              {older >= WINDOW && <th scope="col" className="pb-1.5 pl-3 text-right font-normal">Önceki {older}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/80">
            {ROWS.map(([label, read]) => (
              <tr key={label}>
                <th scope="row" className="py-2.5 text-left font-normal text-zinc-400">{label}</th>
                <td className="py-2.5 pl-3 text-right font-semibold text-zinc-100">{last ? read(last) : '—'}</td>
                {older >= WINDOW && <td className="py-2.5 pl-3 text-right text-zinc-300">{past ? read(past) : '—'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {older < WINDOW && <p className="mt-2 text-label text-zinc-500">Karşılaştırma {2 * WINDOW}. işlemde başlar, {2 * WINDOW - n} işlem kaldı.</p>}
      </div>
    </>
  );
}
