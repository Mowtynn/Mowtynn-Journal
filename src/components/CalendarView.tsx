import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { ChevronLeft, ChevronRight, Download, Loader2 } from 'lucide-react';
import { DefinitionTitles, Trade } from '../types';
import { usePaneMotion } from '../hooks/usePaneMotion';
import { useSwipe } from '../hooks/useSwipe';
import { TradeHistoryModal } from './TradeHistoryModal';
import { SinceNote } from './common/SinceNote';
import { CalendarSheet, CALENDAR_SHEET_WIDTH } from './calendar/CalendarSheet';
import { calendarMonth, DAY_FULL_NAMES, DAY_NAMES, dayTint, MONTH_NAMES, weekdayRows, type CalendarDay, type CalendarWeek, type WeekdayRow } from '../lib/calendarMonth';
import { useStatsStart } from '../lib/allTradesContext';
import { MIN_SAMPLE } from '../lib/sampleSize';
import { sinceStart } from '../lib/statsStart';
import { trNow } from '../lib/tradingTime';
import { formatR, rsigned } from '../lib/format';
import { rTone } from '../lib/tone';
import { saveSheet } from '../lib/sheetImage';
import { fileSlug } from '../utils/exportTrades';
import { localDateKey } from '../utils/math';

const CELL = 'min-h-[60px] sm:min-h-[84px] lg:min-h-[clamp(58px,calc((100dvh_-_360px)/6),104px)]';
/** Bugün: mavi yuvarlak yazının arkasında durur, sayı diğer günlerin sayısıyla aynı hizada kalır */
const TODAY = "relative isolate self-start font-semibold text-white before:absolute before:-z-1 before:top-1/2 before:left-1/2 before:size-6 before:-translate-1/2 before:rounded-full before:bg-blue-500";

/** R; dar hücrede taşmasın diye telefonda birimsiz ve tek ondalık (|R| ≥ 10 ise tam sayı) */
const R = ({ v, d = Math.abs(v) >= 10 ? 0 : 1 }: { v: number; /** Telefondaki ondalık */ d?: number }) => (
  <>
    <span className="sm:hidden">{rsigned(v, d)}</span>
    <span className="max-sm:hidden">{formatR(v)}</span>
  </>
);

