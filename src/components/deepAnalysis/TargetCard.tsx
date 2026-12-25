import { formatPct, formatR } from '../../lib/format';
import type { TargetTest } from '../../lib/market/insights';
import { rTone } from '../../lib/tone';
import { RBar } from '../tradeList/TradeTable';

/**
 * Hedef testi: aynı girişler, aynı stoplar; hedef hep aynı R olsaydı işlem başına ne kalırdı. Beyaz çizgi aynı günlerde rastgele girişin
 * aynı hedefteki sonucudur. Son satır gerçek sonuç.
 */
const GRID = 'grid items-center gap-x-4 grid-cols-[6.25rem_minmax(0,1fr)_2.75rem_3.75rem]';

export function TargetCard({ data }: { data: TargetTest }) {
  const rows = [
    ...data.rows.map((r) => ({ name: `${r.target}R`, wins: r.wins, n: r.n, avg: r.netR / r.n, random: r.random, own: false })),
    { name: 'Senin Çıkışın', wins: data.own.wins, n: data.own.n, avg: data.own.netR / data.own.n, random: null, own: true },
  ];
  const all = rows.flatMap((r) => [r.avg, r.random ?? 0]);
  const hi = Math.max(0, ...all);
  const lo = Math.max(0, ...all.map((v) => -v));
  const compared = rows.some((r) => r.random !== null);
  return (
    <section className="card overflow-hidden flex flex-col" aria-label="Hedef Testi">
      <div className="card-head">
        <h3 className="heading-1">Hedef Testi</h3>
        <span className="text-label text-zinc-500">{data.own.n} İşlem</span>
      </div>
      <div className="card-body pt-0! flex-1 flex flex-col">
        <p className="-mt-1 text-sm text-zinc-400">Aynı girişler, stop yerinde; hedefin hep aynı R olsaydı işlem başına ne kalırdı?{compared && ' Beyaz çizgi rastgele giriş.'}</p>
        <div className={`${GRID} mt-4 text-label text-zinc-500`}>
          <span>Hedef</span>
          <span />
          <span className="text-right">WR</span>
          <span className="text-right">Ort.</span>
        </div>
        {/* Yanındaki kart daha uzunsa satırlar boşluğu paylaşır */}
        <ul className="flex-1 flex flex-col">
          {rows.map((r) => (
            <li key={r.name} className={`${GRID} flex-1 min-h-9 text-sm tabular-nums ${r.own ? 'mt-1.5 pt-1.5 border-t border-zinc-800' : ''}`}>
              <span className={r.own ? 'font-medium text-zinc-100' : 'text-zinc-300'}>{r.name}</span>
              <RBar r={r.avg} lo={lo} max={hi} mark={r.random} />
              <span className="text-right text-zinc-300">{formatPct((r.wins / r.n) * 100)}</span>
              <b className={`text-right font-semibold ${rTone(r.avg)}`}>{formatR(r.avg)}</b>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
