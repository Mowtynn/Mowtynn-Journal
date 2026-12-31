import React, { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import type { DefinitionTitles, Trade } from "../types";
import { TradeTable } from "./tradeList/TradeTable";
import { peekHide } from "./tradeList/ChartPeek";
import { PrintReportModal } from "./report/PrintReportModal";
import { ExportMenu } from "./common/ExportMenu";
import { Dialog, DialogHead } from "./ui/Dialog";
import TradeDetailModal from "./TradeDetailModal";
import { summarizeDays } from "../lib/dayContext";
import { ideaWith, recordsOf } from "../lib/ideas";
import { formatPct, formatR } from "../lib/format";
import { useAllTrades } from "../lib/allTradesContext";
import { leftTotal, type LeftSide } from "../lib/market/insights";
import { byCreatedDesc } from "../lib/recordStore";
import { rTone } from "../lib/tone";
import { netROf } from "../lib/tradeModel";
import { exportTradesToExcel, exportTradesToCSV, fileSlug } from "../utils/exportTrades";
import { localDateKey } from "../utils/math";

interface TradeHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  trades: Trade[];
  /** Masada kalan R'nin bir yanından açıldı: her işlemde ne kadar kaldığı da yazar, başlıkta karttaki toplam durur */
  left?: LeftSide;
  onEdit?: (trade: Trade) => void;
  onDelete?: (id: string) => void;
  definitionTitles?: DefinitionTitles;
}

const PAGE = 100;

/**
 * Bir kırılımın, günün ya da haftanın işlemleri. Pencere işlemlerin güncel halini gösterir: buradan açılan detayda düzenlenen ya
 * da silinen işlem listede hemen değişir, pencere açık kalır.
 */
export const TradeHistoryModal = React.memo(function TradeHistoryModal({ isOpen, onClose, title, trades, left, onEdit, onDelete, definitionTitles }: TradeHistoryModalProps) {
  const [selectedTrade, setSelectedTrade] = useState<Trade | null>(null);
  // Uzun dönemlerde liste parça parça açılır (ilk 100); tüm işlemler "daha göster" ile görülebilir
  const [visibleCount, setVisibleCount] = useState(PAGE);
  const [reportOpen, setReportOpen] = useState(false);
  // Kapanırken son görünen liste durur
  const shown = useRef({ title, trades, left });
  if (isOpen) shown.current = { title, trades, left };
  const heading = shown.current.title;
  const base = shown.current.trades;
  const side = shown.current.left;
  const live = useAllTrades();
  // İşlemler sayılır, satırlarda girişleri görünür: riski bölünmüş işlem birden çok satırdır
  const ideas = useMemo(() => {
    const byId = live ? new Map(live.map((t) => [t.id, t])) : null;
    const list = byId ? recordsOf(base).flatMap((t) => { const now = byId.get(t.id); return now ? [ideaWith(now, live!)] : []; }) : base;
    return [...new Set(list)].sort(byCreatedDesc);
  }, [base, live]);
  const sorted = useMemo(() => recordsOf(ideas).sort(byCreatedDesc), [ideas]);

  useEffect(() => {
    if (isOpen) setVisibleCount(PAGE);
    // Pencere kapanınca (satırlar giderken) açık kalmış grafik önizlemesi de kapanır
    else peekHide();
  }, [isOpen, trades]);

  // Son işlem de silindiyse boş pencere kalmaz
  const emptied = isOpen && base.length > 0 && sorted.length === 0;
  useEffect(() => {
    if (emptied) onClose();
  }, [emptied, onClose]);

  const total = ideas.length;
  const wins = ideas.filter((t) => t.status === "WIN").length;
  const netR = netROf(ideas);
  const days = useMemo(() => summarizeDays(ideas), [ideas]);

  const exportList = (kind: "excel" | "csv") => {
    const name = `${fileSlug(`Islem_Gecmisi_${heading || "Rapor"}`)}_${localDateKey()}`;
    const opts = { title: `İşlem Raporu, ${heading}`, definitionTitles: definitionTitles as unknown as Record<string, string> };
    if (kind === "excel") {
      void toast.promise(exportTradesToExcel(ideas, name, opts), {
        loading: "Excel Hazırlanıyor",
        success: `Excel Dosyası İndirildi (${total} İşlem)`,
        error: (e) => e?.message || "Excel Dosyası Oluşturulamadı",
      });
      return;
    }
    try {
      exportTradesToCSV(ideas, name, opts);
      toast.success(`CSV Dosyası İndirildi (${total} İşlem)`);
    } catch (e: unknown) {
      toast.error((e as Error)?.message || "CSV Dosyası Oluşturulamadı");
    }
  };

  return (
    <>
      <Dialog open={isOpen} onClose={onClose} label={`İşlemler${heading ? `, ${heading}` : ""}`} width="sm:max-w-4xl">
        <DialogHead
          title={heading || "İşlemler"}
          sub={
            <>
              {total} İşlem{sorted.length > total && ` (${sorted.length} Giriş)`}
              {total > 0 && (
                <>
                  , {side ? <b className="font-semibold text-zinc-200">{leftTotal(ideas, side)}</b> : `${formatPct((wins / total) * 100)} Kazanma`},{' '}
                  <span className="whitespace-nowrap">{side && 'Kayıtlı Net '}<b className={`font-semibold ${rTone(netR)}`}>{formatR(netR)}</b></span>
                </>
              )}
            </>
          }
          onClose={onClose}
        >
          <ExportMenu label="Bu Listeyi İndir" summary={`${total} İşlem`} onExport={exportList} onPdf={() => setReportOpen(true)} disabled={total === 0} />
        </DialogHead>
        <div className="overflow-y-auto overscroll-contain custom-scrollbar flex-1 min-h-0">
          {total === 0 ? (
            <p className="py-12 text-center text-sm text-zinc-500">Bu Dönemde İşlem Yok</p>
          ) : (
            <TradeTable trades={sorted.slice(0, visibleCount)} onOpen={setSelectedTrade} days={days} left={!!side} titles={definitionTitles} />
          )}
          {sorted.length > visibleCount && (
            <div className="p-4 text-center">
              <button type="button" onClick={() => setVisibleCount((c) => c + PAGE)} className="btn-secondary">
                {Math.min(PAGE, sorted.length - visibleCount)} İşlem Daha Göster
              </button>
            </div>
          )}
        </div>
      </Dialog>

      <PrintReportModal isOpen={reportOpen} onClose={() => setReportOpen(false)} trades={ideas} title="İşlem Raporu" dateRangeText={heading} definitionTitles={definitionTitles} />

      <TradeDetailModal
        trade={selectedTrade}
        navList={sorted}
        onNavigate={setSelectedTrade}
        onClose={() => setSelectedTrade(null)}
        onEdit={(trade) => {
          onEdit?.(trade);
          setSelectedTrade(null);
        }}
        // Silme yalnızca çağıran taraf bir silme işlevi verdiyse sunulur (yoksa detayda işe yaramayan "Sil" görünmez)
        onDelete={
          onDelete
            ? (id) => {
                onDelete(id);
                setSelectedTrade(null);
              }
            : undefined
        }
        definitionTitles={definitionTitles}
      />
    </>
  );
});
