import React, { useMemo } from 'react';
import type { Trade } from '../types';
import type { EdgeStats } from '../lib/edgeStats';
import { rangeNote } from '../lib/rangeNote';
import { SAMPLE_GOAL } from '../lib/sampleSize';
import { breakevenWinRateOf, recentR } from '../lib/stats';
import { equityCurve } from '../lib/performance';
import { formatPct, formatR } from '../lib/format';
import { rTone } from '../lib/tone';
import { useStatsStart } from '../lib/allTradesContext';
import { statsStartTitle } from '../lib/statsStart';
import { SinceNote } from './common/SinceNote';
import { AnimatedNumber } from './ui/AnimatedNumber';
import { EquityLine } from './charts/EquityLine';

const tone = (v: number) => rTone(v, 'text-zinc-100');
const signedR = (v: number) => formatR(v, 1);
const pct = (v: number) => formatPct(v);

/** Son dönem: R ve işlem sayısı */
function Period({ label, r, n }: { label: string; r: number; n: number }) {
  return (
    <div className="min-w-0">
      <dt className="text-label text-zinc-400">{label}</dt>
      <dd className={`mt-0.5 text-base font-semibold ${n ? tone(r) : 'text-zinc-500'}`}>{n ? formatR(r) : '—'}</dd>
    </div>
  );
}

interface StatsDashboardProps {
  edge: EdgeStats;
  trades: Trade[];
  /** Sonuç filtresi açık (yalnızca kazançlar, kayıplar …): ortalama strateji beklentisi, sayı da örneklem ilerlemesi değildir */
  byResult: boolean;
  /** Saat başı değişir: son 7 / 30 gün açık sayfada da güncel kalır */
  hour?: number;
  /** Başlangıç gününden önceki, özete girmeyen işlem sayısı */
  hidden?: number;
}

/** Ana Panel özeti: solda toplam ve eğri, sağda kazanma oranı ile işlem başı R. Ayrıntı Detaylı Analiz'de. */
const StatsDashboard = React.memo(function StatsDashboard({ edge, trades, byResult, hour, hidden = 0 }: StatsDashboardProps) {
  const { day, edit } = useStatsStart();
  const curve = useMemo(() => equityCurve(trades), [trades]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const [week, month] = useMemo(() => [recentR(trades, 7), recentR(trades, 30)], [trades, hour]);
  const n = edge.n;
  if (!n) {
    // İşlem var ama hepsi başlangıçtan önce: özet kaybolmaz, neden boş olduğunu söyler
    if (!day || !hidden) return null;
    return (
      <section aria-label="Özet" className="card card-body flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <p className="text-sm font-medium text-zinc-100">{statsStartTitle(day)}</p>
          <p className="mt-1 text-label text-zinc-400">O günden sonraki ilk işleminle özet burada görünür.</p>
        </div>
        <button type="button" onClick={edit} className="btn-secondary">Tarihi Değiştir</button>
      </section>
    );
  }
  const be = breakevenWinRateOf(trades);
  // Örneklem ilerlemesi, seçili başlangıç gününden: sayı dolunca da kanıt denmez, ortalamanın aralığı yazar
  const [sample, stage] = !byResult && n < SAMPLE_GOAL ? [`${n}/${SAMPLE_GOAL}`, 'İlk Değerlendirme'] : [`${n}`, rangeNote(edge, byResult)];

  return (
    <section aria-label="Özet" className="card grid lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] overflow-hidden">
      <div className="card-body flex flex-col gap-4 min-w-0">
        <div className="flex items-start justify-between gap-6">
          <div>
            <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-zinc-400">Net R <SinceNote /></p>
            <p className={`mt-0.5 text-4xl font-semibold ${tone(edge.netR)}`}>
              <AnimatedNumber value={edge.netR} format={signedR} />
            </p>
          </div>
          <dl className="flex gap-6 sm:gap-8 pt-0.5">
            <Period label="Son 7 Gün" {...week} />
            <Period label="Son 30 Gün" {...month} />
          </dl>
        </div>
        <EquityLine points={curve} className="h-24 sm:h-28 lg:h-auto lg:flex-1 lg:min-h-24" />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-1 border-t lg:border-t-0 lg:border-l border-zinc-800 divide-x lg:divide-x-0 lg:divide-y divide-zinc-800">
        <div className="card-body min-w-0">
          <p className="text-sm text-zinc-400">Kazanma Oranı</p>
          <p className="mt-0.5 text-2xl font-semibold text-zinc-100">
            <AnimatedNumber value={edge.winRate} format={pct} />
          </p>
          {/* Çubuk: kazanma oranı; işaret: bu kazanç / kayıp boyuyla breakeven için gereken oran */}
          <div className="relative mt-3 h-1.5 rounded-full bg-zinc-800" aria-hidden>
            <span className="bar-grow absolute inset-y-0 left-0 rounded-full bg-emerald-400/80" style={{ width: `${edge.winRate}%` }} />
            {be !== null && <span className="absolute -inset-y-1 w-0.5 rounded-full bg-zinc-300" style={{ left: `${be}%` }} />}
          </div>
          <p className="mt-2.5 text-label text-zinc-400">
            {edge.wins}&nbsp;Kazanç, {edge.losses}&nbsp;Kayıp{edge.breakevens ? `, ${edge.breakevens}\u00a0BE` : ''}
            {/* Çubuktaki işaretin adı; telefonda kendi satırında */}
            {be !== null && <><span className="max-sm:hidden">, </span><span className="max-sm:block">Breakeven {formatPct(be)}</span></>}
          </p>
        </div>
        <div className="card-body min-w-0">
          <p className="text-sm text-zinc-400">İşlem Başı</p>
          <p className={`mt-0.5 text-2xl font-semibold ${tone(edge.expectancy)}`}>
            <AnimatedNumber value={edge.expectancy} format={formatR} />
          </p>
          <div className="relative mt-3 h-1.5 rounded-full bg-zinc-800 overflow-hidden" aria-hidden>
            <span className="bar-grow absolute inset-y-0 left-0 rounded-full bg-blue-400/80" style={{ width: `${Math.min(100, (n / SAMPLE_GOAL) * 100)}%` }} />
          </div>
          <p className="mt-2.5 text-label text-zinc-400">{sample}&nbsp;İşlem{stage && <><span className="max-sm:hidden"> · </span><span className="max-sm:block">{stage}</span></>}</p>
        </div>
      </div>
    </section>
  );
});

export default StatsDashboard;
