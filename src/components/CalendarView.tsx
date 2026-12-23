import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { ChevronLeft, ChevronRight, Download, Loader2 } from 'lucide-react';
import { DefinitionTitles, Trade } from '../types';
import { TradeHistoryModal } from './TradeHistoryModal';
import { CalendarSheet, CALENDAR_SHEET_WIDTH } from './calendar/CalendarSheet';
import { calendarMonth, DAY_NAMES, dayTint, MONTH_NAMES, type CalendarDay, type CalendarWeek } from '../lib/calendarMonth';
import { marketNow } from '../lib/tradingTime';
import { formatR, rsigned } from '../lib/format';
import { saveSheet } from '../lib/sheetImage';
import { fileSlug } from '../utils/exportTrades';
import { localDateKey } from '../utils/math';

const CELL = 'min-h-[60px] sm:min-h-[84px] lg:min-h-[clamp(58px,calc((100dvh_-_360px)/6),104px)]';
const tone = (r: number) => (r > 0 ? 'text-emerald-400' : r < 0 ? 'text-rose-400' : 'text-zinc-300');

/** R; dar hücrede taşmasın diye telefonda birimsiz ve tek ondalık (|R| ≥ 10 ise tam sayı) */
const R = ({ v }: { v: number }) => (
  <>
    <span className="sm:hidden">{rsigned(v, Math.abs(v) >= 10 ? 0 : 1)}</span>
    <span className="max-sm:hidden">{formatR(v)}</span>
  </>
);

