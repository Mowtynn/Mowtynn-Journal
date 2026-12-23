import { Filter } from 'lucide-react';
import { Collapse } from '../ui/Collapse';

/**
 * Filtre açıkken sayfanın üstünde duran tek satır: hangi filtreler açık, kaç işlem kaldı. Filtreler kayıtlı kalır; pencere
 * kapandıktan ya da uygulama yeniden açıldıktan sonra sayıların neden farklı olduğu buradan görünür.
 */
export function ActiveFilterNote({ parts, shown, total, onEdit, onReset }: { parts: string[]; shown: number; total: number; onEdit: () => void; onReset: () => void }) {
  const text = parts.join(', ');
  return (
    <Collapse open={parts.length > 0} gap="var(--page-gap)">
      <div className="flex items-center gap-1 rounded-2xl border border-amber-400/25 bg-amber-400/[0.07] pl-(--card-x) pr-1.5 h-13 text-sm">
        <button type="button" onClick={onEdit} className="flex-1 min-w-0 h-full flex items-center gap-3 text-left cursor-pointer">
          <Filter size={16} className="text-amber-300 shrink-0" aria-hidden />
          <span className="truncate text-amber-100">{text}</span>
          <span className="shrink-0 text-label text-zinc-400">{shown} / {total} İşlem</span>
        </button>
        <button type="button" onClick={onReset} className="shrink-0 h-9 px-3.5 rounded-lg font-medium text-amber-200 hover:bg-amber-400/10 cursor-pointer">
          Kaldır
        </button>
      </div>
    </Collapse>
  );
}
