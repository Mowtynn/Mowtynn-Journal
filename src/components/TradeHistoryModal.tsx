import { RBadge, TrendBadge, EntryCell } from "./tradeList/TradeBadges";
import { MODAL_BACKDROP, MODAL_PANEL } from '../lib/motion';
import { formatR } from '../lib/format';
import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import { Calendar as CalendarIcon, X } from "lucide-react";
import toast from "react-hot-toast";
import { Trade, DefinitionTitles } from "../types";
import { PrintReportModal } from "./PrintReportModal";
import { TradeMobileCard } from "./tradeList/TradeMobileCard";
import { ExportMenu } from "./common/ExportMenu";
import { peekRowProps, peekHide } from "./tradeList/ChartPeek";
import TradeDetailModal from "./TradeDetailModal";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { exportTradesToExcel, exportTradesToCSV } from "../utils/exportTrades";
import { localDateKey } from '../utils/math';
import { nyWallDate } from '../lib/tradingTime';

interface TradeHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  icon?: React.ReactNode;
  trades: Trade[];
  onEdit?: (trade: Trade) => void;
  onDelete?: (id: string) => void;
  definitionTitles?: DefinitionTitles;
}

const PAGE = 100;
const rTone = (r: number) => (r > 1e-9 ? 'text-emerald-400' : r < -1e-9 ? 'text-rose-400' : 'text-zinc-300');

/** İşlem geçmişi sütunları (masaüstü): başlık, <col> genişlikleri ve hücreler aynı tanımdan. Hesap sütunu yok: Prop / Hesapsız üstteki seçiciyle zaten ayrılır */
const HISTORY_COLS = [
  { label: 'Tarih', width: '18%' },
  { label: 'Parite', width: '15%' },
  { label: 'Yön', width: '13%' },
  { label: 'R', width: '13%' },
  { label: 'İşlem Tipi', width: '20%' },
  { label: 'Giriş', width: '21%' },
] as const;
const HCELL = 'sm:bg-zinc-900 group-hover:bg-blue-950/10 border-y border-zinc-800/80 group-hover:border-blue-500/40 transition-colors duration-200 align-middle overflow-hidden';
const historyDateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
const historyDate = (ts: number) => (Number.isFinite(ts) ? historyDateFmt.format(nyWallDate(ts)) : '—');

