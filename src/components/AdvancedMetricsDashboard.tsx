import { EASE, POPOVER, PANE } from '../lib/motion';
import { smartUpper, caseInsensitiveMatch, keepCase } from '../constants/constants';
import { FilterChip, FILTER_INPUT, FILTER_LABEL } from './filters/FilterControls';
import React, { Suspense, useCallback, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Target, AlertTriangle, Activity, Layers, Percent, Filter, ChevronLeft, ChevronRight, Grid, Clock, ListChecks, ArrowLeftRight, DollarSign } from 'lucide-react';
import { Trade } from '../types';
import { HeatmapModal } from './HeatmapModal';
import { MIN_SAMPLE } from '../lib/sampleSize';
import { LowSampleBadge } from './common/LowSampleBadge';
import { DayOrderPanel, RollingExpectancyPanel, PeriodComparePanel } from './analysis/EdgePanels';
import { TradeHistoryModal } from './TradeHistoryModal';
import { lazyWithPreload, named } from '../lib/lazyWithPreload';
import { Deferred, PaneLoader } from './common/Deferred';
import { normalizePair, nyWallDate, trNow } from '../lib/tradingTime';
import { formatR, rsigned } from '../lib/format';
import { computeBreakdowns, WEEK_ORDER, winRatePct, avgR, type AssetBreakdown, type BreakdownRow } from '../lib/breakdowns';
import { computeUsdExposure, usdSideOf, type UsdBucket } from '../lib/usdExposure';
import { byEntryTime } from '../lib/tradeModel';

// Strateji laboratuvarı ayrı parçada; ekrana yaklaşınca indirilip çizilir
/** breakdowns: Session · Gün · Parite kırılımları · lab: Strateji Laboratuvarı · all: ikisi */
type MetricsPart = 'all' | 'breakdowns' | 'lab';
type DashboardProps = {
  trades: Trade[];
  onMetricClick?: (id: string, val: string | number) => void;
  onEdit?: (trade: Trade) => void;
  part?: MetricsPart;
};

const StrategyOptimizerHub = lazyWithPreload(() => named(import('./StrategyOptimizerHub'), 'StrategyOptimizerHub'));
/** Parite kartları sayfa başına: masaüstünde 3 sütun × 2 satır */
const ASSETS_PER_PAGE = 6;

/** Laboratuvar parçasını önden indirir (sekme arka planda hazırlanırken) */
export const preloadStrategyHub = () => StrategyOptimizerHub.preload();

/** Sonucun rengi; yuvarlama artığı (ör. 1e-16) nötr sayılır */
const tone = (v: number) => (v > 1e-9 ? 'text-emerald-400' : v < -1e-9 ? 'text-rose-400' : 'text-zinc-400');

/** Bölümdeki bütün satırlar az örneklemliyse rozet her satırda tekrarlanmaz, başlıkta bir kez görünür */
const allLowSample = (rows: readonly { total: number }[]) => rows.length > 0 && rows.every((r) => r.total < MIN_SAMPLE);



