import { useMemo } from 'react';
import { CalendarRange } from 'lucide-react';
import type { FocusKept, JournalEntry, Trade } from '../../types';
import { formatR } from '../../lib/format';
import { focusForWeek, weekLabel, weekTotals } from '../../lib/weeklyReview';
import { EmptyState } from '../ui/EmptyState';

const tone = (v: number) => (v > 0 ? 'text-emerald-400' : v < 0 ? 'text-rose-400' : 'text-zinc-300');
const KEPT: Record<FocusKept, { label: string; cls: string }> = {
  yes: { label: 'uydum', cls: 'text-emerald-300' },
  partly: { label: 'kısmen uydum', cls: 'text-amber-300' },
  no: { label: 'uymadım', cls: 'text-rose-300' },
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
      <EmptyState icon={<CalendarRange size={22} />} title="Henüz yazılmış hafta yok" className="card">
        Cuma NY kapanışından sonra Ana Panel'de hatırlatılır. Yazdığın haftalar sonuçlarıyla burada alt alta durur.
      </EmptyState>
    );
  }

  return (
    <ol className="card divide-y divide-zinc-800 overflow-hidden" aria-label="Geçmiş haftalar">
      {rows.map(({ e, t, focus }) => {
        const answers = [
          { label: 'İyi giden', text: e.weekly?.good?.trim() || '' },
          { label: 'Tekrar etmeyeceğim', text: e.weekly?.avoid?.trim() || '' },
          { label: 'Sonraki haftanın odağı', text: e.weekly?.focus?.trim() || '' },
        ].filter((a) => a.text);
        const kept = e.focusKept ? KEPT[e.focusKept] : null;
        return (
          <li key={e.id}>
            <button type="button" onClick={() => onOpen(e.date)} className="w-full text-left px-5 sm:px-7 py-5 hover:bg-zinc-800/40 cursor-pointer active:scale-100!">
              <span className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="text-base font-semibold text-zinc-100 tabular-nums">{weekLabel(e.date)}</span>
                {t.n > 0 && <span className={`text-base font-semibold tabular-nums ${tone(t.netR)}`}>{formatR(t.netR, 2)}</span>}
                <span className="text-label text-zinc-500 tabular-nums">{t.n ? `${t.n} işlem, %${t.winRate.toFixed(0)} kazanma` : 'işlem yok'}</span>
              </span>
              {(focus || kept) && (
                <span className="mt-1.5 block text-sm text-zinc-400 break-words">
                  Odak{focus && <>: <span className="text-zinc-200">{focus}</span></>}
                  {kept && <span className={kept.cls}>{focus ? ', ' : ' '}{kept.label}</span>}
                </span>
              )}
              {answers.length > 0 && (
                <span className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-3">
                  {answers.map((a) => (
                    <span key={a.label} className="min-w-0 block">
                      <span className="block text-label text-zinc-500">{a.label}</span>
                      <span className="mt-0.5 text-sm text-zinc-300 whitespace-pre-wrap break-words line-clamp-3">{a.text}</span>
                    </span>
                  ))}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
