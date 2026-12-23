import React, { useMemo } from 'react';
import type { Trade } from '../types';
import type { EdgeStats } from '../lib/edgeStats';
import { EDGE_PROOF_MIN } from '../lib/sampleSize';
import { breakevenWinRateOf, recentR } from '../lib/stats';
import { equityCurve } from '../lib/performance';
import { formatPct, formatR } from '../lib/format';
import { rTone } from '../lib/tone';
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

/** Ana Panel özeti: solda toplam ve eğri, sağda kazanma oranı ile işlem başı R. Ayrıntı Detaylı Analiz'de. */
const StatsDashboard = React.memo(function StatsDashboard({ edge, trades, hour }: { edge: EdgeStats; trades: Trade[]; /** Saat başı değişir: son 7 / 30 gün açık sayfada da güncel kalır */ hour?: number }) {
  const curve = useMemo(() => equityCurve(trades), [trades]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const [week, month] = useMemo(() => [recentR(trades, 7), recentR(trades, 30)], [trades, hour]);
  const n = edge.n;
  if (!n) return null;
  const be = breakevenWinRateOf(trades);
  const proven = n >= EDGE_PROOF_MIN;
  const verdict = !proven ? `Kanıt İçin ${EDGE_PROOF_MIN - n} İşlem Daha` : edge.expLo > 0 ? 'Kanıtlandı: %95 Güvenle Artıda' : edge.expHi < 0 ? '%95 Güvenle Ekside' : 'Henüz Belirsiz';

  return (
    <section aria-label="Özet" className="card grid lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] overflow-hidden">
      <div className="card-body flex flex-col gap-4 min-w-0">
        <div className="flex items-start justify-between gap-6">
          <div>
            <p className="text-sm text-zinc-400">Net R</p>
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
          {/* Çubuk: kazanma oranı; işaret: bu kazanç / kayıp boyuyla başabaş için gereken oran */}
          <div className="relative mt-3 h-1.5 rounded-full bg-zinc-800" aria-hidden>
            <span className="bar-grow absolute inset-y-0 left-0 rounded-full bg-emerald-400/80" style={{ width: `${edge.winRate}%` }} />
            {be !== null && <span className="absolute -inset-y-1 w-0.5 rounded-full bg-zinc-300" style={{ left: `${be}%` }} />}
          </div>
          <p className="mt-2.5 text-label text-zinc-400">
            {edge.wins}&nbsp;Kazanç, {edge.losses}&nbsp;Kayıp{edge.breakevens ? `, ${edge.breakevens}\u00a0BE` : ''}
            {/* Çubuktaki işaretin adı; telefonda kendi satırında */}
            {be !== null && <><span className="max-sm:hidden">, </span><span className="max-sm:block">Başabaş {formatPct(be)}</span></>}
          </p>
        </div>
        <div className="card-body min-w-0">
          <p className="text-sm text-zinc-400">İşlem Başı</p>
          <p className={`mt-0.5 text-2xl font-semibold ${tone(edge.expectancy)}`}>
            <AnimatedNumber value={edge.expectancy} format={formatR} />
          </p>
          <div className="relative mt-3 h-1.5 rounded-full bg-zinc-800 overflow-hidden" aria-hidden>
            <span className="bar-grow absolute inset-y-0 left-0 rounded-full bg-blue-400/80" style={{ width: `${Math.min(100, (n / EDGE_PROOF_MIN) * 100)}%` }} />
          </div>
          <p className="mt-2.5 text-label text-zinc-400">{verdict}</p>
        </div>
      </div>
    </section>
  );
});

export default StatsDashboard;
