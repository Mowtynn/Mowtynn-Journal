import { CalendarRange } from 'lucide-react';
import { DEFAULT_DATE_LIMIT } from '../../lib/tradeFilters';

const DATE_LIMIT_LABELS: Record<string, string> = { '1w': 'Son 1 hafta', '1m': 'Son 1 ay', '3m': 'Son 3 ay', '6m': 'Son 6 ay', '1y': 'Son 1 yıl' };

/** Tarih aralığı daraltılmışsa görünür not: üst menüdeki hesap sayıları tüm zamanları sayar, panel daha az gösterebilir */
export function DateLimitNote({ limit, shown, onReset }: { limit: string; shown: number; onReset: () => void }) {
  if (limit === DEFAULT_DATE_LIMIT) return null;
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-label text-amber-200/90">
      <span className="flex items-center gap-1.5 min-w-0">
        <CalendarRange size={13} className="text-amber-300 shrink-0" />
        <span className="truncate">
          {DATE_LIMIT_LABELS[limit] || 'Seçili aralık'} gösteriliyor · {shown} işlem
        </span>
      </span>
      <button type="button" onClick={onReset} className="shrink-0 font-bold text-amber-200 hover:text-white transition-colors cursor-pointer">
        Tüm zamanları göster
      </button>
    </div>
  );
}
