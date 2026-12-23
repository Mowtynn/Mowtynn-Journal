import { useRef, useState } from 'react';
import { Download, Loader2, Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import type { DefinitionTitles, Trade } from '../../types';
import { fileSlug } from '../../utils/exportTrades';
import { localDateKey } from '../../utils/math';
import { saveSheet, SheetTooTall } from '../../lib/sheetImage';
import { ReportSheet } from './ReportSheet';
import { printSheet } from './printSheet';
import { Dialog, DialogHead } from '../ui/Dialog';

/** İndirilen görselin kâğıt genişliği (px) */
const IMAGE_WIDTH = 960;

interface PrintReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  trades: Trade[];
  title: string;
  dateRangeText: string;
  /** İstatistiklerin başlangıç günü: özet o günden sayar (tek bir günün ya da kırılımın raporunda verilmez) */
  statsStart?: string;
  definitionTitles?: DefinitionTitles;
}

/** İşlem raporu penceresi: önizleme, PDF ve görsel indirme */
export function PrintReportModal({ isOpen, onClose, trades, title, dateRangeText, statsStart, definitionTitles }: PrintReportModalProps) {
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
      await saveSheet(<ReportSheet trades={trades} title={title} range={dateRangeText} start={statsStart} titles={definitionTitles} />, IMAGE_WIDTH, `${name}.png`);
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

  return (
    <Dialog open={isOpen} onClose={onClose} label="İşlem Raporu" width="sm:max-w-4xl" layer={3500}>
      <DialogHead title="İşlem Raporu" onClose={onClose}>
        <button type="button" onClick={() => void savePdf()} aria-label="PDF Olarak Kaydet ya da Yazdır" disabled={!!busy || !trades.length} className="btn-primary px-4 mr-1">
          {busy === 'pdf' ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />} PDF
        </button>
        <button type="button" onClick={() => void saveImage()} aria-label="Görsel Olarak İndir" disabled={!!busy || !trades.length} className="btn-icon">
          {busy === 'image' ? <Loader2 size={17} className="animate-spin" /> : <Download size={17} />}
        </button>
      </DialogHead>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain custom-scrollbar bg-zinc-950">
        {/* Önizlemede kenar, pencere başlığının hizasından başlar; indirilen görselde kâğıdın kendi payı kalır */}
        <div id="print-report-root" ref={sheetRef} className="@container bg-zinc-950 text-zinc-200 select-text [--sheet-x:var(--card-x)]">
          <ReportSheet trades={trades} title={title} range={dateRangeText} start={statsStart} titles={definitionTitles} />
        </div>
      </div>
    </Dialog>
  );
}
