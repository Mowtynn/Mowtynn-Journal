import { EASE, SPRING, ITEM_VARIANTS } from '../lib/motion';
import { byEntryTime } from '../lib/tradeModel';
import React, { Suspense, useState, useMemo, useEffect } from "react";
import { nyIsoWeekKey } from "../lib/tradingTime";

// Sermaye eğrisi her noktada tarih yazar: biçimleyiciler bir kez kurulur (toLocaleDateString her çağrıda yenisini kurar)
const TR_LONG = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric" });
const TR_SHORT = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "short" });
const TR_MONTH = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric" });
import { motion, AnimatePresence } from "motion/react";
import { computeDeepMetrics } from "../lib/deepMetrics";
import { Trade, DefinitionTitles } from "../types";
import { DEFAULT_DEFINITION_TITLES } from "../constants/constants";
import {
  LineChart,
  Target,
  Filter,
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
import { PaneLoader } from "./common/Deferred";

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
import { dimensionValue, POI_ZONES, UNSPECIFIED } from '../lib/setupScorecard';
import { MIN_SAMPLE } from '../lib/sampleSize';
import { smartUpper } from '../constants/constants';
import { formatR } from '../lib/format';

type DeepView = 'overview' | 'calendar' | 'breakdowns' | 'lab';
const DEEP_VIEWS: Array<{ id: DeepView; label: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = [
  { id: 'overview', label: 'Genel Bakış', icon: LayoutDashboard },
  { id: 'calendar', label: 'Takvim', icon: CalendarIcon },
  { id: 'breakdowns', label: 'Performans Dağılımı', icon: Layers },
  { id: 'lab', label: 'Strateji Lab', icon: FlaskConical },
];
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
  onViewDetails: (trade: Trade, list?: Trade[]) => void;
  onEdit?: (trade: Trade) => void;
  onDelete?: (id: string) => void;
  definitionTitles?: DefinitionTitles;
  poiTimeframes?: string[];
  trendTypes?: string[];
}


const DeepAnalysisInner = React.memo(function DeepAnalysisInner({
  trades,
  onEdit,
  onDelete,
  definitionTitles = DEFAULT_DEFINITION_TITLES,
}: DeepAnalysisProps) {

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
  const [isEquityFilterOpen, setIsEquityFilterOpen] = useState(false);
  const [selectedEquityPoint, setSelectedEquityPoint] = useState<{ title: string; trades: Trade[] } | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedEquityPoint) {
          setSelectedEquityPoint(null);
        } else if (selectedMetric) {
          setSelectedMetric(null);
        } else if (isEquityFilterOpen) {
          setIsEquityFilterOpen(false);
        }
      }
    };
    if (selectedEquityPoint || selectedMetric || isEquityFilterOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [selectedEquityPoint, selectedMetric, isEquityFilterOpen]);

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
    () => ({ ...computeDeepMetrics(closedTrades), tfStats: buildZoneStats(closedTrades) }),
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

  const containerVariants = {
    hidden: { opacity: 0 },
    show: { 
      opacity: 1,
      transition: { staggerChildren: 0.03 }
    }
  };

  const itemVariants = ITEM_VARIANTS;

  if (trades.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center bg-zinc-900/70 border border-zinc-700/50  rounded-2xl shadow-sm mt-4">
        <LineChart size={32} className="text-zinc-600 mb-4 opacity-50" />
        <h3 className="text-sm font-bold text-zinc-300 font-sans mb-2">Henüz Yeterli Veri Yok</h3>
        <p className="text-xs text-zinc-500 max-w-sm">Derin analiz yapılabilecek filtre kriterlerinize uygun herhangi bir işlem bulunamadı.</p>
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
      {/* Detaylı Analiz alt menüsü: ana sekme çubuğuyla aynı görünüm ve kayan gösterge */}
      <div
        role="tablist"
        aria-label="Detaylı Analiz bölümleri"
        className="grid grid-cols-2 md:grid-cols-4 gap-1 bg-zinc-900/90 border border-zinc-800/80 p-1 rounded-2xl shadow-sm"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
          const els = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
          const idx = els.findIndex((el) => el === document.activeElement);
          if (idx < 0) return;
          e.preventDefault();
          const next = e.key === 'Home' ? 0 : e.key === 'End' ? els.length - 1 : (idx + (e.key === 'ArrowRight' ? 1 : -1) + els.length) % els.length;
          els[next].focus();
          els[next].click();
        }}
      >
        {DEEP_VIEWS.map((v) => {
          const Icon = v.icon;
          const active = view === v.id;
          return (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`deep-view-${v.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => setView(v.id)}
              className={`relative min-w-0 px-2 py-2 text-xs font-bold rounded-xl transition-ui duration-150 cursor-pointer select-none ${
                active ? 'text-blue-400' : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
              }`}
            >
              {active && (
                <motion.div
                  layoutId="activeDeepViewIndicator"
                  className="absolute inset-0 bg-blue-500/15 rounded-xl border border-blue-500/30 shadow-xs"
                  transition={SPRING.indicator}
                />
              )}
              <span className="relative z-10 flex items-center justify-center gap-1.5 min-w-0">
                <Icon size={14} className={`shrink-0 max-[359px]:hidden ${active ? 'text-blue-400' : 'text-zinc-500'}`} />
                <span className="truncate">{v.label}</span>
              </span>
            </button>
          );
        })}
      </div>

      {visited.has('overview') && (
      <div id="deep-view-overview" role="tabpanel" hidden={view !== 'overview'} className="pane-content-in">
    <motion.div
      variants={containerVariants}
      initial="hidden"
      animate="show"
      id="deep-analytics-view"
      className="flex flex-col w-full bg-zinc-900/70 border border-zinc-700/50  rounded-2xl shadow-sm overflow-hidden divide-y divide-zinc-800/80 relative"
    >
      {/* 1. Performans özeti: Kümülatif R · Profit Factor · Ort. Kazanç · Ort. Kayıp */}
      <div className="p-3.5 sm:px-5 sm:py-4">
        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4 gap-3">
          <NewDeepAnalysisMetrics variant="kpi" metrics={metrics} onMetricClick={handleMetricClick} />
        </div>
      </div>

      {/* 2. Kümülatif R eğrisi (2/3) + risk kartları (1/3): düşüşler eğrinin hemen yanında okunur */}
      <div className="grid grid-cols-1 lg:grid-cols-3 w-full divide-y lg:divide-y-0 lg:divide-x divide-zinc-800/80">
        {/* Kümülatif Kâr / Zarar Eğrisi (Equity Curve) */}
        <motion.div
          variants={itemVariants}
          className="bg-transparent p-4 sm:px-5 sm:py-4 flex flex-col lg:col-span-2 min-w-0"
        >
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-2 relative">
              <div className="p-1.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center">
                <LineChart size={14} />
              </div>
              <h3 className="heading-3 text-zinc-400 tracking-wider font-sans">
                {smartUpper('Kümülatif R Eğrisi')}
              </h3>
              
              <div className="relative ml-1">
                <button aria-label="Filtrele"
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setIsEquityFilterOpen(!isEquityFilterOpen); }}
                  className={`flex items-center justify-center w-7 h-7 rounded-lg border transition-ui duration-150 ${
                    isEquityFilterOpen 
                      ? 'bg-blue-500/10 border-blue-500/30 text-blue-400' 
                      : 'bg-zinc-950 border-zinc-800/80 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  } shrink-0`}
                >
                  <Filter size={11} /> 
                </button>

                <AnimatePresence>
                  {isEquityFilterOpen && (
                    <motion.div
                      key="equity-filter-dropdown"
                      initial={{ opacity: 0, y: "-50%" }}
                      animate={{ opacity: 1, y: "-50%" }}
                      exit={{ opacity: 0, y: "-50%" }}
                      transition={{ duration: 0.15, ease: EASE }}
                      className="absolute left-full ml-2 top-1/2 flex items-center bg-zinc-950 border border-zinc-800/80 rounded-lg p-0.5 z-30 shadow-xl"
                    >
                      {[
                        { id: 'trade', label: 'İşlem' },
                        { id: 'daily', label: 'Günlük' },
                        { id: 'weekly', label: 'Haftalık' },
                        { id: 'monthly', label: 'Aylık' }
                      ].map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={(e) => { e.stopPropagation(); setEquityFilter(opt.id as typeof equityFilter); }}
                          className={`px-2 py-0.5 text-label font-bold font-sans tracking-wider uppercase rounded-lg transition-ui duration-150 ${
                            equityFilter === opt.id 
                              ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30' 
                              : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
            
            <div className="flex items-center gap-2">
              {chartEquityCurve.length > 0 && (
                <span className="text-xs font-sans px-2.5 py-1 bg-zinc-950 border border-zinc-800 rounded-lg text-zinc-300">
                  Net:{" "}
                  {(() => {
                    const net = chartEquityCurve[chartEquityCurve.length - 1]?.cumulativePnl ?? 0;
                    return <b className={`tabular-nums ${net > 0 ? "text-emerald-400" : net < 0 ? "text-rose-400" : "text-zinc-300"}`}>{formatR(net)}</b>;
                  })()}
                </span>
              )}
            </div>
          </div>
          
          <div className="flex-1 flex flex-col justify-center">
            {chartEquityCurve.length < 2 ? (
              <div className="h-36 flex flex-1 items-center justify-center border border-zinc-800 border-dashed rounded-2xl bg-zinc-900 text-xs text-zinc-500 font-sans">
                Eğri çizmek için en az 2 tamamlanmış işlem kaydı gereklidir.
              </div>
            ) : renderEquityCurve()}
          </div>
        </motion.div>
        {/* Masaüstünde üç kart sütunu eşit paylaşır: eğri ekran yüksekliğine göre kısalınca kartlar da birlikte kısalır */}
        <div className="p-3.5 sm:px-5 sm:py-4 lg:py-3 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 lg:grid-rows-3 gap-3 lg:gap-2">
          <NewDeepAnalysisMetrics variant="risk" metrics={metrics} onMetricClick={handleMetricClick} />
        </div>
      </div>

      {/* 3. Dağılımlar: sonuç · yön · POI bölgesi · gün performansı. Dört panel aynı iskelet: başlık, büyük değer,
          ince çubuk, kısa açıklama; içerik üstten hizalı (boş alan ortada yüzmez), masaüstünde tek satır. */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-0 w-full [&>*]:border-zinc-800/80 [&>*+*]:border-t md:[&>*:nth-child(2)]:border-t-0 md:[&>*:nth-child(even)]:border-l xl:[&>*]:border-t-0 xl:[&>*+*]:border-l">
        {(() => {
          const sa = metrics.statusAnalysis;
          const total = sa.total || 0;
          const pct = (n: number) => (total ? (n / total) * 100 : 0);
          return (
            <motion.button
              type="button"
              variants={itemVariants}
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
            </motion.button>
          );
        })()}

        {/* Yön: iki satır, değerler aynı sütunlarda */}
        <motion.div variants={itemVariants} className={PANEL}>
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
                  {row.st.count} işlem{row.st.count > 0 && row.st.count < MIN_SAMPLE ? " · az veri" : ""}
                </span>
                <span className="text-xs font-bold tabular-nums text-zinc-100 text-right">{row.st.count ? `%${row.st.winRate.toFixed(0)}` : "—"}</span>
                <span className="text-right leading-tight">
                  <span className={`block text-xs font-bold tabular-nums ${row.st.pnl > 0 ? "text-emerald-300" : row.st.pnl < 0 ? "text-rose-300" : "text-zinc-400"}`}>{formatR(row.st.pnl)}</span>
                  {row.st.count > 0 && <span className="block text-label text-zinc-500 tabular-nums">{formatR(row.st.pnl / row.st.count)}</span>}
                </span>
              </button>
            ))}
          </div>
        </motion.div>

        {/* POI bölgesi: yalnızca işlemi olan bölgeler (4H+ · 1H · SMT Sweep) */}
        <motion.div variants={itemVariants} className={`${PANEL} min-w-0`}>
          <PanelHead icon={Crosshair} title="POI Bölgesi" aside={metrics.tfStats.totalWith > 0 ? "WR · R/işlem · adet" : undefined} />
          {metrics.tfStats.options.length === 0 ? (
            <p className="text-xs text-zinc-500">POI bölgesi belirlenebilen işlem yok (İşlem Tipi ya da SMT Sweep etiketi gerekir).</p>
          ) : (
            <div className="flex flex-col gap-0.5">
              {metrics.tfStats.options.map((opt) => (
                <button
                  type="button"
                  key={opt.name}
                  title={opt.count < MIN_SAMPLE ? `Az veri: en az ${MIN_SAMPLE} işlem olmadan kıyaslama yapma` : undefined}
                  className="w-full grid grid-cols-[minmax(0,7.5rem)_1fr_2.25rem_3rem_1.5rem] items-center gap-2 rounded-lg px-1.5 py-1.5 hover:bg-zinc-800/50 transition-colors cursor-pointer text-left"
                  onClick={() =>
                    handleMetricClick(`poiZone_${opt.name}`, `%${opt.winRate.toFixed(1)} WR (${opt.count} İşlem)`, {
                      title: `${opt.name} (POI bölgesi)`,
                      description: `POI bölgesi "${opt.name}" olan işlemlerin kazanma oranı ve getirisi. Bölge türetilir: SMT Sweep etiketi; yoksa eski işlemde kayıtlı POI Timeframe; yoksa Reversal 4H+, Continuation 1H.`,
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
                  <span lang="en" className={`text-xs font-bold truncate ${opt.count < MIN_SAMPLE ? "text-zinc-300" : opt.theme.text}`}>{opt.name}</span>
                  <span className="h-1.5 bg-zinc-800/80 rounded-full overflow-hidden">
                    <span className={`block ${opt.theme.bar} opacity-80 h-full rounded-full`} style={{ width: `${Math.min(100, Math.max(0, opt.winRate))}%` }} />
                  </span>
                  <span className="text-xs font-bold text-zinc-100 tabular-nums text-right">%{opt.winRate.toFixed(0)}</span>
                  <span className={`text-xs font-bold tabular-nums text-right ${opt.totalR > 0 ? "text-emerald-300" : opt.totalR < 0 ? "text-rose-300" : "text-zinc-400"}`}>
                    {formatR(opt.totalR / opt.count)}
                  </span>
                  <span className="text-label text-zinc-500 tabular-nums text-right">{opt.count}</span>
                </button>
              ))}
            </div>
          )}
        </motion.div>

        {/* Gün performansı: kârlı / zararlı gün ve oranı */}
        <motion.div variants={itemVariants} className={PANEL}>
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
        </motion.div>
      </div>



      </motion.div>
      </div>
      )}

      {visited.has('calendar') && (
        <div id="deep-view-calendar" role="tabpanel" hidden={view !== 'calendar'} className="pane-content-in bg-zinc-900/70 border border-zinc-700/50 rounded-2xl shadow-sm p-2.5 sm:p-5">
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


// Satır rengi sonuca göre: işlem başı R artıda yeşil, ekside kırmızı, kayıt yoksa / başabaşta mavi
type OptionTheme = { text: string; bar: string; type: 'positive' | 'negative' | 'neutral' };
const optionTheme = (count: number, totalR: number): OptionTheme => {
  if (count > 0 && totalR > 0) return { text: "text-emerald-400", bar: "bg-emerald-500", type: 'positive' };
  if (count > 0 && totalR < 0) return { text: "text-rose-400", bar: "bg-rose-500", type: 'negative' };
  return { text: "text-blue-300", bar: "bg-blue-500", type: 'neutral' };
};

/* Dağılım panellerinin ortak iskeleti */
const PANEL = "bg-transparent p-4 sm:p-5 flex flex-col gap-3 transition-colors duration-200";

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

/**
 * POI bölgesi satırları (4H+ · 1H · SMT Sweep): yalnızca işlemi olan bölgeler, model sırasıyla.
 * Zaman dilimi tek tek değil grup halinde: "yalnızca 4H+ gap" sorusu doğrudan okunur, boş satırlar kalabalık yapmaz.
 */
function buildZoneStats(trades: Trade[]) {
  const map = new Map<string, { count: number; wins: number; losses: number; be: number; totalR: number }>();
  let totalWith = 0;
  trades.forEach((t) => {
    const zone = dimensionValue(t, 'poiZone');
    if (zone === UNSPECIFIED) return;
    totalWith++;
    const row = map.get(zone) || { count: 0, wins: 0, losses: 0, be: 0, totalR: 0 };
    row.count++;
    if (t.status === "WIN") row.wins++;
    else if (t.status === "LOSS") row.losses++;
    else row.be++;
    row.totalR += typeof t.rr === "number" && Number.isFinite(t.rr) ? t.rr : 0;
    map.set(zone, row);
  });
  const rank = (n: string) => {
    const i = (POI_ZONES as readonly string[]).indexOf(n);
    return i < 0 ? POI_ZONES.length : i;
  };
  const options = [...map.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || b[1].count - a[1].count)
    .map(([name, d]) => ({
      name,
      count: d.count,
      wins: d.wins,
      losses: d.losses,
      be: d.be,
      totalR: d.totalR,
      winRate: d.count > 0 ? (d.wins / d.count) * 100 : 0,
      ratio: totalWith > 0 ? (d.count / totalWith) * 100 : 0,
      theme: optionTheme(d.count, d.totalR),
    }));
  return { totalWith, options };
}

export const DeepAnalysis = React.memo((props: DeepAnalysisProps) => {
  return <DeepAnalysisInner {...props} />;
});

export default DeepAnalysis;
