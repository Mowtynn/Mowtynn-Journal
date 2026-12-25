import { formatPct, formatR } from '../../lib/format';
import type { TargetTest } from '../../lib/market/insights';
import { EDGE_PROOF_MIN } from '../../lib/sampleSize';
import { rTone } from '../../lib/tone';
import { RBar } from '../tradeList/TradeTable';

/**
 * Hedef testi: aynı girişler, aynı stoplar; hedef hep aynı R olsaydı işlem başına ne kalırdı. Son satır gerçek sonuçtur. Az işlemde
 * aradaki fark şans olabilir, altında yazar.
 */
const GRID = 'grid items-center gap-x-4 grid-cols-[6.25rem_minmax(0,1fr)_2.75rem_3.75rem]';

export function TargetCard({ data }: { data: TargetTest }) {
  const rows = [
    ...data.rows.map((r) => ({ name: `${r.target}R`, wins: r.wins, n: r.n, avg: r.netR / r.n, own: false })),
    { name: 'Senin Çıkışın', wins: data.own.wins, n: data.own.n, avg: data.own.netR / data.own.n, own: true },
  ];
  const hi = Math.max(0, ...rows.map((r) => r.avg));
  const lo = Math.max(0, ...rows.map((r) => -r.avg));
  return (
    <section className="card overflow-hidden" aria-label="Hedef Testi">
      <div className="card-head">
        <h3 className="heading-1">Hedef Testi</h3>
        <span className="text-label text-zinc-500">{data.own.n} İşlem</span>
      </div>
      <div className="card-body pt-0!">
        <p className="-mt-1 text-sm text-zinc-400">Aynı girişler, stop yerinde. Hedefin hep aynı R olsaydı işlem başına ne kalırdı?</p>
        <div className={`${GRID} mt-4 text-label text-zinc-500`}>
          <span>Hedef</span>
          <span />
          <span className="text-right">WR</span>
          <span className="text-right">Ort.</span>
        </div>
        <ul>
          {rows.map((r) => (
            <li key={r.name} className={`${GRID} min-h-9 text-sm tabular-nums ${r.own ? 'mt-1.5 pt-1.5 border-t border-zinc-800' : ''}`}>
              <span className={r.own ? 'font-medium text-zinc-100' : 'text-zinc-300'}>{r.name}</span>
              <RBar r={r.avg} lo={lo} max={hi} />
              <span className="text-right text-zinc-300">{formatPct((r.wins / r.n) * 100)}</span>
              <b className={`text-right font-semibold ${rTone(r.avg)}`}>{formatR(r.avg)}</b>
            </li>
          ))}
        </ul>
        {data.own.n < EDGE_PROOF_MIN && <p className="mt-3 text-label text-zinc-500">{EDGE_PROOF_MIN} işleme kadar yalnızca fikir verir, aradaki fark şans olabilir.</p>}
      </div>
    </section>
  );
}
