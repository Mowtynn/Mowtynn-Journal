import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, FileSpreadsheet, FileText, Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import { DefinitionTitles, Trade } from '../../types';
import { POPOVER } from '../../lib/motion';
import { nyInputToTs, trNow } from '../../lib/tradingTime';
import { useEscapeLayer } from '../../hooks/useEscapeLayer';
import { exportTradesToCSV, exportTradesToExcel } from '../../utils/exportTrades';
import { localDateKey } from '../../utils/math';

type Format = 'excel' | 'csv' | 'pdf';

const FORMATS: { id: Format; label: string; icon: React.ComponentType<{ size?: number; className?: string }>; note: string }[] = [
  { id: 'excel', label: 'Excel', icon: FileSpreadsheet, note: 'Tüm sütunlar ve özet sayfası (.xlsx)' },
  { id: 'csv', label: 'CSV', icon: FileText, note: 'Excel uyumlu düz tablo (.csv)' },
  { id: 'pdf', label: 'PDF', icon: Printer, note: 'Yazdırılabilir rapor, önce önizlenir' },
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
      <button
        type="button"
        aria-label="İndir"
        title="Excel, CSV veya PDF indir"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center justify-center w-9 h-9 rounded-xl border transition-ui shrink-0 cursor-pointer ${
          open ? 'bg-zinc-800 border-zinc-600 text-zinc-100' : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200'
        }`}
      >
        <Download size={14} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            key="trade-export-menu"
            {...POPOVER}
            role="dialog"
            aria-label="İşlemleri indir"
            className="absolute right-0 mt-2 w-[290px] max-w-[calc(100vw-2rem)] bg-zinc-900 border border-zinc-700/80 rounded-2xl shadow-2xl z-50 p-2"
          >
            <div role="group" aria-label="Dosya biçimi" className="grid grid-cols-3 gap-1 p-1 bg-zinc-950 rounded-xl border border-zinc-800/80">
              {FORMATS.map((f) => {
                const on = f.id === format;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setFormat(f.id)}
                    className={`h-8 text-label font-bold rounded-lg border transition-ui flex items-center justify-center gap-1.5 cursor-pointer ${
                      on ? 'bg-blue-500/15 text-blue-300 border-blue-500/30' : 'text-zinc-400 border-transparent hover:text-zinc-200 hover:bg-zinc-800/40'
                    }`}
                  >
                    <f.icon size={13} className={on ? 'text-blue-400' : 'text-zinc-500'} />
                    {f.label}
                  </button>
                );
              })}
            </div>
            <p className="px-2.5 pt-2 pb-1.5 text-label text-zinc-500">{FORMATS.find((f) => f.id === format)!.note}</p>
            {scopes.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={!s.trades.length}
                onClick={() => run(s)}
                className="w-full px-2.5 h-9 text-left text-xs font-medium text-zinc-200 enabled:hover:bg-zinc-800/80 disabled:text-zinc-500 disabled:cursor-default rounded-xl transition-colors flex items-center justify-between gap-3 cursor-pointer"
              >
                {s.label}
                <span className="text-label text-zinc-500 tabular-nums shrink-0">{s.trades.length} işlem</span>
              </button>
            ))}
            <div className="mt-1 pt-2 px-2.5 pb-1 border-t border-zinc-800/80 flex items-center gap-2 text-xs text-zinc-200">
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
                className="w-14 h-8 bg-zinc-950 border border-zinc-700 text-center text-zinc-100 font-bold rounded-lg text-xs tabular-nums focus:outline-none focus:border-blue-500/60"
              />
              işlem
              <button type="button" onClick={runLast} disabled={!trades.length} className="btn-secondary h-8 px-3 ml-auto">
                {format === 'pdf' ? 'Aç' : 'İndir'}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
