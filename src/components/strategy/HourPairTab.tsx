import React, { useMemo } from 'react';
import { smartUpper } from '../../constants/constants';
import { Trade } from '../../types';
import { MIN_SAMPLE } from '../../lib/sampleSize';
import { formatR } from '../../lib/format';
import { nyHourInTr, shortHour } from '../../lib/tradingTime';
import { computeCoverage, hourPairTable } from '../../lib/asiaAnalytics';

const Card: React.FC<{ title: string; hint: string; children: React.ReactNode }> = ({ title, hint, children }) => (
  <section aria-label={title} className="bg-zinc-900/60 border border-zinc-800/80 rounded-2xl p-4 flex flex-col gap-3">
    <div>
      <h3 className="heading-3 text-zinc-300 m-0">{smartUpper(title)}</h3>
      <p className="text-label text-zinc-500 mt-1 leading-relaxed">{hint}</p>
    </div>
    {children}
  </section>
);

/** Yeterli örneklemli hücre renkli zeminle öne çıkar; azı zeminsiz ama okunur kalır (soluklaştırmak yazıyı okunmaz yapıyordu) */
const cellTone = (v: number, enough: boolean) => {
  const text = v > 0 ? 'text-emerald-300' : v < 0 ? 'text-rose-300' : 'text-zinc-300';
  if (!enough) return `${text} border-zinc-800/60`;
  return `${text} font-bold ${v > 0 ? 'bg-emerald-500/15 border-emerald-500/35' : v < 0 ? 'bg-rose-500/15 border-rose-500/35' : 'bg-zinc-800/60 border-zinc-700'}`;
};

/** Saat & Veri: giriş saati × parite tablosu ve hangi alanın ne kadar dolu olduğu */
export const HourPairTab = React.memo(function HourPairTab({ trades }: { trades: Trade[] }) {
  const { hours, pairs, cells } = useMemo(() => hourPairTable(trades), [trades]);
  const coverage = useMemo(() => computeCoverage(trades).filter((c) => c.base > 0), [trades]);

  return (
    <div className="space-y-3">
      <Card title="Giriş Saati × Parite" hint={`İşlem başı R ve işlem sayısı. Renkli hücreler en az ${MIN_SAMPLE} işlemli; diğerleri henüz karar verdirmez. Saatler New York, yanında Türkiye karşılığı.`}>
        {!hours.length || !pairs.length ? (
          <p className="text-label text-zinc-500 py-2">Giriş saati girilmiş işlem yok. Yeni işlemlerle dolar.</p>
        ) : (
          <div className="overflow-x-auto custom-scrollbar">
            <div className="grid gap-1.5 min-w-max sm:min-w-0" style={{ gridTemplateColumns: `max-content repeat(${pairs.length}, minmax(92px, 1fr))` }}>
              <span />
              {pairs.map((p) => (
                <div key={p} className="text-label font-semibold text-zinc-300 text-center pb-0.5">{p}</div>
              ))}
              {hours.map((h) => (
                <React.Fragment key={h}>
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2 justify-center sm:justify-start self-center pr-3 tabular-nums whitespace-nowrap leading-tight">
                    <span className="text-xs font-semibold text-zinc-200">{shortHour(h)}</span>
                    <span className="text-label text-zinc-500">{nyHourInTr(h)}</span>
                  </div>
                  {pairs.map((p) => {
                    const c = cells[`${h}|${p}`];
                    if (!c) return <div key={p} className="h-10 rounded-lg border border-zinc-800/40" aria-hidden />;
                    return (
                      <div key={p} className={`h-10 rounded-lg border flex items-baseline justify-center gap-1.5 pt-2.5 tabular-nums text-xs ${cellTone(c.expectancy, c.n >= MIN_SAMPLE)}`}>
                        {formatR(c.expectancy)}
                        <span className="text-label font-normal text-zinc-400">{c.n}</span>
                      </div>
                    );
                  })}
                </React.Fragment>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card title="Veri Eksiği" hint="Hangi alan ne kadar dolu. Yüzde düşükse o analiz eksik kalır.">
        <div className={`grid grid-cols-1 gap-2.5 ${coverage.length > 2 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
          {coverage.map((c) => (
            <div key={c.field} className="p-3 bg-zinc-950/50 border border-zinc-800/80 rounded-xl text-xs">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-zinc-200 font-semibold">{c.label}</span>
                <span className="text-label text-zinc-500 tabular-nums">
                  <b className={c.pct >= 80 ? 'text-emerald-400' : c.pct >= 40 ? 'text-zinc-200' : 'text-rose-400'}>%{c.pct}</b> · {c.filled}/{c.base}
                </span>
              </div>
              <div className="h-1.5 bg-zinc-800 rounded-full mt-2 overflow-hidden" aria-hidden>
                <div className={`h-full rounded-full ${c.pct >= 80 ? 'bg-emerald-500/80' : 'bg-zinc-500'}`} style={{ width: `${c.pct}%` }} />
              </div>
              <span className="text-label text-zinc-500 block mt-2 leading-snug">{c.unlocks}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
});
