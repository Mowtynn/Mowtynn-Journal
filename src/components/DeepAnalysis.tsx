import { byEntryTime } from '../lib/tradeModel';
import React, { Suspense, useState, useMemo, useEffect } from "react";
import { nyIsoWeekKey } from "../lib/tradingTime";

// Sermaye eğrisi her noktada tarih yazar: biçimleyiciler bir kez kurulur (toLocaleDateString her çağrıda yenisini kurar)
const TR_LONG = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric" });
const TR_SHORT = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short" });
const TR_MONTH = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric" });
import { computeDeepMetrics } from "../lib/deepMetrics";
import { Trade, DefinitionTitles } from "../types";
import { DEFAULT_DEFINITION_TITLES } from "../constants/constants";
import {
  LineChart,
  Target,
  Layers,
  Calendar as CalendarIcon,
  CheckCircle2,
  XCircle,
  Crosshair,
  LayoutDashboard,
  FlaskConical,
} from "lucide-react";
import { MetricDetailModal, MetricDetail } from "./MetricDetailModal";
import { metricDetailsDict } from "../config/metricDetails";
import { NewDeepAnalysisMetrics } from "./NewDeepAnalysisMetrics";
import { lazyWithPreload, named } from "../lib/lazyWithPreload";
import { PaneLoader } from "./common/PaneLoader";
import { SubTabs, type SubTab } from "./common/SubTabs";

// Gelişmiş metrikler + strateji laboratuvarı ayrı parçada; sekmenin üst kısmı önce çizilir
const AdvancedMetricsDashboard = lazyWithPreload(() => named(import("./AdvancedMetricsDashboard"), "AdvancedMetricsDashboard"));
/** Sekmenin iç parçalarını (metrikler + laboratuvar) önden indirir; ilk açılışta "yükleniyor" görünmez */
export const preloadDeepAnalysisParts = () =>
  AdvancedMetricsDashboard.preload()
    .then(() => import("./AdvancedMetricsDashboard"))
    .then((m) => m.preloadStrategyHub());
import { CalendarView } from "./CalendarView";
import { TradeHistoryModal } from "./TradeHistoryModal";
import { MemoizedEquityChart, type EquityChartPoint } from './deepAnalysis/EquityChart';
import { nyWallDate } from '../lib/tradingTime';
import { MIN_SAMPLE } from '../lib/sampleSize';
import { smartUpper } from '../constants/constants';
import { formatR } from '../lib/format';

type DeepView = 'overview' | 'calendar' | 'breakdowns' | 'lab';
const DEEP_VIEWS: SubTab<DeepView>[] = [
  { id: 'overview', label: 'Genel Bakış', icon: LayoutDashboard, controls: 'deep-view-overview' },
  { id: 'calendar', label: 'Takvim', icon: CalendarIcon, controls: 'deep-view-calendar' },
  { id: 'breakdowns', label: 'Performans Dağılımı', short: 'Dağılım', icon: Layers, controls: 'deep-view-breakdowns' },
  { id: 'lab', label: 'Strateji Lab', icon: FlaskConical, controls: 'deep-view-lab' },
];
const EQUITY_STEPS = [
  { id: 'trade', label: 'İşlem' },
  { id: 'daily', label: 'Gün' },
  { id: 'weekly', label: 'Hafta' },
  { id: 'monthly', label: 'Ay' },
] as const;
const DEEP_VIEW_KEY = 'tj.deep.view';
const loadDeepView = (): DeepView => {
  try {
    const v = localStorage.getItem(DEEP_VIEW_KEY);
    if (v && DEEP_VIEWS.some((x) => x.id === v)) return v as DeepView;
  } catch {
    /* depolama kapalı olabilir */
  }
  return 'overview';
};

interface DeepAnalysisProps {
  trades: Trade[];
  onEdit?: (trade: Trade) => void;
  onDelete?: (id: string) => void;
  definitionTitles?: DefinitionTitles;
  /** Kayıt var ama üstteki filtre hepsini eliyor */
  filteredOut?: boolean;
}

