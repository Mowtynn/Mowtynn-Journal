import React, { useCallback, useMemo, useState } from 'react';
import { CalendarDays, ImageUp, LineChart } from 'lucide-react';
import type { DefinitionTitles, Trade } from '../types';
import { DEFAULT_DEFINITION_TITLES } from '../constants/constants';
import { byEntryTime } from '../lib/tradeModel';
import { edgeOfTrades } from '../lib/edgeStats';
import { tradeDays } from '../lib/dayOrder';
import { doubtsIn, ideasOf, recordsOf } from '../lib/ideas';
import { inCloseOrder } from '../lib/closeOrder';
import { equityCurve } from '../lib/performance';
import { recoveryOf } from '../lib/recovery';
import { breakevenWinRateOf } from '../lib/stats';
import { fixed, formatPct, formatR } from '../lib/format';
import { rangeNote } from '../lib/rangeNote';
import { rTone } from '../lib/tone';
import { useAllTrades, useStatsStart } from '../lib/allTradesContext';
import { sinceStart, statsStartTitle } from '../lib/statsStart';
import { afterStop } from '../lib/market/afterStop';
import { adverseMoves, directionReading, edgeSources, exitTest, leftSummary, priceCoverage, type LeftSide } from '../lib/market/insights';
import { lacksPrices } from '../lib/market/query';
import { usePaneMotion } from '../hooks/usePaneMotion';
import { SinceNote } from './common/SinceNote';
import { SubTabs, type SubTab } from './common/SubTabs';
import { EmptyState } from './ui/EmptyState';
import { EquityLine } from './charts/EquityLine';
import { Breakdowns } from './deepAnalysis/Breakdowns';
import { CoverageNote } from './deepAnalysis/CoverageNote';
import { DayCard } from './deepAnalysis/DayCard';
import { DirectionCard } from './deepAnalysis/DirectionCard';
import { DrawdownMetric } from './deepAnalysis/DrawdownMetric';
import { ExitCard } from './deepAnalysis/ExitCard';
import { LeftCard } from './deepAnalysis/LeftCard';
import { Metric } from './deepAnalysis/Metric';
import { RecentPanel } from './deepAnalysis/RecentPanel';
import { SourceCard } from './deepAnalysis/SourceCard';
import { CalendarView } from './CalendarView';
import { TradeHistoryModal } from './TradeHistoryModal';

/**
 * Detaylı Analiz: iki görünüm. Performans (eğri, altı temel ölçü, son 20 işlem, günlük tek işlem karşılaştırması, fiyattan çıkan dört analiz:
 * masada kalan R, edge'in kaynağı, yön ve stop, çıkış testi; girdilere göre kırılımlar) ve Takvim. Yalnızca karar verdiren sayılar var; az
 * işlemde şans gösteren çapraz tablolar ve kural taramaları bilerek yok.
 */

type View = 'overview' | 'calendar';
const VIEWS: SubTab<View>[] = [
  { id: 'overview', label: 'Performans', icon: LineChart, controls: 'deep-view-overview' },
  { id: 'calendar', label: 'Takvim', icon: CalendarDays, controls: 'deep-view-calendar' },
];
const VIEW_KEY = 'tj.deep.view';
const loadView = (): View => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'calendar' ? 'calendar' : 'overview';
  } catch {
    return 'overview';
  }
};

interface DeepAnalysisProps {
  /** Filtrelerden geçen işlemler (lib/ideas): riski bölünmüş işlem bir kez sayılır */
  trades: Trade[];
  /** Aynı hesap türü ve tarih aralığının bütün işlemleri, öteki filtreler olmadan */
  pool: Trade[];
  /** Sonuç filtresi açık (yalnızca kazançlar, kayıplar …) */
  byResult?: boolean;
  onEdit?: (trade: Trade) => void;
  onDelete?: (id: string) => void;
  /** Eğrideki noktaya tıklanınca işlemin ayrıntısını açar */
  onViewDetails?: (trade: Trade, list?: Trade[]) => void;
  definitionTitles?: DefinitionTitles;
  /** Kayıt var ama filtre hepsini eliyor */
  filteredOut?: boolean;
  /** Ekran görüntüsünden kayıt: eski işlemlerin giriş saati ve fiyatları da böyle tamamlanır */
  onPickShot?: () => void;
}

const tone = (v: number) => rTone(v, 'text-zinc-100');

