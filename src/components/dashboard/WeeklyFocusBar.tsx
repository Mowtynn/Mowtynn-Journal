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
    <div className="card flex items-center gap-3.5 pl-5 pr-2.5 py-2.5 min-h-14">
      <Target size={18} className="text-blue-300 shrink-0" aria-hidden />
      <button type="button" onClick={onOpen} title="Haftalık değerlendirmeyi aç" className="flex-1 min-w-0 text-left cursor-pointer">
        <span className="block text-label text-zinc-400">Bu haftanın odağı</span>
        <span className="block text-sm text-zinc-100 line-clamp-2 sm:line-clamp-1 break-words">{focus}</span>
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
        className="btn-icon"
      >
        <X size={16} />
      </button>
    </div>
  );
});
