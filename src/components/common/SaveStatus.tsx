import { Check } from 'lucide-react';
import type { AutosaveStatus } from '../../hooks/useAutosave';

const timeOf = (ms: number) => new Date(ms).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });

/** Otomatik kaydın durumu: yazarken "Kaydediliyor…", sonra "Kaydedildi · 10:42"; henüz değişiklik yoksa idle metni */
export function SaveStatus({ status, savedAt, idle }: { status: AutosaveStatus; savedAt: number | null; idle?: string }) {
  return (
    <span aria-live="polite" className="inline-flex items-center gap-1.5 text-label text-zinc-500 tabular-nums whitespace-nowrap">
      {status === 'pending' ? (
        <>
          <span className="w-1.5 h-1.5 rounded-full bg-blue-400/80 animate-pulse" aria-hidden />
          Kaydediliyor…
        </>
      ) : status === 'saved' && savedAt ? (
        <>
          <Check size={12} className="text-emerald-400/80" aria-hidden />
          Kaydedildi · {timeOf(savedAt)}
        </>
      ) : (
        idle || null
      )}
    </span>
  );
}
