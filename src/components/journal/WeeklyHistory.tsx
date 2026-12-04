import { useMemo } from 'react';
import { CalendarRange, Target } from 'lucide-react';
import type { FocusKept, JournalEntry, Trade } from '../../types';
import { formatR } from '../../lib/format';
import { focusForWeek, weekLabel, weekTotals } from '../../lib/weeklyReview';

const tone = (v: number) => (v > 0 ? 'text-emerald-400' : v < 0 ? 'text-rose-400' : 'text-zinc-300');
const KEPT: Record<FocusKept, { label: string; cls: string }> = {
  yes: { label: 'Uydum', cls: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' },
  partly: { label: 'Kısmen', cls: 'bg-amber-500/10 border-amber-500/30 text-amber-300' },
  no: { label: 'Uymadım', cls: 'bg-rose-500/10 border-rose-500/30 text-rose-300' },
};

/**
 * Geçmiş haftalar: her haftanın sonucu, o haftanın odağı (ve uyulup uyulmadığı) ile cevaplar alt alta.
 * Tekrar eden hatayı ve tutan odakları tek ekranda görmek için. Bir haftaya tıklayınca o haftanın değerlendirmesi açılır.
 */
export function WeeklyHistory({
  trades,
  entries,
  allEntries,
  scope,
  onOpen,
}: {
  trades: Trade[];
  /** Yazılmış haftalar, en yeni önce */
  entries: JournalEntry[];
  /** Kapsamın tüm haftalık kayıtları (haftanın odağı bir önceki kayıttan okunur) */
  allEntries: JournalEntry[];
  scope: string;
  onOpen: (weekStart: string) => void;
}) {
  const rows: { e: JournalEntry; t: ReturnType<typeof weekTotals>; focus: string }[] = useMemo(
    () => entries.map((e) => ({ e, t: weekTotals(trades, e.date), focus: focusForWeek(allEntries, e.date, scope) })),
    [entries, trades, allEntries, scope],
  );

  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-zinc-800/80 bg-zinc-950/60 shadow-sm px-6 py-12 flex flex-col items-center text-center">
        <div className="w-11 h-11 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 flex items-center justify-center mb-4">
          <CalendarRange size={20} />
        </div>
        <h3 className="text-sm font-bold text-zinc-100">Henüz yazılmış hafta yok</h3>
        <p className="mt-1.5 text-xs text-zinc-400 max-w-sm leading-relaxed">
          Cuma NY kapanışından sonra Ana Panel'de hatırlatılır. Yazdığın haftalar burada sonuçlarıyla birlikte alt alta durur.
        </p>
      </div>
    );
  }

  return (
    <ol className="space-y-2.5" aria-label="Geçmiş haftalar">
      {rows.map(({ e, t, focus }) => {
        const answers = [
          { label: 'İyi giden', text: e.weekly?.good?.trim() || '' },
          { label: 'Tekrar etmeyeceğim', text: e.weekly?.avoid?.trim() || '' },
          { label: 'Sonraki haftanın odağı', text: e.weekly?.focus?.trim() || '' },
        ].filter((a) => a.text);
        const kept = e.focusKept ? KEPT[e.focusKept] : null;
        return (
          <li key={e.id}>
            <button
              type="button"
              onClick={() => onOpen(e.date)}
              className="w-full text-left rounded-2xl border border-zinc-800/80 bg-zinc-950/60 hover:border-zinc-700 hover:bg-zinc-900/50 shadow-sm px-4 py-3.5 transition-colors cursor-pointer"
            >
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-sm font-bold text-zinc-100">{weekLabel(e.date)}</span>
                <span className={`text-sm font-bold tabular-nums ${t.n ? tone(t.netR) : 'text-zinc-500'}`}>{t.n ? formatR(t.netR, 2) : '—'}</span>
                <span className="text-label text-zinc-500 tabular-nums">
                  {t.n ? `${t.n} işlem · %${t.winRate.toFixed(0)} WR` : 'işlem yok'}
                </span>
              </div>
              {(focus || kept) && (
                <div className="mt-2 flex items-start gap-2 min-w-0">
                  <Target size={13} className="text-blue-300/80 shrink-0 mt-[3px]" />
                  <p className="text-xs text-zinc-300 leading-relaxed min-w-0 break-words">
                    {focus ? (
                      <>
                        <span className="text-zinc-500">Odak: </span>
                        {focus}
                      </>
                    ) : (
                      <span className="text-zinc-500">Odak</span>
                    )}
                    {kept && <span className={`ml-2 inline-flex align-middle px-1.5 py-px rounded-md border text-label font-bold ${kept.cls}`}>{kept.label}</span>}
                  </p>
                </div>
              )}
              {answers.length > 0 && (
                <dl className="mt-2.5 grid gap-x-4 gap-y-2 sm:grid-cols-3">
                  {answers.map((a) => (
                    <div key={a.label} className="min-w-0">
                      <dt className="text-label font-bold text-zinc-500">{a.label}</dt>
                      <dd className="mt-0.5 text-xs text-zinc-200 leading-relaxed whitespace-pre-wrap break-words line-clamp-3">{a.text}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
