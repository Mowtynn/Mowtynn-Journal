import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { POPOVER } from '../../lib/motion';
import { useEscapeLayer } from '../../hooks/useEscapeLayer';

/** Küçük dışa aktarma menüsü: Excel / CSV ve istenirse PDF. Kaç kayıt indirileceği başlıkta yazar. */
export function ExportMenu({
  label,
  summary,
  onExport,
  onPdf,
  disabled = false,
}: {
  /** Düğmenin erişilebilir adı (ör. "Notları dışa aktar") */
  label: string;
  /** Menünün üstündeki kısa bilgi (ör. "3 not") */
  summary: string;
  onExport: (kind: 'excel' | 'csv') => void;
  /** Verilirse menüye "PDF raporu" eklenir */
  onPdf?: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown, { passive: true });
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
    };
  }, [open]);
  useEscapeLayer(open, () => setOpen(false));
  const run = (kind: 'excel' | 'csv') => {
    setOpen(false);
    onExport(kind);
  };
  return (
    <div className="relative shrink-0" ref={ref}>
      <button type="button" aria-label={label} title={label} aria-expanded={open} disabled={disabled} onClick={() => setOpen((o) => !o)} className={`btn-icon w-10 h-10 ${open ? 'bg-zinc-800 text-zinc-100' : ''}`}>
        <Download size={17} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div key="export-menu" {...POPOVER} className="menu origin-top-right absolute top-12 right-0 z-50 w-56">
            <p className="px-3 pt-1.5 pb-2 text-label text-zinc-500">{summary}</p>
            <button type="button" onClick={() => run('excel')} className="menu-item">
              <FileSpreadsheet size={16} className="text-zinc-400 shrink-0" /> Excel
            </button>
            <button type="button" onClick={() => run('csv')} className="menu-item">
              <FileText size={16} className="text-zinc-400 shrink-0" /> CSV
            </button>
            {onPdf && (
              <button type="button" onClick={() => { setOpen(false); onPdf(); }} className="menu-item">
                <Printer size={16} className="text-zinc-400 shrink-0" /> PDF raporu
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
