import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { DAY_NAMES, MONTH_NAMES } from '../lib/calendarMonth';
import { shiftDay, trToday } from '../lib/tradingTime';
import { AnchoredPanel } from './ui/AnchoredPanel';

const pad = (n: number) => String(n).padStart(2, '0');
/** "2026-12-22" → [2026, 11]; geçersizse null */
const monthOf = (key: string): [number, number] | null => {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(key || '');
  return m ? [Number(m[1]), Number(m[2]) - 1] : null;
};
/** Ayın takvim karesi: Pazartesi'den başlayan altı hafta. Her ay aynı boyda durur, ay değiştirirken oklar yerinden oynamaz */
function monthDays(year: number, month: number): string[] {
  const first = `${year}-${pad(month + 1)}-01`;
  const lead = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => shiftDay(first, i - lead));
}

/** Tarih seçici: Türkiye takvimi ("Bugün" Türkiye'de gece yarısı değişir). Değer "YYYY-MM-DD" */
export const TurkishDatePicker = React.memo(function TurkishDatePicker({
  value,
  onChange,
  className = '',
  placeholder = 'Tarih Seç',
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const today = trToday();
  const [view, setView] = useState<[number, number]>(() => monthOf(value) ?? monthOf(today)!);
  // Her açılışta seçili günün ayı görünür
  useEffect(() => {
    if (open) setView(monthOf(value) ?? monthOf(trToday())!);
  }, [open, value]);
  const [year, month] = view;
  const days = useMemo(() => monthDays(year, month), [year, month]);
  const step = (d: number) => setView(([y, m]) => [y + Math.floor((m + d) / 12), (m + d + 12) % 12]);
  const pick = (key: string) => {
    onChange(key);
    setOpen(false);
  };
  const thisMonth = `${year}-${pad(month + 1)}`;

  return (
    <div ref={boxRef} className={`relative inline-block ${className}`}>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="field flex items-center justify-between gap-3 cursor-pointer">
        <span className={`truncate ${value ? 'text-zinc-100' : 'text-zinc-500'}`}>{value ? value.split('-').reverse().join('.') : placeholder}</span>
        <CalendarIcon size={16} className="shrink-0 text-zinc-500" />
      </button>

      <AnchoredPanel open={open} close={close} anchorRef={boxRef} label="Tarih Seç" estimate={420}>
        <div className="grid grid-cols-2 gap-2 mb-3">
          <button type="button" onClick={() => pick(today)} className="btn-secondary h-9 max-sm:h-11 px-2">Bugün</button>
          <button type="button" onClick={() => pick(shiftDay(today, -1))} className="btn-secondary h-9 max-sm:h-11 px-2">Dün</button>
        </div>
        <div className="flex items-center justify-between mb-2">
          <button type="button" aria-label="Önceki Ay" onClick={() => step(-1)} className="btn-icon"><ChevronLeft size={18} /></button>
          <span className="text-sm font-semibold text-zinc-100">{MONTH_NAMES[month]} {year}</span>
          <button type="button" aria-label="Sonraki Ay" onClick={() => step(1)} className="btn-icon"><ChevronRight size={18} /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center mb-1">
          {DAY_NAMES.map((d) => <span key={d} className="text-label font-medium text-zinc-500">{d}</span>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {days.map((key) => {
            const selected = key === value;
            const inMonth = key.startsWith(thisMonth);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={selected}
                aria-current={key === today ? 'date' : undefined}
                onClick={() => pick(key)}
                className={`h-10 max-sm:h-11 text-sm tabular-nums rounded-lg grid place-items-center relative cursor-pointer ${selected ? 'bg-blue-500 font-semibold text-white' : inMonth ? 'text-zinc-200 hover:bg-zinc-800' : 'text-zinc-600 hover:bg-zinc-800/50'}`}
              >
                {Number(key.slice(8))}
                {key === today && !selected && <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-blue-400" />}
              </button>
            );
          })}
        </div>
      </AnchoredPanel>
    </div>
  );
});
