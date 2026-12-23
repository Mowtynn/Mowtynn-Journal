import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { POPOVER } from '../lib/motion';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { marketNow } from '../lib/tradingTime';
import { useAnchoredPopup } from '../hooks/useAnchoredPopup';

const TURKISH_MONTHS = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'
];

const TURKISH_DAYS_SHORT = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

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
  placeholder = 'Tarih Seç',
}: TurkishDatePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setIsOpen(false), []);
  const popupPos = useAnchoredPopup({ open: isOpen, close, anchorRef: containerRef, popupRef, width: 300, estimate: 390 });

  // Parse current value
  const parsedDate = React.useMemo(() => {
    if (!value) {
      return marketNow();
    }
    const [year, month, day] = value.split('-').map(Number);
    const d = new Date(year, (month || 1) - 1, day || 1);
    return isNaN(d.getTime()) ? marketNow() : d;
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
    const now = marketNow();
    const formatted = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    onChange(formatted);
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setIsOpen(false);
  };

  const handleSetYesterday = () => {
    const yesterday = marketNow();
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
    const now = marketNow();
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
        className="field flex items-center justify-between gap-3 cursor-pointer"
      >
        <span className={`truncate ${value ? 'text-zinc-100' : 'text-zinc-500'}`}>
          {displayFormatted}
        </span>
        
        <CalendarIcon size={16} className="shrink-0 text-zinc-500" />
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
          aria-label="Tarih Seç"
          style={{ position: 'fixed', ...popupPos, zIndex: 99999 }}
          className="menu rounded-2xl p-4 select-none"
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
                className="btn-icon"
              >
                <ChevronLeft size={16} />
              </button>
              <button aria-label="Sonraki"
                type="button"
                onClick={handleNextMonth}
                className="btn-icon"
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
                  className={`h-10 text-sm tabular-nums rounded-lg grid place-items-center relative cursor-pointer ${
                    selected ? 'bg-blue-500 font-semibold text-white' : item.isCurrentMonth ? 'text-zinc-200 hover:bg-zinc-800' : 'text-zinc-600 hover:bg-zinc-800/50'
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
