import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { POPOVER } from '../lib/motion';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { trNow } from '../lib/tradingTime';
import { useAnchoredPopup } from '../hooks/useAnchoredPopup';

export const TURKISH_MONTHS = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'
];

export const TURKISH_DAYS_SHORT = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

interface TurkishDatePickerProps {
  value: string; // "YYYY-MM-DD" format
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
}

export const TurkishDatePicker = React.memo(function TurkishDatePicker({
  value,
  onChange,
  className = '',
  placeholder = 'Tarih Seçin',
}: TurkishDatePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setIsOpen(false), []);
  const popupPos = useAnchoredPopup({ open: isOpen, close, anchorRef: containerRef, popupRef, width: 300, estimate: 390 });

  // Parse current value
  const parsedDate = React.useMemo(() => {
    if (!value) {
      return trNow();
    }
    const [year, month, day] = value.split('-').map(Number);
    const d = new Date(year, (month || 1) - 1, day || 1);
    return isNaN(d.getTime()) ? trNow() : d;
  }, [value]);

  const [viewYear, setViewYear] = useState(parsedDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(parsedDate.getMonth());

  useEffect(() => {
    if (value) {
      const [year, month] = value.split('-').map(Number);
      if (year && month) {
        setViewYear(year);
        setViewMonth(month - 1);
      }
    }
  }, [value, isOpen]);

  const pad = (n: number) => n.toString().padStart(2, '0');

  const displayFormatted = React.useMemo(() => {
    if (!value) return placeholder;
    const [year, month, day] = value.split('-');
    if (!year || !month || !day) return placeholder;
    return `${day}.${month}.${year}`;
  }, [value, placeholder]);

  const handlePrevMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear(v => v - 1);
    } else {
      setViewMonth(v => v - 1);
    }
  };

  const handleNextMonth = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear(v => v + 1);
    } else {
      setViewMonth(v => v + 1);
    }
  };

  const handleSelectDay = (day: number) => {
    const d = new Date(viewYear, viewMonth, day);
    const formatted = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    onChange(formatted);
    setIsOpen(false);
  };

  const handleSetToday = () => {
    const now = trNow();
    const formatted = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    onChange(formatted);
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setIsOpen(false);
  };

  const handleSetYesterday = () => {
    const yesterday = trNow();
    yesterday.setDate(yesterday.getDate() - 1);
    const formatted = `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`;
    onChange(formatted);
    setViewYear(yesterday.getFullYear());
    setViewMonth(yesterday.getMonth());
    setIsOpen(false);
  };

  const calendarDays = React.useMemo(() => {
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1);
    let startDay = firstDayOfMonth.getDay() - 1;
    if (startDay === -1) startDay = 6;

    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const days: Array<{ day: number; isCurrentMonth: boolean; dateObj: Date }> = [];

    // Previous month padding
    for (let i = startDay - 1; i >= 0; i--) {
      const prevDay = daysInPrevMonth - i;
      days.push({
        day: prevDay,
        isCurrentMonth: false,
        dateObj: new Date(viewYear, viewMonth - 1, prevDay)
      });
    }

    // Current month days
    for (let i = 1; i <= daysInMonth; i++) {
      days.push({
        day: i,
        isCurrentMonth: true,
        dateObj: new Date(viewYear, viewMonth, i)
      });
    }

    // Next month padding to fill complete weeks
    const remaining = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remaining; i++) {
      days.push({
        day: i,
        isCurrentMonth: false,
        dateObj: new Date(viewYear, viewMonth + 1, i)
      });
    }

    return days;
  }, [viewYear, viewMonth]);

  const isToday = (date: Date) => {
    const now = trNow();
    return (
      date.getDate() === now.getDate() &&
      date.getMonth() === now.getMonth() &&
      date.getFullYear() === now.getFullYear()
    );
  };

  const isSelected = (date: Date) => {
    if (!value) return false;
    const [y, m, d] = value.split('-').map(Number);
    return (
      date.getDate() === d &&
      date.getMonth() === m - 1 &&
      date.getFullYear() === y
    );
  };

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((o) => !o)}
        className="w-full h-9 bg-zinc-950 hover:bg-zinc-900 border border-zinc-700/70 hover:border-zinc-500 rounded-xl px-3 text-xs text-zinc-200 transition-colors font-sans flex items-center justify-between gap-3 cursor-pointer group"
      >
        <span className={`tracking-wide font-medium ${!value ? 'text-zinc-500' : 'text-zinc-200'}`}>
          {displayFormatted}
        </span>
        
        <div className="flex items-center text-zinc-400 group-hover:text-zinc-200 transition-colors">
          <CalendarIcon size={14} className="shrink-0" />
        </div>
      </button>

      {/* Takvim (body'ye taşınır: pencerenin kaydırma kabı kesmesin) */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
        {isOpen && popupPos && (
        <motion.div 
          key="datetime-popup"
          {...POPOVER}
          ref={popupRef}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-label="Tarih seç"
          style={{ position: 'fixed', ...popupPos, zIndex: 99999 }}
          className="bg-zinc-900 border border-zinc-700/80 rounded-2xl p-3 shadow-2xl select-none"
        >
          {/* Hızlı seçim */}
          <div className="grid grid-cols-2 gap-2 mb-3">
            {([['Bugün', handleSetToday], ['Dün', handleSetYesterday]] as const).map(([label, pick]) => (
              <button key={label} type="button" onClick={pick} className="btn-secondary h-9 px-2">
                {label}
              </button>
            ))}
          </div>

          {/* Ay ve yıl */}
          <div className="flex items-center justify-between mb-2 px-1">
            <span className="text-sm font-semibold text-zinc-100">
              {TURKISH_MONTHS[viewMonth]} {viewYear}
            </span>
            <div className="flex items-center gap-1">
              <button aria-label="Önceki"
                type="button"
                onClick={handlePrevMonth}
                className="w-9 h-9 rounded-lg text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft size={16} />
              </button>
              <button aria-label="Sonraki"
                type="button"
                onClick={handleNextMonth}
                className="w-9 h-9 rounded-lg text-zinc-300 hover:text-zinc-100 hover:bg-zinc-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          {/* Gün adları */}
          <div className="grid grid-cols-7 gap-1 text-center mb-1">
            {TURKISH_DAYS_SHORT.map((day) => (
              <span key={day} className="text-label font-medium text-zinc-500">
                {day}
              </span>
            ))}
          </div>

          {/* Günler */}
          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((item, idx) => {
              const selected = isSelected(item.dateObj);
              const today = isToday(item.dateObj);

              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    if (item.isCurrentMonth) {
                      handleSelectDay(item.day);
                    } else {
                      setViewYear(item.dateObj.getFullYear());
                      setViewMonth(item.dateObj.getMonth());
                      const d = item.dateObj;
                      const formatted = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
                      onChange(formatted);
                      setIsOpen(false);
                    }
                  }}
                  className={`h-9 text-xs tabular-nums font-sans rounded-lg transition-ui flex items-center justify-center relative cursor-pointer ${
                    selected
                      ? 'bg-blue-500/25 text-blue-100 border border-blue-500/50 font-bold'
                      : !item.isCurrentMonth
                      ? 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/40'
                      : 'text-zinc-200 hover:text-white hover:bg-zinc-800/80'
                  }`}
                >
                  <span>{item.day}</span>
                  {today && !selected && (
                    <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-blue-400" />
                  )}
                </button>
              );
            })}
          </div>
        </motion.div>
        )}
        </AnimatePresence>,
        document.body
      )}
    </div>
  );
});