const DeepAnalysis = React.memo(function DeepAnalysis({ trades, pool, byResult = false, onEdit, onDelete, onViewDetails, definitionTitles = DEFAULT_DEFINITION_TITLES, filteredOut = false, onPickShot }: DeepAnalysisProps) {
  const { day: statsStart, edit: editStart } = useStatsStart();
  const [view, setViewState] = useState<View>(loadView);
  const paneRef = usePaneMotion(VIEWS.findIndex((v) => v.id === view));
  // Açılan görünüm bağlı kalır: geri dönüşte yeniden kurulmaz
  const [visited, setVisited] = useState<ReadonlySet<View>>(() => new Set([loadView()]));
  const setView = (v: View) => {
    setViewState(v);
    setVisited((prev) => (prev.has(v) ? prev : new Set(prev).add(v)));
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* depolama kapalı olabilir */
    }
  };

  const [list, setList] = useState<{ title: string; trades: Trade[]; left?: LeftSide } | null>(null);
  const openList = useCallback((title: string, items: Trade[], left?: LeftSide) => setList({ title, trades: items, left }), []);

  // Performans başlangıç gününden bu yana sayar; takvim bütün işlemleri gösterir
  const sorted = useMemo(() => [...sinceStart(trades, statsStart)].sort(byEntryTime), [trades, statsStart]);
  const curve = useMemo(() => equityCurve(sorted), [sorted]);
  // Kapanışa dayananlar (son 20, düşüş, toparlanma) kayıtlı R'den çıkar, fiyatı beklemez
  const closings = useMemo(() => inCloseOrder(sorted), [sorted]);
  const recovery = useMemo(() => recoveryOf(closings), [closings]);
  const edge = useMemo(() => edgeOfTrades(sorted), [sorted]);
  const be = useMemo(() => breakevenWinRateOf(sorted), [sorted]);
  const direction = useMemo(() => directionReading(sorted), [sorted]);
  const exits = useMemo(() => exitTest(sorted), [sorted]);
  const adverse = useMemo(() => adverseMoves(sorted), [sorted]);
  const chased = useMemo(() => afterStop(sorted), [sorted]);
  const left = useMemo(() => leftSummary(sorted), [sorted]);
  const sources = useMemo(() => edgeSources(sorted), [sorted]);
  const coverage = useMemo(() => priceCoverage(sorted), [sorted]);
  // Günün sırası bütün kayıtlardan çıkar: filtre ilk işlemi gizleyince sonraki ilk sayılmaz
  const everything = useAllTrades();
  const days = useMemo(() => tradeDays(everything ? ideasOf(everything) : trades), [everything, trades]);
  const entries = useMemo(() => recordsOf(sorted), [sorted]);
  const doubts = useMemo(() => doubtsIn(sorted, everything ?? entries), [sorted, everything, entries]);
  const shown = useMemo(() => new Set(sorted.map((t) => t.id)), [sorted]);
  const range = useMemo(() => new Set(sinceStart(pool, statsStart).map((t) => t.id)), [pool, statsStart]);
  const all = sorted.length;
  // Fiyattan çıkan analizler; biri eksikse kalanlar yan yana kayar, tek kalan satırı doldurur
  const cards = [
    left && <LeftCard key="left" data={left} all={all} onOpen={openList} />,
    sources && <SourceCard key="source" data={sources} all={all} />,
    direction.short.total + direction.long.total > 0 && <DirectionCard key="direction" data={direction} all={all} adverse={adverse} after={chased} />,
    exits && <ExitCard key="exit" data={exits} all={all} />,
  ].filter((x) => !!x);
  const bare = useMemo(() => entries.filter((t) => lacksPrices(t, Date.now())).length, [entries]);
  const openTrade = useCallback((t: Trade) => onViewDetails?.(t, sorted), [onViewDetails, sorted]);

  if (!trades.length) {
    return (
      <div className="card">
        <EmptyState icon={<LineChart size={20} />} title={filteredOut ? 'Eşleşen İşlem Yok' : 'Henüz İşlem Yok'}>
          {filteredOut ? 'Açık filtreler bütün işlemleri eliyor. Üstteki satırdan kaldırabilirsin.' : 'İlk işlemini kaydedince eğri, kırılımlar ve takvim burada görünür.'}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="stack">
      <SubTabs items={VIEWS} active={view} onChange={setView} label="Detaylı Analiz Bölümleri" />

      <div ref={paneRef}>
      {visited.has('overview') && (
        <div id="deep-view-overview" role="tabpanel" hidden={view !== 'overview'} className="stack [&[hidden]]:hidden">
          {!sorted.length ? (
            <div className="card">
              <EmptyState icon={<LineChart size={20} />} title={statsStartTitle(statsStart)} action={<button type="button" onClick={editStart} className="btn-secondary">Tarihi Değiştir</button>}>
                O günden sonraki ilk işleminle eğri ve kırılımlar burada görünür. Önceki işlemler takvimde duruyor.
              </EmptyState>
            </div>
          ) : (
          <>
          <section className="card grid lg:grid-cols-[minmax(0,1fr)_19rem]" aria-label="Performans">
            <div className="card-body min-w-0 flex flex-col">
              <div className="flex items-baseline justify-between gap-4 mb-3">
                <h3 className="heading-2 flex flex-wrap items-baseline gap-x-2">Toplam R <SinceNote /></h3>
                <b className={`text-xl font-semibold ${tone(edge.netR)}`}>{formatR(edge.netR)}</b>
              </div>
              {curve.length < 2 ? (
                <p className="flex-1 grid place-items-center min-h-40 text-sm text-zinc-500 text-center">Eğri İkinci İşlemle Birlikte Çizilir</p>
              ) : (
                <EquityLine points={curve} detailed onOpen={openTrade} className="lg:flex-1 lg:flex lg:flex-col [&>div:first-child]:h-[220px] sm:[&>div:first-child]:h-[270px] lg:[&>div:first-child]:h-auto lg:[&>div:first-child]:min-h-[270px] lg:[&>div:first-child]:flex-1" />
              )}
            </div>
            <dl className="border-t lg:border-t-0 lg:border-l border-zinc-800 card-x py-3 sm:py-4 divide-y divide-zinc-800/80 self-stretch flex flex-col justify-center">
              <Metric label="İşlem Başı" value={formatR(edge.expectancy)} cls={tone(edge.expectancy)} note={rangeNote(edge, byResult)} />
              <Metric label="Kazanma Oranı" value={formatPct(edge.winRate, 1)} note={be !== null ? `Breakeven ${formatPct(be)}` : undefined} />
              <Metric label="Ortalama Kazanç" value={edge.wins ? formatR(edge.avgWin) : '—'} />
              <Metric label="Ortalama Kayıp" value={edge.losses ? formatR(-Math.abs(edge.avgLoss)) : '—'} />
              <Metric label="Kazanç / Kayıp" value={edge.profitFactor === null ? '—' : fixed(edge.profitFactor)} note="Profit Factor" />
              <DrawdownMetric data={recovery} />
            </dl>
            <RecentPanel list={closings} byResult={byResult} />
          </section>
          <DayCard days={days} shown={shown} pool={range} byResult={byResult} onOpen={openList} />
          {cards.length > 0 && (
            <div className={`grid gap-[inherit] xl:grid-cols-2 ${cards.length % 2 ? 'xl:[&>:last-child]:col-span-2' : ''}`}>{cards}</div>
          )}
          <CoverageNote prices={cards.length > 0 ? coverage : null} trades={sorted} doubts={doubts} />
          {bare > 0 && onPickShot && (
            <div className="card card-x py-4 flex items-center justify-between gap-5 max-sm:flex-col max-sm:items-stretch">
              <div>
                <p className="text-sm font-medium text-zinc-200">{bare} İşlemin Grafiği Eksik</p>
                <p className="mt-0.5 text-sm text-zinc-400">Giriş saati yazılmamış. Platformundaki işlem geçmişinin ekran görüntülerini seç, saatler ve fiyatlar kendiliğinden tamamlanır. Fiyat, girişin üstünden 59 gün geçene kadar alınabiliyor.</p>
              </div>
              <button type="button" onClick={onPickShot} className="btn-secondary shrink-0"><ImageUp size={16} /> İşlem Geçmişi</button>
            </div>
          )}
          <Breakdowns trades={sorted} titles={definitionTitles} onOpen={openList} />
          </>
          )}
        </div>
      )}

      {visited.has('calendar') && (
        <div id="deep-view-calendar" role="tabpanel" hidden={view !== 'calendar'}>
          <CalendarView trades={trades} onEdit={onEdit} onDelete={onDelete} definitionTitles={definitionTitles} />
        </div>
      )}
      </div>

      <TradeHistoryModal
        isOpen={!!list}
        onClose={() => setList(null)}
        title={list?.title || ''}
        trades={list?.trades || []}
        left={list?.left}
        onEdit={onEdit}
        onDelete={onDelete}
        definitionTitles={definitionTitles}
      />
    </div>
  );
});

export default DeepAnalysis;
