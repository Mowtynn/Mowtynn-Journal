import { MODAL_BACKDROP, MODAL_PANEL } from '../lib/motion';
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Filter, RotateCcw, X } from 'lucide-react';
import {
  DEFAULT_TREND_TYPES,
  DEFAULT_DEFINITION_TITLES,
} from '../constants/constants';
import { ASIA_RANGE_FORM_TYPES, DefinitionTitles } from '../types';
import { DEFAULT_DATE_LIMIT, EMPTY_EXTRA_FILTERS, countExtraFilters, FILTER_DIMENSIONS, type ExtraTradeFilters, type FilterDimension } from '../lib/tradeFilters';
import { dimensionLabel, dimensionValue, UNSPECIFIED } from '../lib/setupScorecard';
import { PREV_TRADE_BUCKETS, hourBucketOrder } from '../lib/asiaAnalytics';
import { trAheadOfNy, WEEKDAY_NAMES_TR } from '../lib/tradingTime';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { PillMultiSelect, StatusMultiSelect, TypeMultiSelect, FilterField, FilterChip, FilterChipRow } from './filters/FilterControls';

/** Gün filtresi seçenekleri Pazartesi'den başlar */
const WEEKDAY_ORDER = [...WEEKDAY_NAMES_TR.slice(1), WEEKDAY_NAMES_TR[0]];
/** Düğmede kısa gün adı (Pzt, Sal …): beş gün tek satıra sığar */
const SHORT_DAY: Record<string, string> = { Pazartesi: 'Pzt', Salı: 'Sal', Çarşamba: 'Çar', Perşembe: 'Per', Cuma: 'Cum', Cumartesi: 'Cmt', Pazar: 'Paz' };
const shortDay = (v: string) => SHORT_DAY[v] ?? v;

interface GlobalFilterModalProps {
  isOpen: boolean;
  onClose: () => void;
  trades?: any[];
  /** Seçili filtrelerle eşleşen işlem sayısı (filtreler anında uygulanır) */
  matchCount?: number;
  // Options
  sessions: string[];
  assets: string[];
  trendTypes?: string[];
  definitionTitles?: DefinitionTitles;
  // Selected
  globalSelectedAssets: string[];
  setGlobalSelectedAssets: (v: string[]) => void;
  globalSelectedSessions: string[];
  setGlobalSelectedSessions: (v: string[]) => void;
  globalSelectedStatuses: string[];
  setGlobalSelectedStatuses: (v: string[]) => void;
  globalSelectedTypes: string[];
  setGlobalSelectedTypes: (v: string[]) => void;
  globalSelectedTrendTypes?: string[];
  setGlobalSelectedTrendTypes?: (v: string[]) => void;
  globalDateLimit: string;
  setGlobalDateLimit: (v: string) => void;
  // Sonradan eklenen alanlar
  globalExtra?: ExtraTradeFilters;
  setGlobalExtra?: (v: ExtraTradeFilters) => void;
}


