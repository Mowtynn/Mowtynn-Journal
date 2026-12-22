import { Filter } from 'lucide-react';

/**
 * Filtre açıkken sayfanın üstünde duran tek satır: hangi filtreler açık, kaç işlem kaldı. Filtreler kayıtlı kalır; pencere
 * kapandıktan ya da uygulama yeniden açıldıktan sonra sayıların neden farklı olduğu buradan görünür.
 */
export function ActiveFilterNote({ parts, shown, total, onEdit, onReset }: { parts: string[]; shown: number; total: number; onEdit: () => void; onReset: () => void }) {
  if (!parts.length) return null;
  const text = parts.join(' · ');
  return (
    <div className="flex items-center gap-1 rounded-xl border border-amber-500/25 bg-amber-500/5 pl-3 pr-1.5 h-10 text-label">
      <button type="button" onClick={onEdit} title={`${text} (değiştirmek için tıkla)`} className="flex-1 min-w-0 h-full flex items-center gap-2 text-left cursor-pointer">
        <Filter size={13} className="text-amber-300 shrink-0" aria-hidden />
        <span className="truncate text-amber-200">{text}</span>
        <span className="shrink-0 text-zinc-400 tabular-nums">{shown} / {total} işlem</span>
      </button>
      <button type="button" onClick={onReset} className="shrink-0 h-8 px-2.5 rounded-lg font-bold text-amber-200 hover:text-amber-100 hover:bg-amber-500/10 transition-colors cursor-pointer">
        Kaldır
      </button>
    </div>
  );
}
