import React, { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import type { DefinitionTitles, Trade } from '../types';
import { caseInsensitiveEquals, DEFAULT_DEFINITION_TITLES, DEFAULT_TREND_TYPES } from '../constants/constants';
import { MODAL_BACKDROP, MODAL_PANEL } from '../lib/motion';
import { countExtraFilters, DEFAULT_DATE_LIMIT, EMPTY_EXTRA_FILTERS, type ExtraTradeFilters } from '../lib/tradeFilters';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

/**
 * Filtreleme penceresi: formdaki girdiler, her biri bir satır. Seçim anında uygulanır; satırda hiçbir şey seçili değilse o
 * girdi filtrelenmez.
 */

interface GlobalFilterModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Hesap kapsamındaki işlemler (seçenekler tanımlara ek olarak kayıtlarda görülen değerlerden de gelir) */
  trades?: Trade[];
  /** Açık filtrelerle eşleşen işlem sayısı */
  matchCount?: number;
  sessions: string[];
  assets: string[];
  trendTypes?: string[];
  definitionTitles?: DefinitionTitles;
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
  globalExtra?: ExtraTradeFilters;
  setGlobalExtra?: (v: ExtraTradeFilters) => void;
}

const DATES = [
  { value: DEFAULT_DATE_LIMIT, label: 'Tümü' },
  { value: '1w', label: '1 hafta' },
  { value: '1m', label: '1 ay' },
  { value: '3m', label: '3 ay' },
  { value: '6m', label: '6 ay' },
  { value: '1y', label: '1 yıl' },
];
const TYPES = [{ value: 'LONG', label: 'Long' }, { value: 'SHORT', label: 'Short' }];
const STATUSES = [{ value: 'WIN', label: 'Kazanç' }, { value: 'LOSS', label: 'Kayıp' }, { value: 'BREAKEVEN', label: 'Başabaş' }];

const Row = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <fieldset className="grid sm:grid-cols-[8.5rem_minmax(0,1fr)] gap-x-6 gap-y-2.5 items-start py-4 min-w-0">
    <legend className="float-left contents"><span className="text-sm text-zinc-400 sm:leading-9">{title}</span></legend>
    <div className="flex flex-wrap gap-2 min-w-0">{children}</div>
  </fieldset>
);

const toggleIn = (list: string[], v: string) => (list.some((x) => caseInsensitiveEquals(x, v)) ? list.filter((x) => !caseInsensitiveEquals(x, v)) : [...list, v]);

/** Çoklu seçim: seçim yoksa o girdi filtrelenmez */
const Chips = ({ options, selected, onChange }: { options: { value: string; label: string }[]; selected: string[]; onChange: (v: string[]) => void }) => (
  <>
    {options.map((o) => (
      <button key={o.value} type="button" lang="en" aria-pressed={selected.some((v) => caseInsensitiveEquals(v, o.value))} onClick={() => onChange(toggleIn(selected, o.value))} className="chip">
        {o.label}
      </button>
    ))}
  </>
);

