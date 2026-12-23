import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Download, X, Loader2, Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import type { DefinitionTitles, Trade } from '../../types';
import { MODAL_BACKDROP, MODAL_PANEL } from '../../lib/motion';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { useEscapeLayer } from '../../hooks/useEscapeLayer';
import { fileSlug } from '../../utils/exportTrades';
import { localDateKey } from '../../utils/math';
import { saveSheet, SheetTooTall } from '../../lib/sheetImage';
import { ReportSheet } from './ReportSheet';
import { printSheet } from './printSheet';

/** İndirilen görselin kâğıt genişliği (px) */
const IMAGE_WIDTH = 960;

interface PrintReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  trades: Trade[];
  title: string;
  dateRangeText: string;
  definitionTitles?: DefinitionTitles;
}

/** İşlem raporu penceresi: önizleme, PDF ve görsel indirme */
export function PrintReportModal({ isOpen, onClose, trades, title, dateRangeText, definitionTitles }: PrintReportModalProps) {
  useBodyScrollLock(isOpen);
  useEscapeLayer(isOpen, onClose);
  const [busy, setBusy] = useState<'pdf' | 'image' | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const savePdf = async () => {
    if (!sheetRef.current || busy) return;
    setBusy('pdf');
    try {
      await printSheet(sheetRef.current, title);
    } catch {
      toast.error('PDF Hazırlanamadı, Tekrar Dene');
    } finally {
      setBusy(null);
    }
  };

  const saveImage = async () => {
    if (busy) return;
    setBusy('image');
    try {
      const name = fileSlug([title, dateRangeText.slice(0, 40), localDateKey()].filter(Boolean).join(' '));
      await saveSheet(<ReportSheet trades={trades} title={title} range={dateRangeText} titles={definitionTitles} />, IMAGE_WIDTH, `${name}.png`);
      toast.success('Rapor İndirildi');
    } catch (error) {
      if (error instanceof SheetTooTall) {
        toast.error('Bu Liste Tek Görsele Sığmıyor, PDF Olarak Kaydet');
        return;
      }
      console.error('Rapor görseli oluşturulamadı:', error);
      toast.error('Rapor Oluşturulamadı, Tekrar Dene');
    } finally {
      setBusy(null);
    }
  };

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="report-backdrop"
          {...MODAL_BACKDROP}
          className="fixed inset-0 modal-layer modal-dim z-[3500] flex items-center justify-center p-3 sm:p-6"
          onClick={onClose}
        >
          <motion.div
            key="report-panel"
            {...MODAL_PANEL}
            role="dialog"
            aria-label="İşlem Raporu"
            className="@container relative w-full max-w-4xl flex flex-col rounded-2xl bg-zinc-900 border border-zinc-700/70 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-5 @xl:px-7 py-4 border-b border-zinc-800 shrink-0">
              <h2 className="text-lg font-semibold text-zinc-100">İşlem Raporu</h2>
              <div className="flex items-center gap-1 shrink-0 -mr-2">
                <button type="button" onClick={() => void savePdf()} aria-label="PDF Olarak Kaydet ya da Yazdır" disabled={!!busy || !trades.length} className="btn-primary mr-1">
                  {busy === 'pdf' ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />} PDF
                </button>
                <button type="button" onClick={() => void saveImage()} aria-label="Görsel Olarak İndir" disabled={!!busy || !trades.length} className="btn-icon">
                  {busy === 'image' ? <Loader2 size={17} className="animate-spin" /> : <Download size={17} />}
                </button>
                <button type="button" aria-label="Kapat" onClick={onClose} className="btn-icon"><X size={19} /></button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain custom-scrollbar bg-zinc-950">
              <div id="print-report-root" ref={sheetRef} className="@container bg-zinc-950 text-zinc-200 select-text">
                <ReportSheet trades={trades} title={title} range={dateRangeText} titles={definitionTitles} />
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
