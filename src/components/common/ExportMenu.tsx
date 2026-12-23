import { useCallback, useRef, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { AnchoredPanel } from '../ui/AnchoredPanel';

/** Küçük indirme menüsü: Excel / CSV ve istenirse PDF. Kaç kayıt ineceği başlıkta yazar */
export function ExportMenu({
  label,
  summary,
  onExport,
  onPdf,
  disabled = false,
}: {
  /** Düğmenin erişilebilir adı (ör. "Notları Dışa Aktar") */
  label: string;
  /** Menünün üstündeki kısa bilgi (ör. "3 Not") */
  summary: string;
  onExport: (kind: 'excel' | 'csv') => void;
  /** Verilirse menüye "PDF Raporu" eklenir */
  onPdf?: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <div className="shrink-0" ref={ref}>
      <button type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} disabled={disabled} onClick={() => setOpen((o) => !o)} className={`btn-icon ${open ? 'bg-zinc-800 text-zinc-100' : ''}`}>
        <Download size={17} />
      </button>
      <AnchoredPanel open={open} close={close} anchorRef={ref} label={label} width={224} align="right" estimate={onPdf ? 170 : 128} className="">
        <p className="px-3 pt-1.5 pb-2 text-label text-zinc-500 max-sm:px-0 max-sm:-mt-2">{summary}</p>
        <div className="max-sm:-mx-3">
          <button type="button" onClick={run(() => onExport('excel'))} className="menu-item"><FileSpreadsheet size={17} className="text-zinc-400 shrink-0" /> Excel</button>
          <button type="button" onClick={run(() => onExport('csv'))} className="menu-item"><FileText size={17} className="text-zinc-400 shrink-0" /> CSV</button>
          {onPdf && <button type="button" onClick={run(onPdf)} className="menu-item"><Printer size={17} className="text-zinc-400 shrink-0" /> PDF Raporu</button>}
        </div>
      </AnchoredPanel>
    </div>
  );
}
