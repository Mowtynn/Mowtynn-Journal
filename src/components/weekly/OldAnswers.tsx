import type { FocusKept } from '../../types';
import type { WeekRow } from '../../lib/weeklyReview';

const KEPT: Record<FocusKept, { label: string; cls: string }> = {
  yes: { label: 'Uydum', cls: 'text-emerald-300' },
  partly: { label: 'Kısmen Uydum', cls: 'text-amber-300' },
  no: { label: 'Uymadım', cls: 'text-rose-300' },
};

/** Eski haftalık değerlendirmede yazılanlar (yeni hafta yazı istemez; yazılmış olanlar kaybolmaz) */
export function OldAnswers({ row }: { row: WeekRow }) {
  const e = row.entry;
  if (!e) return null;
  const answers = [
    { label: 'İyi Giden', text: e.weekly?.good?.trim() || '' },
    { label: 'Tekrar Etmeyeceğim', text: e.weekly?.avoid?.trim() || '' },
    { label: 'Sonraki Haftanın Odağı', text: e.weekly?.focus?.trim() || '' },
  ].filter((a) => a.text);
  const kept = e.focusKept ? KEPT[e.focusKept] : null;
  return (
    <span className="grid gap-x-8 gap-y-3 sm:grid-cols-3">
      {answers.map((a) => (
        <span key={a.label} className="min-w-0 block">
          <span className="block text-label text-zinc-500">{a.label}</span>
          <span className="selectable mt-0.5 block text-sm text-zinc-300 whitespace-pre-wrap break-words">{a.text}</span>
        </span>
      ))}
      {kept && (
        <span className="min-w-0 block">
          <span className="block text-label text-zinc-500">Haftanın Odağı</span>
          <span className="mt-0.5 block text-sm text-zinc-300 break-words">{row.focus && <>{row.focus} </>}<span className={kept.cls}>{kept.label}</span></span>
        </span>
      )}
    </span>
  );
}