const AdvancedMetricsDashboardInner = React.memo(function AdvancedMetricsDashboardInner({ trades, onEdit, part = 'all' }: DashboardProps) {
  const [selectedAsset, setSelectedAsset] = React.useState<string | null>(null);

  const [assetSort, setAssetSort] = React.useState<'pnl' | 'winrate' | 'rr' | 'trades_desc' | 'trades_asc'>('pnl');
  const [assetFilter, setAssetFilter] = React.useState<'all' | 'profitable' | 'loss'>('all');
  const [assetsPage, setAssetsPage] = React.useState(1);
  const [sessionSort, setSessionSort] = React.useState<'pnl' | 'loss' | 'winrate'>('pnl');
  const [assetSearch, setAssetSearch] = React.useState('');

  const [isAssetFilterOpen, setIsAssetFilterOpen] = React.useState(false);
  const [isSessionFilterOpen, setIsSessionFilterOpen] = React.useState(false);
  const [isHeatmapOpen, setIsHeatmapOpen] = React.useState(false);
  const [usdList, setUsdList] = React.useState<{ title: string; trades: Trade[] } | null>(null);
  const openList = useCallback((title: string, list: Trade[]) => setUsdList({ title, trades: list }), []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isHeatmapOpen) {
          setIsHeatmapOpen(false);
        } else if (selectedAsset) {
          setSelectedAsset(null);
        } else {
          setIsAssetFilterOpen(false);
          setIsSessionFilterOpen(false);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isHeatmapOpen, selectedAsset]);

  // Gün (NY), seans, parite, Confirmations ve İşlem Tipi kırılımları tek geçişte
  const breakdowns = useMemo(() => (trades && trades.length > 0 ? computeBreakdowns(trades) : null), [trades]);

  const sortedSessions = useMemo(() => {
    if (!breakdowns) return [];
    // Varsayılan (Net R) sıralama hesapta yapıldı; diğerleri kopya üzerinde
    if (sessionSort === 'loss') return [...breakdowns.sessions].sort((a, b) => a.rr - b.rr);
    if (sessionSort === 'winrate') return [...breakdowns.sessions].sort((a, b) => winRatePct(b) - winRatePct(a));
    return breakdowns.sessions;
  }, [breakdowns, sessionSort]);

  const processedAssets = useMemo(() => {
    if (!breakdowns) return [];
    let list = breakdowns.assets;
    if (assetFilter === 'profitable') list = list.filter((a) => a.rr > 0);
    else if (assetFilter === 'loss') list = list.filter((a) => a.rr < 0);
    if (assetSearch.trim()) list = list.filter((a) => caseInsensitiveMatch(a.label, assetSearch));
    // Zarar filtresinde en kötü parite üstte
    const dir = assetFilter === 'loss' ? -1 : 1;
    return [...list].sort((a, b) => {
      switch (assetSort) {
        case 'winrate':
          return dir * (winRatePct(b) - winRatePct(a));
        case 'rr':
          return dir * (avgR(b) - avgR(a));
        case 'trades_desc':
          return b.total - a.total;
        case 'trades_asc':
          return a.total - b.total;
        default:
          return dir * (b.rr - a.rr);
      }
    });
  }, [breakdowns, assetSort, assetFilter, assetSearch]);
  // Filtre / veri değişip parite sayısı azalınca geçerli sayfa son sayfaya çekilir (boş sayfada kalınmaz)
  const assetPageCount = Math.max(1, Math.ceil(processedAssets.length / ASSETS_PER_PAGE));
  const assetPage = Math.min(assetsPage, assetPageCount);
  const assetFilterActive = assetFilter !== 'all' || assetSearch.trim() !== '';

  const selectedAssetTrades = useMemo(() => {
    if (!selectedAsset) return [];
    return trades.filter((t) => normalizePair(t.asset) === selectedAsset).sort((a, b) => b.createdAt - a.createdAt);
  }, [trades, selectedAsset]);

  const toggleAsset = useCallback((asset: string) => setSelectedAsset((cur) => (cur === asset ? null : asset)), []);

  const integrityAnalysis = useMemo(() => {
    let hasIntegrityIssue = false;
    const warnings: string[] = [];

    const closedTrades = trades;
    const winTrades = closedTrades.filter((t) => t.status === 'WIN');
    const lossTrades = closedTrades.filter((t) => t.status === 'LOSS');
    const winRate = closedTrades.length > 0 ? (winTrades.length / closedTrades.length) * 100 : 0;

    const grossProfit = winTrades.reduce((acc, t) => acc + (t.rr || 0), 0);
    const grossLoss = Math.abs(lossTrades.reduce((acc, t) => acc + (t.rr || 0), 0));
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99 : 0;

    if (winRate > 95 && trades.length > 5) {
      hasIntegrityIssue = true;
      warnings.push('Kazanma oranın çok yüksek (%95 üstü). Girilen verilerde hatalı WIN işlemleri olabilir.');
    }

    // Az işlemde (ör. henüz kayıp yokken) yüksek PF doğaldır; uyarı yalnızca yeterli örneklemde
    if (closedTrades.length >= 20 && profitFactor > 50) {
      hasIntegrityIssue = true;
      warnings.push('Kâr Faktörü (Profit Factor) çok yüksek. Zarar (Loss) işlemlerinin eksik veya hatalı girilmediğinden emin olun.');
    }

    const extremeRRTrades = trades.filter((t) => t.rr && (t.rr > 50 || t.rr < -10));
    if (extremeRRTrades.length > 0) {
      hasIntegrityIssue = true;
      warnings.push('İstatistikleri bozabilecek ekstrem R:R değerlerine sahip işlemler tespit edildi (örn >50R veya <-10R).');
    }

    const noPnlWinTrades = trades.filter((t) => t.status === 'WIN' && (t.rr === 0 || !t.rr));
    if (noPnlWinTrades.length > 0) {
      hasIntegrityIssue = true;
      warnings.push("Sıfır kâr ile kaydedilmiş 'WIN' statüsünde işlemler var. Bunları 'BREAKEVEN' olarak değiştir ya da R gir.");
    }

    return { hasIntegrityIssue, warnings };
  }, [trades]);

  if (!breakdowns) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center bg-zinc-900/70 border border-zinc-700/50  rounded-xl transition-ui duration-200 shadow-sm mt-4">
        <Target size={32} className="text-zinc-600 mb-4 opacity-50" />
        <h3 className="text-sm font-bold text-zinc-300 font-sans mb-2">Henüz Yeterli Veri Yok</h3>
        <p className="text-xs text-zinc-500 max-w-sm">Gelişmiş metriklerin hesaplanabilmesi için sonuçlanmış (WIN/LOSS) işlem eklemelisin.</p>
      </div>
    );
  }

  const sessionMax = Math.max(...sortedSessions.map((s) => Math.abs(s.rr)), 1);
  const sessionsAllLow = allLowSample(breakdowns.sessions);

  // Hafta sonu satırı yalnızca o gün işlem varsa görünür (forex / metal haftası pazartesi–cuma)
  const dayRows = WEEK_ORDER.filter((k) => (k !== 'Cmt' && k !== 'Paz') || breakdowns.days[k].total > 0).map((k) => breakdowns.days[k]);
  const dayMax = Math.max(...dayRows.map((d) => Math.abs(d.rr)), 1);
  const daysAllLow = allLowSample(dayRows.filter((d) => d.total > 0));

  const assetsAllLow = allLowSample(processedAssets);
  const pageAssets = processedAssets.slice((assetPage - 1) * ASSETS_PER_PAGE, assetPage * ASSETS_PER_PAGE);

  return (
    <div className="flex flex-col bg-zinc-900/70 border border-zinc-700/50 rounded-2xl transition-ui duration-200 shadow-sm divide-y divide-zinc-800/80 w-full">
      {/* SESSION PERFORMANSI & NET KAZANÇ GÜN DAĞILIMI */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-0 divide-y lg:divide-y-0 lg:divide-x divide-zinc-800/80">
        {/* SESSION PERFORMANSI */}
        <div className="p-3.5 sm:p-4 flex flex-col h-full">
          <div className="flex items-center gap-1.5 h-6 mb-2.5">
            <span className="p-1.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
              <Clock size={12} />
            </span>
            <h3 className="heading-3 text-zinc-400 tracking-wider font-sans truncate min-w-0">{smartUpper('Session Performansı')}</h3>
            {sessionsAllLow && <LowSampleBadge all />}
            {/* Sıralama menüsü düğmenin altında açılır (başlık satırına sığmayan satır içi düğmeler telefonda taşıyordu) */}
            <div className="relative flex items-center gap-1 ml-1 shrink-0">
              <button
                type="button"
                aria-label="Sırala"
                aria-expanded={isSessionFilterOpen}
                onClick={() => setIsSessionFilterOpen(!isSessionFilterOpen)}
                className={`flex items-center justify-center w-7 h-7 rounded-lg border transition-colors duration-200 ease-out ${
                  isSessionFilterOpen || sessionSort !== 'pnl'
                    ? 'bg-blue-500/10 border-blue-500/30 text-blue-400'
                    : 'bg-zinc-900/50 border-zinc-700/50 text-zinc-300 hover:bg-zinc-800'
                } shrink-0`}
              >
                <Filter size={9} />
              </button>
              <button
                type="button"
                aria-label="Izgara görünümü"
                title="Seans × gün ızgarası"
                onClick={() => setIsHeatmapOpen(true)}
                className="flex items-center justify-center w-7 h-7 rounded-lg border transition-colors duration-200 ease-out bg-zinc-900/50 border-zinc-700/50 text-zinc-300 hover:bg-blue-500/10 hover:border-blue-500/30 hover:text-blue-400 shrink-0"
              >
                <Grid size={9} />
              </button>
              <AnimatePresence>
                {isSessionFilterOpen && (
                  <motion.div
                    key="session-sort-panel"
                    {...POPOVER}
                    className="origin-top-right absolute right-0 top-full mt-2 z-30 bg-zinc-900 border border-zinc-700/80 rounded-xl shadow-xl p-2 flex flex-col gap-1 select-none"
                  >
                    <span className={FILTER_LABEL}>Sırala</span>
                    <div className="flex gap-1.5">
                      {([['pnl', 'Net R'], ['loss', 'Zarar'], ['winrate', 'WR']] as const).map(([v, label]) => (
                        <FilterChip key={v} check={false} active={sessionSort === v} onClick={() => setSessionSort(v)}>
                          {label}
                        </FilterChip>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
          <p className="text-label text-zinc-500 -mt-1 mb-2">Seans başına toplam R ve kazanma oranı.</p>

          <div className="flex flex-col gap-2 w-full py-0.5">
            {sortedSessions.map((sr) => {
              const barWidth = Math.min(100, (Math.abs(sr.rr) / sessionMax) * 100);
              return (
                <div key={sr.label} className="bg-zinc-800 px-2 py-1.5 flex flex-col justify-center rounded-lg border border-zinc-700/50">
                  <div className="flex items-center justify-between gap-2 text-label font-sans mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Clock size={9} className="text-zinc-200 shrink-0" />
                      <span className="font-black tracking-wide uppercase text-zinc-200 truncate">{smartUpper(sr.label)}</span>
                      <span className="text-zinc-500 font-normal text-label whitespace-nowrap tabular-nums">
                        ({sr.total} işlem · %{winRatePct(sr).toFixed(0)} WR)
                      </span>
                      {!sessionsAllLow && sr.total < MIN_SAMPLE && <LowSampleBadge />}
                    </div>
                    <span className={`font-black tabular-nums shrink-0 ${tone(sr.rr)}`}>
                      {rsigned(sr.rr)} <span className="text-label text-zinc-500">R</span>
                    </span>
                  </div>
                  <div className="h-1 bg-zinc-950 rounded-full overflow-hidden">
                    <motion.div
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: barWidth / 100 }}
                      style={{ transformOrigin: 'left', width: '100%' }}
                      transition={{ duration: 0.15, ease: EASE }}
                      className={`h-full rounded-full ${sr.rr >= 0 ? 'bg-gradient-to-r from-emerald-500/20 to-emerald-500' : 'bg-gradient-to-r from-rose-500/20 to-rose-500'}`}
                    />
                  </div>
                </div>
              );
            })}
            {sortedSessions.length === 0 && (
              <div className="text-center py-6 text-label text-zinc-600 font-sans uppercase tracking-widest flex-1 flex items-center justify-center">
                {smartUpper('Veri Yok')}
              </div>
            )}
          </div>
        </div>

        {/* NET KAZANÇ GÜN DAĞILIMI */}
        <div className="p-3.5 sm:p-4 flex flex-col h-full">
          <div className="flex justify-between items-center h-6 mb-2.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="p-1.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center">
                <Percent size={12} />
              </span>
              <h3 className="heading-3 text-zinc-400 tracking-wider font-sans truncate min-w-0">{smartUpper('Net Kazanç Gün Dağılımı')}</h3>
              {daysAllLow && <LowSampleBadge all />}
            </div>
          </div>
          <p className="text-label text-zinc-500 -mt-1 mb-2">Haftanın günlerine (NY) göre toplam R; parantezde işlem sayısı ve kazanma oranı.</p>

          <div className="flex-1 flex flex-col justify-between gap-1.5 py-0.5">
            {dayRows.map((d) => {
              const has = d.total > 0;
              const pct = Math.min((Math.abs(d.rr) / dayMax) * 100, 100);
              return (
                <div key={d.label}>
                  <div className="flex justify-between items-baseline gap-2 mb-0.5">
                    <span className={`text-xs font-bold tracking-tight font-sans flex items-center gap-1.5 min-w-0 ${has ? 'text-zinc-200' : 'text-zinc-500'}`}>
                      {d.label}
                      {has && (
                        <span className="text-label font-normal text-zinc-500 tabular-nums whitespace-nowrap">
                          ({d.total} işlem · %{winRatePct(d).toFixed(0)} WR)
                        </span>
                      )}
                      {has && !daysAllLow && d.total < MIN_SAMPLE && <LowSampleBadge />}
                    </span>
                    {has ? (
                      <span className={`text-label font-bold font-sans tabular-nums shrink-0 ${tone(d.rr)}`}>
                        {rsigned(d.rr)} <span className="text-label text-zinc-500">R</span>
                      </span>
                    ) : (
                      <span className="text-label text-zinc-600 font-sans shrink-0">İşlem yok</span>
                    )}
                  </div>

                  {/* Çift yönlü çubuk: eksi sola, artı sağa */}
                  <div className="grid grid-cols-2 gap-[2px] h-1.5 rounded-full overflow-hidden bg-zinc-800/80 relative">
                    <div className="absolute left-[50%] top-0 bottom-0 w-[1px] bg-zinc-600 z-10"></div>
                    <div className="flex justify-end">
                      {d.rr < -1e-9 && (
                        <motion.div
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: pct / 100 }}
                          style={{ transformOrigin: 'right', width: '100%' }}
                          className="bg-gradient-to-l from-rose-500 to-rose-600 rounded-l-full h-full"
                        />
                      )}
                    </div>
                    <div className="flex justify-start">
                      {d.rr > 1e-9 && (
                        <motion.div
                          initial={{ scaleX: 0 }}
                          animate={{ scaleX: pct / 100 }}
                          style={{ transformOrigin: 'left', width: '100%' }}
                          className="bg-gradient-to-r from-emerald-500 to-emerald-600 rounded-r-full h-full"
                        />
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Kurulum girdileri formdaki sırayla: İşlem Tipi · Seviye, altında Confirmations (zaman kırılımlarının altında, iki sütun) */}
      {(breakdowns.trendTypes.length > 0 || breakdowns.levels.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80">
          <RankingPanel icon={<ArrowLeftRight size={12} />} title="İşlem Tipi" desc="Continuation ve Reversal başına net R." rows={breakdowns.trendTypes} />
          <RankingPanel icon={<ListChecks size={12} />} title="Seviye" desc="Asia ötesindeki seviye başına net R (alınan seviye, yalnızca FVG ya da SMT Sweep)." rows={breakdowns.levels} />
        </div>
      )}
      {/* Target (hedef likidite) ve Confirmations: Target verisi varsa yan yana, yoksa Confirmations tam genişlik */}
      {(breakdowns.targets.length > 0 || breakdowns.confirmations.length > 0) && (
        <div className={`border-t border-zinc-800/80 grid grid-cols-1 ${breakdowns.targets.length > 0 && breakdowns.confirmations.length > 0 ? "sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-zinc-800/80" : ""}`}>
          {breakdowns.targets.length > 0 && (
            <RankingPanel icon={<ListChecks size={12} />} title="Target" desc="Hedeflenen likidite başına net R." rows={breakdowns.targets} />
          )}
          {breakdowns.confirmations.length > 0 && (
            <RankingPanel
              icon={<ListChecks size={12} />}
              title="Confirmations"
              desc="Etiket başına net R; bir işlem her etiketine bir kez sayılır."
              rows={breakdowns.confirmations}
            />
          )}
        </div>
      )}

      {/* USD YÖNÜ: parite + yönden USD long / short (aynı gün aynı yön tek karar) */}
      <UsdPanel trades={trades} onOpen={openList} />

      {/* PARİTE İSTATİSTİKLERİ */}
      <section className="p-3.5 sm:p-4 flex flex-col">
        <div className="flex justify-between items-center gap-2 h-6 mb-2.5 relative z-20">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="p-1.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center">
              <Layers size={12} />
            </span>
            <h3 className="heading-3 text-zinc-400 tracking-wider font-sans truncate min-w-0">{smartUpper('Parite İstatistikleri')}</h3>
            {assetsAllLow && <LowSampleBadge all />}
          </div>

          <div className="flex items-center gap-2 relative">
            <AnimatePresence>
              {isAssetFilterOpen && (
                <motion.div
                  key="asset-filter-panel"
                  {...POPOVER}
                  className="origin-top-right absolute right-0 top-full mt-2 z-30 w-[min(22rem,calc(100vw-2rem))] bg-zinc-900 border border-zinc-700/80 rounded-xl shadow-xl p-2 flex flex-col gap-2 select-none"
                >
                  <input
                    type="search"
                    placeholder="Parite ara…"
                    aria-label="Parite ara"
                    value={assetSearch}
                    onChange={(e) => {
                      setAssetSearch(e.target.value);
                      setAssetsPage(1);
                    }}
                    className={FILTER_INPUT}
                  />
                  <div className="flex flex-col gap-1">
                    <span className={FILTER_LABEL}>Göster</span>
                    <div className="flex flex-wrap gap-1.5">
                      {([['all', 'Tümü', 'neutral'], ['profitable', 'Kâr', 'win'], ['loss', 'Zarar', 'loss']] as const).map(([v, label, chipTone]) => (
                        <FilterChip
                          key={v}
                          tone={chipTone}
                          check={false}
                          active={assetFilter === v}
                          onClick={() => {
                            setAssetFilter(v);
                            setAssetsPage(1);
                          }}
                        >
                          {label}
                        </FilterChip>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className={FILTER_LABEL}>Sırala</span>
                    <div className="flex flex-wrap gap-1.5">
                      {([['pnl', 'Net R'], ['rr', 'Ort. R'], ['winrate', 'WR'], ['trades_desc', 'İşlem ↓'], ['trades_asc', 'İşlem ↑']] as const).map(([v, label]) => (
                        <FilterChip
                          key={v}
                          check={false}
                          active={assetSort === v}
                          onClick={() => {
                            setAssetSort(v);
                            setAssetsPage(1);
                          }}
                        >
                          {label}
                        </FilterChip>
                      ))}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            <button
              aria-label="Filtrele"
              aria-expanded={isAssetFilterOpen}
              type="button"
              onClick={() => setIsAssetFilterOpen(!isAssetFilterOpen)}
              className={`relative flex items-center justify-center w-7 h-7 rounded-lg border transition-colors duration-200 ease-out ${
                isAssetFilterOpen || assetFilterActive
                  ? 'bg-blue-500/10 border-blue-500/30 text-blue-400'
                  : 'bg-zinc-900/50 border-zinc-700/50 text-zinc-300 hover:bg-zinc-800'
              } shrink-0`}
            >
              <Filter size={12} />
            </button>
          </div>
        </div>
        <p className="text-label text-zinc-500 -mt-1 mb-2.5">Parite başına net R, kazanma oranı ve R eğrisi. İşlemleri görmek için karta tıkla.</p>

        {processedAssets.length === 0 ? (
          <div className="text-center py-8 rounded-lg border border-dashed border-zinc-800 bg-zinc-950 min-h-[140px] flex flex-col items-center justify-center">
            <AlertTriangle className="mx-auto text-amber-500/60 mb-2" size={24} />
            <p className="text-label font-sans text-zinc-500 uppercase tracking-wider">{smartUpper('Seçilen kriterlere uygun parite bulunamadı.')}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Sayfa değişince kartlar kısa bir CSS geçişiyle gelir (eski ve yeni sayfa üst üste binmez) */}
            <div key={assetPage} className="pane-content-in grid grid-cols-1 min-[480px]:grid-cols-2 md:grid-cols-3 gap-2.5">
              {pageAssets.map((a) => (
                <PairCard key={a.label} a={a} selected={selectedAsset === a.label} showLowSample={!assetsAllLow} onSelect={toggleAsset} />
              ))}
            </div>

            {/* Sayfalama: yalnızca birden fazla sayfa varsa (tek sayfada boş yer kaplamasın) */}
            {processedAssets.length > ASSETS_PER_PAGE && (
              <div className="flex items-center justify-between border-t border-zinc-800/80 pt-3">
                <div className="flex items-center gap-1.5 text-xs text-zinc-400 font-medium">
                  <span>Toplam</span>
                  <span className="text-zinc-200 font-semibold">{processedAssets.length}</span>
                  <span>Parite</span>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-xs font-medium text-zinc-400 tabular-nums flex items-center leading-none">
                    Sayfa: {assetPage}/{assetPageCount}
                  </span>
                  <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-700/50 rounded-xl p-1 shadow-xs">
                    <button
                      aria-label="Önceki"
                      type="button"
                      onClick={() => setAssetsPage(Math.max(1, assetPage - 1))}
                      disabled={assetPage <= 1}
                      className="w-7 h-7 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-zinc-400 transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronLeft size={13} />
                    </button>
                    <div className="w-px h-3.5 bg-zinc-800" />
                    <button
                      aria-label="Sonraki"
                      type="button"
                      onClick={() => setAssetsPage(Math.min(assetPageCount, assetPage + 1))}
                      disabled={assetPage >= assetPageCount}
                      className="w-7 h-7 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/80 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-zinc-400 transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronRight size={13} />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Edge'i izleme: günün işlem sırası, kayan beklenti, dönem karşılaştırması */}
      <DayOrderPanel trades={trades} onOpen={openList} />
      <RollingExpectancyPanel trades={trades} />
      <PeriodComparePanel trades={trades} onOpen={openList} />

      {/* Strateji & Edge Geliştirme Laboratuvarı (yalnızca 'all' görünümünde) */}
      {part === 'all' && (
        <div className="w-full my-3">
          <Deferred minHeight={520} idleMs={800}>
            <StrategyOptimizerHub trades={trades} onEdit={onEdit} />
          </Deferred>
        </div>
      )}

      <TradeHistoryModal
        isOpen={!!selectedAsset}
        onClose={() => setSelectedAsset(null)}
        title={selectedAsset || ''}
        icon={<Activity size={16} className="shrink-0" />}
        trades={selectedAssetTrades}
        onEdit={(trade) => {
          if (onEdit) onEdit(trade);
          setSelectedAsset(null);
        }}
      />

      <TradeHistoryModal
        isOpen={!!usdList}
        onClose={() => setUsdList(null)}
        title={usdList?.title || ''}
        icon={<ListChecks size={16} className="shrink-0" />}
        trades={usdList?.trades || []}
        onEdit={(trade) => {
          if (onEdit) onEdit(trade);
          setUsdList(null);
        }}
      />

      {/* Sistem Bütünlüğü ve Veri Analizi */}
      {integrityAnalysis.hasIntegrityIssue && (
        <motion.div
          {...PANE}
          className="mt-1 mb-2 px-3 py-2 bg-rose-500/10 border border-rose-500/20 rounded-xl flex flex-col sm:flex-row items-start sm:items-center gap-2 sm:gap-4 max-w-4xl mx-auto w-full"
        >
          <div className="flex items-center gap-1.5 shrink-0 text-rose-400">
            <AlertTriangle size={13} />
            <span className="font-sans heading-3">Veri Uyarısı ({integrityAnalysis.warnings.length})</span>
          </div>
          <ul className="flex flex-col sm:flex-row flex-wrap gap-x-4 gap-y-1">
            {integrityAnalysis.warnings.map((w, idx) => (
              <li key={idx} className="text-zinc-400 text-label flex items-center gap-1">
                <span className="h-0.5 w-0.5 rounded-full bg-rose-500/50 shrink-0" />
                <span className="leading-none">{w}</span>
              </li>
            ))}
          </ul>
        </motion.div>
      )}

      <HeatmapModal isOpen={isHeatmapOpen} onClose={() => setIsHeatmapOpen(false)} trades={trades} />
    </div>
  );
});

const rOfTrade = (t: Trade) => (typeof t.rr === 'number' && Number.isFinite(t.rr) ? t.rr : 0);

/**
 * USD yönü: her işlem paritesi ve yönünden USD long / USD short / USD dışı sayılır (EURUSD short = USD long,
 * USDJPY long = USD long). Aynı gün aynı USD yönündeki işlemler tek bağımsız karar sayılır: "karar başı" sonuç,
 * aynı fikrin birkaç paritede tekrarlanmasından etkilenmez. Kart tıklanınca o işlemler listelenir.
 */
function UsdPanel({ trades, onOpen }: { trades: Trade[]; onOpen: (title: string, list: Trade[]) => void }) {
  const data = useMemo(() => {
    const u = computeUsdExposure(trades);
    const lists = { LONG: [] as Trade[], SHORT: [] as Trade[], OTHER: [] as Trade[] };
    const curves = { LONG: [0], SHORT: [0], OTHER: [0] };
    for (const t of [...trades].sort(byEntryTime)) {
      const k = usdSideOf(t) ?? 'OTHER';
      lists[k].push(t);
      const c = curves[k];
      c.push(c[c.length - 1] + rOfTrade(t));
    }
    return { u, lists, curves };
  }, [trades]);
  const { u, lists, curves } = data;
  if (!u.usdTrades) return null;
  const cells: Array<{ id: 'LONG' | 'SHORT' | 'OTHER'; label: string; b: UsdBucket }> = [
    { id: 'LONG', label: 'USD long', b: u.long },
    { id: 'SHORT', label: 'USD short', b: u.short },
    ...(u.other.n ? [{ id: 'OTHER' as const, label: 'USD dışı', b: u.other }] : []),
  ];
  const allLow = cells.every((c) => c.b.n < MIN_SAMPLE);
  const otherPairs = [...new Set(lists.OTHER.map((t) => normalizePair(t.asset)))];
  return (
    <section className="p-3.5 sm:p-4 flex flex-col">
      <div className="flex items-center justify-between gap-2 h-6 mb-2.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="p-1.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center">
            <DollarSign size={12} />
          </span>
          <h3 className="heading-3 text-zinc-400 tracking-wider font-sans truncate min-w-0">{smartUpper('USD Yönü')}</h3>
          {allLow && <LowSampleBadge all />}
        </div>
        <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap shrink-0">
          {u.usdTrades} işlem · <span className="text-zinc-300 font-bold">{u.decisions}</span> bağımsız karar
        </span>
      </div>
      <p className="text-label text-zinc-500 -mt-1 mb-2.5">
        Parite ve yönden çıkar (EURUSD short = USD long). Aynı gün aynı yöndeki işlemler tek karar sayılır. İşlemleri görmek için karta tıkla.
      </p>
      <div className={`grid grid-cols-1 min-[480px]:grid-cols-2 ${cells.length > 2 ? 'md:grid-cols-3' : ''} gap-2.5`}>
        {cells.map(({ id, label, b }) => {
          const perDecision = b.decisions ? b.netR / b.decisions : 0;
          const wr = b.n ? (b.wins / b.n) * 100 : 0;
          return (
            <button
              key={id}
              type="button"
              disabled={!b.n}
              onClick={() => onOpen(`${label} · ${b.n} işlem`, [...lists[id]].sort((a, z) => z.createdAt - a.createdAt))}
              className="group text-left rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 flex flex-col gap-2 min-w-0 transition-ui duration-150 enabled:cursor-pointer enabled:hover:border-zinc-700 enabled:hover:bg-zinc-900/70 disabled:opacity-60"
            >
              <div className="flex items-center justify-between gap-2 min-w-0 h-5">
                <span className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs font-extrabold text-zinc-100 uppercase tracking-wider truncate">{label}</span>
                  {!allLow && b.n > 0 && b.n < MIN_SAMPLE && <LowSampleBadge />}
                </span>
                <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap shrink-0">{b.n} işlem</span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className={`text-xl font-bold tabular-nums leading-none ${tone(b.netR)}`}>
                  {rsigned(b.netR)}
                  <span className="text-label font-bold ml-0.5 opacity-70">R</span>
                </span>
                <span className="text-sm font-bold tabular-nums leading-none text-zinc-200 whitespace-nowrap">
                  {b.n ? `%${wr.toFixed(0)}` : '—'} <span className="text-label font-bold text-zinc-500">WR</span>
                </span>
              </div>
              <RCurve points={curves[id]} className={tone(b.netR)} />
              <div className="flex items-center justify-between gap-2 text-label text-zinc-500 whitespace-nowrap">
                {id === 'OTHER' ? (
                  <span className="truncate" title={otherPairs.join(', ')}>{otherPairs.slice(0, 3).join(', ')}{otherPairs.length > 3 ? '…' : ''}</span>
                ) : (
                  <>
                    <span className="truncate">{b.decisions} bağımsız karar</span>
                    <span className="tabular-nums shrink-0">
                      Karar başı <span className={`font-bold ${tone(perDecision)}`}>{b.decisions ? formatR(perDecision) : '—'}</span>
                    </span>
                  </>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Kısa sıralı liste (en çok 5): etiket, işlem sayısı · WR ve net R; çubuk en büyük mutlak R'ye göre */
function RankingPanel({ icon, title, desc, rows }: { icon: React.ReactNode; title: string; desc: string; rows: BreakdownRow[] }) {
  const max = Math.max(...rows.map((r) => Math.abs(r.rr)), 1);
  return (
    <div className="p-3.5 sm:p-4 min-w-0">
      <div className="flex items-center gap-1.5 h-6 mb-2.5">
        <span className="p-1.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center">{icon}</span>
        <h3 className="heading-3 text-zinc-400 tracking-wider font-sans truncate min-w-0">{smartUpper(title)}</h3>
      </div>
      <p className="text-label text-zinc-500 -mt-1 mb-2">{desc}</p>
      {rows.length === 0 ? (
        <div className="text-label text-zinc-600">Veri yok</div>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {rows.slice(0, 5).map((r) => (
            <li key={r.label} className="min-w-0">
              <div className="flex items-baseline justify-between gap-2 text-label">
                <span lang="en" className={`font-bold text-zinc-200 ${keepCase(r.label) ? "" : "uppercase"} tracking-wide truncate`}>{r.label}</span>
                <span className={`font-bold tabular-nums shrink-0 ${tone(r.rr)}`}>{formatR(r.rr)}</span>
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <div className="flex-1 h-1 bg-zinc-950 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${r.rr >= 0 ? 'bg-emerald-500/70' : 'bg-rose-500/70'}`}
                    style={{ width: `${Math.min(100, (Math.abs(r.rr) / max) * 100)}%` }}
                  />
                </div>
                <span className="text-label text-zinc-500 tabular-nums shrink-0">
                  {r.total} · %{Math.round(winRatePct(r))}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Listedeki tarih biçimiyle aynı (işlemin kayıtlı günü NY duvar saatiyle okunur); bu yılın tarihlerinde yıl yazılmaz
const DAY_MONTH = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });
const DAY_MONTH_YEAR = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
const lastTradeLabel = (ts: number): string => {
  if (!Number.isFinite(ts) || ts <= 0) return '—';
  const d = nyWallDate(ts);
  return (d.getFullYear() === trNow().getFullYear() ? DAY_MONTH : DAY_MONTH_YEAR).format(d);
};

/** Paritenin R eğrisi: işlemler tarih sırasıyla toplanır; kesikli çizgi 0R */
function RCurve({ points, className }: { points: number[]; className: string }) {
  const w = 120;
  const h = 32;
  const min = Math.min(0, ...points);
  const max = Math.max(0, ...points);
  const span = max - min || 1;
  const x = (i: number) => (points.length > 1 ? (i / (points.length - 1)) * w : 0);
  const y = (v: number) => h - 2 - ((v - min) / span) * (h - 4);
  const zero = y(0).toFixed(1);
  const line = points.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={`block w-full h-8 ${className}`} aria-hidden="true">
      <line x1="0" x2={w} y1={zero} y2={zero} stroke="currentColor" className="text-zinc-700" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
      <path d={`${line} L${w},${zero} L0,${zero} Z`} fill="currentColor" opacity="0.08" />
      <path d={line} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Parite kartı: net R ve WR üstte, R eğrisi ortada, işlem başı ortalama ve son işlem tarihi altta */
const PairCard = React.memo(function PairCard({
  a,
  selected,
  showLowSample,
  onSelect,
}: {
  a: AssetBreakdown;
  selected: boolean;
  showLowSample: boolean;
  onSelect: (asset: string) => void;
}) {
  const avg = avgR(a);
  return (
    <button
      type="button"
      onClick={() => onSelect(a.label)}
      aria-pressed={selected}
      title={`${a.label}: ${a.wins} WIN · ${a.losses} LOSS${a.be ? ` · ${a.be} BE` : ''}. İşlemleri görmek için tıkla.`}
      className={`group text-left rounded-xl border p-3 flex flex-col gap-2 min-w-0 cursor-pointer transition-ui duration-150 ${
        selected ? 'border-blue-500/40 bg-blue-500/5' : 'border-zinc-800/80 bg-zinc-950/60 hover:border-zinc-700 hover:bg-zinc-900/70'
      }`}
    >
      <div className="flex items-center justify-between gap-2 min-w-0 h-5">
        <span className="flex items-center gap-1.5 min-w-0">
          <span lang="en" className="text-xs font-extrabold text-zinc-100 uppercase tracking-wider truncate">
            {a.label}
          </span>
          {showLowSample && a.total < MIN_SAMPLE && <LowSampleBadge />}
        </span>
        <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap shrink-0">{a.total} işlem</span>
      </div>

      <div className="flex items-baseline justify-between gap-2">
        <span className={`text-xl font-bold tabular-nums leading-none ${tone(a.rr)}`}>
          {rsigned(a.rr)}
          <span className="text-label font-bold ml-0.5 opacity-70">R</span>
        </span>
        <span className="text-sm font-bold tabular-nums leading-none text-zinc-200 whitespace-nowrap">
          %{winRatePct(a).toFixed(0)} <span className="text-label font-bold text-zinc-500">WR</span>
        </span>
      </div>

      <RCurve points={a.curve} className={tone(a.rr)} />

      <div className="flex items-center justify-between gap-2 text-label text-zinc-500 whitespace-nowrap">
        <span className="truncate">
          Ort. <span className={`font-bold tabular-nums ${tone(avg)}`}>{formatR(avg)}</span>
        </span>
        <span className="tabular-nums shrink-0">Son: {lastTradeLabel(a.lastAt)}</span>
      </div>
    </button>
  );
});

export const AdvancedMetricsDashboard = React.memo(function AdvancedMetricsDashboard(props: DashboardProps) {
  // Laboratuvar görünümü gün / seans / parite kırılımlarını hiç hesaplamaz (yalnızca laboratuvarı çizer)
  if (props.part === 'lab') {
    return (
      <Suspense fallback={<PaneLoader minHeight={520} />}>
        <StrategyOptimizerHub trades={props.trades} onEdit={props.onEdit} />
      </Suspense>
    );
  }
  return <AdvancedMetricsDashboardInner {...props} />;
});
