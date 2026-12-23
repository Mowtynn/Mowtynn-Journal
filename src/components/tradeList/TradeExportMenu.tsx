import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import { DefinitionTitles, Trade } from '../../types';
import { POPOVER } from '../../lib/motion';
import { nyInputToTs, trNow } from '../../lib/tradingTime';
import { useEscapeLayer } from '../../hooks/useEscapeLayer';
import { Segmented } from '../ui/Segmented';
import { exportTradesToCSV, exportTradesToExcel } from '../../utils/exportTrades';
import { localDateKey } from '../../utils/math';

type Format = 'excel' | 'csv' | 'pdf';

const FORMATS: { id: Format; label: string; icon: React.ComponentType<{ size?: number; className?: string }> }[] = [
  { id: 'excel', label: 'Excel', icon: FileSpreadsheet },
  { id: 'csv', label: 'CSV', icon: FileText },
  { id: 'pdf', label: 'PDF', icon: Printer },
];

/** "Son N işlem": geçersiz / negatif / aşırı değer güvenli aralığa çekilir (boş → 7) */
const lastCount = (v: string): number => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 5000) : 7;
};
/** En yeni önce; aynı zamanlı kayıtlar id ile kararlı sırada */
const byEntryTimeDesc = (a: Trade, b: Trade) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

/** Rapor aralığının yanına açık filtre de yazılır */
const within = (range: string, filterText: string) => (filterText ? `${range} · Filtre: ${filterText}` : range);

const nyStart = (y: number, m: number, d: number) => {
  const wall = new Date(y, m, d);
  const pad = (n: number) => String(n).padStart(2, '0');
  return nyInputToTs(`${wall.getFullYear()}-${pad(wall.getMonth() + 1)}-${pad(wall.getDate())}T00:00`) ?? 0;
};
/** Hangi hafta / ay: Türkiye bugünü; sınırlar işlem günleriyle (New York günü) aynı. Üst sınır: ileri tarihli kayıt girmesin */
const between = (trades: Trade[], from: number, to: number) => trades.filter((t) => t.createdAt >= from && t.createdAt < to).sort(byEntryTimeDesc);
const thisWeek = (trades: Trade[]) => {
  const n = trNow();
  const monday = n.getDate() - (n.getDay() === 0 ? 6 : n.getDay() - 1);
  return between(trades, nyStart(n.getFullYear(), n.getMonth(), monday), nyStart(n.getFullYear(), n.getMonth(), monday + 7));
};
const thisMonth = (trades: Trade[]) => {
  const n = trNow();
  return between(trades, nyStart(n.getFullYear(), n.getMonth(), 1), nyStart(n.getFullYear(), n.getMonth() + 1, 1));
};

interface Scope {
  id: string;
  label: string;
  /** Dosya adındaki kapsam */
  file: string;
  /** PDF başlığı ve aralığı */
  title: string;
  range: string;
  trades: Trade[];
}

