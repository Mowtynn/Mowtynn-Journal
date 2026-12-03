import React, { useState, useMemo, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { smartUpper } from '../constants/constants';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, Download, Loader2 } from 'lucide-react';
import { Trade } from '../types';
import { TradeHistoryModal } from './TradeHistoryModal';
import { nyWallDate, trNow } from '../lib/tradingTime';
import { formatR, rsigned } from '../lib/format';
import { saveBlob, dataUrlToBlob, waitForPaint, withExportSafeText } from '../lib/download';
import { fileSlug } from '../utils/exportTrades';

const DAYS_OF_WEEK = ['PZT', 'SAL', 'ÇAR', 'PER', 'CUM', 'CMT', 'PAZ'];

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
      const pad = 16;
      const { width, height } = node.getBoundingClientRect();
      const dataUrl = await withExportSafeText(node, () =>
        htmlToImage.toPng(node, {
          backgroundColor: '#0a0a0c',
          pixelRatio: 2,
          width: Math.ceil(width) + pad * 2,
          height: Math.ceil(height) + pad * 2,
          style: { margin: `${pad}px` },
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
  const downloadButton = (extra: string) => (
    <button
      type="button"
      aria-label="Takvimi indir"
      onClick={downloadImage}
      disabled={isSaving}
      className={`no-export w-8 h-8 shrink-0 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/50 hover:border-zinc-600 text-zinc-400 hover:text-blue-400 items-center justify-center transition-colors duration-150 cursor-pointer disabled:opacity-60 ${extra}`}
    >
      {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
    </button>
  );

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
  const cellHeight = 'min-h-[62px] sm:min-h-[88px] lg:min-h-[clamp(56px,calc((100dvh_-_372px)/6),88px)]';

  const renderDay = (day: number | null, key: string) => {
    if (day === null) {
      return <div key={key} className={`rounded-[10px] sm:rounded-xl ${cellHeight} sm:bg-zinc-900 sm:border sm:border-zinc-900/60 sm:opacity-40 pointer-events-none`} />;
    }
    const dateStr = formatDateLocal(new Date(year, month, day));
    const stat = dailyStats[dateStr];
    const isToday = todayStr === dateStr;

    let cardStyle = "bg-zinc-900 border-zinc-900 hover:border-zinc-800 hover:bg-zinc-800";
    let primaryColor = "text-zinc-400";
    let secondaryColor = "text-zinc-500";

    if (stat) {
       // Kayan nokta toplamı (ör. +0.7 −0.4 −0.3 = −5.6e-17) sıfır sayılır: Gün Performansı ile aynı tolerans
       const val = Math.abs(stat.rr) < 1e-9 ? 0 : stat.rr;
       if (val > 0) {
          cardStyle = "bg-emerald-500/[0.07] hover:bg-emerald-500/15 border-emerald-500/25 hover:border-emerald-500/50 cursor-pointer shadow-xs shadow-emerald-500/5";
          primaryColor = "text-emerald-400";
          secondaryColor = "text-emerald-500/80";
       } else if (val < 0) {
          cardStyle = "bg-rose-500/[0.07] hover:bg-rose-500/15 border-rose-500/25 hover:border-rose-500/50 cursor-pointer shadow-xs shadow-rose-500/5";
          primaryColor = "text-rose-400";
          secondaryColor = "text-rose-500/80";
       } else {
          cardStyle = "bg-zinc-800 hover:bg-zinc-800/60 border-zinc-800/80 hover:border-zinc-700 cursor-pointer";
          primaryColor = "text-zinc-200";
          secondaryColor = "text-zinc-400";
       }
    }

    return (
      <div
         key={key}
         onClick={() => stat ? setSelectedDateStr(dateStr) : null}
         className={`min-w-0 border rounded-[10px] sm:rounded-xl px-1 py-1.5 sm:p-2.5 ${cellHeight} flex flex-col justify-between transition-ui duration-200 ease-out group relative ${cardStyle}`}
      >
        {/* Üst satır: gün ve işlem sayısı */}
        <div className="flex items-start justify-between gap-0.5 min-w-0">
          <span className={`whitespace-nowrap font-sans text-label sm:text-xs leading-none transition-ui ${
            isToday
              ? 'toggle-item-brand border border-blue-500/40 font-black px-1 sm:px-1.5 py-0.5 rounded-md sm:rounded-lg shadow-xs'
              : stat ? 'text-zinc-300 font-bold' : 'text-zinc-600 font-medium'
          }`}>
            {day}
          </span>

          {stat && (
            <span className="hidden sm:inline-flex items-baseline gap-1 px-2 py-1 rounded-lg bg-zinc-950/50 border border-zinc-800/80 text-label font-sans font-semibold text-zinc-400 group-hover:text-zinc-200 transition-colors leading-none tabular-nums whitespace-nowrap">
              <span className="text-label font-bold text-zinc-200">{stat.count}</span>
              işlem
            </span>
          )}
        </div>

        {/* Alt satır: günün R'si */}
        {stat ? (
          <div className="mt-auto flex flex-col items-center sm:items-end text-center sm:text-right min-w-0">
             {/* Telefonda hücre dar: tek ondalık; masaüstünde büyük ve okunur, "R" aynı taban çizgisinde */}
             <div className={`max-w-full flex items-baseline justify-center sm:justify-end gap-0.5 font-sans font-extrabold text-sm sm:text-base lg:text-lg leading-none ${primaryColor} tracking-tight tabular-nums whitespace-nowrap`}>
               {/* Dar hücrede taşmasın: |R| ≥ 10 ise tam sayı (+12.5 → +13) */}
               <span className="sm:hidden">{rsigned(stat.rr, Math.abs(stat.rr) >= 10 ? 0 : 1)}</span>
               <span className="hidden sm:inline">{rsigned(stat.rr)}</span>
               <span className="hidden sm:inline text-label font-bold opacity-70">R</span>
             </div>
             {/* Telefonda işlem sayısı R'nin altında, kısa biçimde (bugün rozetiyle üst satırda çakışmaz) */}
             <div className={`sm:hidden font-sans text-label font-semibold mt-1 leading-none tabular-nums whitespace-nowrap ${secondaryColor}`}>
               {stat.count}×
             </div>
          </div>
        ) : (
          <div className="hidden sm:block mt-auto text-right text-label text-zinc-800/80 font-sans select-none pointer-events-none leading-none">—</div>
        )}
      </div>
    );
  };

  // Haftanın toplamı: satırdaki (bu aya ait) günlerin işlemleri; tıklanınca o haftanın işlemleri açılır
  const renderWeekTotal = (row: (number | null)[], key: string) => {
    const days = row.filter((d): d is number => d !== null);
    const weekTrades = days.flatMap((d) => dailyStats[formatDateLocal(new Date(year, month, d))]?.trades || []);
    const raw = weekTrades.reduce((acc, t) => acc + (t.rr || 0), 0);
    const rr = Math.abs(raw) < 1e-9 ? 0 : raw;
    const has = weekTrades.length > 0;
    const tone = rr > 0 ? 'text-emerald-400' : rr < 0 ? 'text-rose-400' : 'text-zinc-300';
    const label = days.length ? `${days[0]}–${days[days.length - 1]} ${monthNames[month]}` : '';
    return (
      <button
        key={key}
        type="button"
        disabled={!has}
        title={has ? `${label}: ${weekTrades.length} işlem · ${formatR(rr)}` : undefined}
        onClick={() => has && setSelectedWeek({ title: `${label} ${year} haftası`, trades: weekTrades })}
        className={`min-w-0 rounded-[10px] sm:rounded-xl border border-dashed px-1 py-1.5 sm:p-2.5 ${cellHeight} flex flex-col items-center sm:items-end justify-end text-center sm:text-right transition-ui duration-200 ${
          has ? 'border-zinc-700/80 bg-zinc-950/60 hover:border-zinc-600 hover:bg-zinc-900/80 cursor-pointer' : 'border-zinc-800/60 bg-transparent cursor-default'
        }`}
      >
        {has ? (
          <>
            <span className={`max-w-full font-sans font-extrabold text-sm sm:text-base leading-none tracking-tight tabular-nums whitespace-nowrap ${tone}`}>
              <span className="sm:hidden">{rsigned(rr, Math.abs(rr) >= 10 ? 0 : 1)}</span>
              <span className="hidden sm:inline">{rsigned(rr)}</span>
              <span className="hidden sm:inline text-label font-bold opacity-70 ml-0.5">R</span>
            </span>
            <span className="mt-1 text-label text-zinc-500 tabular-nums whitespace-nowrap leading-none">
              <span className="sm:hidden">{weekTrades.length}×</span>
              <span className="hidden sm:inline">{weekTrades.length} işlem</span>
            </span>
          </>
        ) : (
          <span className="text-label text-zinc-700 leading-none">—</span>
        )}
      </button>
    );
  };

  const selectedDateStats = selectedDateStr ? dailyStats[selectedDateStr] : null;

  return (
    <div className="w-full flex flex-col gap-3">
       <div ref={captureRef} className="flex-1 flex flex-col">
          {/* Header Controls & Summary Stats */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-3 mb-3 sm:mb-4">
             {/* Navigation */}
             <div className="flex items-center gap-2 w-full lg:w-auto">
               <button 
                 type="button"
                 onClick={goToToday}
                 className="px-3 py-1.5 text-xs font-semibold bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white border border-zinc-700/50 hover:border-zinc-600 rounded-xl transition-colors duration-150 shadow-xs cursor-pointer"
               >
                 Bugün
               </button>
               <div className="flex-1 lg:flex-none flex items-center justify-between gap-1.5 bg-zinc-900 border border-zinc-700/50 rounded-xl p-1 shadow-xs">
                 <button aria-label="Önceki" 
                   type="button"
                   onClick={prevMonth} 
                   className="w-7 h-7 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 flex items-center justify-center transition-colors duration-150 cursor-pointer"
                 >
                   <ChevronLeft size={13} />
                 </button>
                 <span className="min-w-[110px] text-center font-sans font-semibold text-xs text-zinc-100 tracking-wide select-none">
                   {monthNames[month]} {year}
                 </span>
                 <button aria-label="Sonraki" 
                   type="button"
                   onClick={nextMonth} 
                   className="w-7 h-7 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 flex items-center justify-center transition-colors duration-150 cursor-pointer"
                 >
                   <ChevronRight size={13} />
                 </button>
               </div>
             </div>
             
             {/* Aylık özet: solda indirme düğmesi, ardından Aylık R ve İşlem Günü (telefonda rozetler eşit genişlikte) */}
             <div className="flex items-center gap-2 sm:gap-2.5 text-xs font-sans [&>div]:flex-1 lg:[&>div]:flex-none">
               {downloadButton('flex')}
               {/* Total PnL / RR */}
               <div className="flex items-center justify-center lg:justify-start gap-2 px-3 py-1.5 bg-zinc-900/80 border border-zinc-800/80 rounded-xl shadow-xs overflow-hidden">
                 <div className="flex items-center gap-2">
                   <span className="text-zinc-500 font-bold uppercase text-label tracking-wider whitespace-nowrap">{smartUpper("Aylık R:")}</span>
                   <span className={`font-black font-sans text-xs tabular-nums ${monthlyStats.totalRr > 1e-9 ? 'text-emerald-400' : monthlyStats.totalRr < -1e-9 ? 'text-rose-400' : 'text-zinc-400'}`}>
                     {formatR(monthlyStats.totalRr)}
                   </span>
                 </div>
               </div>

               {/* Trading Days */}
               <div className="flex items-center justify-center lg:justify-start gap-2 px-3 py-1.5 bg-zinc-900/80 border border-zinc-800/80 rounded-xl shadow-xs">
                 <span className="text-zinc-500 font-bold uppercase text-label tracking-wider whitespace-nowrap">İşlem Günü:</span>
                 <span className="font-extrabold text-zinc-200 font-sans text-xs whitespace-nowrap">{monthlyStats.tradingDays}<span className="hidden sm:inline"> Gün</span></span>
               </div>
             </div>
          </div>
          
          {/* Calendar Grid Container */}
          <div className="w-full sm:rounded-2xl sm:bg-zinc-950/80 p-0 sm:p-3 sm:border sm:border-zinc-800/80 sm:shadow-2xl">
             {/* Gün başlıkları + Hafta */}
             <div className="grid gap-[3px] sm:gap-1.5 mb-1.5 pb-1.5 border-b border-zinc-800/60" style={gridStyle}>
               {DAYS_OF_WEEK.slice(0, dayCols).map(day => (
                 <div key={day} className="py-0.5 text-center heading-3">
                   {day}
                 </div>
               ))}
               <div className="py-0.5 text-center sm:text-right sm:pr-2.5 heading-3 text-zinc-500">HAFTA</div>
             </div>
             {/* Haftalar: gün hücreleri ve haftanın toplamı */}
             <div className="grid gap-[3px] sm:gap-1.5 [&>*]:min-w-0" style={gridStyle}>
               {weeks.flatMap((row, wi) => [
                 ...row.slice(0, dayCols).map((day, di) => renderDay(day, `d-${wi}-${di}`)),
                 renderWeekTotal(row, `w-${wi}`),
               ])}
             </div>
          </div>
       </div>

       {/* Daily Trades Modal */}
       <TradeHistoryModal
         isOpen={!!(selectedDateStr && selectedDateStats) || !!selectedWeek}
         onClose={() => {
           setSelectedDateStr(null);
           setSelectedWeek(null);
         }}
         title={selectedWeek ? selectedWeek.title : selectedDateStr ? formatDisplayDate(selectedDateStr) : ""}
         icon={<CalendarIcon size={16} className="shrink-0" />}
         trades={selectedWeek ? selectedWeek.trades : selectedDateStats?.trades || []}
         onEdit={(trade) => {
           if (onEdit) onEdit(trade);
           setSelectedDateStr(null);
           setSelectedWeek(null);
         }}
       />

    </div>
  );
});
