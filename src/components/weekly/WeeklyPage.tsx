import React, { useMemo, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import toast from 'react-hot-toast';
import type { DefinitionTitles, JournalEntry, Trade } from '../../types';
import { formatPct, formatR } from '../../lib/format';
import { rTone } from '../../lib/tone';
import { currentWeekStart, weekLabel, weekRows, type WeekRow } from '../../lib/weeklyReview';
import { exportWeeklyToCSV, exportWeeklyToExcel } from '../../utils/exportTrades';
import { localDateKey } from '../../utils/math';
import { ExportMenu } from '../common/ExportMenu';
import { WeekCard } from './WeekCard';

const PAGE = 12;

/**
 * Haftalık: seçili haftanın sonucu ve geçmiş haftalar. Soru sorulmaz, yazı istenmez; her sayı işlemlerden hesaplanır.
 */
export const WeeklyPage = React.memo(function WeeklyPage({
  trades,
  entries,
  scopeName,
  onEditTrade,
  onDeleteTrade,
  definitionTitles,
}: {
  /** Üst çubuktaki hesap kapsamının işlemleri ve eski yazılı haftaları */
  trades: Trade[];
  entries: JournalEntry[];
  scopeName: string;
  onEditTrade?: (trade: Trade) => void;
  onDeleteTrade?: (id: string) => void;
  definitionTitles?: DefinitionTitles;
}) {
  const topRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => weekRows(trades, entries), [trades, entries]);
  // Seçilmediyse işlem alınmış en yeni hafta: sayfa boş haftayla açılmaz, yeni haftanın ilk işlemi kaydedilince o hafta görünür
  const [picked, setWeek] = useState<string | null>(null);
  const week = picked ?? rows.find((r) => r.totals.n)?.weekStart ?? currentWeekStart();
  const openWeek = (w: string) => {
    setWeek(w);
    topRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  return (
    <div ref={topRef} className="stack scroll-mt-24">
      <WeekCard trades={trades} week={week} row={rows.find((r) => r.weekStart === week)} scopeName={scopeName} onChangeWeek={setWeek} onEditTrade={onEditTrade} onDeleteTrade={onDeleteTrade} definitionTitles={definitionTitles} />
      {rows.length > 0 && <PastWeeks rows={rows} selected={week} onOpen={openWeek} />}
    </div>
  );
});

const GRID = 'grid items-center gap-x-4 grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]';

function PastWeeks({ rows, selected, onOpen }: { rows: WeekRow[]; selected: string; onOpen: (weekStart: string) => void }) {
  const [count, setCount] = useState(PAGE);
  const exportWeeks = (kind: 'excel' | 'csv') => {
    const name = `Haftalik_Degerlendirmeler_${localDateKey()}_[${rows.length}_hafta]`;
    if (kind === 'excel') {
      void toast.promise(exportWeeklyToExcel(rows, name), {
        loading: 'Excel Hazırlanıyor',
        success: `Excel Dosyası İndirildi (${rows.length} Hafta)`,
        error: (e) => e?.message || 'Excel Dosyası Oluşturulamadı',
      });
      return;
    }
    try {
      exportWeeklyToCSV(rows, name);
      toast.success(`CSV Dosyası İndirildi (${rows.length} Hafta)`);
    } catch (e: unknown) {
      toast.error((e as Error)?.message || 'Dosya Oluşturulamadı');
    }
  };
  return (
    <section className="card" aria-label="Geçmiş Haftalar">
      <div className="card-head">
        <h2 className="heading-1 flex items-baseline gap-2.5">Haftalar <span className="text-sm font-normal text-zinc-500 tabular-nums">{rows.length}</span></h2>
        <div className="-mr-2"><ExportMenu label="Haftaları İndir" summary={`${rows.length} Hafta`} onExport={exportWeeks} /></div>
      </div>
      <div className={`${GRID} max-sm:hidden! card-x h-11 border-t border-zinc-800 text-label text-zinc-500`}>
        <span>Hafta</span>
        <span className="text-right">Net R</span>
        <span className="text-right">İşlem</span>
        <span className="text-right">Kazanma</span>
      </div>
      <ol className="border-t border-zinc-800 divide-y divide-zinc-800/80 overflow-hidden rounded-b-2xl">
        {rows.slice(0, count).map((r) => {
          const on = r.weekStart === selected;
          return (
            <li key={r.weekStart}>
              <button type="button" onClick={() => onOpen(r.weekStart)} aria-current={on ? 'true' : undefined} className={`w-full text-left card-x py-3.5 cursor-pointer active:scale-100! ${on ? 'bg-zinc-800/45' : 'hover:bg-zinc-800/35'}`}>
                <span className={`${GRID} gap-y-0.5 text-sm`}>
                  {/* Eski yazılı cevabı olan hafta işaretlidir; cevaplar hafta açılınca üstteki kartta görünür */}
                  <span className="flex items-center gap-2 min-w-0">
                    <b className="font-medium text-zinc-100 truncate">{weekLabel(r.weekStart)}</b>
                    {r.entry && <FileText size={14} className="shrink-0 text-zinc-500" aria-label="Yazılı Değerlendirme Var" />}
                  </span>
                  <b className={`text-right font-semibold tabular-nums ${r.totals.n ? rTone(r.totals.netR) : 'text-zinc-600'}`}>{r.totals.n ? formatR(r.totals.netR) : '—'}</b>
                  <span className="max-sm:hidden text-right tabular-nums text-zinc-300">{r.totals.n || '—'}</span>
                  <span className="max-sm:hidden text-right tabular-nums text-zinc-300">{r.totals.n ? formatPct(r.totals.winRate) : '—'}</span>
                  <span className="sm:hidden text-label text-zinc-500">{r.totals.n ? `${r.totals.n} İşlem, ${formatPct(r.totals.winRate)} Kazanma` : 'İşlem Yok'}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {rows.length > count && (
        <div className="border-t border-zinc-800 p-4 text-center">
          <button type="button" onClick={() => setCount((c) => c + PAGE)} className="btn-secondary">{Math.min(PAGE, rows.length - count)} Hafta Daha Göster</button>
        </div>
      )}
    </section>
  );
}
