import React, { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { ArrowDownWideNarrow, Filter, NotebookPen, Plus, RotateCcw, Search, SearchX } from 'lucide-react';
import { Trade, TradeFilter, DefinitionTitles } from '../types';
import { DEFAULT_DEFINITION_TITLES, caseInsensitiveMatch, getTradeAccountName } from '../constants/constants';
import { PrintReportModal } from './report/PrintReportModal';
import { TurkishDatePicker } from './TurkishDatePicker';
import { TradeTable } from './tradeList/TradeTable';
import { TradeExportMenu } from './tradeList/TradeExportMenu';
import { Collapse } from './ui/Collapse';
import { EmptyState } from './ui/EmptyState';
import { useListMotion } from '../hooks/useListMotion';
import { usePaneMotion } from '../hooks/usePaneMotion';
import { entryRank, nyDateKey } from '../lib/tradingTime';
import { prefetchChart } from '../lib/chartLink';
import { byEntryTime, tradeConfirmations } from '../lib/tradeModel';
import { partsOf, recordsOf } from '../lib/ideas';
import { trendOf } from '../lib/market/stored';
import { byCreatedDesc } from '../lib/recordStore';
import { summarizeDays } from '../lib/dayContext';
import { useStatsStart } from '../lib/allTradesContext';
import { startMark, statsStartTitle } from '../lib/statsStart';

const TR_COLLATOR = new Intl.Collator('tr', { sensitivity: 'base' });
/** Giriş saatine göre sıra, piyasa gününün akışıyla (ASIA → LON → NY); saati girilmemiş işlem her iki yönde de en sonda */
const byEntryClock = (a: Trade, b: Trade, asc: boolean) => {
  const ra = entryRank(a.entryNy);
  const rb = entryRank(b.entryNy);
  if (ra === null || rb === null) return ra === rb ? 0 : ra === null ? 1 : -1;
  return asc ? ra - rb : rb - ra;
};

/** Panelde görünen sıralamalar; geniş ekranda sütun başlıkları da sıralar */
const SORTS: { id: TradeFilter['sortBy']; label: string }[] = [
  { id: 'dateDes', label: 'En Yeni' },
  { id: 'dateAsc', label: 'En Eski' },
  { id: 'rrDes', label: 'En Yüksek R' },
  { id: 'rrAsc', label: 'En Düşük R' },
];

const PAGE_SIZE = 30;
const DAY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
/** "2026-12-01" → "1 Ara 2026" (rapor ve dışa aktarma aralığı) */
const dayText = (key: string) => {
  const [y, m, d] = key.slice(0, 10).split('-').map(Number);
  return DAY.format(new Date(y, m - 1, d));
};
/** Seçili tarih aralığı: tek ucu boşsa "… sonrası" / "… öncesi" */
const rangeLabel = (start?: string, end?: string) =>
  start && end ? (start === end ? dayText(start) : `${dayText(start)} – ${dayText(end)}`) : start ? `${dayText(start)} ve Sonrası` : end ? `${dayText(end)} ve Öncesi` : '';
/** Bu kadar işleme kadar arama ve sıralama gerekmez: liste zaten tek bakışta görünür */
const TOOLS_FROM = 8;

/** Sıralama; eşitlikte yeni işlem önce */
function compareBy(sortBy: TradeFilter['sortBy']): (a: Trade, b: Trade) => number {
  switch (sortBy) {
    case 'dateAsc':
      return byEntryTime;
    case 'assetAsc':
      return (a, b) => TR_COLLATOR.compare(a.asset, b.asset) || byCreatedDesc(a, b);
    case 'assetDes':
      return (a, b) => TR_COLLATOR.compare(b.asset, a.asset) || byCreatedDesc(a, b);
    case 'typeAsc':
      return (a, b) => TR_COLLATOR.compare(a.type, b.type) || byCreatedDesc(a, b);
    case 'typeDes':
      return (a, b) => TR_COLLATOR.compare(b.type, a.type) || byCreatedDesc(a, b);
    case 'rrAsc':
      return (a, b) => (a.rr || 0) - (b.rr || 0) || byCreatedDesc(a, b);
    case 'rrDes':
      return (a, b) => (b.rr || 0) - (a.rr || 0) || byCreatedDesc(a, b);
    // Giriş saati: boşlar en sonda
    case 'timeAsc':
    case 'timeDes':
      return (a, b) => byEntryClock(a, b, sortBy === 'timeAsc') || byCreatedDesc(a, b);
    default:
      return byCreatedDesc;
  }
}

interface TradeListProps {
  /** Süzülmüş işlemler (lib/ideas): riski bölünmüş işlem bir kez sayılır, satırlarda bütün girişleri görünür */
  trades: Trade[];
  onEdit: (trade: Trade) => void;
  onDelete: (id: string) => void;
  onViewDetails: (trade: Trade, list?: Trade[]) => void;
  /** Yeni işlem formunu açar (telefonda alt çubuktaki artı) */
  onAdd?: () => void;
  /** Filtreleme penceresi ve açık filtre sayısı */
  onOpenFilters?: () => void;
  filterCount?: number;
  /** Kayıt var ama filtre hepsini eliyor: boş liste "henüz işlem yok" demesin */
  filteredOut?: boolean;
  /** Açık filtrelerin metni (rapor başlığında geçer) */
  filterText?: string;
  /** Az önce kaydedilen işlem (satırı kısa süre vurgulanır) */
  freshId?: string | null;
  definitionTitles?: DefinitionTitles;
}

const TradeList = React.memo(function TradeList({
  trades,
  onEdit,
  onDelete,
  onViewDetails,
  onAdd,
  onOpenFilters,
  filterCount = 0,
  filteredOut = false,
  filterText = '',
  freshId = null,
  definitionTitles = DEFAULT_DEFINITION_TITLES,
}: TradeListProps) {
  // Liste yalnızca kendine özgü süzgeçleri tutar (arama, sıralama, tarih aralığı); diğerleri Filtreleme penceresinde
  const [filter, setFilter] = useState<TradeFilter>({ search: '', sortBy: 'dateDes', startDate: '', endDate: '' });
  const [sortOpen, setSortOpen] = useState(false);
  const sortActive = !!filter.startDate || !!filter.endDate || filter.sortBy !== 'dateDes';
  const [report, setReport] = useState<{ open: boolean; trades: Trade[]; title: string; dateRangeText: string }>({ open: false, trades: [], title: '', dateRangeText: '' });
  const openReport = useCallback((r: { title: string; dateRangeText: string; trades: Trade[] }) => setReport({ open: true, ...r }), []);

  const sectionRef = useRef<HTMLElement>(null);
  const [currentPage, setCurrentPage] = useState(1);

  // Arama, tarih aralığı ve sıralama. Bölünmüş işlemin girişlerinden biri aramaya uyuyorsa hepsi görünür
  const found = useMemo(() => {
    // Tarih aralığı işlem gününe göre (YYYY-MM-DD karşılaştırması)
    const startKey = filter.startDate;
    const endKey = filter.endDate;
    const matches = (trade: Trade) =>
      caseInsensitiveMatch(trade.asset, filter.search) ||
      caseInsensitiveMatch(trade.notes, filter.search) ||
      caseInsensitiveMatch(trade.session, filter.search) ||
      caseInsensitiveMatch(getTradeAccountName(trade), filter.search) ||
      caseInsensitiveMatch(trade.entryNy, filter.search) ||
      caseInsensitiveMatch(trendOf(trade), filter.search) ||
      // Formdan kalkan alanlar: eski kayıtlarda duruyor ve işlem detayında görünüyor, aranabilir kalır
      caseInsensitiveMatch(trade.asiaRange, filter.search) ||
      caseInsensitiveMatch(trade.level, filter.search) ||
      caseInsensitiveMatch(trade.target, filter.search) ||
      tradeConfirmations(trade).some((c) => caseInsensitiveMatch(c, filter.search));

    return trades
      .filter((trade) => {
        if (startKey || endKey) {
          const k = nyDateKey(trade.createdAt);
          if (startKey && k < startKey) return false;
          if (endKey && k > endKey) return false;
        }
        return !filter.search || partsOf(trade).some((p) => matches(p.trade));
      })
      .sort(compareBy(filter.sortBy));
  }, [trades, filter]);
  /** Satırlar: işlemlerin girişleri */
  const filteredTrades = useMemo(() => recordsOf(found).sort(compareBy(filter.sortBy)), [found, filter.sortBy]);
  const split = filteredTrades.length > found.length;

  const maxPage = Math.max(1, Math.ceil(filteredTrades.length / PAGE_SIZE));
  const effectivePage = Math.min(Math.max(1, currentPage), maxPage);

  useEffect(() => {
    if (currentPage > maxPage) {
      setCurrentPage(maxPage);
    }
  }, [currentPage, maxPage]);

  // Detayda ← / → gezinme için görünen (filtrelenmiş + sıralı) liste de iletilir
  const handleViewDetails = useCallback((t: Trade) => onViewDetails(t, filteredTrades), [onViewDetails, filteredTrades]);

  const paginatedTrades = useMemo(() => {
    const start = (effectivePage - 1) * PAGE_SIZE;
    return filteredTrades.slice(start, start + PAGE_SIZE);
  }, [filteredTrades, effectivePage]);

  // Sayfa değişince liste yumuşakça belirir; silinen / eklenen işlemde kalan satırlar yeni yerine kayar
  const listRef = usePaneMotion(effectivePage, { slide: 0 });
  const rowIds = useMemo(() => paginatedTrades.map((t) => t.id), [paginatedTrades]);
  useListMotion(listRef, rowIds);

  // Tarihe göre sıralıyken aynı günün satırları tarihi bir kez yazar; günün toplamı süzülmüş listenin tamamından
  const dateSorted = filter.sortBy === 'dateDes' || filter.sortBy === 'dateAsc';
  const days = useMemo(() => (dateSorted ? summarizeDays(found) : null), [dateSorted, found]);

  // İstatistiklerin başladığı yere ince bir ayraç konur
  const { day: statsStart } = useStatsStart();
  const mark = useMemo(() => {
    const id = dateSorted ? startMark(filteredTrades, statsStart) : null;
    return id ? { id, text: statsStartTitle(statsStart) } : null;
  }, [filteredTrades, dateSorted, statsStart]);

  const handleDeleteRow = useCallback((t: Trade) => onDelete(t.id), [onDelete]);

  // Sayfadaki ilk iki işlemin grafiği tarayıcı boşta kalınca hazırlanır (en sık açılanlar en yeni işlemler)
  const warmKey = paginatedTrades.slice(0, 2).map((t) => t.screenshot || '').join('|');
  useEffect(() => {
    if (!warmKey.replace(/\|/g, '')) return;
    const links = warmKey.split('|');
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    const run = () => links.forEach((l) => prefetchChart(l));
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(run, { timeout: 4000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(run, 1500);
    return () => window.clearTimeout(t);
  }, [warmKey]);

  const handleFilterChange = useCallback((newFilter: TradeFilter) => {
    setFilter(newFilter);
    setCurrentPage(1);
  }, []);

  // Sayfa değişince listenin başı görünür (düğmeler en altta; yeni sayfanın ortasından başlamasın)
  const toTopRef = useRef(false);
  const goToPage = (page: number) => {
    toTopRef.current = true;
    setCurrentPage(page);
  };
  useLayoutEffect(() => {
    if (!toTopRef.current) return;
    toTopRef.current = false;
    sectionRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [effectivePage]);

  const handleSort = useCallback((sortBy: TradeFilter['sortBy']) => {
    setFilter((f) => ({ ...f, sortBy }));
    setCurrentPage(1);
  }, []);
  const tools = trades.length >= TOOLS_FROM || !!filter.search || sortActive;
  // Hiç işlem yokken başlıkta düğme durmaz: tek eylem ortadaki "İşlem ekle"
  const blank = !trades.length && !filterCount;

  return (
    <section ref={sectionRef} id="trades-history-section" className="card flex flex-col scroll-mt-20" aria-label="İşlemler">
      <div className="card-head flex-wrap">
        <h2 className="heading-1 flex items-baseline gap-2.5">
          İşlemler
          <span className="text-sm font-normal text-zinc-500 tabular-nums">{found.length === trades.length ? trades.length : `${found.length} / ${trades.length}`}{split && ` İşlem, ${filteredTrades.length} Giriş`}</span>
        </h2>
        <div className="flex items-center gap-1.5 max-sm:contents">
          {tools && (
            <label className="relative max-sm:order-last max-sm:w-full sm:w-56 sm:mr-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" size={15} aria-hidden />
              <input
                id="trade-search"
                type="text"
                placeholder="Parite ya da Not Ara"
                aria-label="İşlem Ara"
                value={filter.search}
                onChange={(e) => handleFilterChange({ ...filter, search: e.target.value })}
                className="field h-10 pl-10"
              />
            </label>
          )}
          <div className="flex items-center gap-1 max-sm:-mr-2.5">
            {onOpenFilters && !blank && (
              <button type="button" onClick={onOpenFilters} aria-label="Filtrele" className={`btn-icon w-10 h-10 relative ${filterCount ? 'text-amber-300' : ''}`}>
                <Filter size={17} />
                {filterCount > 0 && <span className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-amber-300" />}
              </button>
            )}
            {tools && (
              <button
                type="button"
                aria-label="Sıralama ve Tarih Aralığı"
                aria-expanded={sortOpen}
                onClick={() => setSortOpen((o) => !o)}
                className={`btn-icon w-10 h-10 relative ${sortOpen || sortActive ? 'text-blue-300' : ''}`}
              >
                <ArrowDownWideNarrow size={18} />
                {sortActive && <span className="absolute top-2 right-2 w-1.5 h-1.5 rounded-full bg-blue-400" />}
              </button>
            )}
            {trades.length > 0 && (
              <TradeExportMenu
                trades={trades}
                visible={found}
                rangeText={rangeLabel(filter.startDate, filter.endDate)}
                filterText={filterText}
                definitionTitles={definitionTitles}
                onReport={openReport}
              />
            )}
          </div>
          {onAdd && !blank && (
            <button type="button" onClick={onAdd} aria-keyshortcuts="N" className="btn-primary max-sm:hidden ml-2">
              <Plus size={17} />
              İşlem Ekle
            </button>
          )}
        </div>
      </div>

      <Collapse open={sortOpen}>
        <div className="flex flex-wrap items-end gap-x-8 gap-y-4 card-x pt-1 pb-5">
          <div className="flex flex-col gap-2 min-w-0">
            <span className="heading-3">Sıralama</span>
            <div className="flex flex-wrap gap-2">
              {SORTS.map((o) => (
                <button key={o.id} type="button" aria-pressed={filter.sortBy === o.id} onClick={() => handleSort(o.id)} className="chip">
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-2 min-w-0 max-sm:w-full">
            <span className="heading-3">Tarih Aralığı</span>
            <div className="grid grid-cols-2 gap-2 sm:w-[340px]">
              <TurkishDatePicker value={filter.startDate || ''} onChange={(val) => handleFilterChange({ ...filter, startDate: val || undefined })} placeholder="Başlangıç" className="w-full min-w-0" />
              <TurkishDatePicker value={filter.endDate || ''} onChange={(val) => handleFilterChange({ ...filter, endDate: val || undefined })} placeholder="Bitiş" className="w-full min-w-0" />
            </div>
          </div>
          {sortActive && (
            <button type="button" onClick={() => handleFilterChange({ search: filter.search, sortBy: 'dateDes', startDate: '', endDate: '' })} className="btn-secondary h-9">
              <RotateCcw size={14} /> Sıfırla
            </button>
          )}
        </div>
      </Collapse>

      {filteredTrades.length === 0 ? (
        trades.length === 0 && !filteredOut ? (
          <EmptyState icon={<NotebookPen size={20} />} title="İlk İşlemini Kaydet" action={onAdd && <button type="button" onClick={onAdd} className="btn-primary"><Plus size={17} /> İşlem Ekle</button>}>
            Kaydettiğin her işlemle eğri, kazanma oranı ve kırılımlar burada büyür.
          </EmptyState>
        ) : (
          <EmptyState
            icon={<SearchX size={20} />}
            title="Eşleşen İşlem Yok"
            action={
              !filteredOut && (
                <button type="button" onClick={() => handleFilterChange({ search: '', sortBy: filter.sortBy, startDate: '', endDate: '' })} className="btn-secondary">
                  Aramayı Temizle
                </button>
              )
            }
          >
            {filteredOut ? 'Açık filtreler bütün işlemleri eliyor. Üstteki satırdan kaldırabilirsin.' : 'Aramayı ya da tarih aralığını değiştir.'}
          </EmptyState>
        )
      ) : (
        <>
          <div ref={listRef} className={`overflow-x-auto border-t border-zinc-800 ${filteredTrades.length > PAGE_SIZE ? '' : 'rounded-b-2xl'}`}>
            <TradeTable
              trades={paginatedTrades}
              onOpen={handleViewDetails}
              onEdit={onEdit}
              onDelete={handleDeleteRow}
              sortBy={filter.sortBy}
              onSort={handleSort}
              days={days}
              mark={mark}
              freshId={freshId}
              titles={definitionTitles}
            />
          </div>
          {filteredTrades.length > PAGE_SIZE && (
            <div className="flex items-center justify-between gap-3 border-t border-zinc-800 card-x py-4">
              <span className="text-label text-zinc-500 tabular-nums">
                {(effectivePage - 1) * PAGE_SIZE + 1}–{Math.min(effectivePage * PAGE_SIZE, filteredTrades.length)} / {filteredTrades.length} {split ? 'Giriş' : 'İşlem'}
              </span>
              <div className="flex gap-2">
                <button type="button" disabled={effectivePage === 1} onClick={() => goToPage(Math.max(1, effectivePage - 1))} className="btn-secondary">
                  Önceki
                </button>
                <button type="button" disabled={effectivePage >= maxPage} onClick={() => goToPage(effectivePage + 1)} className="btn-secondary">
                  Sonraki
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <PrintReportModal title={report.title || 'İşlem Raporu'} isOpen={report.open} onClose={() => setReport((r) => ({ ...r, open: false }))} trades={report.trades} dateRangeText={report.dateRangeText} statsStart={statsStart} definitionTitles={definitionTitles} />
    </section>
  );
});

export default TradeList;
