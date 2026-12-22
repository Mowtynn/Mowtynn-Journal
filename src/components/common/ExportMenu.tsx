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
  const item = 'w-full px-2.5 h-9 text-left text-xs text-zinc-200 hover:bg-zinc-800/80 font-medium rounded-lg transition-colors flex items-center gap-2 cursor-pointer';
  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={`h-9 w-9 rounded-xl border flex items-center justify-center transition-ui cursor-pointer disabled:opacity-40 disabled:cursor-default ${
          open ? 'bg-zinc-800 border-zinc-600 text-zinc-100' : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
        }`}
      >
        <Download size={14} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            key="export-menu"
            {...POPOVER}
            className="origin-top-right absolute top-11 right-0 z-50 w-52 bg-zinc-900 border border-zinc-700/80 rounded-xl shadow-2xl p-1.5"
          >
            <div className="px-2.5 pt-1 pb-1.5 text-label text-zinc-500">{summary}</div>
            <button type="button" onClick={() => run('excel')} className={item}>
              <FileSpreadsheet size={14} className="text-emerald-400 shrink-0" /> Excel (.xlsx)
            </button>
            <button type="button" onClick={() => run('csv')} className={item}>
              <FileText size={14} className="text-blue-400 shrink-0" /> CSV (.csv)
            </button>
            {onPdf && (
              <button type="button" onClick={() => { setOpen(false); onPdf(); }} className={item}>
                <Printer size={14} className="text-blue-400 shrink-0" /> PDF raporu
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
