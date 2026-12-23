import React, { useState, useMemo, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { ChevronLeft, ChevronRight, Download, Loader2 } from 'lucide-react';
import { Trade } from '../types';
import { TradeHistoryModal } from './TradeHistoryModal';
import { nyWallDate, trNow } from '../lib/tradingTime';
import { formatR, rsigned } from '../lib/format';
import { saveBlob, dataUrlToBlob, waitForPaint, withExportSafeText } from '../lib/download';
import { fileSlug } from '../utils/exportTrades';

const DAYS_OF_WEEK = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];

const getDaysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();
const getFirstDayOfMonth = (year: number, month: number) => {
  let day = new Date(year, month, 1).getDay();
  // Adjust so Monday is 0 and Sunday is 6
  return day === 0 ? 6 : day - 1;
};

const formatDateLocal = (date: Date) => {
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

const monthNames = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"
];

const displayDateFormatter = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });

const formatDisplayDate = (dateStr: string | null) => {
  if (!dateStr) return '';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const [y, m, d] = parts.map(Number);
  if (isNaN(y) || isNaN(m) || isNaN(d)) return dateStr;
  const dateObj = new Date(y, m - 1, d);
  return displayDateFormatter.format(dateObj);
};

export const CalendarView = React.memo(({ trades, onEdit }: { trades: Trade[], onEdit?: (trade: Trade) => void }) => {
  const [currentDate, setCurrentDate] = useState(trNow());
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);
  // Hafta sütunundan açılan işlem listesi (başlık + o haftanın işlemleri)
  const [selectedWeek, setSelectedWeek] = useState<{ title: string; trades: Trade[] } | null>(null);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();

  const prevMonth = () => setCurrentDate(new Date(year, month - 1, 1));
  const nextMonth = () => setCurrentDate(new Date(year, month + 1, 1));
  const goToToday = () => setCurrentDate(trNow());

  // Takvimi görsel (PNG) olarak indir: başlık, aylık özet ve gün ızgarası; indirme düğmesi görsele girmez
  const captureRef = useRef<HTMLDivElement>(null);
  const [isSaving, setIsSaving] = useState(false);
  const downloadImage = async () => {
    const node = captureRef.current;
    if (!node || isSaving) return;
    setIsSaving(true);
    try {
      await waitForPaint();
      const htmlToImage = await import('html-to-image');
      const dataUrl = await withExportSafeText(node, () =>
        htmlToImage.toPng(node, {
          backgroundColor: '#0B0C10',
          pixelRatio: 2,
          filter: (el: HTMLElement) => !(el.classList && el.classList.contains('no-export')),
        }),
      );
      await saveBlob(dataUrlToBlob(dataUrl), `${fileSlug(`Takvim_${monthNames[month]}_${year}`)}.png`);
    } catch (err) {
      console.error('Takvim görseli oluşturulamadı:', err);
      toast.error('Takvim görseli oluşturulamadı. Tekrar dene.');
    } finally {
      setIsSaving(false);
    }
  };
  const daysInMonth = getDaysInMonth(year, month);
  const firstDay = getFirstDayOfMonth(year, month);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedDateStr) setSelectedDateStr(null);
        if (selectedWeek) setSelectedWeek(null);
      }
    };
    if (selectedDateStr || selectedWeek) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedDateStr, selectedWeek]);

  // Group trades by date string "YYYY-MM-DD" based on user's timezone implicitly
  const dailyStats = useMemo(() => {
    const stats: Record<string, { rr: number, count: number, trades: Trade[] }> = {};
    
    trades.forEach(trade => {
      // Assuming createdAt is timestamp
      const date = nyWallDate(trade.createdAt);
      const dateStr = formatDateLocal(date);
      
      if (!stats[dateStr]) {
        stats[dateStr] = { rr: 0, count: 0, trades: [] };
      }
      stats[dateStr].rr += trade.rr || 0;
      stats[dateStr].count += 1;
      stats[dateStr].trades.push(trade);
    });
    
    return stats;
  }, [trades]);

  const monthlyStats = useMemo(() => {
    let totalRr = 0;
    let tradingDays = 0;
    
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = formatDateLocal(new Date(year, month, day));
      if (dailyStats[dateStr]) {
        totalRr += dailyStats[dateStr].rr;
        tradingDays++;
      }
    }
    
    return { totalRr: Math.abs(totalRr) < 1e-9 ? 0 : totalRr, tradingDays };
  }, [dailyStats, year, month, daysInMonth]);

  // Hafta sonu sütunları yalnızca o ay hafta sonu işlemi varsa görünür (forex / metal haftası pazartesi–cuma)
  const showWeekend = useMemo(() => {
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(year, month, day);
      const dow = d.getDay();
      if ((dow === 0 || dow === 6) && dailyStats[formatDateLocal(d)]) return true;
    }
    return false;
  }, [dailyStats, year, month, daysInMonth]);
  const dayCols = showWeekend ? 7 : 5;
  // Gün sütunları + sağda haftanın toplamı
  const gridStyle = { gridTemplateColumns: `repeat(${dayCols}, minmax(0, 1fr)) minmax(0, 0.9fr)` };

  // Ayın haftaları: her satır Pazartesi–Pazar, ay dışındaki günler boş
  const weeks = useMemo(() => {
    const rows: (number | null)[][] = [];
    let row: (number | null)[] = Array.from({ length: firstDay }, () => null);
    for (let day = 1; day <= daysInMonth; day++) {
      row.push(day);
      if (row.length === 7) {
        rows.push(row);
        row = [];
      }
    }
    if (row.length) rows.push([...row, ...Array.from({ length: 7 - row.length }, () => null)]);
    return rows;
  }, [firstDay, daysInMonth]);

  const todayStr = formatDateLocal(trNow());
  const cellHeight = 'min-h-[60px] sm:min-h-[84px] lg:min-h-[clamp(58px,calc((100dvh_-_360px)/6),104px)]';
  const zero = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v);
  // Ayın en büyük günü: günlerin zemin koyuluğu ona göre
  const peak = useMemo(() => {
    let m = 1;
    for (let day = 1; day <= daysInMonth; day++) m = Math.max(m, Math.abs(dailyStats[formatDateLocal(new Date(year, month, day))]?.rr ?? 0));
    return m;
  }, [dailyStats, year, month, daysInMonth]);

  const renderDay = (day: number | null, key: string) => {
    if (day === null) return <div key={key} className={cellHeight} />;
    const dateStr = formatDateLocal(new Date(year, month, day));
    const stat = dailyStats[dateStr];
    const isToday = todayStr === dateStr;
    const number = (
      <span className={`text-label leading-none tabular-nums ${isToday ? 'inline-grid place-items-center min-w-6 h-6 px-1 -m-1 rounded-full bg-blue-500 font-semibold text-white' : stat ? 'text-zinc-300' : 'text-zinc-500'}`}>{day}</span>
    );
    if (!stat) return <div key={key} className={`flex items-start p-2 sm:px-4 sm:py-3 rounded-xl ${cellHeight}`}>{number}</div>;
    const val = zero(stat.rr);
    // Zemin günün büyüklüğüyle koyulaşır: iyi ve kötü günler renk aramadan seçilir
    const alpha = Math.round((0.09 + 0.17 * Math.min(1, Math.abs(val) / peak)) * 100) / 100;
    return (
      <button
        key={key}
        type="button"
        aria-label={`${day} ${monthNames[month]}: ${stat.count} işlem, ${formatR(val)}`}
        onClick={() => setSelectedDateStr(dateStr)}
        style={{ backgroundColor: val > 0 ? `rgb(69 186 142 / ${alpha})` : val < 0 ? `rgb(226 128 128 / ${alpha})` : 'rgb(45 49 59 / 0.55)' }}
        className={`min-w-0 p-2 sm:px-4 sm:py-3 rounded-xl ${cellHeight} flex flex-col justify-between text-left cursor-pointer ring-inset hover:ring-1 ${val > 0 ? 'ring-emerald-400/50' : val < 0 ? 'ring-rose-400/50' : 'ring-zinc-500'}`}
      >
        {number}
        <span className="block w-full min-w-0">
          <span className={`block text-sm sm:text-lg font-semibold tabular-nums leading-tight whitespace-nowrap ${val > 0 ? 'text-emerald-300' : val < 0 ? 'text-rose-300' : 'text-zinc-200'}`}>
            {/* Dar hücrede taşmasın: tek ondalık, |R| ≥ 10 ise tam sayı */}
            <span className="sm:hidden">{rsigned(val, Math.abs(val) >= 10 ? 0 : 1)}</span>
            <span className="max-sm:hidden">{formatR(val)}</span>
          </span>
          <span className="block text-label text-zinc-300/90 tabular-nums whitespace-nowrap max-sm:hidden">{stat.count} işlem</span>
        </span>
      </button>
    );
  };

  // Haftanın toplamı: satırdaki (bu aya ait) günlerin işlemleri; tıklanınca o haftanın işlemleri açılır
  const renderWeekTotal = (row: (number | null)[], key: string) => {
    const days = row.filter((d): d is number => d !== null);
    const weekTrades = days.flatMap((d) => dailyStats[formatDateLocal(new Date(year, month, d))]?.trades || []);
    if (!weekTrades.length) return <div key={key} className={cellHeight} />;
    const rr = zero(weekTrades.reduce((acc, t) => acc + (t.rr || 0), 0));
    const label = `${days[0]}–${days[days.length - 1]} ${monthNames[month]}`;
    return (
      <button
        key={key}
        type="button"
        aria-label={`${label}: ${weekTrades.length} işlem, ${formatR(rr)}`}
        onClick={() => setSelectedWeek({ title: `${label} ${year} haftası`, trades: weekTrades })}
        className={`min-w-0 rounded-xl p-2 sm:px-4 sm:py-3 ${cellHeight} flex flex-col items-end justify-end text-right cursor-pointer hover:bg-zinc-800/60`}
      >
        <span className={`text-sm sm:text-base font-semibold tabular-nums whitespace-nowrap ${rr > 0 ? 'text-emerald-400' : rr < 0 ? 'text-rose-400' : 'text-zinc-300'}`}>
          <span className="sm:hidden">{rsigned(rr, Math.abs(rr) >= 10 ? 0 : 1)}</span>
          <span className="max-sm:hidden">{formatR(rr)}</span>
        </span>
        <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap max-sm:hidden">{weekTrades.length} işlem</span>
      </button>
    );
  };

  const selectedDateStats = selectedDateStr ? dailyStats[selectedDateStr] : null;
  const total = monthlyStats.totalRr;

  return (
    <>
      <section ref={captureRef} aria-label="Takvim" className="card p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 mb-4 sm:mb-5">
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Önceki ay" onClick={prevMonth} className="btn-icon no-export -ml-2"><ChevronLeft size={19} /></button>
            <h3 className="min-w-32 text-center text-base font-semibold text-zinc-100 select-none">{monthNames[month]} {year}</h3>
            <button type="button" aria-label="Sonraki ay" onClick={nextMonth} className="btn-icon no-export"><ChevronRight size={19} /></button>
            {todayStr.slice(0, 7) !== formatDateLocal(new Date(year, month, 1)).slice(0, 7) && (
              <button type="button" onClick={goToToday} className="btn-icon no-export w-auto px-3 text-sm">Bugün</button>
            )}
          </div>
          <div className="flex items-center gap-4 max-sm:w-full max-sm:justify-between">
            <p className="text-sm text-zinc-400">
              {monthlyStats.tradingDays ? (
                <><b className={`text-base font-semibold tabular-nums ${total > 0 ? 'text-emerald-400' : total < 0 ? 'text-rose-400' : 'text-zinc-200'}`}>{formatR(total)}</b> <span className="ml-1.5 tabular-nums">{monthlyStats.tradingDays} işlem günü</span></>
              ) : 'Bu ay işlem yok'}
            </p>
            <button type="button" aria-label="Takvimi indir" title="Görsel olarak indir" onClick={downloadImage} disabled={isSaving} className="btn-icon no-export">
              {isSaving ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            </button>
          </div>
        </div>

        <div className="grid gap-1 sm:gap-1.5 mb-1" style={gridStyle}>
          {DAYS_OF_WEEK.slice(0, dayCols).map((day) => <span key={day} className="px-2 sm:px-4 text-label text-zinc-500">{day}</span>)}
          <span className="px-2 sm:px-4 text-right text-label text-zinc-500">Hafta</span>
        </div>
        <div className="grid gap-1 sm:gap-1.5 [&>*]:min-w-0" style={gridStyle}>
          {weeks.flatMap((row, wi) => [...row.slice(0, dayCols).map((day, di) => renderDay(day, `d-${wi}-${di}`)), renderWeekTotal(row, `w-${wi}`)])}
        </div>
      </section>

      <TradeHistoryModal
        isOpen={!!(selectedDateStr && selectedDateStats) || !!selectedWeek}
        onClose={() => {
          setSelectedDateStr(null);
          setSelectedWeek(null);
        }}
        title={selectedWeek ? selectedWeek.title : selectedDateStr ? formatDisplayDate(selectedDateStr) : ''}
        trades={selectedWeek ? selectedWeek.trades : selectedDateStats?.trades || []}
        onEdit={(trade) => {
          if (onEdit) onEdit(trade);
          setSelectedDateStr(null);
          setSelectedWeek(null);
        }}
      />
    </>
  );
});