const DeepAnalysisInner = React.memo(function DeepAnalysisInner({
  trades,
  onEdit,
  onDelete,
  definitionTitles = DEFAULT_DEFINITION_TITLES,
  filteredOut = false,
}: DeepAnalysisProps) {
  const trendTitle = definitionTitles.trendTypes || "İşlem Tipi";

  // Alt görünüm: sayfa tek uzun akış yerine amaca göre bölünür; seçim hatırlanır
  const [view, setViewState] = useState<DeepView>(loadDeepView);
  // Açılmış alt görünümler bağlı kalır: geri dönüşte yeniden yükleme/hesaplama olmaz (ana sekmelerle aynı davranış)
  const [visited, setVisited] = useState<ReadonlySet<DeepView>>(() => new Set([loadDeepView()]));
  const setView = (v: DeepView) => {
    setViewState(v);
    setVisited((prev) => (prev.has(v) ? prev : new Set(prev).add(v)));
    try {
      localStorage.setItem(DEEP_VIEW_KEY, v);
    } catch {
      /* depolama kapalı olabilir */
    }
  };

  const [selectedMetric, setSelectedMetric] = useState<MetricDetail | null>(null);
  const [equityFilter, setEquityFilter] = useState<'trade' | 'daily' | 'weekly' | 'monthly'>('daily');
  const [selectedEquityPoint, setSelectedEquityPoint] = useState<{ title: string; trades: Trade[] } | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedEquityPoint) {
          setSelectedEquityPoint(null);
        } else if (selectedMetric) {
          setSelectedMetric(null);
        }
      }
    };
    if (selectedEquityPoint || selectedMetric) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedEquityPoint, selectedMetric]);

  const handleMetricClick = React.useCallback((metricId: string, customValue: string | number, customDef?: Partial<MetricDetail>) => {
    const def = metricDetailsDict[metricId];
    if (def) {
      setSelectedMetric({ id: metricId, value: customValue, ...def, ...(customDef || {}) });
    } else if (customDef) {
      setSelectedMetric({
        id: metricId,
        value: customValue,
        title: customDef.title || metricId,
        description: customDef.description || "",
        type: customDef.type || "neutral",
        icon: customDef.icon || Crosshair,
        details: customDef.details || []
      });
    }
  }, []);

  const closedTrades = useMemo(() => {
    return [...trades].sort(byEntryTime);
  }, [trades]);

  const metrics = useMemo(
    () => ({ ...computeDeepMetrics(closedTrades), trendStats: buildTrendStats(closedTrades) }),
    [closedTrades],
  );

  const chartEquityCurve = useMemo((): EquityChartPoint[] => {
    if (!metrics?.equityCurve) return [];
    if (equityFilter === 'trade') {
      return metrics.equityCurve.map((pt) => ({
        ...pt,
        fullTitle: pt.trade 
          ? TR_LONG.format(nyWallDate(pt.trade.createdAt))
          : pt.label || 'İşlem Detayı',
        trades: pt.trade ? [pt.trade] : []
      }));
    }

    const grouped: Record<string, EquityChartPoint> = {};
    metrics.equityCurve.forEach(pt => {
      const date = nyWallDate(pt.timestamp);
      let key = '';
      let label = '';
      let fullTitle = '';
      
      if (equityFilter === 'daily') {
        key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
        label = TR_SHORT.format(date);
        fullTitle = TR_LONG.format(date);
      } else if (equityFilter === 'weekly') {
        // ISO hafta (Pazartesi–Pazar, NY günü): projedeki diğer haftalık hesaplarla aynı tanım
        key = nyIsoWeekKey(pt.timestamp);
        const [wy, wn] = key.split('-W');
        label = `Hafta ${wn}`;
        fullTitle = `${wy} Hafta ${wn}`;
      } else if (equityFilter === 'monthly') {
        key = `${date.getFullYear()}-${date.getMonth()}`;
        label = TR_MONTH.format(date);
        fullTitle = label;
      }

      if (!grouped[key]) {
        grouped[key] = {
          ...pt,
          label,
          fullTitle,
          trades: pt.trade ? [pt.trade] : []
        };
      } else {
        grouped[key].cumulativePnl = pt.cumulativePnl;
        grouped[key].drawdown = pt.drawdown;
        if (pt.trade) {
          grouped[key].trades.push(pt.trade);
        }
      }
    });

    return Object.values(grouped);
  }, [metrics.equityCurve, equityFilter]);

  if (trades.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center bg-zinc-900/70 border border-zinc-700/50 rounded-2xl">
        <LineChart size={28} className="text-zinc-600 mb-3" aria-hidden />
        <h3 className="text-sm font-bold text-zinc-200 font-sans mb-1.5">{filteredOut ? 'Eşleşen işlem yok' : 'Henüz işlem yok'}</h3>
        <p className="text-xs text-zinc-400 max-w-sm">
          {filteredOut ? 'Açık filtreler tüm işlemleri eliyor. Üstteki satırdan filtreyi kaldırabilirsin.' : 'İlk işlemini ekleyince eğri, takvim ve dağılımlar burada görünür.'}
        </p>
      </div>
    );
  }

  const renderEquityCurve = () => (
    <MemoizedEquityChart 
      chartEquityCurve={chartEquityCurve} 
      equityFilter={equityFilter} 
      setSelectedEquityPoint={setSelectedEquityPoint} 
    />
  );

  return (
    <div className="flex flex-col gap-3 w-full">
      <SubTabs items={DEEP_VIEWS} active={view} onChange={setView} label="Detaylı Analiz bölümleri" indicatorId="activeDeepViewIndicator" />

      {visited.has('overview') && (
      <div id="deep-view-overview" role="tabpanel" hidden={view !== 'overview'} className="pane-content-in">
    <div
      id="deep-analytics-view"
      className="flex flex-col w-full bg-zinc-900/70 border border-zinc-700/50 rounded-2xl overflow-hidden divide-y divide-zinc-800/80 relative"
    >
      {/* 1. Performans özeti: Kümülatif R · Profit Factor · Ort. Kazanç · Ort. Kayıp */}
      <div className="p-3 sm:px-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <NewDeepAnalysisMetrics variant="kpi" metrics={metrics} onMetricClick={handleMetricClick} />
        </div>
      </div>

      {/* 2. Kümülatif R eğrisi (2/3) + risk kartları (1/3): düşüşler eğrinin hemen yanında okunur */}
      <div className="grid grid-cols-1 lg:grid-cols-3 w-full divide-y lg:divide-y-0 lg:divide-x divide-zinc-800/80">
        {/* Kümülatif Kâr / Zarar Eğrisi (Equity Curve) */}
        <div className="p-3 sm:px-4 flex flex-col lg:col-span-2 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 mb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="p-1.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                <LineChart size={14} />
              </span>
              <h3 className="heading-3 text-zinc-400 tracking-wider font-sans truncate">{smartUpper('Kümülatif R Eğrisi')}</h3>
            </div>
            {/* Eğrinin aralığı: hep görünür, tek dokunuş (eskiden bir düğmenin arkasında açılıyordu) */}
            <div role="group" aria-label="Eğri aralığı" className="flex items-center bg-zinc-950/60 border border-zinc-800/80 rounded-xl p-0.5 max-sm:w-full">
              {EQUITY_STEPS.map((opt) => {
                const on = equityFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setEquityFilter(opt.id)}
                    className={`px-2.5 h-7 max-sm:flex-1 text-label font-semibold rounded-lg border transition-ui cursor-pointer ${
                      on ? 'bg-blue-500/15 text-blue-300 border-blue-500/30' : 'text-zinc-400 border-transparent hover:text-zinc-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 flex flex-col justify-center">
            {chartEquityCurve.length < 2 ? (
              <div className="min-h-36 flex flex-1 items-center justify-center text-center px-4 border border-zinc-800 border-dashed rounded-2xl text-xs text-zinc-500 font-sans">
                Eğri çizmek için en az 2 tamamlanmış işlem kaydı gereklidir.
              </div>
            ) : renderEquityCurve()}
          </div>
        </div>
        {/* Masaüstünde üç kart sütunu eşit paylaşır; eğri bu sütunun boyunu doldurur */}
        <div className="p-3 sm:px-4 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 lg:grid-rows-3 gap-2.5 lg:gap-2">
          <NewDeepAnalysisMetrics variant="risk" metrics={metrics} onMetricClick={handleMetricClick} />
        </div>
      </div>

      {/* 3. Dağılımlar: sonuç · yön · işlem tipi · gün performansı. Dört panel aynı iskelet: başlık, büyük değer,
          ince çubuk, kısa açıklama; içerik üstten hizalı (boş alan ortada yüzmez), masaüstünde tek satır. */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-0 w-full [&>*]:border-zinc-800/80 [&>*+*]:border-t md:[&>*:nth-child(2)]:border-t-0 md:[&>*:nth-child(even)]:border-l xl:[&>*+*]:border-t-0 xl:[&>*+*]:border-l">
        {(() => {
          const sa = metrics.statusAnalysis;
          const total = sa.total || 0;
          const pct = (n: number) => (total ? (n / total) * 100 : 0);
          return (
            <button
              type="button"
              className={`${PANEL} text-left hover:bg-zinc-800/20 cursor-pointer`}
              onClick={() => handleMetricClick("winRate", `%${pct(sa.win).toFixed(1)}`)}
            >
              <PanelHead icon={Target} title="Sonuç Dağılımı" aside={`${total} işlem`} />
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold tabular-nums text-zinc-100">%{pct(sa.win).toFixed(1)}</span>
                <span className="text-xs text-zinc-400">kazanma oranı</span>
              </div>
              <div className="flex h-1.5 rounded-full overflow-hidden bg-zinc-800/80" aria-hidden>
                <span className="bg-emerald-500/80" style={{ width: `${pct(sa.win)}%` }} />
                <span className="bg-rose-500/80" style={{ width: `${pct(sa.loss)}%` }} />
                <span className="bg-zinc-500/80" style={{ width: `${pct(sa.breakeven)}%` }} />
              </div>
              <div className="flex items-center gap-3 text-xs tabular-nums">
                <Legend dot="bg-emerald-500/80" label="Win" value={sa.win} tone="text-emerald-300" />
                <Legend dot="bg-rose-500/80" label="Loss" value={sa.loss} tone="text-rose-300" />
                <Legend dot="bg-zinc-500/80" label="BE" value={sa.breakeven} tone="text-zinc-300" />
              </div>
            </button>
          );
        })()}

        {/* Yön: iki satır, değerler aynı sütunlarda */}
        <div className={PANEL}>
          <PanelHead icon={Layers} title="Long / Short" aside="WR · net · R/işlem" />
          <div className="flex flex-col gap-1.5">
            {([
              { key: "longPerformance", label: "Long", tone: "text-emerald-300", st: metrics.longStats },
              { key: "shortPerformance", label: "Short", tone: "text-rose-300", st: metrics.shortStats },
            ] as const).map((row) => (
              <button
                key={row.key}
                type="button"
                onClick={() => handleMetricClick(row.key, row.st.count ? `%${row.st.winRate.toFixed(1)} WR` : "İşlem yok")}
                className="grid grid-cols-[3.25rem_1fr_auto_auto] items-center gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/50 px-2.5 py-2 hover:border-zinc-700 hover:bg-zinc-900/60 transition-colors cursor-pointer text-left"
              >
                <span className={`text-xs font-bold ${row.tone}`}>{row.label}</span>
                <span className="text-label text-zinc-400 tabular-nums">
                  {row.st.count} işlem{row.st.count > 0 && row.st.count < MIN_SAMPLE ? " · az\u00a0veri" : ""}
                </span>
                <span className="text-xs font-bold tabular-nums text-zinc-100 text-right">{row.st.count ? `%${row.st.winRate.toFixed(0)}` : "—"}</span>
                <span className="text-right leading-tight">
                  <span className={`block text-xs font-bold tabular-nums ${row.st.pnl > 0 ? "text-emerald-300" : row.st.pnl < 0 ? "text-rose-300" : "text-zinc-400"}`}>{formatR(row.st.pnl)}</span>
                  {row.st.count > 0 && <span className="block text-label text-zinc-500 tabular-nums">{formatR(row.st.pnl / row.st.count)}</span>}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* İşlem Tipi: Continuation · Reversal (yalnızca işlemi olanlar) */}
        <div className={`${PANEL} min-w-0`}>
          <PanelHead icon={Crosshair} title={trendTitle} aside={metrics.trendStats.options.length > 0 ? "WR · net · R/işlem" : undefined} />
          {metrics.trendStats.options.length === 0 ? (
            <p className="text-xs text-zinc-500">{trendTitle} girilmiş işlem yok.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {metrics.trendStats.options.map((opt) => (
                <button
                  type="button"
                  key={opt.name}
                  className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/50 px-2.5 py-2 hover:border-zinc-700 hover:bg-zinc-900/60 transition-colors cursor-pointer text-left"
                  onClick={() =>
                    handleMetricClick(`trend_${opt.name}`, `%${opt.winRate.toFixed(1)} WR (${opt.count} İşlem)`, {
                      title: `${opt.name} (${trendTitle})`,
                      description: `${trendTitle} "${opt.name}" olan işlemlerin kazanma oranı ve getirisi.`,
                      type: opt.theme.type,
                      icon: Crosshair,
                      formula: `(Kazanılan "${opt.name}" / Toplam "${opt.name}" işlem) × 100`,
                      details: [
                        `Toplam İşlem: ${opt.count} adet (%${opt.ratio.toFixed(1)} pay)`,
                        `Sonuç Dağılımı: ${opt.wins} Win, ${opt.losses} Loss, ${opt.be} BE`,
                        `Kümülatif Getiri: ${formatR(opt.totalR)}`,
                        `İşlem Başı Ortalama: ${formatR(opt.totalR / opt.count)}`,
                      ],
                    })
                  }
                >
                  <span className="min-w-0 leading-tight">
                    <span lang="en" className="block text-xs font-bold text-zinc-200 truncate">{opt.name}</span>
                    <span className="block text-label text-zinc-500 tabular-nums">
                      {opt.count} işlem{opt.count < MIN_SAMPLE ? " · az\u00a0veri" : ""}
                    </span>
                  </span>
                  <span className="text-xs font-bold tabular-nums text-zinc-100 text-right">%{opt.winRate.toFixed(0)}</span>
                  <span className="text-right leading-tight min-w-[3.25rem]">
                    <span className={`block text-xs font-bold tabular-nums ${opt.theme.text}`}>{formatR(opt.totalR)}</span>
                    <span className="block text-label text-zinc-500 tabular-nums">{formatR(opt.totalR / opt.count)}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Gün performansı: kârlı / zararlı gün ve oranı */}
        <div className={PANEL}>
          <PanelHead icon={CalendarIcon} title="Gün Performansı" aside={metrics.totalDays > 0 ? `${metrics.totalDays} işlem günü` : undefined} />
          {metrics.totalDays === 0 ? (
            <p className="text-xs text-zinc-500">Veri yok.</p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                {([
                  { label: "Kârlı gün", value: metrics.greenDays, tone: "text-emerald-300", Icon: CheckCircle2 },
                  { label: "Zararlı gün", value: metrics.redDays, tone: "text-rose-300", Icon: XCircle },
                ] as const).map((d) => (
                  <button
                    key={d.label}
                    type="button"
                    onClick={() => handleMetricClick("profitableDays", `${d.value} Gün`)}
                    className="rounded-xl border border-zinc-800/80 bg-zinc-950/50 px-3 py-2 text-left hover:border-zinc-700 hover:bg-zinc-900/60 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center justify-between gap-1 text-label font-bold text-zinc-400">
                      {d.label}
                      <d.Icon size={12} className={`${d.tone} opacity-70`} />
                    </span>
                    <span className={`block mt-0.5 text-xl font-bold tabular-nums ${d.value > 0 ? d.tone : "text-zinc-400"}`}>{d.value}</span>
                  </button>
                ))}
              </div>
              <div className="flex h-1.5 rounded-full overflow-hidden bg-zinc-800/80" aria-hidden>
                <span className="bg-emerald-500/80" style={{ width: `${(metrics.greenDays / metrics.totalDays) * 100}%` }} />
                <span className="bg-rose-500/80" style={{ width: `${(metrics.redDays / metrics.totalDays) * 100}%` }} />
              </div>
              <p className="text-label text-zinc-400 tabular-nums">Günlerin %{((metrics.greenDays / metrics.totalDays) * 100).toFixed(0)}'i kârlı kapandı</p>
            </>
          )}
        </div>
      </div>
    </div>
      </div>
      )}

      {visited.has('calendar') && (
        <div id="deep-view-calendar" role="tabpanel" hidden={view !== 'calendar'} className="pane-content-in bg-zinc-900/70 border border-zinc-700/50 rounded-2xl p-2.5 sm:p-4">
          <CalendarView trades={trades} onEdit={onEdit} />
        </div>
      )}

      {(['breakdowns', 'lab'] as const).map((part) =>
        visited.has(part) ? (
          <div key={part} id={`deep-view-${part}`} role="tabpanel" hidden={view !== part} className="pane-content-in">
            <Suspense fallback={<PaneLoader minHeight={520} />}>
              <AdvancedMetricsDashboard trades={trades} onMetricClick={handleMetricClick} onEdit={onEdit} part={part} />
            </Suspense>
          </div>
        ) : null,
      )}
      
      <MetricDetailModal 
        isOpen={!!selectedMetric} 
        onClose={() => setSelectedMetric(null)} 
        metric={selectedMetric} 
      />

      <TradeHistoryModal
        isOpen={!!selectedEquityPoint}
        onClose={() => setSelectedEquityPoint(null)}
        title={selectedEquityPoint?.title || ""}
        icon={<LineChart size={16} className="shrink-0" />}
        trades={selectedEquityPoint?.trades || []}
        onEdit={(trade) => {
          if (onEdit) onEdit(trade);
          setSelectedEquityPoint(null);
        }}
        onDelete={onDelete}
        definitionTitles={definitionTitles}
      />

    </div>
  );
});


// Satır rengi sonuca göre: net R artıda yeşil, ekside kırmızı, başabaşta nötr
type OptionTheme = { text: string; type: 'positive' | 'negative' | 'neutral' };
const optionTheme = (totalR: number): OptionTheme => {
  if (totalR > 0) return { text: "text-emerald-300", type: 'positive' };
  if (totalR < 0) return { text: "text-rose-300", type: 'negative' };
  return { text: "text-zinc-400", type: 'neutral' };
};

/* Dağılım panellerinin ortak iskeleti */
const PANEL = "p-3 sm:px-4 flex flex-col gap-2.5 transition-colors";

function PanelHead({ icon: Icon, title, aside }: { icon: React.ComponentType<{ size?: number; className?: string }>; title: string; aside?: string }) {
  return (
    <div className="flex items-center justify-between gap-2 min-w-0">
      <p className="text-label font-bold uppercase text-zinc-300 tracking-wide font-sans flex items-center gap-1.5 min-w-0">
        <span className="p-1 rounded-md bg-blue-500/10 border border-blue-500/20 text-blue-400 shrink-0">
          <Icon size={11} />
        </span>
        <span className="truncate">{title}</span>
      </p>
      {aside && <span className="text-label text-zinc-500 font-sans whitespace-nowrap">{aside}</span>}
    </div>
  );
}

function Legend({ dot, label, value, tone }: { dot: string; label: string; value: number; tone: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden />
      <span className="text-zinc-400">{label}</span>
      <span className={`font-bold ${tone}`}>{value}</span>
    </span>
  );
}

/** İşlem Tipi satırları (Continuation · Reversal; varsa eski adlar): yalnızca işlemi olanlar, çok kullanılan önce */
function buildTrendStats(trades: Trade[]) {
  const map = new Map<string, { count: number; wins: number; losses: number; be: number; totalR: number }>();
  let totalWith = 0;
  trades.forEach((t) => {
    const type = (t.trend || "").trim();
    if (!type) return;
    totalWith++;
    const row = map.get(type) || { count: 0, wins: 0, losses: 0, be: 0, totalR: 0 };
    row.count++;
    if (t.status === "WIN") row.wins++;
    else if (t.status === "LOSS") row.losses++;
    else row.be++;
    row.totalR += typeof t.rr === "number" && Number.isFinite(t.rr) ? t.rr : 0;
    map.set(type, row);
  });
  const options = [...map.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0], "tr"))
    .map(([name, d]) => ({
      name,
      count: d.count,
      wins: d.wins,
      losses: d.losses,
      be: d.be,
      totalR: d.totalR,
      winRate: d.count > 0 ? (d.wins / d.count) * 100 : 0,
      ratio: totalWith > 0 ? (d.count / totalWith) * 100 : 0,
      theme: optionTheme(d.totalR),
    }));
  return { totalWith, options };
}

export const DeepAnalysis = React.memo((props: DeepAnalysisProps) => {
  return <DeepAnalysisInner {...props} />;
});

export default DeepAnalysis;
