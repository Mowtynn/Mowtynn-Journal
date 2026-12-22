import React, { useMemo } from 'react';
import { CalendarRange } from 'lucide-react';
import { Trade } from '../../types';
import { computeSameDayStats } from '../../lib/dayAnalytics';
import { fixed, formatR } from '../../lib/format';

const tone = (v: number) => (v > 0 ? 'text-emerald-300' : v < 0 ? 'text-rose-300' : 'text-zinc-300');

function Tile({ label, sub, children }: { label: string; sub: string; children: React.ReactNode }) {
  return (
    <div className="px-3 py-2 bg-zinc-950/50 border border-zinc-800/80 rounded-xl min-w-0">
      <span className="text-label text-zinc-500 block truncate">{label}</span>
      <span className="text-base font-bold tabular-nums text-zinc-200">{children}</span>
      <span className="text-label text-zinc-500 block leading-snug">{sub}</span>
    </div>
  );
}

/** Aynı gün çoklu işlem: aynı gün açılan işlemler birlikte mi kazanıp kaybediyor; çok işlemli günler iyi mi? */
export const SameDayCard = React.memo(function SameDayCard({ trades }: { trades: Trade[] }) {
  const s = useMemo(() => computeSameDayStats(trades), [trades]);
  if (!s.total) return null;
  const corr = s.correlation;
  const corrText =
    corr === null
      ? 'Ölçmek için en az 5 çok işlemli gün gerekir.'
      : corr >= 0.3
        ? 'Aynı gün işlemler büyük ölçüde birlikte kazanıp kaybediyor: tek bir karar gibi davranıyorlar.'
        : corr >= 0.1
          ? 'Aynı gün işlemler kısmen birlikte hareket ediyor.'
          : corr <= -0.3
            ? 'Aynı gün işlemler çoğunlukla ters sonuç veriyor (biri kazanırken diğeri kaybediyor): riskleri birbirini dengeliyor ama günün beklentisini de bölüyor.'
            : 'Aynı gün işlemler birbirinden büyük ölçüde bağımsız.';
  return (
    <section aria-label="Aynı gün çoklu işlem" className="bg-zinc-900/60 border border-zinc-800/80 rounded-2xl p-4 space-y-3">
      <div>
        <h3 className="text-sm font-bold text-zinc-100 font-sans flex items-center gap-2">
          <CalendarRange size={16} className="text-blue-400" /> Aynı Gün Çoklu İşlem
        </h3>
        <p className="text-label text-zinc-500 mt-0.5">Aynı gün açılan işlemler birlikte kazanıp kaybediyorsa risk tek işlemden büyüktür. Gün: New York günü.</p>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <Tile label="Çok işlemli gün" sub={`${s.days} günün · ${s.multiTrades} işlem`}>{s.multiDays}</Tile>
        <Tile label="Hep kazanç / kayıp" sub={`karışık: ${s.mixed} gün`}>
          <span className="text-emerald-300">{s.allWon}</span>
          <span className="text-zinc-500 font-normal"> / </span>
          <span className="text-rose-300">{s.allLost}</span>
        </Tile>
        <Tile label="Gün içi benzerlik" sub="korelasyon (−1…1)">
          <span className={corr !== null && corr >= 0.3 ? 'text-amber-300' : ''}>{corr === null ? '—' : fixed(corr, 2)}</span>
        </Tile>
        <Tile label="Bağımsız karar" sub={`${s.total} işlemden`}>≈ {s.effectiveN}</Tile>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {([
          ['Tek işlemli günler', s.singleDay],
          ['Çok işlemli günler', s.multiDay],
        ] as const).map(([l, e]) => (
          <div key={l} className="flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/40 px-3 py-2 text-xs">
            <span className="text-zinc-300 font-semibold">{l}</span>
            <span className="tabular-nums">
              <span className={`font-bold ${tone(e.expectancy)}`}>{e.n ? `${formatR(e.expectancy)}/gün` : '—'}</span>
              <span className="text-zinc-500"> · {e.n} gün{e.n ? ` · %${fixed(e.winRate, 0)} artı` : ''}</span>
            </span>
          </div>
        ))}
      </div>
      <p className="text-label text-zinc-400">{corrText}</p>
    </section>
  );
});
