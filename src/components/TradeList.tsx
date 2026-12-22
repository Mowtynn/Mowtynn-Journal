import React, { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { Trade, TradeFilter, DefinitionTitles } from '../types';
import { DEFAULT_DEFINITION_TITLES, caseInsensitiveMatch, getTradeAccountName } from '../constants/constants';
import { ArrowDownWideNarrow, Clock, Plus, RotateCcw, Search } from 'lucide-react';
import { PrintReportModal } from './PrintReportModal';
import { TurkishDatePicker } from './TurkishDatePicker';
import { TR_COLLATOR, MemoizedTradeRow, DAY_UP, DAY_DOWN } from './tradeList/TradeRow';
import { HeaderLabel } from './tradeList/controls';
import { TradeExportMenu } from './tradeList/TradeExportMenu';
import { FILTER_LABEL, FilterChip } from './filters/FilterControls';
import { nyDateKey } from '../lib/tradingTime';
import { prefetchChart } from '../lib/chartLink';
import { tradeConfirmations } from '../lib/tradeModel';
import { dayClusterKey } from '../lib/asiaAnalytics';
import { summarizeDays } from '../lib/dayContext';

/** Giriş saati sıralaması (Türkiye saati "HH:mm"); saati girilmemiş işlem her iki yönde de en sonda */
const MISSING = Number.MAX_SAFE_INTEGER;
const clockRank = (v?: string) => (v && /^\d{2}:\d{2}$/.test(v) ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3)) : MISSING);
const byRank = (ra: number, rb: number, asc: boolean) =>
  ra === rb ? 0 : ra === MISSING ? 1 : rb === MISSING ? -1 : asc ? ra - rb : rb - ra;

/** Panelde görünen sıralamalar; geniş ekranda sütun başlıkları da sıralar */
const SORTS: { id: TradeFilter['sortBy']; label: string }[] = [
  { id: 'dateDes', label: 'En yeni' },
  { id: 'dateAsc', label: 'En eski' },
  { id: 'rrDes', label: 'En yüksek R' },
  { id: 'rrAsc', label: 'En düşük R' },
];

interface TradeListProps {
  trades: Trade[];
  onEdit: (trade: Trade) => void;
  onDelete: (id: string) => void;
  onViewDetails: (trade: Trade, list?: Trade[]) => void;
  /** Yeni işlem formunu açar (geniş ekranda düğme liste başlığında durur; telefonda sayfanın en üstünde) */
  onAdd?: () => void;
  /** Kayıt var ama üstteki filtre hepsini eliyor: boş liste "henüz işlem yok" demesin */
  filteredOut?: boolean;
  /** Üstteki açık filtrelerin metni (rapor başlığında geçer) */
  filterText?: string;
  definitionTitles?: DefinitionTitles;
}

