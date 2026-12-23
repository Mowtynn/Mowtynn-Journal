import React, { useMemo } from 'react';
import type { DefinitionTitles, Trade } from '../../types';
import { avgROf, computeBreakdowns, winRateOf, type Breakdown, type BreakdownKey, type BreakdownRow } from '../../lib/performance';
import { MIN_SAMPLE } from '../../lib/sampleSize';
import { formatR } from '../../lib/format';
import { nyHourInTr, shortHour } from '../../lib/tradingTime';
import { RBar, rTone } from '../tradeList/TradeTable';

/**
 * Kırılımlar: formdaki her girdi için bir tablo (işlem tipi, yön, session, parite, giriş saati). Satıra tıklayınca o işlemler
 * açılır. 5 işlemden az satır soluk yazılır: karar verdirmez.
 */

const GRID = 'grid items-center gap-x-4 grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_3.25rem_3.25rem_4.25rem_4.25rem]';

function Row({ row, lo, hi, hour, onOpen }: { row: BreakdownRow; lo: number; hi: number; hour: boolean; onOpen: (row: BreakdownRow, name: string) => void }) {
  const avg = avgROf(row);
  const few = row.n < MIN_SAMPLE;
  const soft = few ? 'text-zinc-500' : 'text-zinc-200';
  // Saat Türkiye saatiyle okunur (formda da öyle girilir); gruplar New York saatine göre, yanında yazar
  const tr = hour ? nyHourInTr(row.label).replace('TSİ ', '') : '';
  const name = tr || row.label;
  return (
    <li>
      <button type="button" onClick={() => onOpen(row, name)} title={few ? `${MIN_SAMPLE} işlemden az: yön gösterir, karar verdirmez` : undefined} className={`${GRID} w-full min-h-12 py-2 px-3 text-left text-sm rounded-lg cursor-pointer hover:bg-zinc-800/50`}>
        <span className="min-w-0 truncate" lang={hour ? undefined : 'en'}>
          <span className="font-medium text-zinc-100 tabular-nums">{name}</span>
          {hour && <span className="ml-2 text-label text-zinc-500 tabular-nums">NY {shortHour(row.label)}</span>}
          <span className="sm:hidden block mt-0.5 text-label text-zinc-500 tabular-nums">
            {row.n} işlem, %{winRateOf(row).toFixed(0)} kazanma, ort. {formatR(avg)}
          </span>
        </span>
        <span className="max-sm:order-last max-sm:col-span-2 max-sm:mt-2">
          <RBar r={row.netR} lo={lo} max={hi} />
        </span>
        <span className={`max-sm:hidden text-right tabular-nums ${soft}`}>{row.n}</span>
        <span className={`max-sm:hidden text-right tabular-nums ${soft}`}>%{winRateOf(row).toFixed(0)}</span>
        <span className={`max-sm:hidden text-right tabular-nums ${soft}`}>{formatR(avg)}</span>
        <b className={`text-right font-semibold tabular-nums ${rTone(row.netR)}`}>{formatR(row.netR)}</b>
      </button>
    </li>
  );
}

function Panel({ title, data, onOpen, className = '' }: { title: string; data: Breakdown; onOpen: (title: string, trades: Trade[]) => void; className?: string }) {
  const hi = Math.max(0, ...data.rows.map((r) => r.netR));
  const lo = Math.max(0, ...data.rows.map((r) => -r.netR));
  return (
    <section className={`p-4 sm:p-6 min-w-0 ${className}`} aria-label={title}>
      <div className={`${GRID} px-3 mb-1 text-label text-zinc-500`}>
        <h3 className="text-sm font-semibold text-zinc-200">{title}</h3>
        <span className="max-sm:hidden" />
        <span className="max-sm:hidden text-right">İşlem</span>
        <span className="max-sm:hidden text-right">WR</span>
        <span className="max-sm:hidden text-right">Ort.</span>
        <span className="text-right">Net R</span>
      </div>
      <ul>
        {data.rows.map((row) => (
          <Row key={row.label} row={row} lo={lo} hi={hi} hour={data.key === 'hour'} onOpen={(r, name) => onOpen(`${title}: ${name}`, r.trades)} />
        ))}
      </ul>
      {data.missing > 0 && <p className="px-3 mt-2 text-label text-zinc-500">{data.missing} işlemde girilmemiş.</p>}
    </section>
  );
}

export const Breakdowns = React.memo(function Breakdowns({ trades, titles, onOpen }: { trades: Trade[]; titles: DefinitionTitles; onOpen: (title: string, trades: Trade[]) => void }) {
  const all = useMemo(() => computeBreakdowns(trades), [trades]);
  const names: Record<BreakdownKey, string> = {
    trend: titles.trendTypes || 'İşlem tipi',
    direction: 'Yön',
    session: titles.sessions || 'Session',
    asset: titles.assets || 'Parite',
    hour: titles.entryClock || 'Giriş saati',
  };
  const shown = (['trend', 'direction', 'session', 'asset'] as BreakdownKey[]).filter((k) => all[k].rows.length > 0);
  return (
    <div className="card grid xl:grid-cols-2 [&>*]:border-zinc-800 [&>*+*]:border-t xl:[&>*:nth-child(2)]:border-t-0 xl:[&>*:nth-child(even)]:border-l">
      {shown.map((k, i) => (
        <Panel key={k} title={names[k]} data={all[k]} onOpen={onOpen} className={i === shown.length - 1 && shown.length % 2 ? 'xl:col-span-2' : ''} />
      ))}
      {all.hour.rows.length > 0 && <Panel title={names.hour} data={all.hour} onOpen={onOpen} className="xl:col-span-2 xl:border-l-0!" />}
    </div>
  );
});
