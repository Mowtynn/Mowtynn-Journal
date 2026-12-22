import React, { useMemo } from 'react';
import { Target } from 'lucide-react';
import type { Trade } from '../../types';
import { buildModelCheck, MODEL_CHECK_TARGET, type ModelQuestion } from '../../lib/modelCheck';
import { formatR } from '../../lib/format';
import { shortHour } from '../../lib/tradingTime';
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

      {/* Kısa listeler (işlem tipi, session, parite) yan yana eş boyda; saatler arttıkça uzayan tablo altta tam genişlikte */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {questions.filter((q: ModelQuestion) => q.id !== 'hour').map((q: ModelQuestion) => (
          <QuestionCard key={q.id} q={q} total={total} onShowTrades={onShowTrades} />
        ))}
      </div>
      {questions.filter((q: ModelQuestion) => q.id === 'hour').map((q: ModelQuestion) => (
        <QuestionCard key={q.id} q={q} total={total} onShowTrades={onShowTrades} wide />
      ))}
    </div>
  );
});

const ROW_GRID = 'grid grid-cols-[minmax(0,1fr)_38px_44px_60px] gap-2 px-2';

/** Bir sorunun tablosu. `wide`: geniş ekranda satırlar iki sütuna bölünür (sayılar adından uzaklaşmaz) */
function QuestionCard({ q, total, onShowTrades, wide = false }: { q: ModelQuestion; total: number; onShowTrades?: (title: string, trades: Trade[]) => void; wide?: boolean }) {
  const maxN = Math.max(1, ...q.rows.map((r) => r.edge.n));
  const half = Math.ceil(q.rows.length / 2);
  const columns = wide && q.rows.length > 1 ? [q.rows.slice(0, half), q.rows.slice(half)] : [q.rows];
  return (
    <section aria-label={q.title} className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 overflow-hidden flex flex-col">
      <div className="px-4 pt-3 pb-2.5 border-b border-zinc-800/60">
        <h4 className="text-xs font-bold text-zinc-200">{q.title}</h4>
        <p className="text-label text-zinc-400 mt-0.5">{q.question}</p>
      </div>
      {q.rows.length === 0 ? (
        <p className="px-4 py-4 text-label text-zinc-500">Bu alan henüz hiçbir işlemde girilmemiş. İşlem formunda doldurdukça tablo oluşur.</p>
      ) : (
        <div className={`px-2 pb-2 ${columns.length > 1 ? 'grid grid-cols-1 lg:grid-cols-2 lg:gap-x-8' : ''}`}>
          {columns.map((rows, ci) => (
            <div key={ci} className="flex flex-col">
              <div className={`${ROW_GRID} pt-2 pb-1 text-label text-zinc-500 ${ci > 0 ? 'max-lg:hidden' : ''}`} aria-hidden={ci > 0}>
                <span />
                <span className="text-right">İşlem</span>
                <span className="text-right">WR</span>
                <span className="text-right">Ort. R</span>
              </div>
              {rows.map((r) => {
                const v = VERDICT[r.verdict];
                const e = r.edge;
                return (
                  <button
                    key={r.label}
                    type="button"
                    onClick={() => onShowTrades?.(`${q.title}: ${r.label}`, r.trades)}
                    className={`w-full ${ROW_GRID} items-start py-2 rounded-xl text-left text-xs hover:bg-zinc-800/40 active:bg-zinc-800/60 transition-colors cursor-pointer`}
                  >
                    <span className="min-w-0">
                      <span className="flex items-baseline gap-2 min-w-0">
                        <span lang="en" className="font-bold text-zinc-200 tabular-nums truncate">{shortHour(r.label)}</span>
                        {r.hint && <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap">{r.hint}</span>}
                      </span>
                      {/* Hüküm adın altında; çubuk işlem sayısı */}
                      <span className="mt-1.5 flex items-center gap-2.5">
                        <span title={v.hint} className={`whitespace-nowrap shrink-0 px-1.5 py-px rounded-md border text-label font-semibold ${v.cls}`}>{v.label}</span>
                        <span className="flex-1 h-1 rounded-full bg-zinc-800 overflow-hidden" aria-hidden>
                          <span className="block h-full rounded-full bg-zinc-500" style={{ width: `${(e.n / maxN) * 100}%` }} />
                        </span>
                      </span>
                    </span>
                    <span className="text-right tabular-nums text-zinc-300">{e.n}</span>
                    <span className="text-right tabular-nums text-zinc-300">%{Math.round(e.winRate)}</span>
                    <span className={`text-right tabular-nums font-bold ${e.expectancy > 0 ? 'text-emerald-300' : e.expectancy < 0 ? 'text-rose-300' : 'text-zinc-400'}`}>
                      {formatR(e.expectancy)}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {q.unspecified > 0 && q.rows.length > 0 && (
        <p className="px-4 py-2 mt-auto border-t border-zinc-800/50 text-label text-zinc-500">
          {q.unspecified}/{total} işlemde girilmemiş; bu işlemler tabloya dahil değil.
        </p>
      )}
    </section>
  );
}
