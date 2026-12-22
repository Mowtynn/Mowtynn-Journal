import React from 'react';
import { ChevronDown, ChevronUp, ArrowUp, ArrowDown } from 'lucide-react';

function TableSortBadge({ sortState }: { sortState: 'asc' | 'des' | null }) {
  if (!sortState) {
    return (
      <span className="inline-flex flex-col items-center justify-center w-3 h-3 opacity-0 group-hover/th:opacity-50 transition-opacity text-zinc-500 shrink-0">
        <ChevronUp size={8} strokeWidth={2.5} className="-mb-1" />
        <ChevronDown size={8} strokeWidth={2.5} />
      </span>
    );
  }

  return (
    <span className="inline-flex items-center justify-center w-4 h-4 rounded-md bg-blue-500/15 border border-blue-500/30 text-blue-400 shrink-0 transition-ui duration-150">
      {sortState === 'asc' ? (
        <ArrowUp size={9} strokeWidth={2.5} />
      ) : (
        <ArrowDown size={9} strokeWidth={2.5} />
      )}
    </span>
  );
}

/* Sütun başlığı: sıralama oku akış dışında (absolute) durur; böylece yazı, altındaki satır
   içerikleriyle birebir aynı eksende (hücrenin tam ortasında) kalır. */
export function HeaderLabel({ children, sortState }: { children: React.ReactNode; sortState: 'asc' | 'des' | null }) {
  return (
    <span className="relative inline-flex items-center justify-center pl-[0.1em]">
      <span>{children}</span>
      <span className="absolute left-full top-1/2 -translate-y-1/2 ml-1.5 flex items-center">
        <TableSortBadge sortState={sortState} />
      </span>
    </span>
  );
}
