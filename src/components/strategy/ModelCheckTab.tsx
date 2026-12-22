import React, { useMemo } from 'react';
import { Target } from 'lucide-react';
import type { Trade } from '../../types';
import { buildModelCheck, MODEL_CHECK_TARGET, type ModelQuestion } from '../../lib/modelCheck';
import { formatR } from '../../lib/format';
import { VERDICT } from './SetupScorecardTab';

/**
 * Model Kontrolü: 100 işlemde verilecek kararların (işlem tipi, giriş saati, session, parite) verisi soru başına
 * tek kartta. Satıra dokununca o işlemler açılır. Kural koymaz.
 */
export const ModelCheckTab = React.memo(function ModelCheckTab({
  trades,
  onShowTrades,
}: {
  trades: Trade[];
  onShowTrades?: (title: string, trades: Trade[]) => void;
}) {
  const questions = useMemo(() => buildModelCheck(trades), [trades]);
  const total = trades.length;
  const pct = Math.min(100, (total / MODEL_CHECK_TARGET) * 100);
  const done = total >= MODEL_CHECK_TARGET;

  return (
    <div className="space-y-3">
      <section aria-label="Model Kontrolü" className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <Target size={14} className="text-blue-400 shrink-0" />
          <h3 className="text-xs font-bold text-zinc-200 uppercase tracking-wide">Model Kontrolü</h3>
          <span className="ml-auto text-label font-bold tabular-nums text-zinc-300">
            {total}/{MODEL_CHECK_TARGET} işlem
          </span>
        </div>
        <div className="mt-2 h-1 rounded-full bg-zinc-800 overflow-hidden">
          <div className={`h-full rounded-full ${done ? 'bg-emerald-500/60' : 'bg-blue-500/60'}`} style={{ width: `${pct}%` }} />
        </div>
        <p className="text-label text-zinc-400 mt-2 leading-relaxed">
          {done
            ? 'Karar verisi hazır. Her soruda satırların hükmüne ve örneklem büyüklüğüne bak; satıra dokununca o işlemler açılır.'
            : `100 işlemde vereceğin kararların verisi burada birikir. ${MODEL_CHECK_TARGET - total} işlem kaldı; o zamana kadar tablolar yön gösterir, karar verdirmez.`}
        </p>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {questions.map((q: ModelQuestion) => (
          <QuestionCard key={q.id} q={q} total={total} onShowTrades={onShowTrades} />
        ))}
      </div>
    </div>
  );
});

/** Telefonda hüküm adın altına iner (beş sütun sığmıyordu, adlar kesiliyordu) */
const ROW_GRID = 'grid grid-cols-[minmax(0,1fr)_34px_40px_56px] sm:grid-cols-[minmax(0,1fr)_44px_52px_64px_96px] gap-2 px-2';

function QuestionCard({ q, total, onShowTrades }: { q: ModelQuestion; total: number; onShowTrades?: (title: string, trades: Trade[]) => void }) {
  const maxN = Math.max(1, ...q.rows.map((r) => r.edge.n));
  return (
    <section aria-label={q.title} className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 overflow-hidden">
      <div className="px-4 pt-3 pb-2.5 border-b border-zinc-800/60">
        <h4 className="text-xs font-bold text-zinc-200">{q.title}</h4>
        <p className="text-label text-zinc-400 mt-0.5">{q.question}</p>
      </div>
      {q.rows.length === 0 ? (
        <p className="px-4 py-4 text-label text-zinc-500">Bu alan henüz hiçbir işlemde girilmemiş. İşlem formunda doldurdukça tablo oluşur.</p>
      ) : (
        <div className="px-2 pb-2 flex flex-col gap-0.5">
          <div className={`${ROW_GRID} py-1.5 text-label font-bold text-zinc-500`}>
            <span />
            <span className="text-right">İşlem</span>
            <span className="text-right">WR</span>
            <span className="text-right">Ort. R</span>
            <span className="hidden sm:block text-right">Hüküm</span>
          </div>
          {q.rows.map((r) => {
            const v = VERDICT[r.verdict];
            const e = r.edge;
            const pill = <span title={v.hint} className={`whitespace-nowrap inline-block px-1.5 py-0.5 rounded-md border text-label font-bold ${v.cls}`}>{v.label}</span>;
            return (
              <button
                key={r.label}
                type="button"
                onClick={() => onShowTrades?.(`${q.title}: ${r.label}`, r.trades)}
                className={`w-full ${ROW_GRID} items-center py-2 rounded-xl text-left text-xs hover:bg-zinc-800/40 active:bg-zinc-800/60 transition-colors duration-150 cursor-pointer`}
              >
                <span className="min-w-0">
                  <span className="block truncate">
                    <span lang="en" className="font-bold text-zinc-200 tabular-nums">{r.label}</span>
                    {r.hint && <span className="hidden sm:inline ml-2 text-label text-zinc-500 tabular-nums">{r.hint}</span>}
                  </span>
                  <span className="mt-1 block h-[3px] rounded-full bg-zinc-800 overflow-hidden" aria-hidden>
                    <span className="block h-full rounded-full bg-zinc-500/70" style={{ width: `${(e.n / maxN) * 100}%` }} />
                  </span>
                  <span className="flex sm:hidden items-center gap-2 mt-1.5">
                    {pill}
                    {r.hint && <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap">{r.hint}</span>}
                  </span>
                </span>
                <span className="text-right tabular-nums text-zinc-300">{e.n}</span>
                <span className="text-right tabular-nums text-zinc-300">%{Math.round(e.winRate)}</span>
                <span className={`text-right tabular-nums font-bold ${e.expectancy > 0 ? 'text-emerald-300' : e.expectancy < 0 ? 'text-rose-300' : 'text-zinc-400'}`}>
                  {formatR(e.expectancy)}
                </span>
                <span className="hidden sm:block text-right">{pill}</span>
              </button>
            );
          })}
        </div>
      )}
      {q.unspecified > 0 && (
        <p className="px-4 py-2 border-t border-zinc-800/50 text-label text-zinc-500">
          {q.unspecified}/{total} işlemde girilmemiş; bu işlemler tabloya dahil değil.
        </p>
      )}
    </section>
  );
}
