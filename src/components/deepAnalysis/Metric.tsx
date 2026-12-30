import type { ReactNode } from 'react';

/** Kartın sağındaki ölçü satırı: ad solda, değer ve notu sağda */
export function Metric({ label, value, note, cls = 'text-zinc-100' }: { label: string; value: ReactNode; note?: string; cls?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <dt className="shrink-0 text-sm text-zinc-400">{label}</dt>
      <dd className="text-right">
        <span className={`text-base font-semibold ${cls}`}>{value}</span>
        {note && <span className="block text-label text-zinc-500">{note}</span>}
      </dd>
    </div>
  );
}