export const CalendarView = React.memo(({ trades, onEdit, onDelete, definitionTitles }: { trades: Trade[]; onEdit?: (trade: Trade) => void; onDelete?: (id: string) => void; definitionTitles?: DefinitionTitles }) => {
  const [shown, setShown] = useState(() => { const d = trNow(); return { year: d.getFullYear(), month: d.getMonth() }; });
  const month = useMemo(() => calendarMonth(trades, shown.year, shown.month), [trades, shown]);
  // Haftanın günleri biriken bir istatistiktir: görünen ayı değil, başlangıç gününden bu yana bütün işlemleri sayar
  const { day: statsStart } = useStatsStart();
  const weekdays = useMemo(() => weekdayRows(sinceStart(trades, statsStart)), [trades, statsStart]);
  const today = localDateKey(trNow());
  const go = (step: number) => {
    const d = new Date(shown.year, shown.month + step, 1);
    setShown({ year: d.getFullYear(), month: d.getMonth() });
  };
  const goToToday = () => {
    const d = trNow();
    setShown({ year: d.getFullYear(), month: d.getMonth() });
  };
  const paneRef = usePaneMotion(shown.year * 12 + shown.month);
  // Telefonda sola / sağa kaydırınca ay değişir
  const swipe = useSwipe(go);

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
      <span className={`text-label leading-none ${d.key === today ? TODAY : d.trades.length ? 'text-zinc-300' : 'text-zinc-500'}`}>{d.day}</span>
    );
    if (!d.trades.length) return <div key={key} className={`flex items-start p-2 sm:px-4 sm:py-3 ${CELL}`}>{number}</div>;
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
        <span className={`text-sm sm:text-lg font-semibold leading-tight whitespace-nowrap ${rTone(w.netR)}`}><R v={w.netR} /></span>
        <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap max-sm:hidden">{w.trades.length} İşlem</span>
      </button>
    ) : (
      <div key={key} className={CELL} />
    );

  const traded = weekdays.reduce((s, d) => s + d.days, 0);
  const total = weekdays.reduce((s, d) => s + d.netR, 0);
  // Sütunlar takvimle aynı hizada. Telefona sığmayan (hafta sonu işlemi de varsa sekiz sütun) iki satıra bölünür
  const dayColumns = weekdays.slice(5).some((d) => d.days) ? 7 : month.columns;
  /** Bir günün kendi sütununda özeti: gün başına ortalama, altında gün sayısı ve toplam. Az gözlemde soluk */
  const renderWeekday = (name: string, d: Omit<WeekdayRow, 'index'>, full: string, last = false) => (
    <div key={name} className={`min-w-0 flex flex-col sm:px-4 ${last ? 'items-end text-right pr-2' : 'pl-2'}`} aria-label={d.days ? `${full}: ${d.days} İşlem Günü, Toplam ${formatR(d.netR)}, Gün Başına ${formatR(d.avgR)}` : `${full}: İşlem Yok`} role="group">
      <span className="block text-label text-zinc-500">{name}</span>
      <span className={`block mt-0.5 text-sm sm:text-lg font-semibold leading-tight whitespace-nowrap ${!d.days ? 'text-zinc-600' : d.days < MIN_SAMPLE ? 'text-zinc-400' : rTone(d.avgR)}`}>{d.days ? <R v={d.avgR} d={2} /> : '—'}</span>
      {d.days > 0 && (
        <span className="block text-label text-zinc-500 tabular-nums">
          <span className="whitespace-nowrap">{d.days}<span className={d.days > 99 ? 'max-sm:hidden' : ''}> Gün</span></span><span className="max-lg:hidden">, </span><span className="max-lg:block whitespace-nowrap"><R v={d.netR} /></span>
        </span>
      )}
    </div>
  );

  return (
    <>
      <section aria-label="Takvim" className="card overflow-hidden" {...swipe}>
        <div className="card-head">
          <div className="min-w-0">
            <h3 className="heading-1">{month.title}</h3>
            <p className="text-label text-zinc-500">
              {month.tradingDays ? (
                <><b className={`font-semibold ${rTone(month.netR)}`}>{formatR(month.netR)}</b>, {month.tradingDays} İşlem Günü</>
              ) : 'Bu Ay İşlem Yok'}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0 -mr-2">
            {today.slice(0, 7) !== month.key && <button type="button" onClick={goToToday} className="btn-icon w-auto px-3 text-sm">Bugün</button>}
            <button type="button" aria-label="Önceki Ay" onClick={() => go(-1)} className="btn-icon"><ChevronLeft size={19} /></button>
            <button type="button" aria-label="Sonraki Ay" onClick={() => go(1)} className="btn-icon"><ChevronRight size={19} /></button>
            <button type="button" aria-label="Takvimi İndir" onClick={() => void download()} disabled={saving || !month.tradingDays} className="btn-icon">
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            </button>
          </div>
        </div>

        {/* Hücrelerin iç boşluğu kadar dışarı taşar: gün adları ve sayılar başlıkla aynı hizadan başlar */}
        <div ref={paneRef} className="px-[calc(var(--card-x)-0.5rem)] sm:px-[calc(var(--card-x)-1rem)] pb-4 sm:pb-5">
          <div className="grid gap-1 sm:gap-1.5 mb-1" style={grid}>
            {DAY_NAMES.slice(0, month.columns).map((day) => <span key={day} className="px-2 sm:px-4 text-label text-zinc-500">{day}</span>)}
            <span className="px-2 sm:px-4 text-right text-label text-zinc-500">Hafta</span>
          </div>
          <div className="grid gap-1 sm:gap-1.5 [&>*]:min-w-0" style={grid}>
            {month.weeks.flatMap((w, i) => [...w.days.slice(0, month.columns).map((d, j) => renderDay(d, `d-${i}-${j}`)), renderWeek(w, `w-${i}`)])}
          </div>
        </div>
        {/* Takvimin sütunlarıyla aynı hizada: hangi gün kaç kez işlem yapıldı, gün başına ne kaldı */}
        {traded > 0 && (
          <div className="border-t border-zinc-800 py-4 sm:py-5">
            <p className="card-x flex flex-wrap items-baseline justify-between gap-x-4 text-label text-zinc-500">
              <span className="text-sm font-semibold text-zinc-200">Haftanın Günleri</span>
              <span className="flex flex-wrap gap-x-3"><SinceNote />İşlem Yapılan Gün Başına Ortalama R</span>
            </p>
            <div className={`mt-3 px-[calc(var(--card-x)-0.5rem)] sm:px-[calc(var(--card-x)-1rem)] grid gap-1 sm:gap-1.5 ${dayColumns === 7 ? 'max-sm:grid-cols-4! max-sm:gap-y-3' : 'max-[359px]:grid-cols-3! max-[359px]:gap-y-3'}`} style={{ gridTemplateColumns: `repeat(${dayColumns}, minmax(0, 1fr)) minmax(0, 0.9fr)` }}>
              {weekdays.slice(0, dayColumns).map((d) => renderWeekday(DAY_NAMES[d.index], d, DAY_FULL_NAMES[d.index]))}
              {renderWeekday('Hepsi', { days: traded, netR: total, avgR: total / traded }, 'Bütün Günler', true)}
            </div>
          </div>
        )}
      </section>

      <TradeHistoryModal
        isOpen={!!opened?.trades.length}
        onClose={() => setOpenKey(null)}
        title={opened?.title ?? ''}
        trades={opened?.trades ?? []}
        onEdit={onEdit}
        onDelete={onDelete}
        definitionTitles={definitionTitles}
      />
    </>
  );
});