export const GlobalFilterModal: React.FC<GlobalFilterModalProps> = React.memo(({
  isOpen,
  onClose,
  trades = [],
  matchCount,
  sessions,
  assets,
  trendTypes = DEFAULT_TREND_TYPES,
  definitionTitles = DEFAULT_DEFINITION_TITLES,
  globalSelectedAssets,
  setGlobalSelectedAssets,
  globalSelectedSessions,
  setGlobalSelectedSessions,
  globalSelectedStatuses,
  setGlobalSelectedStatuses,
  globalSelectedTypes,
  setGlobalSelectedTypes,
  globalSelectedTrendTypes = [],
  setGlobalSelectedTrendTypes,
  globalDateLimit,
  setGlobalDateLimit,
  globalExtra = EMPTY_EXTRA_FILTERS,
  setGlobalExtra,
}) => {
  useBodyScrollLock(isOpen);
  // Tanım listeleri + kayıtlarda görülen değerler (kapalıyken hesap yapılmaz)
  const options = useMemo(() => {
    const merge = (base: string[], pick: (t: Trade) => string | undefined) => {
      const set = new Set(base);
      if (isOpen) trades.forEach((t) => { const v = pick(t); if (v) set.add(v); });
      return [...set].map((v) => ({ value: v, label: v }));
    };
    return {
      assets: merge(assets || [], (t) => t.asset),
      sessions: merge(sessions || [], (t) => t.session),
      trends: merge(trendTypes || [], (t) => t.trend),
      incomplete: isOpen ? trades.filter((t) => t.quickEntry === true).length : 0,
    };
  }, [isOpen, trades, assets, sessions, trendTypes]);

  const reset = () => {
    setGlobalSelectedAssets([]);
    setGlobalSelectedSessions([]);
    setGlobalSelectedStatuses([]);
    setGlobalSelectedTypes([]);
    setGlobalSelectedTrendTypes?.([]);
    setGlobalDateLimit(DEFAULT_DATE_LIMIT);
    setGlobalExtra?.(EMPTY_EXTRA_FILTERS);
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const active =
    globalSelectedAssets.length + globalSelectedSessions.length + globalSelectedStatuses.length + globalSelectedTypes.length + globalSelectedTrendTypes.length + (globalDateLimit !== DEFAULT_DATE_LIMIT ? 1 : 0) + countExtraFilters(globalExtra) > 0;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div key="global-filter-backdrop" {...MODAL_BACKDROP} className="fixed inset-0 modal-layer modal-dim z-[1500] flex justify-center items-center p-3 sm:p-4 overflow-y-auto" onClick={onClose}>
          <motion.div key="global-filter-content" {...MODAL_PANEL} onClick={(e) => e.stopPropagation()} id="global-filter-popup" aria-label="Filtrele" className="bg-zinc-900 border border-zinc-700/70 rounded-2xl w-full max-w-2xl max-h-[calc(100dvh-var(--nav-h)-1.5rem)] overflow-hidden flex flex-col shadow-2xl my-auto">
            <div className="modal-header">
              <h2 className="heading-1">Filtrele</h2>
              <button aria-label="Kapat" type="button" onClick={onClose} className="btn-icon -mr-2"><X size={18} /></button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 sm:px-6 py-1 divide-y divide-zinc-800/80">
              <Row title="Zaman">
                {DATES.map((o) => (
                  <button key={o.value} type="button" aria-pressed={globalDateLimit === o.value} onClick={() => setGlobalDateLimit(o.value)} className="chip">{o.label}</button>
                ))}
              </Row>
              <Row title={definitionTitles.assets || 'Parite'}><Chips options={options.assets} selected={globalSelectedAssets} onChange={setGlobalSelectedAssets} /></Row>
              <Row title="Yön"><Chips options={TYPES} selected={globalSelectedTypes} onChange={setGlobalSelectedTypes} /></Row>
              <Row title={definitionTitles.trendTypes || 'İşlem tipi'}><Chips options={options.trends} selected={globalSelectedTrendTypes} onChange={(v) => setGlobalSelectedTrendTypes?.(v)} /></Row>
              <Row title={definitionTitles.sessions || 'Session'}><Chips options={options.sessions} selected={globalSelectedSessions} onChange={setGlobalSelectedSessions} /></Row>
              <Row title="Sonuç"><Chips options={STATUSES} selected={globalSelectedStatuses} onChange={setGlobalSelectedStatuses} /></Row>
              {(options.incomplete > 0 || globalExtra.onlyIncomplete) && (
                <Row title="Hızlı kayıt">
                  <button type="button" aria-pressed={globalExtra.onlyIncomplete} onClick={() => setGlobalExtra?.({ ...globalExtra, onlyIncomplete: !globalExtra.onlyIncomplete })} className="chip">
                    Yalnızca eksik olanlar <span className="text-zinc-500 tabular-nums">{options.incomplete}</span>
                  </button>
                </Row>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 px-5 sm:px-6 py-4 border-t border-zinc-800">
              <span className="text-sm text-zinc-400 tabular-nums">{active ? `${matchCount ?? 0} / ${trades.length} işlem` : `${trades.length} işlem`}</span>
              <div className="flex gap-2.5">
                {active && <button type="button" onClick={reset} className="btn-secondary">Temizle</button>}
                <button type="button" onClick={onClose} className="btn-primary">Tamam</button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
});

GlobalFilterModal.displayName = 'GlobalFilterModal';
