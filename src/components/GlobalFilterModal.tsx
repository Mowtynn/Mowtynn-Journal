import React, { useMemo } from 'react';
import { X } from 'lucide-react';
import type { DefinitionTitles, Trade } from '../types';
import { caseInsensitiveEquals, DEFAULT_DEFINITION_TITLES, DEFAULT_TREND_TYPES } from '../constants/constants';
import { SESSIONS } from '../lib/sessions';
import { REASONS } from '../lib/market/reason';
import { reasonOf } from '../lib/market/stored';
import { countExtraFilters, DEFAULT_DATE_LIMIT, EMPTY_EXTRA_FILTERS, type ExtraTradeFilters } from '../lib/tradeFilters';
import { TurkishDatePicker } from './TurkishDatePicker';
import { Dialog, DialogHead } from './ui/Dialog';

/**
 * Filtreleme penceresi: formdaki girdiler ve fiyattan bulunan giriş sebebi, her biri bir satır. Seçim anında uygulanır; satırda hiçbir şey seçili değilse o
 * girdi filtrelenmez. Başlangıç Tarihi bir filtre değil ayardır: listeyi daraltmaz, istatistiklerin hangi günden başlayacağını
 * söyler; "Temizle" ona dokunmaz.
 */

interface GlobalFilterModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Hesap kapsamındaki işlemler (seçenekler tanımlara ek olarak kayıtlarda görülen değerlerden de gelir) */
  trades?: Trade[];
  /** Açık filtrelerle eşleşen işlem sayısı */
  matchCount?: number;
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
  /** İstatistiklerin başlangıç günü (YYYY-MM-DD); seçilmemişse boş */
  statsStart: string;
  onStatsStart: (day: string) => void;
  globalExtra?: ExtraTradeFilters;
  setGlobalExtra?: (v: ExtraTradeFilters) => void;
}

const DATES = [
  { value: DEFAULT_DATE_LIMIT, label: 'Tümü' },
  { value: '1w', label: '1 Hafta' },
  { value: '1m', label: '1 Ay' },
  { value: '3m', label: '3 Ay' },
  { value: '6m', label: '6 Ay' },
  { value: '1y', label: '1 Yıl' },
];
const TYPES = [{ value: 'LONG', label: 'Long' }, { value: 'SHORT', label: 'Short' }];
const STATUSES = [{ value: 'WIN', label: 'Kazanç' }, { value: 'LOSS', label: 'Kayıp' }, { value: 'BREAKEVEN', label: 'Breakeven' }];