export const GlobalFilterModal: React.FC<GlobalFilterModalProps> = React.memo(({
  isOpen,
  onClose,
  trades = [],
  matchCount,
  sessions,
  assets,
  trendTypes = DEFAULT_TREND_TYPES,
  definitionTitles = DEFAULT_DEFINITION_TITLES,
  globalSelectedAssets, setGlobalSelectedAssets,
  globalSelectedSessions, setGlobalSelectedSessions,
  globalSelectedStatuses, setGlobalSelectedStatuses,
  globalSelectedTypes, setGlobalSelectedTypes,
  globalSelectedTrendTypes = [], setGlobalSelectedTrendTypes,
  globalDateLimit, setGlobalDateLimit,
  globalExtra = EMPTY_EXTRA_FILTERS,
  setGlobalExtra,
}) => {
  const patchExtra = (p: Partial<ExtraTradeFilters>) => setGlobalExtra?.({ ...globalExtra, ...p });
  useBodyScrollLock(isOpen);
  // Seçenekler pencereyle birlikte hazır gelir: sonradan eklenseydi pencere açılırken boyu değişirdi.
  // Kapalıyken hesap yapılmaz.
  const ready = isOpen;

  // Dynamic extraction of unique options from both definitions and actual trade data
  const dynamicAssets = React.useMemo(() => {
    if (!ready) return assets || [];
    const set = new Set(assets || []);
    trades.forEach(t => { if (t.asset) set.add(t.asset); });
    return Array.from(set);
  }, [ready, assets, trades]);


  const dynamicSessions = React.useMemo(() => {
    if (!ready) return sessions || [];
    const set = new Set(sessions || []);
    trades.forEach(t => { if (t.session) set.add(t.session); });
    return Array.from(set);
  }, [ready, sessions, trades]);

  const dynamicTrendTypes = React.useMemo(() => {
    if (!ready) return trendTypes || [];
    const set = new Set(trendTypes || []);
    trades.forEach(t => { if (t.trend) set.add(t.trend); });
    return Array.from(set);
  }, [ready, trendTypes, trades]);

  // Türetilmiş boyut filtrelerinin seçenekleri: işlemlerde görülen değerler, kendi doğal sıralarıyla
  const dimOptions = React.useMemo(() => {
    const out = {} as Record<FilterDimension, string[]>;
    const orderBy = (list: readonly string[]) => (a: string, b: string) => list.indexOf(a) - list.indexOf(b);
    FILTER_DIMENSIONS.forEach((d) => {
      const set = new Set<string>();
      if (ready) {
        trades.forEach((t) => {
          const v = dimensionValue(t, d);
          if (v !== UNSPECIFIED) set.add(v);
        });
      }
      const vals = [...set];
      if (d === 'entryHour1h') vals.sort((a, b) => hourBucketOrder(a) - hourBucketOrder(b));
      else if (d === 'prevTrade') vals.sort(orderBy(PREV_TRADE_BUCKETS));
      else if (d === 'weekday') vals.sort(orderBy(WEEKDAY_ORDER));
      else vals.sort((a, b) => a.localeCompare(b, 'tr'));
      out[d] = vals;
    });
    return out;
  }, [ready, trades]);
  const patchDim = (d: FilterDimension, vals: string[]) => patchExtra({ dims: { ...(globalExtra.dims || {}), [d]: vals } });

  // Asia Range (eski kayıtlı filtre) ve tamamlanmamış hızlı kayıtlar
  const extraOptions = React.useMemo(() => ({
    // "Swept" formdan kaldırıldı: yalnızca eski kayıtlarda varsa seçenek olarak görünür
    asiaRanges: [...ASIA_RANGE_FORM_TYPES, ...(ready && trades.some((t) => t.asiaRange === 'Swept') ? ['Swept'] : [])] as string[],
    incomplete: ready ? trades.filter((t) => t.quickEntry === true).length : 0,
  }), [ready, trades]);

  const handleReset = () => {
    setGlobalSelectedAssets([]);
    setGlobalSelectedSessions([]);
    setGlobalSelectedStatuses([]);
    setGlobalSelectedTypes([]);
    setGlobalSelectedTrendTypes?.([]);
    setGlobalDateLimit(DEFAULT_DATE_LIMIT);
    setGlobalExtra?.(EMPTY_EXTRA_FILTERS);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const activeFilterCount = 
    globalSelectedAssets.length + 
    globalSelectedSessions.length + 
    globalSelectedStatuses.length + 
    globalSelectedTypes.length + 
    (globalSelectedTrendTypes?.length || 0) + 
    (globalDateLimit !== DEFAULT_DATE_LIMIT ? 1 : 0) +
    countExtraFilters(globalExtra);

  const dateOptions = [
    { value: 'all', label: 'Tümü' },
    { value: '1w', label: '1 Hafta' },
    { value: '1m', label: '1 Ay' },
    { value: '3m', label: '3 Ay' },
    { value: '6m', label: '6 Ay' },
    { value: '1y', label: '1 Yıl' },
  ];

  /** İşlemden türetilen alan (Giriş Saati, Günün İşlemi, Gün İçi Önceki İşlem, Gün) */
  const dimField = (d: FilterDimension) => {
    const sel = globalExtra.dims?.[d] || [];
    // Hiç değeri olmayan alan (ör. giriş saati girilmiş işlem yok) boş yer tutmaz; açık filtre varsa görünür
    if (!dimOptions[d].length && !sel.length) return null;
    return (
      <FilterField key={d} title={dimensionLabel(d)} active={sel.length > 0} hint={d === 'entryHour1h' ? `New York saati; Türkiye ${trAheadOfNy()} saat ileride.` : undefined}>
        <PillMultiSelect options={dimOptions[d]} selectedValues={sel} onChange={(vals) => patchDim(d, vals)} labelOf={d === 'weekday' ? shortDay : undefined} />
      </FilterField>
    );
  };

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="global-filter-backdrop"
          {...MODAL_BACKDROP}
          className="fixed inset-0 modal-layer modal-dim  z-[1500] flex justify-center items-center p-3 sm:p-4 overflow-y-auto"
          onClick={onClose}
        >
          <motion.div
            key="global-filter-content"
            {...MODAL_PANEL}
            onClick={(e) => e.stopPropagation()}
            id="global-filter-popup"
            aria-label="Filtre Menüsü"
            className="bg-zinc-900 border border-zinc-700/50 rounded-2xl w-full max-w-2xl lg:max-w-4xl max-h-[calc(100dvh-var(--nav-h)-1.5rem)] overflow-hidden flex flex-col relative shadow-2xl my-auto"
          >
            {/* Header */}
            <div className="modal-header">
              <h2 className="heading-1 flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                  <Filter size={16} />
                </div>
                Filtre Menüsü
              </h2>
              <button aria-label="Kapat" type="button" onClick={onClose} className="btn-icon">
                <X size={16} />
              </button>
            </div>

            {/* Alanlar: seçenekler hep açık. Geniş ekranda iki sütun (kaydırmasız sığar), telefonda tek sütun.
                Solda işlemin kendisi, sağda zamanı. */}
            <div className="p-4 sm:p-5 flex-1 min-h-0 overflow-y-auto custom-scrollbar grid gap-x-8 gap-y-4 lg:grid-cols-2 content-start">
              <div className="flex flex-col gap-4 min-w-0">
                <FilterField title="Zaman Aralığı" active={globalDateLimit !== DEFAULT_DATE_LIMIT}>
                  <FilterChipRow>
                    {dateOptions.map((option) => (
                      <FilterChip key={option.value} check={false} tone={option.value === 'all' ? 'neutral' : 'brand'} active={globalDateLimit === option.value} onClick={() => setGlobalDateLimit(option.value)}>
                        {option.label}
                      </FilterChip>
                    ))}
                  </FilterChipRow>
                </FilterField>

                {dimField('weekday')}

                <FilterField title={definitionTitles.assets || 'Parite'} active={globalSelectedAssets.length > 0}>
                  <PillMultiSelect options={dynamicAssets} selectedValues={globalSelectedAssets} onChange={setGlobalSelectedAssets} />
                </FilterField>

                <FilterField title="İşlem Yönü" active={globalSelectedTypes.length > 0}>
                  <TypeMultiSelect selectedValues={globalSelectedTypes} onChange={setGlobalSelectedTypes} />
                </FilterField>

                <FilterField title={definitionTitles.trendTypes || 'İşlem Tipi'} active={globalSelectedTrendTypes.length > 0}>
                  <PillMultiSelect options={dynamicTrendTypes} selectedValues={globalSelectedTrendTypes} onChange={(vals) => setGlobalSelectedTrendTypes?.(vals)} />
                </FilterField>

                <FilterField title="İşlem Sonucu" active={globalSelectedStatuses.length > 0}>
                  <StatusMultiSelect selectedValues={globalSelectedStatuses} onChange={setGlobalSelectedStatuses} />
                </FilterField>

                {/* Asia Range: formdan kalktı; yalnızca eski bir kayıtlı filtre açık kaldıysa kapatılabilsin diye görünür */}
                {globalExtra.asiaRanges.length > 0 && (
                  <FilterField title={definitionTitles.asiaRange || 'Asia Range'} active>
                    <PillMultiSelect options={extraOptions.asiaRanges} selectedValues={globalExtra.asiaRanges} onChange={(vals) => patchExtra({ asiaRanges: vals })} />
                  </FilterField>
                )}
              </div>

              <div className="flex flex-col gap-4 min-w-0">
                <FilterField title={definitionTitles.sessions || 'Session'} active={globalSelectedSessions.length > 0}>
                  <PillMultiSelect options={dynamicSessions} selectedValues={globalSelectedSessions} onChange={setGlobalSelectedSessions} />
                </FilterField>

                {FILTER_DIMENSIONS.filter((d) => d !== 'weekday').map(dimField)}

                {(extraOptions.incomplete > 0 || globalExtra.onlyIncomplete) && (
                  <FilterField title="Hızlı Kayıt" active={globalExtra.onlyIncomplete}>
                    <FilterChipRow>
                      <FilterChip tone="neutral" check={false} active={!globalExtra.onlyIncomplete} onClick={() => patchExtra({ onlyIncomplete: false })}>
                        Tümü
                      </FilterChip>
                      <FilterChip active={globalExtra.onlyIncomplete} onClick={() => patchExtra({ onlyIncomplete: true })}>
                        {`Tamamlanmamış (${extraOptions.incomplete})`}
                      </FilterChip>
                    </FilterChipRow>
                  </FilterField>
                )}
              </div>
            </div>

            {/* Footer: filtreler seçildikçe anında uygulanır; düğme yalnızca pencereyi kapatır */}
            <div className="px-5 py-3 border-t border-zinc-800 flex items-center justify-between gap-3">
              <p className="text-label text-zinc-400 min-w-0">
                {activeFilterCount > 0 ? <b className="text-blue-300 font-semibold">{activeFilterCount} filtre açık</b> : 'Filtre yok'}
                {typeof matchCount === 'number' && <span className="tabular-nums"> · {matchCount} işlem</span>}
              </p>
              <div className="flex items-center gap-2.5 shrink-0">
                {activeFilterCount > 0 && (
                  <button type="button" onClick={handleReset} className="btn-secondary">
                    <RotateCcw size={13} />
                    Temizle
                  </button>
                )}
                <button type="button" onClick={onClose} className="btn-primary">
                  Tamam
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
});
