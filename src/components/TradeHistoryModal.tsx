import { TradeTable, rTone } from "./tradeList/TradeTable";
import { summarizeDays } from "../lib/dayContext";
import { MODAL_BACKDROP, MODAL_PANEL } from '../lib/motion';
import { formatR } from '../lib/format';
import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "motion/react";
import { X } from "lucide-react";
import toast from "react-hot-toast";
import { Trade, DefinitionTitles } from "../types";
import { PrintReportModal } from "./PrintReportModal";
import { ExportMenu } from "./common/ExportMenu";
import { peekHide } from "./tradeList/ChartPeek";
import TradeDetailModal from "./TradeDetailModal";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { exportTradesToExcel, exportTradesToCSV } from "../utils/exportTrades";
import { localDateKey } from '../utils/math';

interface TradeHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  trades: Trade[];
  onEdit?: (trade: Trade) => void;
  onDelete?: (id: string) => void;
  definitionTitles?: DefinitionTitles;
}

const PAGE = 100;
export const TradeHistoryModal: React.FC<TradeHistoryModalProps> = React.memo(({
  isOpen,
  onClose,
  title,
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

  useEffect(() => {
    if (isOpen) {
      setDisplayedTrades(trades);
      setDisplayedTitle(title);
      setVisibleCount(PAGE);
    }
  }, [isOpen, trades, title]);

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

  const sortedTrades = React.useMemo(() => {
    return [...activeTrades].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }, [activeTrades]);

  const totalCount = sortedTrades.length;
  const wins = sortedTrades.filter((t) => t.status === 'WIN').length;
  const netR = sortedTrades.reduce((acc, t) => acc + (typeof t.rr === 'number' && Number.isFinite(t.rr) ? t.rr : 0), 0);
  const netRShown = Math.abs(netR) < 1e-9 ? 0 : netR;
  const days = React.useMemo(() => summarizeDays(sortedTrades), [sortedTrades]);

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
      toast.success(`CSV dosyası indirildi (${sortedTrades.length} işlem).`);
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
              aria-label={`İşlemler${activeTitle ? `, ${activeTitle}` : ''}`}
              className="w-full max-w-4xl max-h-[calc(100dvh-var(--nav-h)-1rem)] sm:max-h-[calc(100dvh-var(--nav-h)-2rem)] flex flex-col bg-zinc-900 border border-zinc-700/70 rounded-2xl shadow-2xl relative overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 px-5 sm:px-6 pt-5 pb-4 relative z-30 shrink-0">
                <div className="min-w-0">
                  <h2 className="heading-1">{activeTitle || 'İşlemler'}</h2>
                  <p className="mt-1 text-sm text-zinc-400 tabular-nums">
                    {totalCount} işlem
                    {totalCount > 0 && (
                      <>
                        , %{((wins / totalCount) * 100).toFixed(0)} kazanma
                        {", "}
                        <b className={`font-semibold ${rTone(netRShown)}`}>{formatR(netRShown)}</b>
                      </>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0 -mt-1 -mr-1.5">
                  <ExportMenu label="Bu listeyi indir" summary={`${totalCount} işlem`} onExport={exportList} onPdf={() => setIsPrintModalOpen(true)} disabled={totalCount === 0} />
                  <button aria-label="Kapat" type="button" onClick={onClose} className="btn-icon w-10 h-10">
                    <X size={18} />
                  </button>
                </div>
              </div>

              <div className="overflow-y-auto custom-scrollbar flex-1 min-h-0 border-t border-zinc-800">
                {sortedTrades.length === 0 ? (
                  <p className="py-12 text-center text-sm text-zinc-500">Bu dönemde işlem yok.</p>
                ) : (
                  <TradeTable trades={sortedTrades.slice(0, visibleCount)} onOpen={setSelectedTrade} days={days} titles={definitionTitles} />
                )}
                {sortedTrades.length > visibleCount && (
                  <div className="p-4 text-center">
                    <button type="button" onClick={() => setVisibleCount((c) => c + PAGE)} className="btn-secondary">
                      {Math.min(PAGE, sortedTrades.length - visibleCount)} işlem daha göster
                    </button>
                  </div>
                )}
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
