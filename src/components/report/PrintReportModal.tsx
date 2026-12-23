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
import { saveBlob, dataUrlToBlob, waitForPaint, withExportSafeText } from '../../lib/download';
import { ReportSheet } from './ReportSheet';
import { printSheet } from './printSheet';

/** İndirilen görselin kâğıt genişliği (px) ve tarayıcıların çizebildiği en büyük kenar */
const IMAGE_WIDTH = 960;
const MAX_CANVAS = 16000;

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
      toast.error('PDF hazırlanamadı. Sayfayı yenileyip tekrar dene.');
    } finally {
      setBusy(null);
    }
  };

  const saveImage = async () => {
    if (!sheetRef.current || busy) return;
    setBusy('image');
    try {
      // Kâğıt sabit genişliğe geçsin (kapsayıcı busy ile değişir), yazı tipi hazır olsun
      await waitForPaint();
      const node = sheetRef.current;
      if (!node) return;
      const height = node.scrollHeight;
      if (height > MAX_CANVAS) {
        toast.error('Bu liste tek görsele sığmıyor, PDF olarak kaydet.');
        return;
      }
      const htmlToImage = await import('html-to-image');
      const dataUrl = await withExportSafeText(node, () =>
        htmlToImage.toPng(node, { backgroundColor: '#0B0C10', pixelRatio: Math.min(2, MAX_CANVAS / height) }),
      );
      await saveBlob(dataUrlToBlob(dataUrl), `${fileSlug(title)}.png`);
      toast.success('Rapor indirildi.');
    } catch (error) {
      console.error('Rapor görseli oluşturulamadı:', error);
      toast.error('Rapor oluşturulamadı, tekrar dene.');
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
                <button type="button" onClick={() => void saveImage()} aria-label="Görsel Olarak İndir (PNG)" title="Görsel Olarak İndir" disabled={!!busy || !trades.length} className="btn-icon">
                  {busy === 'image' ? <Loader2 size={17} className="animate-spin" /> : <Download size={17} />}
                </button>
                <button type="button" aria-label="Kapat" onClick={onClose} className="btn-icon"><X size={19} /></button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain custom-scrollbar bg-zinc-950">
              <div id="print-report-root" ref={sheetRef} className="@container bg-zinc-950 text-zinc-200 select-text" style={busy === 'image' ? { width: IMAGE_WIDTH } : undefined}>
                <ReportSheet trades={trades} title={title} range={dateRangeText} titles={definitionTitles} />
              </div>
            </div>

            {/* Görsel hazırlanırken kâğıt sabit genişliğe geçer; bu sırada görünen düzen değişmesin */}
            {busy === 'image' && (
              <div role="status" className="absolute inset-0 z-10 grid place-items-center bg-zinc-950 text-sm text-zinc-200">
                <span className="flex items-center gap-3"><Loader2 size={20} className="animate-spin text-blue-400 shrink-0" aria-hidden /> Görsel hazırlanıyor</span>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
