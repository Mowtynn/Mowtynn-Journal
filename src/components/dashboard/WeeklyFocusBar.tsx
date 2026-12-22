import React, { useState } from 'react';
import { Target, X } from 'lucide-react';

const HIDDEN_KEY = 'tj.focus.hidden';

/**
 * Bu haftanın odağı: geçen haftanın değerlendirmesinde kullanıcının kendi yazdığı cümle (uyarı değil).
 * Tıklayınca haftalık değerlendirme açılır; kapatılırsa o hafta bir daha gösterilmez.
 */
export const WeeklyFocusBar = React.memo(function WeeklyFocusBar({ focus, weekStart, onOpen }: { focus: string; weekStart: string; onOpen: () => void }) {
  const [hiddenWeek, setHiddenWeek] = useState<string | null>(() => {
    try {
      return localStorage.getItem(HIDDEN_KEY);
    } catch {
      return null;
    }
  });
  if (!focus || hiddenWeek === weekStart) return null;
  return (
    <div className="w-full min-h-[46px] flex items-center gap-2.5 rounded-2xl border border-blue-500/20 bg-blue-500/[0.06] pl-3.5 pr-2 py-1.5">
      <Target size={14} className="text-blue-300 shrink-0" aria-hidden />
      <button
        type="button"
        onClick={onOpen}
        title="Haftalık değerlendirmeyi aç"
        className="flex-1 min-w-0 text-left flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2.5 cursor-pointer group"
      >
        <span className="text-label font-bold text-blue-300 shrink-0">Bu haftanın odağı</span>
        <span className="text-xs text-zinc-100 group-hover:text-white line-clamp-2 sm:line-clamp-1 break-words">{focus}</span>
      </button>
      <button
        type="button"
        aria-label="Bu hafta gizle"
        title="Bu hafta gizle"
        onClick={() => {
          setHiddenWeek(weekStart);
          try {
            localStorage.setItem(HIDDEN_KEY, weekStart);
          } catch {
            /* depolama kapalı: yalnızca bu oturumda gizlenir */
          }
        }}
        className="btn-icon w-7 h-7 shrink-0"
      >
        <X size={13} />
      </button>
    </div>
  );
});