const Row = ({ title, children, even = false }: { title: string; children: React.ReactNode; /** Telefonda seçenekler satırı eşit bölüşür */ even?: boolean }) => (
  <fieldset className="grid sm:grid-cols-[8.5rem_minmax(0,1fr)] gap-x-6 gap-y-2.5 items-start sm:items-baseline filter-row min-w-0">
    <legend className="float-left contents"><span className="text-sm text-zinc-400">{title}</span></legend>
    <div className={`flex flex-wrap gap-2 min-w-0 ${even ? 'max-sm:grid max-sm:grid-cols-6 max-sm:gap-1.5 max-sm:[&>*]:px-0 max-[349px]:grid-cols-3' : ''}`}>{children}</div>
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
  statsStart,
  onStatsStart,
  globalExtra = EMPTY_EXTRA_FILTERS,
  setGlobalExtra,
}) => {
  // Tanım listeleri + kayıtlarda görülen değerler
  const options = useMemo(() => {
    const merge = (base: string[], pick: (t: Trade) => string | undefined) => {
      const set = new Set(base);
      trades.forEach((t) => { const v = pick(t); if (v) set.add(v); });
      return [...set].map((v) => ({ value: v, label: v }));
    };
    return {
      assets: merge(assets || [], (t) => t.asset),
      sessions: merge([...SESSIONS], (t) => t.session),
      trends: merge(trendTypes || [], (t) => t.trend),
      // Fiyattan bulunan sebepler: yalnızca kayıtlarda görülenler
      reasons: (() => { const seen = new Set(trades.map(reasonOf)); return REASONS.filter((r) => seen.has(r)).map((v) => ({ value: v, label: v })); })(),
      incomplete: trades.filter((t) => t.quickEntry === true).length,
    };
  }, [trades, assets, trendTypes]);

  const reset = () => {
    setGlobalSelectedAssets([]);
    setGlobalSelectedSessions([]);
    setGlobalSelectedStatuses([]);
    setGlobalSelectedTypes([]);
    setGlobalSelectedTrendTypes?.([]);
    setGlobalDateLimit(DEFAULT_DATE_LIMIT);
    setGlobalExtra?.(EMPTY_EXTRA_FILTERS);
  };

  const active =
    globalSelectedAssets.length + globalSelectedSessions.length + globalSelectedStatuses.length + globalSelectedTypes.length + globalSelectedTrendTypes.length + (globalDateLimit !== DEFAULT_DATE_LIMIT ? 1 : 0) + countExtraFilters(globalExtra) > 0;

  return (
    <Dialog open={isOpen} onClose={onClose} label="Filtrele">
      <DialogHead title="Filtrele" onClose={onClose} />
      <div className="dlg-body py-1! divide-y divide-zinc-800/80 custom-scrollbar">
        <Row title="Zaman" even>
          {DATES.map((o) => (
            <button key={o.value} type="button" aria-pressed={globalDateLimit === o.value} onClick={() => setGlobalDateLimit(o.value)} className="chip">{o.label}</button>
          ))}
        </Row>
        <Row title="Başlangıç Tarihi">
          <TurkishDatePicker value={statsStart} onChange={onStatsStart} placeholder="Seçilmedi" className="w-44" />
          {statsStart && <button type="button" aria-label="Başlangıç Tarihini Kaldır" onClick={() => onStatsStart('')} className="btn-icon w-11 h-11"><X size={17} /></button>}
          <p className="flex-1 min-w-52 self-center sm:pl-2 text-label text-zinc-500">İstatistikler bu günden başlar. Liste ve takvim hepsini gösterir.</p>
        </Row>
        <Row title={definitionTitles.assets || 'Parite'}><Chips options={options.assets} selected={globalSelectedAssets} onChange={setGlobalSelectedAssets} /></Row>
        <Row title="Yön"><Chips options={TYPES} selected={globalSelectedTypes} onChange={setGlobalSelectedTypes} /></Row>
        <Row title={definitionTitles.trendTypes || 'İşlem Tipi'}><Chips options={options.trends} selected={globalSelectedTrendTypes} onChange={(v) => setGlobalSelectedTrendTypes?.(v)} /></Row>
        {(options.reasons.length > 0 || globalExtra.reasons.length > 0) && (
          <Row title="Giriş Sebebi"><Chips options={options.reasons} selected={globalExtra.reasons} onChange={(reasons) => setGlobalExtra?.({ ...globalExtra, reasons })} /></Row>
        )}
        <Row title={definitionTitles.sessions || 'Session'}><Chips options={options.sessions} selected={globalSelectedSessions} onChange={setGlobalSelectedSessions} /></Row>
        <Row title="Sonuç"><Chips options={STATUSES} selected={globalSelectedStatuses} onChange={setGlobalSelectedStatuses} /></Row>
        {(options.incomplete > 0 || globalExtra.onlyIncomplete) && (
          <Row title="Hızlı Kayıt">
            <button type="button" aria-pressed={globalExtra.onlyIncomplete} onClick={() => setGlobalExtra?.({ ...globalExtra, onlyIncomplete: !globalExtra.onlyIncomplete })} className="chip">
              Yalnızca Eksik Olanlar <span className="text-zinc-500">{options.incomplete}</span>
            </button>
          </Row>
        )}
      </div>
      <div className="dlg-foot">
        <span className="text-sm text-zinc-400 tabular-nums">{active ? `${matchCount ?? 0} / ${trades.length} İşlem` : `${trades.length} İşlem`}</span>
        <div className="flex gap-2.5">
          {active && <button type="button" onClick={reset} className="btn-secondary">Temizle</button>}
          <button type="button" onClick={onClose} className="btn-primary">Tamam</button>
        </div>
      </div>
    </Dialog>
  );
});

GlobalFilterModal.displayName = 'GlobalFilterModal';