/** İşlem listesinin dışa aktarma menüsü: önce biçim, sonra kapsam. Her satırda kaç işlem ineceği yazar. */
export function TradeExportMenu({
  trades,
  visible,
  rangeText,
  filterText,
  definitionTitles,
  onReport,
}: {
  /** Üstteki hesap ve filtre menüsünden gelen liste */
  trades: Trade[];
  /** Listede arama ve tarih aralığından sonra görünenler */
  visible: Trade[];
  /** Seçili tarih aralığı (yoksa boş) */
  rangeText: string;
  /** Üstteki açık filtreler (yoksa boş): rapor süzülmüş listeyi "Tüm İşlemler" diye sunmasın */
  filterText: string;
  definitionTitles: DefinitionTitles;
  /** PDF: rapor önizlemesini açar */
  onReport: (r: { title: string; dateRangeText: string; trades: Trade[] }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<Format>('excel');
  const [last, setLast] = useState('5');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  useEscapeLayer(open, () => setOpen(false));

  // Kapsamlar yalnızca menü açıkken hesaplanır
  const scopes = useMemo<Scope[]>(() => {
    if (!open) return [];
    const narrowed = visible.length !== trades.length;
    const base = filterText ? { file: 'Filtrelenmis', title: 'Filtrelenmiş İşlem Raporu', range: `Filtre: ${filterText}` } : { file: 'Tum_Islemler', title: 'İşlem Raporu', range: 'Tüm İşlemler' };
    return [
      narrowed
        ? { id: 'visible', label: 'Listede görünenler', file: 'Filtrelenmis', title: 'Filtrelenmiş İşlem Raporu', range: within(rangeText || 'Arama sonucu', filterText), trades: visible }
        : { id: 'visible', label: filterText ? 'Filtredeki işlemler' : 'Listedeki tüm işlemler', ...base, trades: visible },
      ...(narrowed ? [{ id: 'all', label: 'Arama olmadan tümü', ...base, trades }] : []),
      { id: 'week', label: 'Bu hafta', file: 'Bu_Hafta', title: 'Haftalık İşlem Raporu', range: within('Bu Hafta', filterText), trades: thisWeek(trades) },
      { id: 'month', label: 'Bu ay', file: 'Bu_Ay', title: 'Aylık İşlem Raporu', range: within('Bu Ay', filterText), trades: thisMonth(trades) },
    ];
  }, [open, trades, visible, rangeText, filterText]);

  const run = (s: Omit<Scope, 'id' | 'label'>) => {
    if (!s.trades.length) {
      toast.error('Dışa aktarılacak işlem yok.');
      return;
    }
    setOpen(false);
    if (format === 'pdf') {
      onReport({ title: s.title, dateRangeText: s.range, trades: s.trades });
      return;
    }
    const n = s.trades.length;
    const filename = `Islem_Gecmisi_${s.file}_${localDateKey()}_[${n}_islem]`;
    const options = { title: `İşlem Geçmişi (${s.file.replace(/_/g, ' ')})`, definitionTitles: definitionTitles as unknown as Record<string, string> };
    if (format === 'excel') {
      void toast.promise(exportTradesToExcel(s.trades, filename, options), {
        loading: 'Excel hazırlanıyor…',
        success: `Excel dosyası indirildi (${n} işlem).`,
        error: (e) => e?.message || 'Excel dosyası oluşturulamadı.',
      });
      return;
    }
    try {
      exportTradesToCSV(s.trades, filename, options);
      toast.success(`CSV dosyası indirildi (${n} işlem).`);
    } catch (e: unknown) {
      toast.error((e as Error)?.message || 'CSV dosyası oluşturulamadı.');
    }
  };

  const runLast = () => {
    const n = lastCount(last);
    const list = [...trades].sort(byEntryTimeDesc).slice(0, n);
    run({ file: `Son_${n}_Islem`, title: `Son ${n} İşlem Raporu`, range: within(`Son ${n} İşlem`, filterText), trades: list });
  };

  return (
    <div className="relative" ref={ref}>
      <button type="button" aria-label="İndir" title="Excel, CSV ya da PDF indir" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`btn-icon w-10 h-10 ${open ? 'bg-zinc-800 text-zinc-100' : ''}`}>
        <Download size={17} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div key="trade-export-menu" {...POPOVER} role="dialog" aria-label="İşlemleri indir" className="menu absolute right-0 mt-2 w-[300px] max-w-[calc(100vw-2rem)] z-50">
            <Segmented<Format> label="Dosya biçimi" value={format} onChange={setFormat} className="mb-2" options={FORMATS.map((f) => ({ value: f.id, label: f.label, icon: <f.icon size={15} className="text-zinc-400" /> }))} />
            {scopes.map((s) => (
              <button key={s.id} type="button" disabled={!s.trades.length} onClick={() => run(s)} className="menu-item justify-between">
                {s.label}
                <span className="text-label text-zinc-500 tabular-nums shrink-0">{s.trades.length} işlem</span>
              </button>
            ))}
            <div className="mt-1.5 pt-3 px-3 pb-1.5 border-t border-zinc-800 flex items-center gap-2.5 text-sm text-zinc-200">
              Son
              <input
                type="number"
                inputMode="numeric"
                min="1"
                max={trades.length || 100}
                value={last}
                aria-label="Son kaç işlem"
                onChange={(e) => setLast(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') runLast();
                }}
                className="field w-16 h-9 px-2 text-center tabular-nums"
              />
              işlem
              <button type="button" onClick={runLast} disabled={!trades.length} className="btn-secondary h-9 ml-auto">
                {format === 'pdf' ? 'Aç' : 'İndir'}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
