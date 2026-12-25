import React, { useCallback, useMemo, useState } from 'react';
import { CalendarDays, ImageUp, LineChart } from 'lucide-react';
import type { DefinitionTitles, Trade } from '../types';
import { DEFAULT_DEFINITION_TITLES } from '../constants/constants';
import { byEntryTime } from '../lib/tradeModel';
import { edgeOfTrades, withoutBest } from '../lib/edgeStats';
import { equityCurve } from '../lib/performance';
import { breakevenWinRateOf } from '../lib/stats';
import { fixed, formatPct, formatR, rnum } from '../lib/format';
import { EDGE_PROOF_MIN, MIN_SAMPLE } from '../lib/sampleSize';
import { rTone } from '../lib/tone';
import { useStatsStart } from '../lib/allTradesContext';
import { sinceStart, statsStartTitle } from '../lib/statsStart';
import { adverseMoves, directionReading, edgeSources, exitTest, leftSummary } from '../lib/market/insights';
import { lacksPrices } from '../lib/market/query';
import type { LeftKey } from '../lib/market/steps';
import { usePaneMotion } from '../hooks/usePaneMotion';
import { SinceNote } from './common/SinceNote';
import { SubTabs, type SubTab } from './common/SubTabs';
import { EmptyState } from './ui/EmptyState';
import { EquityLine } from './charts/EquityLine';
import { Breakdowns } from './deepAnalysis/Breakdowns';
import { DirectionCard } from './deepAnalysis/DirectionCard';
import { ExitCard } from './deepAnalysis/ExitCard';
import { LeftCard } from './deepAnalysis/LeftCard';
import { SourceCard } from './deepAnalysis/SourceCard';
import { CalendarView } from './CalendarView';
import { TradeHistoryModal } from './TradeHistoryModal';

