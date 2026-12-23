import { DAY_NAMES, dayTint, type CalendarMonth } from '../../lib/calendarMonth';
import { formatR } from '../../lib/format';

/** İndirilen takvim görselinin genişliği (px) */
export const CALENDAR_SHEET_WIDTH = 1240;

const tone = (r: number) => (r > 0 ? 'text-emerald-400' : r < 0 ? 'text-rose-400' : 'text-zinc-300');

/** Takvimin indirilen hali: ay adı ilk sütunla, ayın toplamı hafta sütunuyla aynı hizada */
export function CalendarSheet({ month }: { month: CalendarMonth }) {
  const grid = { gridTemplateColumns: `repeat(${month.columns}, minmax(0, 1fr)) minmax(0, 0.9fr)` };
  return (
    <div className="px-6 pt-9 pb-7">
      <header className="flex items-baseline justify-between px-4 pb-6">
        <h1 className="text-2xl font-semibold text-zinc-50">{month.title}</h1>
        <p className="text-base text-right text-zinc-400">
          {month.tradingDays} İşlem Günü <b className={`ml-3 text-2xl font-semibold ${tone(month.netR)}`}>{formatR(month.netR)}</b>
        </p>
      </header>
      <div className="grid gap-1.5 pb-2 text-label text-zinc-500" style={grid}>
        {DAY_NAMES.slice(0, month.columns).map((d) => <span key={d} className="px-4">{d}</span>)}
        <span className="px-4 text-right">Hafta</span>
      </div>
      <div className="grid gap-1.5" style={grid}>
        {month.weeks.flatMap((week, w) => [
          ...week.days.slice(0, month.columns).map((d, i) => (
            <div key={`${w}-${i}`} className="h-26 min-w-0 rounded-xl px-4 py-3 flex flex-col justify-between" style={d?.trades.length ? { backgroundColor: dayTint(d.netR, month.peak) } : undefined}>
              {d && <span className={`text-label leading-none ${d.trades.length ? 'text-zinc-300' : 'text-zinc-600'}`}>{d.day}</span>}
              {!!d?.trades.length && (
                <span>
                  <b className={`block text-lg font-semibold leading-tight ${d.netR > 0 ? 'text-emerald-300' : d.netR < 0 ? 'text-rose-300' : 'text-zinc-200'}`}>{formatR(d.netR)}</b>
                  <span className="block text-label text-zinc-300/90">{d.trades.length} İşlem</span>
                </span>
              )}
            </div>
          )),
          <div key={`${w}-w`} className="h-26 min-w-0 px-4 py-3 flex flex-col justify-end text-right">
            {week.trades.length > 0 && (
              <>
                <b className={`text-lg font-semibold leading-tight ${tone(week.netR)}`}>{formatR(week.netR)}</b>
                <span className="text-label text-zinc-500">{week.trades.length} İşlem</span>
              </>
            )}
          </div>,
        ])}
      </div>
    </div>
  );
}