export const CalendarView = React.memo(({ trades, onEdit, onDelete, definitionTitles }: { trades: Trade[]; onEdit?: (trade: Trade) => void; onDelete?: (id: string) => void; definitionTitles?: DefinitionTitles }) => {
  const [shown, setShown] = useState(() => { const d = marketNow(); return { year: d.getFullYear(), month: d.getMonth() }; });
  const month = useMemo(() => calendarMonth(trades, shown.year, shown.month), [trades, shown]);
  const today = localDateKey(marketNow());
  const go = (step: number) => {
    const d = new Date(shown.year, shown.month + step, 1);
    setShown({ year: d.getFullYear(), month: d.getMonth() });
  };
  const goToToday = () => {
    const d = marketNow();
    setShown({ year: d.getFullYear(), month: d.getMonth() });
  };

  // Açılan gün ya da hafta: listedeki işlemler takvimle birlikte güncel kalır (düzenlenen, silinen işlem)
  const [openKey, setOpenKey] = useState<string | null>(null);
  const opened = useMemo(() => {
    for (const w of month.weeks) {
      if (w.label === openKey) return { title: `${w.label} ${month.year} Haftası`, trades: w.trades };
      const d = w.days.find((x) => x?.key === openKey);
      if (d) return { title: `${d.day} ${month.title}`, trades: d.trades };
    }
    return null;
  }, [month, openKey]);

  const [saving, setSaving] = useState(false);
  const download = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await saveSheet(<CalendarSheet month={month} />, CALENDAR_SHEET_WIDTH, `${fileSlug(`Takvim_${MONTH_NAMES[month.month]}_${month.year}`)}.png`);
      toast.success('Takvim İndirildi');
    } catch (err) {
      console.error('Takvim görseli oluşturulamadı:', err);
      toast.error('Takvim Görseli Oluşturulamadı, Tekrar Dene');
    } finally {
      setSaving(false);
    }
  };

  const grid = { gridTemplateColumns: `repeat(${month.columns}, minmax(0, 1fr)) minmax(0, 0.9fr)` };

  const renderDay = (d: CalendarDay | null, key: string) => {
    if (!d) return <div key={key} className={CELL} />;
    const number = (
      <span className={`text-label leading-none ${d.key === today ? 'inline-grid place-items-center min-w-6 h-6 px-1 -m-1 rounded-full bg-blue-500 font-semibold text-white' : d.trades.length ? 'text-zinc-300' : 'text-zinc-500'}`}>{d.day}</span>
    );
    if (!d.trades.length) return <div key={key} className={`flex items-start p-2 sm:px-4 sm:py-3 rounded-xl ${CELL}`}>{number}</div>;
    return (
      <button
        key={key}
        type="button"
        aria-label={`${d.day} ${MONTH_NAMES[month.month]}: ${d.trades.length} İşlem, ${formatR(d.netR)}`}
        onClick={() => setOpenKey(d.key)}
        style={{ backgroundColor: dayTint(d.netR, month.peak) }}
        className={`min-w-0 p-2 sm:px-4 sm:py-3 rounded-xl ${CELL} flex flex-col justify-between text-left cursor-pointer ring-inset hover:ring-1 ${d.netR > 0 ? 'ring-emerald-400/50' : d.netR < 0 ? 'ring-rose-400/50' : 'ring-zinc-500'}`}
      >
        {number}
        <span className="block w-full min-w-0">
          <span className={`block text-sm sm:text-lg font-semibold leading-tight whitespace-nowrap ${d.netR > 0 ? 'text-emerald-300' : d.netR < 0 ? 'text-rose-300' : 'text-zinc-200'}`}><R v={d.netR} /></span>
          <span className="block text-label text-zinc-300/90 whitespace-nowrap max-sm:hidden">{d.trades.length} İşlem</span>
        </span>
      </button>
    );
  };

  // Haftanın bu aya düşen günlerinin toplamı; tıklanınca o işlemler açılır
  const renderWeek = (w: CalendarWeek, key: string) =>
    w.trades.length ? (
      <button
        key={key}
        type="button"
        aria-label={`${w.label}: ${w.trades.length} İşlem, ${formatR(w.netR)}`}
        onClick={() => setOpenKey(w.label)}
        className={`min-w-0 rounded-xl p-2 sm:px-4 sm:py-3 ${CELL} flex flex-col items-end justify-end text-right cursor-pointer hover:bg-zinc-800/60`}
      >
        <span className={`text-sm sm:text-base font-semibold tabular-nums whitespace-nowrap ${tone(w.netR)}`}><R v={w.netR} /></span>
        <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap max-sm:hidden">{w.trades.length} İşlem</span>
      </button>
    ) : (
      <div key={key} className={CELL} />
    );

  return (
    <>
      <section aria-label="Takvim" className="card p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 mb-4 sm:mb-5">
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Önceki Ay" onClick={() => go(-1)} className="btn-icon -ml-2"><ChevronLeft size={19} /></button>
            <h3 className="min-w-32 text-center text-base font-semibold text-zinc-100 select-none">{month.title}</h3>
            <button type="button" aria-label="Sonraki Ay" onClick={() => go(1)} className="btn-icon"><ChevronRight size={19} /></button>
            {today.slice(0, 7) !== month.key && (
              <button type="button" onClick={goToToday} className="btn-icon w-auto px-3 text-sm">Bugün</button>
            )}
          </div>
          <div className="flex items-center gap-4 max-sm:w-full max-sm:justify-between">
            <p className="text-sm text-zinc-400">
              {month.tradingDays ? (
                <><b className={`text-base font-semibold ${tone(month.netR)}`}>{formatR(month.netR)}</b> <span className="ml-1.5">{month.tradingDays} İşlem Günü</span></>
              ) : 'Bu Ay İşlem Yok'}
            </p>
            <button type="button" aria-label="Takvimi İndir" onClick={() => void download()} disabled={saving || !month.tradingDays} className="btn-icon">
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            </button>
          </div>
        </div>

        <div className="grid gap-1 sm:gap-1.5 mb-1" style={grid}>
          {DAY_NAMES.slice(0, month.columns).map((day) => <span key={day} className="px-2 sm:px-4 text-label text-zinc-500">{day}</span>)}
          <span className="px-2 sm:px-4 text-right text-label text-zinc-500">Hafta</span>
        </div>
        <div className="grid gap-1 sm:gap-1.5 [&>*]:min-w-0" style={grid}>
          {month.weeks.flatMap((w, i) => [...w.days.slice(0, month.columns).map((d, j) => renderDay(d, `d-${i}-${j}`)), renderWeek(w, `w-${i}`)])}
        </div>
      </section>

      <TradeHistoryModal
        isOpen={!!opened?.trades.length}
        onClose={() => setOpenKey(null)}
        title={opened?.title ?? ''}
        trades={opened?.trades ?? []}
        onEdit={(trade) => {
          onEdit?.(trade);
          setOpenKey(null);
        }}
        onDelete={onDelete}
        definitionTitles={definitionTitles}
      />
    </>
  );
});