/**
 * Detaylı Analiz: iki görünüm. Performans (eğri, altı temel ölçü, fiyattan çıkan dört analiz: masada kalan R, edge'in kaynağı, yön
 * okuması, çıkış testi; girdilere göre kırılımlar) ve Takvim. Yalnızca karar verdiren sayılar var; az işlemde şans gösteren çapraz tablolar ve kural taramaları bilerek yok.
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
  trades: Trade[];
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

function Metric({ label, value, note, cls = 'text-zinc-100' }: { label: string; value: string; note?: string; cls?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <dt className="text-sm text-zinc-400">{label}</dt>
      <dd className="text-right">
        <span className={`text-base font-semibold ${cls}`}>{value}</span>
        {note && <span className="block text-label text-zinc-500">{note}</span>}
      </dd>
    </div>
  );
}

const DeepAnalysis = React.memo(function DeepAnalysis({ trades, onEdit, onDelete, onViewDetails, definitionTitles = DEFAULT_DEFINITION_TITLES, filteredOut = false, onPickShot }: DeepAnalysisProps) {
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

  const [list, setList] = useState<{ title: string; trades: Trade[]; left?: LeftKey } | null>(null);
  const openList = useCallback((title: string, items: Trade[], left?: LeftKey) => setList({ title, trades: items, left }), []);

  // Performans başlangıç gününden bu yana sayar; takvim bütün işlemleri gösterir
  const sorted = useMemo(() => [...sinceStart(trades, statsStart)].sort(byEntryTime), [trades, statsStart]);
  const curve = useMemo(() => equityCurve(sorted), [sorted]);
  const edge = useMemo(() => edgeOfTrades(sorted), [sorted]);
  const be = useMemo(() => breakevenWinRateOf(sorted), [sorted]);
  const rest = useMemo(() => withoutBest(sorted), [sorted]);
  const direction = useMemo(() => directionReading(sorted), [sorted]);
  const tested = useMemo(() => !!exitTest(sorted, 'hold'), [sorted]);
  const adverse = useMemo(() => adverseMoves(sorted), [sorted]);
  const left = useMemo(() => leftSummary(sorted), [sorted]);
  const sources = useMemo(() => edgeSources(sorted), [sorted]);
  const directed = direction.short.total + direction.long.total;
  // Fiyattan çıkan analizler; biri eksikse kalanlar yan yana kayar, tek kalan satırı doldurur
  const cards = [
    left && <LeftCard key="left" data={left} onOpen={openList} />,
    sources && <SourceCard key="source" data={sources} />,
    directed > 0 && <DirectionCard key="direction" data={direction} adverse={adverse} />,
    tested && <ExitCard key="exit" trades={sorted} />,
  ].filter((x) => !!x);
  const bare = useMemo(() => sorted.filter((t) => lacksPrices(t, Date.now())).length, [sorted]);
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
                <EquityLine points={curve} detailed onOpen={openTrade} className="[&>div:first-child]:h-[220px] sm:[&>div:first-child]:h-[270px] lg:flex-1 lg:flex lg:flex-col lg:[&>div:first-child]:h-auto lg:[&>div:first-child]:min-h-[270px] lg:[&>div:first-child]:flex-1" />
              )}
            </div>
            <dl className="border-t lg:border-t-0 lg:border-l border-zinc-800 card-x py-3 sm:py-4 divide-y divide-zinc-800/80 self-stretch flex flex-col justify-center">
              <Metric label="İşlem Başı" value={formatR(edge.expectancy)} cls={tone(edge.expectancy)} note={edge.n >= MIN_SAMPLE ? `%95: ${rnum(edge.expLo)} ile ${rnum(edge.expHi)}R Arası` : undefined} />
              {rest && <Metric label={`En İyi ${rest.dropped} İşlem Çıkınca`} value={formatR(rest.avg)} cls={tone(rest.avg)} note="İşlem Başı" />}
              <Metric label="Kazanma Oranı" value={formatPct(edge.winRate, 1)} note={be !== null ? `Breakeven ${formatPct(be)}` : undefined} />
              <Metric label="Ortalama Kazanç" value={edge.wins ? formatR(edge.avgWin) : '—'} />
              <Metric label="Ortalama Kayıp" value={edge.losses ? formatR(-Math.abs(edge.avgLoss)) : '—'} />
              <Metric label="Kazanç / Kayıp" value={edge.profitFactor === null ? '—' : fixed(edge.profitFactor)} note="Profit Factor" />
              <Metric label="En Derin Düşüş" value={edge.maxDrawdownR > 0 ? formatR(-edge.maxDrawdownR) : '0R'} cls={edge.maxDrawdownR > 0 ? 'text-rose-400' : undefined} />
            </dl>
          </section>
          {cards.length > 0 && (
            <div className={`grid gap-[inherit] xl:grid-cols-2 ${cards.length % 2 ? 'xl:[&>:last-child]:col-span-2' : ''}`}>{cards}</div>
          )}
          {cards.length > 0 && directed < EDGE_PROOF_MIN && (
            <p className="-mt-1 text-center text-label text-zinc-500">Bu analizler fiyatı bilinen {directed} işlemden çıkıyor. {EDGE_PROOF_MIN} işleme kadar yalnızca fikir verir, aradaki fark şans olabilir.</p>
          )}
          {bare > 0 && onPickShot && (
            <div className="card card-x py-4 flex items-center justify-between gap-5 max-sm:flex-col max-sm:items-stretch">
              <div>
                <p className="text-sm font-medium text-zinc-200">{bare} İşlemin Grafiği Eksik</p>
                <p className="mt-0.5 text-sm text-zinc-400">Giriş saati yazılmamış. Platformundaki işlem geçmişinin ekran görüntülerini seç, saatler ve fiyatlar kendiliğinden tamamlanır. Fiyatlar en çok 60 gün geriye alınabiliyor.</p>
              </div>
              <button type="button" onClick={onPickShot} className="btn-secondary shrink-0"><ImageUp size={16} /> Görüntü Seç</button>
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