const TradeList = React.memo(function TradeList({ 
  trades, 
  onEdit, 
  onDelete, 
  onViewDetails, 
  onAdd,
  filteredOut = false,
  filterText = '',
  definitionTitles = DEFAULT_DEFINITION_TITLES,
}: TradeListProps) {
  // Liste yalnızca kendine özgü süzgeçleri tutar (arama, sıralama, tarih aralığı).
  // Sonuç, yön, parite, seans, timeframe vb. tek yerde: üstteki Filtreleme Menüsü.
  const [filter, setFilter] = useState<TradeFilter>({
    search: '',
    sortBy: 'dateDes',
    startDate: '',
    endDate: ''
  });
  
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  const isFilteringActive = !!filter.startDate || !!filter.endDate || filter.sortBy !== 'dateDes';

  const handleResetFilters = () => {
    setFilter({ search: filter.search, sortBy: 'dateDes', startDate: '', endDate: '' });
  };
  
  // State to manage high-fidelity report print modal
  const [printModalState, setPrintModalState] = useState<{
    isOpen: boolean;
    trades: Trade[];
    title: string;
    dateRangeText: string;
  }>({
    isOpen: false,
    trades: [],
    title: '',
    dateRangeText: ''
  });
  
  const openReport = useCallback((r: { title: string; dateRangeText: string; trades: Trade[] }) => setPrintModalState({ isOpen: true, ...r }), []);

  const sectionRef = useRef<HTMLDivElement>(null);
  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 30; // Limit items per page to 30

  // Apply filters & sorting
  const filteredTrades = useMemo(() => {
    // Tarih aralığı NY takvim gününe göre (YYYY-MM-DD karşılaştırması; yaz/kış saatinden etkilenmez)
    const startKey = filter.startDate ? String(filter.startDate).slice(0, 10) : null;
    const endKey = filter.endDate ? String(filter.endDate).slice(0, 10) : null;

    return trades
      .filter(trade => {
        if (startKey || endKey) {
          const k = nyDateKey(trade.createdAt);
          if (startKey && k < startKey) return false;
          if (endKey && k > endKey) return false;
        }

        const matchesSearch = !filter.search || 
          caseInsensitiveMatch(trade.asset, filter.search) || 
          caseInsensitiveMatch(trade.notes, filter.search) ||
          caseInsensitiveMatch(trade.session, filter.search) ||
          caseInsensitiveMatch(getTradeAccountName(trade), filter.search) ||
          caseInsensitiveMatch(trade.entryClock, filter.search) ||
          caseInsensitiveMatch(trade.trend, filter.search) ||
          // Formdan kalkan alanlar: eski kayıtlarda duruyor ve işlem detayında görünüyor, aranabilir kalır
          caseInsensitiveMatch(trade.asiaRange, filter.search) ||
          caseInsensitiveMatch(trade.level, filter.search) ||
          caseInsensitiveMatch(trade.target, filter.search) ||
          tradeConfirmations(trade).some((c) => caseInsensitiveMatch(c, filter.search));
        
        if (!matchesSearch) return false;

        return true;
      })
      .sort((a, b) => {
        switch (filter.sortBy) {
          case 'dateDes':
            return b.createdAt - a.createdAt;
          case 'dateAsc':
            return a.createdAt - b.createdAt;
          case 'assetAsc':
            return TR_COLLATOR.compare(a.asset, b.asset);
          case 'assetDes':
            return TR_COLLATOR.compare(b.asset, a.asset);
          case 'typeAsc':
            return TR_COLLATOR.compare(a.type, b.type);
          case 'typeDes':
            return TR_COLLATOR.compare(b.type, a.type);
          case 'rrAsc':
            return (a.rr || 0) - (b.rr || 0);
          case 'rrDes':
            return (b.rr || 0) - (a.rr || 0);
          // Giriş saati: boşlar en sonda, eşitlikte yeni işlem önce
          case 'timeAsc':
          case 'timeDes':
            return byRank(clockRank(a.entryClock), clockRank(b.entryClock), filter.sortBy === 'timeAsc') || b.createdAt - a.createdAt;
          default:
            return b.createdAt - a.createdAt;
        }
      });
  }, [trades, filter]);

  const maxPage = Math.max(1, Math.ceil(filteredTrades.length / itemsPerPage));
  const effectivePage = Math.min(Math.max(1, currentPage), maxPage);

  // Clamp current page when total items change
  useEffect(() => {
    if (currentPage > maxPage) {
      setCurrentPage(maxPage);
    }
  }, [currentPage, maxPage]);

  // Detayda ← / → gezinme için görünen (filtrelenmiş + sıralı) liste de iletilir
  const handleViewDetails = useCallback((t: Trade) => onViewDetails(t, filteredTrades), [onViewDetails, filteredTrades]);

  const paginatedTrades = useMemo(() => {
    const start = (effectivePage - 1) * itemsPerPage;
    return filteredTrades.slice(start, start + itemsPerPage);
  }, [filteredTrades, effectivePage]);

  // Gün bağlamı: tarihe göre sıralıyken aynı günün satırları ince bir çizgiyle birleşir; günün sayfadaki ilk satırında
  // günün toplamı (ve hepsi aynı USD yönündeyse o yön). Toplamlar sayfadan değil, süzülmüş listenin tamamından.
  const dateSorted = filter.sortBy === 'dateDes' || filter.sortBy === 'dateAsc';
  const dayRows = useMemo(() => {
    if (!dateSorted) return null;
    const summaries = summarizeDays(filteredTrades);
    const start = (effectivePage - 1) * itemsPerPage;
    const keyAt = (i: number) => (i >= 0 && i < filteredTrades.length ? dayClusterKey(filteredTrades[i]) : null);
    return paginatedTrades.map((t, i) => {
      const k = dayClusterKey(t);
      const sum = summaries.get(k);
      if (!sum || sum.n < 2) return { link: 0, head: null };
      const up = keyAt(start + i - 1) === k;
      const down = keyAt(start + i + 1) === k;
      return { link: (up ? DAY_UP : 0) | (down ? DAY_DOWN : 0), head: !up || i === 0 ? sum : null };
    });
  }, [dateSorted, filteredTrades, paginatedTrades, effectivePage]);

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

  return (
    <div ref={sectionRef} id="trades-history-section" className="bg-zinc-950/60 border border-zinc-800/80 rounded-2xl p-3.5 sm:p-4 flex flex-col">
      {/* HEADER WITH SEARCH BAR */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
        <div>
          <h2 className="text-label font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-2 font-sans">
            <span className="p-1.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400">
              <Clock size={11} />
            </span>
            <div className="flex items-center gap-1.5 mt-[1px]">
              <span className="leading-none flex items-center">{"İşlem Geçmişi"}</span>
            </div>
            <span className="text-label font-sans bg-zinc-900 px-2 py-0.5 rounded-lg border border-zinc-800 text-zinc-300 flex items-center justify-center leading-none mt-[1px]">
              {filteredTrades.length} / {trades.length} {"işlem"}
            </span>
          </h2>
        </div>

        {/* HEADER CONTROLS: SEARCH */}
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-56">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" size={13} />
            <input
              id="trade-search"
              type="text"
              placeholder={"Parite veya not ara..."}
              aria-label="İşlem ara (kısayol: /)"
              title="Kısayol: /"
              value={filter.search}
              onChange={(e) => handleFilterChange({ ...filter, search: e.target.value })}
              className="w-full h-9 bg-zinc-900/80 border border-zinc-800 rounded-xl pl-8.5 pr-3 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-blue-500/50 transition-colors font-sans"
            />
          </div>

          <button
            type="button"
            aria-label="Sıralama ve tarih aralığı"
            title="Sıralama ve tarih aralığı"
            aria-expanded={isFilterOpen}
            onClick={() => setIsFilterOpen(!isFilterOpen)}
            className={`flex items-center justify-center w-9 h-9 rounded-xl border transition-ui ${
              isFilterOpen 
                ? 'bg-blue-500/10 border-blue-500/30 text-blue-400' 
                : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200'
            } shrink-0 cursor-pointer relative`}
          >
            <ArrowDownWideNarrow size={15} />
            {isFilteringActive && (
              <span className="absolute -top-1 -right-1 w-2 h-2 bg-blue-500 rounded-full border border-zinc-800" />
            )}
          </button>
          
          <TradeExportMenu
            trades={trades}
            visible={filteredTrades}
            rangeText={filter.startDate || filter.endDate ? `${filter.startDate || 'Başlangıç'} – ${filter.endDate || 'Bitiş'}` : ''}
            filterText={filterText}
            definitionTitles={definitionTitles}
            onReport={openReport}
          />

          {onAdd && (
            <button
              type="button"
              onClick={onAdd}
              title="Kısayol: N"
              aria-keyshortcuts="N"
              className="btn-primary max-sm:hidden h-9 px-3.5 shrink-0"
            >
              <Plus size={15} />
              İşlem Ekle
              <kbd className="hidden md:inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 ml-0.5 rounded-[5px] border border-blue-400/40 text-label font-bold font-sans text-blue-200 leading-none">N</kbd>
            </button>
          )}
        </div>
      </div>

      {/* Sıralama ve tarih aralığı: açıkken listenin üstünde durur (yükseklik animasyonu yok, satırlar kaymaz) */}
      {isFilterOpen && (
        <div className="pane-content-in relative z-30 mb-3 bg-zinc-900/80 border border-zinc-700/50 rounded-2xl p-3.5 sm:p-4">
          <div className="grid grid-cols-1 sm:grid-cols-[auto_minmax(0,1fr)] gap-x-8 gap-y-3.5">
            <div className="flex flex-col gap-1.5 min-w-0">
              <span className={FILTER_LABEL}>Sıralama</span>
              <div className="flex flex-wrap gap-1.5">
                {SORTS.map((o) => (
                  <FilterChip key={o.id} check={false} active={filter.sortBy === o.id} onClick={() => handleFilterChange({ ...filter, sortBy: o.id })}>
                    {o.label}
                  </FilterChip>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-1.5 min-w-0">
              <span className={FILTER_LABEL}>Tarih aralığı</span>
              <div className="grid grid-cols-2 gap-2 sm:max-w-[360px]">
                <TurkishDatePicker value={filter.startDate || ''} onChange={(val) => handleFilterChange({ ...filter, startDate: val || undefined })} placeholder="Başlangıç" className="w-full min-w-0" />
                <TurkishDatePicker value={filter.endDate || ''} onChange={(val) => handleFilterChange({ ...filter, endDate: val || undefined })} placeholder="Bitiş" className="w-full min-w-0" />
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-label text-zinc-500">Yalnızca bu listeyi etkiler. Parite, yön, sonuç ve session için üstteki ayarlardan Filtreleme Menüsü.</p>
            {isFilteringActive && (
              <button type="button" onClick={handleResetFilters} className="text-label font-bold text-zinc-300 hover:text-zinc-100 flex items-center gap-1.5 transition-colors cursor-pointer">
                <RotateCcw size={12} /> Sıfırla
              </button>
            )}
          </div>
        </div>
      )}

      {/* TABLE/GRID CONTAINER */}
      {filteredTrades.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-1.5 py-12 px-4 text-center border border-zinc-800 border-dashed rounded-2xl my-1">
          <Clock size={22} className="text-zinc-600 mb-1" aria-hidden />
          <h4 className="text-sm font-bold text-zinc-200 font-sans">{trades.length === 0 && !filteredOut ? 'Henüz işlem yok' : 'Eşleşen işlem yok'}</h4>
          <p className="text-xs text-zinc-400 max-w-sm leading-relaxed font-sans">
            {filteredOut ? 'Açık filtreler tüm işlemleri eliyor. Üstteki satırdan filtreyi kaldırabilirsin.' : trades.length === 0 ? 'İlk kaydını girince liste ve istatistikler burada dolar.' : 'Aramayı ya da tarih aralığını değiştir.'}
          </p>
          {filteredOut ? null : trades.length === 0
            ? onAdd && (
                <button type="button" onClick={onAdd} className="btn-primary mt-3 max-sm:hidden">
                  <Plus size={15} /> İşlem Ekle
                </button>
              )
            : (
                <button type="button" onClick={() => handleFilterChange({ search: '', sortBy: filter.sortBy, startDate: '', endDate: '' })} className="btn-secondary mt-3">
                  Aramayı temizle
                </button>
              )}
        </div>
      ) : (
        <>
          {/* Soldaki ince boşluk: aynı günün satırlarını birleştiren çizgi burada (satırların dışında) */}
          <div 
            className="relative z-0 overflow-x-auto w-full rounded-xl sm:pl-3.5"
          >
            <table className="trade-table w-full text-left border-separate sm:border-spacing-x-0 sm:border-spacing-y-1 text-label sm:text-xs font-sans whitespace-nowrap sm:table-fixed sm:min-w-[750px] block sm:table">
              <thead className="sticky top-0 z-20 hidden sm:table-header-group">
                <tr className="text-label text-zinc-400 uppercase tracking-wide border-b border-zinc-800/80">
                  <th 
                    className={`py-2 px-3 font-sans select-none min-w-[130px] cursor-pointer group/th transition-colors hover:text-zinc-200 text-center ${
                      filter.sortBy === 'dateAsc' || filter.sortBy === 'dateDes' ? 'text-blue-400 font-bold' : 'text-zinc-400'
                    } ${'w-[15%]'}`}
                    onClick={() => handleFilterChange({...filter, sortBy: filter.sortBy === 'dateDes' ? 'dateAsc' : 'dateDes'})}
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <HeaderLabel sortState={filter.sortBy === 'dateAsc' ? 'asc' : filter.sortBy === 'dateDes' ? 'des' : null}>Tarih</HeaderLabel>
                    </div>
                  </th>
                  <th 
                    className={`py-2 px-3 font-sans select-none min-w-[90px] cursor-pointer group/th transition-colors hover:text-zinc-200 text-center ${
                      filter.sortBy === 'assetAsc' || filter.sortBy === 'assetDes' ? 'text-blue-400 font-bold' : 'text-zinc-400'
                    } ${'w-[13%]'}`}
                    onClick={() => handleFilterChange({...filter, sortBy: filter.sortBy === 'assetAsc' ? 'assetDes' : 'assetAsc'})}
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <HeaderLabel sortState={filter.sortBy === 'assetAsc' ? 'asc' : filter.sortBy === 'assetDes' ? 'des' : null}>{definitionTitles.assets || "Parite"}</HeaderLabel>
                    </div>
                  </th>
                  <th 
                    className={`py-2 px-2 text-center font-sans select-none min-w-[65px] cursor-pointer group/th transition-colors hover:text-zinc-200 ${
                      filter.sortBy === 'typeAsc' || filter.sortBy === 'typeDes' ? 'text-blue-400 font-bold' : 'text-zinc-400'
                    } ${'w-[11%]'}`}
                    onClick={() => handleFilterChange({...filter, sortBy: filter.sortBy === 'typeAsc' ? 'typeDes' : 'typeAsc'})}
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <HeaderLabel sortState={filter.sortBy === 'typeAsc' ? 'asc' : filter.sortBy === 'typeDes' ? 'des' : null}>Yön</HeaderLabel>
                    </div>
                  </th>
                  <th 
                    className={`py-2 px-2 text-center font-sans select-none min-w-[65px] cursor-pointer group/th transition-colors hover:text-zinc-200 ${
                      filter.sortBy === 'rrAsc' || filter.sortBy === 'rrDes' ? 'text-blue-400 font-bold' : 'text-zinc-400'
                    } ${'w-[11%]'}`}
                    onClick={() => handleFilterChange({...filter, sortBy: filter.sortBy === 'rrDes' ? 'rrAsc' : 'rrDes'})}
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <HeaderLabel sortState={filter.sortBy === 'rrAsc' ? 'asc' : filter.sortBy === 'rrDes' ? 'des' : null}>R</HeaderLabel>
                    </div>
                  </th>
                  <th className="py-2 px-2 text-center font-sans select-none min-w-[110px] w-[19%] text-zinc-400">{definitionTitles.trendTypes || "İşlem Tipi"}</th>
                  {/* Hesap sütunu yok: Prop / Hesapsız üstteki seçiciyle zaten ayrılıyor. Giriş: saat (Türkiye) · session */}
                  <th
                    className={`py-2 px-2 text-center font-sans select-none w-[21%] min-w-[130px] cursor-pointer group/th transition-colors hover:text-zinc-200 ${
                      filter.sortBy === 'timeAsc' || filter.sortBy === 'timeDes' ? 'text-blue-400 font-bold' : 'text-zinc-400'
                    }`}
                    onClick={() => handleFilterChange({ ...filter, sortBy: filter.sortBy === 'timeAsc' ? 'timeDes' : 'timeAsc' })}
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <HeaderLabel sortState={filter.sortBy === 'timeAsc' ? 'asc' : filter.sortBy === 'timeDes' ? 'des' : null}>Giriş</HeaderLabel>
                    </div>
                  </th>
                  <th className="py-2 px-1.5 text-center font-sans select-none w-[10%] min-w-[80px]">İşlem</th>
                </tr>
              </thead>
              <tbody key={effectivePage} className="trade-tbody-fade block sm:table-row-group">
                {paginatedTrades.map((trade, idx) => (
                  <MemoizedTradeRow 
                    key={trade.id ? `${trade.id}` : `trade-fallback-${idx}`}
                    trade={trade}
                    onViewDetails={handleViewDetails}
                    onEdit={onEdit}
                    onDelete={handleDeleteRow}
                    dayLink={dayRows?.[idx]?.link ?? 0}
                    dayHead={dayRows?.[idx]?.head ?? null}
                  />
                ))}
              </tbody>
            </table>
          </div>
          {filteredTrades.length > itemsPerPage && (
            <div className="flex items-center justify-between border-t border-zinc-800/80 pt-3 mt-2">
              <span className="text-label text-zinc-500 font-sans">
                {(effectivePage - 1) * itemsPerPage + 1}–{Math.min(effectivePage * itemsPerPage, filteredTrades.length)} / {filteredTrades.length} işlem
              </span>
              <div className="flex gap-2">
                <button type="button" disabled={effectivePage === 1} onClick={() => goToPage(Math.max(1, effectivePage - 1))} className="btn-secondary h-9 px-3.5">
                  Önceki
                </button>
                <button type="button" disabled={effectivePage >= maxPage} onClick={() => goToPage(effectivePage + 1)} className="btn-secondary h-9 px-3.5">
                  Sonraki
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* High-fidelity PDF/Print Report Preview Modal */}
      <PrintReportModal title={printModalState.title || "İşlem Raporu"} isOpen={printModalState.isOpen}
        onClose={() => setPrintModalState(prev => ({ ...prev, isOpen: false }))}
        trades={printModalState.trades}
        dateRangeText={printModalState.dateRangeText}
      />
    </div>
  );
});

export default TradeList;