export const TradeHistoryModal: React.FC<TradeHistoryModalProps> = React.memo(({
  isOpen,
  onClose,
  title,
  icon,
  trades,
  onEdit,
  onDelete,
  definitionTitles
}) => {
  const [selectedTrade, setSelectedTrade] = useState<Trade | null>(null);
  // Uzun dönemlerde liste parça parça açılır (ilk 100); tüm işlemler "daha göster" ile görülebilir
  const [visibleCount, setVisibleCount] = useState(PAGE);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  // Preserve displayed state so that content remains intact during exit animation when props are cleared
  const [displayedTrades, setDisplayedTrades] = useState<Trade[]>(trades);
  const [displayedTitle, setDisplayedTitle] = useState<string>(title);
  const [displayedIcon, setDisplayedIcon] = useState<React.ReactNode>(icon);

  useEffect(() => {
    if (isOpen) {
      setDisplayedTrades(trades);
      setDisplayedTitle(title);
      setDisplayedIcon(icon);
      setVisibleCount(PAGE);
    }
  }, [isOpen, trades, title, icon]);

  useBodyScrollLock(isOpen);
  // Pencere kapanınca (satırlar giderken) açık kalmış grafik önizlemesi de kapanır
  useEffect(() => {
    if (!isOpen) peekHide();
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selectedTrade) {
          // Açık işlem detayı kendi Escape'ini yönetir
          return;
        } else if (isPrintModalOpen) {
          setIsPrintModalOpen(false);
        } else if (isOpen) {
          onClose();
        }
      }
    };

    if (isOpen) {
      window.addEventListener("keydown", handleKeyDown);
    }

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, selectedTrade, isPrintModalOpen, onClose]);

  const activeTrades = isOpen ? trades : displayedTrades;
  const activeTitle = isOpen ? title : displayedTitle;
  const activeIcon = isOpen ? icon : displayedIcon;

  const sortedTrades = React.useMemo(() => {
    return [...activeTrades].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }, [activeTrades]);

  const totalCount = sortedTrades.length;
  const longTrades = sortedTrades.filter(t => t.type === "LONG");
  const shortTrades = sortedTrades.filter(t => t.type === "SHORT");

  const longWins = longTrades.filter(t => t.status === "WIN").length;
  const longWinRate = longTrades.length > 0 ? (longWins / longTrades.length) * 100 : 0;

  const shortWins = shortTrades.filter(t => t.status === "WIN").length;
  const shortWinRate = shortTrades.length > 0 ? (shortWins / shortTrades.length) * 100 : 0;

  const netR = sortedTrades.reduce((acc, t) => acc + (typeof t.rr === "number" && Number.isFinite(t.rr) ? t.rr : 0), 0);
  const netRShown = Math.abs(netR) < 1e-9 ? 0 : netR;

  const sessionBreakdown = React.useMemo(() => {
    return sortedTrades.reduce((acc, t) => {
      const s = t.session || "Belirtilmemiş";
      if (!acc[s]) acc[s] = { rr: 0 };
      acc[s].rr += t.rr || 0;
      return acc;
    }, {} as Record<string, { rr: number }>);
  }, [sortedTrades]);

  const exportList = (kind: 'excel' | 'csv') => {
    const name = `Islem_Gecmisi_${(activeTitle || 'Rapor').replace(/\s+/g, '_')}_${localDateKey()}`;
    const opts = { title: `${activeTitle} İşlem Geçmişi`, definitionTitles: definitionTitles as unknown as Record<string, string> };
    if (kind === 'excel') {
      void toast.promise(exportTradesToExcel(sortedTrades, name, opts), {
        loading: 'Excel hazırlanıyor…',
        success: `Excel tablosu (.xlsx) indirildi (${sortedTrades.length} işlem).`,
        error: (e) => e?.message || 'Excel dosyası oluşturulamadı.',
      });
      return;
    }
    try {
      exportTradesToCSV(sortedTrades, name, opts);
      toast.success(`CSV dosyası (.csv) indirildi (${sortedTrades.length} işlem).`);
    } catch (e: any) {
      toast.error(e?.message || 'CSV dosyası oluşturulamadı.');
    }
  };

  return createPortal(
    <>
      <AnimatePresence
        onExitComplete={() => {
          if (!isOpen) {
            setDisplayedTrades([]);
            setDisplayedTitle("");
          }
        }}
      >
        {isOpen && (
          <motion.div
            key="trade-history-modal-backdrop"
            {...MODAL_BACKDROP}
            className="fixed inset-0 modal-layer modal-dim z-[1500] flex items-center justify-center p-2 sm:p-4"
            onClick={onClose}
          >
            <motion.div
              key="trade-history-modal-content"
              {...MODAL_PANEL}
              aria-label={`İşlem Geçmişi${activeTitle ? ` · ${activeTitle}` : ''}`}
              className="w-full max-w-4xl max-h-[calc(100dvh-var(--nav-h)-1rem)] sm:max-h-[calc(100dvh-var(--nav-h)-2rem)] flex flex-col bg-zinc-900 border border-zinc-700/50 rounded-2xl shadow-2xl relative overflow-hidden"
              onClick={e => e.stopPropagation()}
            >
              {/* Header — diğer pencerelerle aynı: simge kutusu + başlık, sağda eylemler */}
              <div className="modal-header gap-2 px-4 sm:px-5 relative z-30 shrink-0">
                <h2 className="heading-1 flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                    {activeIcon || <CalendarIcon size={16} />}
                  </div>
                  {/* Telefonda başlık iki satır: dönem adı kesilmeden altta okunur */}
                  <span className="min-w-0 flex flex-col sm:flex-row sm:items-baseline sm:gap-1.5 leading-tight">
                    <span className="truncate">İşlem Geçmişi</span>
                    {activeTitle && (
                      <span className="text-zinc-400 font-semibold truncate text-label sm:text-[length:inherit] mt-0.5 sm:mt-0">
                        <span className="hidden sm:inline">· </span>
                        {activeTitle}
                      </span>
                    )}
                  </span>
                </h2>
                <div className="flex items-center gap-2 shrink-0">
                  <ExportMenu label="Bu listeyi indir" summary={`${totalCount} işlem`} onExport={exportList} onPdf={() => setIsPrintModalOpen(true)} disabled={totalCount === 0} />
                  <button aria-label="Kapat" type="button" onClick={onClose} className="btn-icon">
                    <X size={16} />
                  </button>
                </div>
              </div>

              {/* Özet: tek satır düz metin (telefonda sarar); solda yönler, sağda session başına net R */}
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-4 sm:px-5 py-2.5 border-b border-zinc-800/80 shrink-0 text-label text-zinc-400 tabular-nums">
                <p className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
                  <span><b className="text-zinc-100">{totalCount}</b> işlem</span>
                  <span>Net <b className={rTone(netRShown)}>{formatR(netRShown)}</b></span>
                  {longTrades.length > 0 && <span><b className="text-emerald-400">Long</b> {longTrades.length} · %{longWinRate.toFixed(0)}</span>}
                  {shortTrades.length > 0 && <span><b className="text-rose-400">Short</b> {shortTrades.length} · %{shortWinRate.toFixed(0)}</span>}
                </p>
                <p className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
                  {Object.entries(sessionBreakdown).map(([session, { rr }]) => (
                    <span key={session} lang="en">{session} <b className={rTone(rr)}>{formatR(Math.abs(rr) < 1e-9 ? 0 : rr)}</b></span>
                  ))}
                </p>
              </div>

              {/* Trades Table */}
              <div className="overflow-x-auto overflow-y-auto custom-scrollbar flex-1 min-h-0 px-3 sm:px-4 pb-3 sm:pb-4 pt-2 bg-zinc-950/60">
                <table className="trade-table w-full text-left border-separate sm:border-spacing-x-0 sm:border-spacing-y-1 text-label sm:text-xs font-sans whitespace-nowrap sm:table-fixed sm:min-w-[600px] block sm:table">
                  {/* Sütun genişlikleri tek yerden: başlık ve satırlar birebir aynı hizada */}
                  <colgroup className="hidden sm:table-column-group">
                    {HISTORY_COLS.map((c) => (
                      <col key={c.label} style={{ width: c.width }} />
                    ))}
                  </colgroup>
                  <thead className="sticky top-0 z-20 hidden sm:table-header-group">
                    <tr className="text-label text-zinc-400 uppercase tracking-wide border-b border-zinc-800/80">
                      {HISTORY_COLS.map((c) => (
                        <th key={c.label} className="py-2 px-2 text-center font-sans select-none">{c.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="block sm:table-row-group">
                    {sortedTrades.slice(0, visibleCount).map((t, idx) => {
                      const key = t.id ? `${t.id}-${idx}` : `trade-${idx}`;
                      return (
                        <React.Fragment key={key}>
                          <tr className="block sm:hidden">
                            <td className="block pb-2" colSpan={HISTORY_COLS.length}>
                              <TradeMobileCard trade={t} onOpen={setSelectedTrade} />
                            </td>
                          </tr>
                          <tr onClick={() => setSelectedTrade(t)} {...peekRowProps(t)} className="group cursor-pointer select-none hidden sm:table-row align-middle">
                            <td className={`${HCELL} rounded-l-xl border-l`}>
                              <div>
                                <span className="text-label text-zinc-300 font-medium tabular-nums">{historyDate(t.createdAt)}</span>
                              </div>
                            </td>
                            <td className={HCELL}>
                              <div>
                                <span className="text-zinc-100 font-bold text-xs">{t.asset}</span>
                              </div>
                            </td>
                            <td className={HCELL}>
                              <div>
                                {t.type === "LONG" ? (
                                  <span className="whitespace-nowrap inline-flex items-center justify-center w-[54px] h-[20px] px-1.5 text-label font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 group-hover:border-emerald-500/50 rounded-full uppercase tracking-wider transition-colors">LONG</span>
                                ) : (
                                  <span className="whitespace-nowrap inline-flex items-center justify-center w-[54px] h-[20px] px-1.5 text-label font-bold text-rose-400 bg-rose-500/10 border border-rose-500/20 group-hover:border-rose-500/50 rounded-full uppercase tracking-wider transition-colors">SHORT</span>
                                )}
                              </div>
                            </td>
                            <td className={HCELL}>
                              <div>
                                <RBadge rr={t.rr} />
                              </div>
                            </td>
                            <td className={HCELL}>
                              <div>
                                <TrendBadge trend={t.trend} />
                              </div>
                            </td>
                            <td className={`${HCELL} rounded-r-xl border-r`}>
                              <div>
                                <EntryCell entryClock={t.entryClock} session={t.session} />
                              </div>
                            </td>
                          </tr>
                        </React.Fragment>
                      );
                    })}
                    {sortedTrades.length > visibleCount && (
                      <tr className="block sm:table-row">
                        <td colSpan={HISTORY_COLS.length} className="block sm:table-cell pt-2 text-center">
                          <button
                            type="button"
                            onClick={() => setVisibleCount((c) => c + PAGE)}
                            className="btn-secondary"
                          >
                            {Math.min(PAGE, sortedTrades.length - visibleCount)} işlem daha göster ({visibleCount} / {sortedTrades.length})
                          </button>
                        </td>
                      </tr>
                    )}
                    {sortedTrades.length === 0 && (
                      <tr>
                        <td colSpan={HISTORY_COLS.length} className="py-8 text-center text-zinc-500 font-medium">
                          Bu dönemde işlem yok.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <PrintReportModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        trades={sortedTrades}
        title={`${title} İşlem Raporu`}
        dateRangeText={title}
      />

      <TradeDetailModal
        key="trade-history-detail-modal"
        trade={selectedTrade}
        navList={sortedTrades}
        onNavigate={setSelectedTrade}
        onClose={() => setSelectedTrade(null)}
        onEdit={(trade) => {
          if (onEdit) onEdit(trade);
          setSelectedTrade(null);
          onClose();
        }}
        // Silme yalnızca çağıran taraf bir silme işlevi verdiyse sunulur (yoksa detayda işe yaramayan "Sil" görünmez)
        onDelete={
          onDelete
            ? (id) => {
                onDelete(id);
                setSelectedTrade(null);
                onClose();
              }
            : undefined
        }
        definitionTitles={definitionTitles}
      />
    </>,
    document.body
  );
});

TradeHistoryModal.displayName = "TradeHistoryModal";
