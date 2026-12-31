import { useMemo } from 'react';
import type { Trade } from '../../types';
import { formatPct, formatR } from '../../lib/format';
import { exitTest, type ExitGroup } from '../../lib/market/insights';
import { lackText } from '../../lib/market/left';
import { rTone } from '../../lib/tone';
import { RBar } from '../charts/RBar';
import { StopCompare } from './StopCompare';

/**
 * Çıkış testi: aynı girişler, aynı stop, başka hedef. Her işlem, hedefi geçmiş ya da stop olmuş olsa da satırın hedefiyle yeniden kapatılır;
 * yol, işlemlerle birlikte saklanan 5M mumlardandır. Beyaz çizgi rastgele girişin aynı hedefteki sonucudur (lib/market/read · randomRuns).
 * Sabit hedefler ile referans hedef ayrı örneklemlerdir: yalnızca adayı olan işlem referans satırına girmez. Her örneklemin altında onun gerçek
 * çıkışı durur, o da fiyattan; iki örneklem aynıysa gerçek çıkış bir kez yazılır.
 */
const GRID = 'grid items-center gap-x-3 sm:gap-x-4 grid-cols-[6.4rem_minmax(0,1fr)_2.5rem_3.4rem] sm:grid-cols-[6.75rem_minmax(0,1fr)_2.75rem_3.75rem]';

interface Line { name: string; wins: number; n: number; avg: number; random: number | null; own?: true }
const linesOf = ({ n, rows }: ExitGroup): Line[] => rows.map((r) => ({ name: r.target === null ? 'Referans Hedef' : `${r.target}R`, wins: r.wins, n, avg: r.netR / n, random: r.random }));
const ownOf = ({ n, own }: ExitGroup): Line => ({ name: 'Senin Çıkışın', wins: own.wins, n, avg: own.netR / n, random: null, own: true });

export function ExitCard({ trades }: { /** Sayılan bütün işlemler */ trades: readonly Trade[] }) {
  const data = useMemo(() => exitTest(trades), [trades]);
  if (!data) return null;
  const { fixed, ref, same, lacks } = data;
  const main = fixed ? [...linesOf(fixed), ...(ref && same ? linesOf(ref) : []), ownOf(fixed)] : [];
  const apart = ref && !same ? [...linesOf(ref), ownOf(ref)] : [];
  const all = [...main, ...apart].flatMap((r) => [r.avg, r.random ?? 0]);
  const hi = Math.max(0, ...all);
  const lo = Math.max(0, ...all.map((v) => -v));
  const compared = [...main, ...apart].some((r) => r.random !== null);
  const unsure = fixed?.unsure ?? ref!.unsure;
  const line = (part: string) => (r: Line) => (
    <li key={part + r.name} className={`${GRID} flex-1 min-h-9 text-sm tabular-nums ${r.own ? 'mt-1.5 pt-1.5 border-t border-zinc-800' : ''}`}>
      <span className={`whitespace-nowrap ${r.own || r.name === 'Referans Hedef' ? 'font-medium text-zinc-100' : 'text-zinc-300'}`}>{r.name}</span>
      <RBar r={r.avg} lo={lo} max={hi} mark={r.random} />
      <span className="text-right text-zinc-300">{formatPct((r.wins / r.n) * 100)}</span>
      <b className={`text-right font-semibold ${rTone(r.avg)}`}>{formatR(r.avg)}</b>
    </li>
  );
  return (
    <section className="card overflow-hidden flex flex-col" aria-label="Çıkış Testi">
      <div className="card-head">
        <h3 className="heading-1">Çıkış Testi</h3>
        <span className="text-label text-zinc-500 tabular-nums">{(fixed ?? ref)!.n}/{trades.length} İşlem</span>
      </div>
      <div className="card-body pt-0! flex-1 flex flex-col">
        <p className="-mt-1 text-sm text-zinc-400">Her işlem aynı stopla, satırdaki hedefte kapansaydı işlem başına ne kalırdı?{compared && ' Beyaz çizgi rastgele giriş: önceki ve sonraki 10 gün, haftası kapanmış olanlar, aynı hedef.'}</p>
        <div className={`${GRID} mt-4 text-label text-zinc-500`}>
          <span>Hedef</span>
          <span />
          <span className="text-right">WR</span>
          <span className="text-right">Ort.</span>
        </div>
        {/* Yanındaki kart daha uzunsa satırlar boşluğu paylaşır */}
        <ul className="flex-1 flex flex-col">
          {main.map(line('fixed'))}
          {ref && !same && <li className="mt-3 pt-3 border-t border-zinc-800 text-label text-zinc-500">Geçerli Referansı Olan {ref.n} İşlem</li>}
          {apart.map(line('ref'))}
          {!ref && (
            <li className={`${GRID} min-h-9 mt-1.5 pt-1.5 border-t border-zinc-800 text-sm`}>
              <span className="whitespace-nowrap font-medium text-zinc-400">Referans Hedef</span>
              <span />
              <span className="text-right text-zinc-600">—</span>
              <span className="text-right text-zinc-600">—</span>
            </li>
          )}
        </ul>
        <p className="mt-2 text-label text-zinc-500">
          Cuma kapanışına kadar hedefe de stopa da varmayan işlem o anki yerinden kapanmış sayılır.{unsure > 0 && ` ${unsure} işlem sayılmadı: hedef ve stop aynı mumda görüldü.`}{!same && lackText(lacks).length > 0 && ` Referans satırına girmeyen: ${lackText(lacks).join(', ')}.`}
        </p>
      </div>
      <StopCompare trades={trades} />
    </section>
  );
}
