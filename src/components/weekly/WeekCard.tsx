import React, { Suspense, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { DefinitionTitles, Trade } from '../../types';
import { DAY_FULL_NAMES, DAY_NAMES, MONTH_SHORT } from '../../lib/calendarMonth';
import { formatPct, formatR, rsigned } from '../../lib/format';
import { rTone } from '../../lib/tone';
import { nyDateKey, shiftDay, trToday } from '../../lib/tradingTime';
import { asksPlan, openSteps, planOf } from '../../lib/market/steps';
import { computeWeekReview, currentWeekStart, planStats, weekdayIndex, type WeekRow } from '../../lib/weeklyReview';
import { weekObservations } from '../../lib/weekObservations';
import { lazyWithPreload, named } from '../../lib/lazyWithPreload';
import { usePaneMotion } from '../../hooks/usePaneMotion';
import { useSwipe } from '../../hooks/useSwipe';
import { PlanCheck } from './PlanCheck';
import { OldAnswers } from './OldAnswers';

// İşlem listesi penceresi yalnızca bir güne / haftanın işlemlerine tıklanınca indirilir
const TradeHistoryModal = lazyWithPreload(() => named(import('../TradeHistoryModal'), 'TradeHistoryModal'));

const dayTitle = (key: string, index: number) => {
  const [, m, d] = key.split('-').map(Number);
  return `${DAY_FULL_NAMES[index]}, ${d} ${MONTH_SHORT[m - 1]}`;
};

/** Bir haftanın sonucu: işlemlerden hesaplanan özet, plana uygunluk ve (varsa) o haftanın eski yazısı */
export const WeekCard = React.memo(function WeekCard({
  trades,
  week,
  row,
  scopeName,
  onChangeWeek,
  onMark,
  onEditTrade,
  onDeleteTrade,
  definitionTitles,
}: {
  trades: Trade[];
  week: string;
  /** Geçmiş Haftalar'daki satırı (işlem ya da yazı varsa) */
  row?: WeekRow;
  scopeName: string;
  onChangeWeek: (weekStart: string) => void;
  onMark: (marks: Map<string, boolean>) => void;
  onEditTrade?: (trade: Trade) => void;
  onDeleteTrade?: (id: string) => void;
  definitionTitles?: DefinitionTitles;
}) {
  const review = useMemo(() => computeWeekReview(trades, week), [trades, week]);
  const observations = useMemo(() => weekObservations(review.trades), [review.trades]);
  const thisWeek = currentWeekStart();
  const paneRef = usePaneMotion(Date.parse(week));
  const swipe = useSwipe((d) => (d < 0 || week < thisWeek) && onChangeWeek(shiftDay(week, d * 7)));

  const [list, setList] = useState<{ title: string; trades: Trade[] } | null>(null);
  const [listMounted, setListMounted] = useState(false);
  const openList = (title: string, items: Trade[]) => {
    if (!items.length) return;
    void TradeHistoryModal.preload();
    setListMounted(true);
    setList({ title, trades: items });
  };

  const t = review.totals;
  const p = review.previous;
  const when = week === thisWeek ? 'Bu Hafta' : week === shiftDay(thisWeek, -7) ? 'Geçen Hafta' : '';
  // Hafta sonu sütunları yalnızca o günlerde işlem varsa gösterilir
  const shownDays = review.days.filter((d) => d.index < 5 || d.n > 0);
  const maxAbs = Math.max(1, ...shownDays.map((d) => Math.abs(d.netR)));

  return (
    <section className="card overflow-hidden" aria-label="Haftanın Sonucu">
      <div className="card-head border-b border-zinc-800">
        <div className="min-w-0">
          <h2 className="heading-1">{review.label}</h2>
          <p className="text-label text-zinc-500">{[scopeName, when].filter(Boolean).join(', ')}</p>
        </div>
        <div className="flex items-center gap-1 shrink-0 -mr-2">
          {week !== thisWeek && <button type="button" onClick={() => onChangeWeek(thisWeek)} className="btn-icon w-auto px-3 text-sm">Bu Hafta</button>}
          <button type="button" className="btn-icon" aria-label="Önceki Hafta" onClick={() => onChangeWeek(shiftDay(week, -7))}><ChevronLeft size={19} /></button>
          <button type="button" className="btn-icon" aria-label="Sonraki Hafta" disabled={week >= thisWeek} onClick={() => onChangeWeek(shiftDay(week, 7))}><ChevronRight size={19} /></button>
        </div>
      </div>

      <div ref={paneRef} {...swipe}>
        <div className="card-body flex flex-col gap-6">
          {t.n === 0 ? (
            <p className="text-sm text-zinc-400">
              {week === thisWeek ? 'Bu Hafta Henüz İşlem Yok' : 'Bu Hafta İşlem Yok'}
              {p.n > 0 && <span className="block mt-1 text-label text-zinc-500">Önceki Hafta {p.n} İşlem, <span className={rTone(p.netR)}>{formatR(p.netR)}</span></span>}
            </p>
          ) : (
            // İşlem sayısına ve günlere tıklayınca o işlemler açılır
            <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-x-10 gap-y-6 items-center">
              <div className="flex items-end justify-between gap-6">
                <div>
                  <p className={`text-3xl font-semibold ${rTone(t.netR)}`}>{formatR(t.netR)}</p>
                  <p className="mt-1 text-label text-zinc-500 whitespace-nowrap">{p.n > 0 ? `Önceki Hafta ${formatR(p.netR)}` : 'Önceki Hafta İşlem Yok'}</p>
                </div>
                <div className="text-right">
                  <button type="button" onClick={() => openList(review.label, review.trades)} aria-label={`Haftanın ${t.n} İşlemini Listele`} className="text-base font-medium text-zinc-100 underline decoration-zinc-700 underline-offset-4 hover:decoration-blue-400 cursor-pointer">{t.n} İşlem</button>
                  <p className="mt-1 text-label text-zinc-500 whitespace-nowrap">{formatPct(t.winRate)} Kazanma<span className="max-sm:hidden">, </span><span className="max-sm:block">İşlem Başı {formatR(t.expectancy)}</span></p>
                </div>
              </div>
              <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${shownDays.length}, minmax(0, 1fr))` }}>
                {shownDays.map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    disabled={!d.n}
                    onClick={() => openList(dayTitle(d.key, d.index), review.trades.filter((x) => nyDateKey(x.createdAt) === d.key))}
                    aria-label={d.n ? `${DAY_FULL_NAMES[d.index]}: ${d.n} İşlem, ${formatR(d.netR)}` : `${DAY_FULL_NAMES[d.index]}: İşlem Yok`}
                    className="rounded-xl px-1 py-2 min-w-0 text-center enabled:cursor-pointer enabled:hover:bg-zinc-800/60 disabled:cursor-default"
                  >
                    {/* Sıfır çizgisi ortada: kazanç yukarı, kayıp aşağı */}
                    <span className="relative block h-12 mb-2" aria-hidden>
                      <span className="absolute inset-x-2 top-1/2 h-px bg-zinc-800" />
                      {d.n > 0 && <span className={`absolute left-1/2 -translate-x-1/2 w-5 rounded-sm ${d.netR > 0 ? 'bottom-1/2 bg-emerald-400/80' : d.netR < 0 ? 'top-1/2 bg-rose-400/80' : 'top-1/2 -translate-y-1/2 bg-zinc-500'}`} style={{ height: `${Math.max(3, (Math.abs(d.netR) / maxAbs) * 24)}px` }} />}
                    </span>
                    <span className={`block text-sm font-medium whitespace-nowrap ${d.n ? rTone(d.netR) : 'text-zinc-600'}`}>
                      {d.n ? <><span className="sm:hidden">{rsigned(d.netR, 1)}</span><span className="max-sm:hidden">{formatR(d.netR)}</span></> : '—'}
                    </span>
                    <span className="block text-label text-zinc-500">{DAY_NAMES[d.index]}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {observations.length > 0 && (
            <ul className="flex flex-col gap-1.5 text-sm text-zinc-300 border-l-2 border-zinc-700 pl-4">
              {observations.map((o) => <li key={o} className="break-words">{o}</li>)}
            </ul>
          )}
        </div>

        {t.n > 0 && <WeekPlan key={week} when={when || review.label} trades={review.trades} ended={week < thisWeek || weekdayIndex(trToday()) >= 5} onMark={onMark} />}
        {row?.entry && <div className="card-body border-t border-zinc-800"><OldAnswers row={row} /></div>}
      </div>

      {listMounted && (
        <Suspense fallback={null}>
          <TradeHistoryModal isOpen={!!list} onClose={() => setList(null)} title={list?.title || ''} trades={list?.trades || []} onEdit={onEditTrade} onDelete={onDeleteTrade} definitionTitles={definitionTitles} />
        </Suspense>
      )}
    </section>
  );
});

/** "Referans Hedef 2R Altında (2), Sweep Yok (1)": işlemlerin fiyattan değerlendirilemeyen adımları, çoktan aza */
function openText(trades: readonly Trade[]): string {
  const count = new Map<string, number>();
  for (const step of trades.flatMap(openSteps)) count.set(step, (count.get(step) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]).map(([step, n]) => `${step} (${n})`).join(', ');
}

/**
 * Haftanın plana uygunluğu, fiyattan. Fiyatından hiçbir şey okunamayan işlem varsa hafta bitince sorulur. Bir adımı değerlendirilemeyen
 * işlem uymamış sayılmaz da sorulmaz da; cevap elle verilebilir
 */
function WeekPlan({ when, trades, ended, onMark }: { when: string; trades: Trade[]; ended: boolean; onMark: (marks: Map<string, boolean>) => void }) {
  const [editing, setEditing] = useState(false);
  const { on, off, open } = planStats(trades);
  const asked = editing ? trades : ended ? trades.filter((t) => asksPlan(t, Date.now())) : [];
  const vague = trades.filter((t) => planOf(t) === undefined && openSteps(t).length > 0);
  if (!asked.length && !on.n && !off.n && !vague.length) return null;
  const parts = [
    on.n > 0 && <span key="on">{!open && !off.n ? (on.n > 1 ? 'Hepsi Uydu' : 'Uydu') : `${on.n} Uydu`}</span>,
    off.n > 0 && <span key="off" className="text-rose-300">{off.n} Uymadı</span>,
    vague.length > 0 && <span key="vague" className="text-zinc-300">{trades.length > 1 ? `${vague.length} ` : ''}Değerlendirilemedi</span>,
  ].filter((x) => !!x);
  const why = openText(vague);
  const unmarked = open - vague.length;
  return (
    <div className="card-body border-t border-zinc-800">
      {asked.length > 0 ? (
        <PlanCheck
          key={editing ? 'edit' : 'ask'}
          when={when}
          trades={asked}
          rest={!editing && asked.length < trades.length}
          editing={editing}
          onMark={(marks) => {
            if (marks.size) onMark(marks);
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <div className="flex items-center justify-between gap-4 min-h-10">
          <p className="text-sm text-zinc-400">
            Plana Uygunluk
            <b className="block text-base font-semibold text-zinc-100">
              {parts.map((x, i) => <React.Fragment key={i}>{i > 0 && ', '}{x}</React.Fragment>)}
            </b>
            {(why || unmarked > 0) && (
              <span className="mt-0.5 flex flex-wrap gap-x-5 text-label text-zinc-500">
                {why && <span>{why}</span>}
                {unmarked > 0 && <span>{unmarked} İşlem İşaretlenmedi</span>}
              </span>
            )}
          </p>
          <button type="button" onClick={() => setEditing(true)} className="btn-secondary">Değiştir</button>
        </div>
      )}
    </div>
  );
}
