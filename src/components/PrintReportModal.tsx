import { MODAL_BACKDROP, MODAL_PANEL } from '../lib/motion';
import { getTradeAccountKind, ACCOUNT_KIND_LABELS } from '../constants/constants';
import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Download, X, Loader2, Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import { Trade } from '../types';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { nyWallDate, trNow } from '../lib/tradingTime';
import { breakevenWinRateOf } from '../lib/stats';
import { formatR } from '../lib/format';
import { fileSlug } from '../utils/exportTrades';
import { saveBlob, dataUrlToBlob, waitForPaint, withExportSafeText } from '../lib/download';



interface PrintReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  trades: Trade[];
  title: string;
  dateRangeText: string;
}

export const PrintReportModal: React.FC<PrintReportModalProps> = ({
  isOpen,
  onClose,
  trades,
  title,
  dateRangeText,
}) => {
  useBodyScrollLock(isOpen);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const reportRef = useRef<HTMLDivElement>(null);

  // Preserve displayed state so that content remains intact during exit animation when props are cleared
  const [displayedTrades, setDisplayedTrades] = useState<Trade[]>(trades);
  const [displayedTitle, setDisplayedTitle] = useState<string>(title);
  const [displayedDateRangeText, setDisplayedDateRangeText] = useState<string>(dateRangeText);

  useEffect(() => {
    if (isOpen) {
      setDisplayedTrades(trades);
      setDisplayedTitle(title);
      setDisplayedDateRangeText(dateRangeText);
    }
  }, [isOpen, trades, title, dateRangeText]);

  const activeTrades = isOpen ? trades : displayedTrades;
  const activeTitle = isOpen ? title : displayedTitle;
  const activeDateRangeText = isOpen ? dateRangeText : displayedDateRangeText;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  // 1. Calculations
  const totalTrades = activeTrades.length;
  const wins = activeTrades.filter((t) => t.status === 'WIN').length;
  const losses = activeTrades.filter((t) => t.status === 'LOSS').length;
  const breakevens = activeTrades.filter((t) => t.status === 'BREAKEVEN').length;
  const winRate = totalTrades > 0 ? (wins / totalTrades) * 100 : 0;
  const totalR = activeTrades.reduce((sum, t) => sum + (t.rr || 0), 0);
  // Kazanma oranının rengi sabit %50'ye göre değil, başabaş kazanma oranına göre (R tabanlı sistemde %30 WR kârlı olabilir)
  // Ana Paneldeki başabaş oranıyla aynı fonksiyon (durum bazlı ortalamalar, BE paydada)
  const beWinRate = breakevenWinRateOf(activeTrades);
  const longs = activeTrades.filter((t) => t.type === 'LONG').length;
  // Rapordaki gerçek tarih aralığı (NY): "Bu Hafta" gibi etiketin yanında açık tarihler
  const span = (() => {
    if (activeTrades.length === 0) return '';
    let lo = Infinity;
    let hi = -Infinity;
    activeTrades.forEach((t) => {
      if (t.createdAt < lo) lo = t.createdAt;
      if (t.createdAt > hi) hi = t.createdAt;
    });
    const f = (ts: number) => nyWallDate(ts).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    return f(lo) === f(hi) ? f(lo) : `${f(lo)} – ${f(hi)}`;
  })();
  const shorts = activeTrades.filter((t) => t.type === 'SHORT').length;
  // Liste her zaman tek hesap türünden gelir (üst çubuktaki Prop / Hesapsız); tabloda ayrı sütun yerine başlıkta yazar
  const reportKind = activeTrades.length > 0 ? getTradeAccountKind(activeTrades[0]) : 'PROP';

  /**
   * Gerçek PDF: rapor ayrı bir pencerede uygulamanın stilleriyle açılır ve tarayıcının yazdırma penceresi
   * gelir ("PDF olarak kaydet"). Metin seçilebilir/aranabilir kalır, uzun tablolar sayfalara bölünür.
   */
  const handlePrintPdf = async () => {
    const node = reportRef.current;
      if (!node) return; // pencere bu arada kapandıysa
    if (!node || isPrinting) return;
    setIsPrinting(true);
    // Gizli çerçeve: açılır pencere engelleyicisine takılmaz, ana ekrana eklenmiş uygulamada (PWA) da çalışır.
    // Genişlik A4 yatay sayfa genişliği: rapor masaüstü düzeniyle (4 sütun kart) basılır.
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1123px;height:794px;border:0;opacity:0;pointer-events:none;';
    document.body.appendChild(frame);
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      setIsPrinting(false);
      window.setTimeout(() => frame.remove(), 500);
    };
    try {
      const doc = frame.contentDocument;
      const win = frame.contentWindow;
      if (!doc || !win) throw new Error('frame');
      const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
      const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map((n) => n.outerHTML).join('\n');
      doc.open();
      doc.write(`<!doctype html><html lang="tr" class="${esc(document.documentElement.className)}"><head><meta charset="utf-8"><title>${esc(activeTitle)} · Trading Journal</title><base href="${esc(window.location.origin)}/">${styles}<style>
        @page { size: A4 landscape; margin: 10mm; }
        /* Sayfa kenarını tarayıcı koyu temanın kendi rengiyle (#121212) boyar: rapor da aynı renkte ki çerçeve görünmesin */
        html, body, #print-report-root { background: #121212 !important; margin: 0; }
        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        #print-report-root { min-width: 0 !important; overflow: visible !important; }
        #print-report-root * { overflow: visible !important; }
        tr { break-inside: avoid; }
        thead { display: table-header-group; }
        .no-print { display: none !important; }
      </style></head><body class="${esc(document.body.className)}">${node.outerHTML}</body></html>`);
      doc.close();
      // Stil dosyaları ve yazı tipi yüklenmeden basılırsa rapor stilsiz çıkar: hepsini bekle (en fazla 4 sn)
      const links = Array.from(doc.querySelectorAll('link[rel="stylesheet"]')) as HTMLLinkElement[];
      const loaded = Promise.all(
        links.map((l) => (l.sheet ? Promise.resolve() : new Promise<void>((r) => { l.addEventListener('load', () => r(), { once: true }); l.addEventListener('error', () => r(), { once: true }); }))),
      ).then(() => (doc.fonts?.ready ? doc.fonts.ready.then(() => undefined) : undefined));
      await Promise.race([loaded, new Promise((r) => window.setTimeout(r, 4000))]);
      await new Promise((r) => window.setTimeout(r, 120));
      win.addEventListener('afterprint', cleanup, { once: true });
      win.focus();
      win.print();
      // afterprint gelmeyen tarayıcılar için güvenlik: çerçeve en geç 1 dk sonra kaldırılır
      window.setTimeout(cleanup, 60000);
      // print() bazı tarayıcılarda engellemez; düğme hemen yeniden kullanılabilir olsun
      window.setTimeout(() => setIsPrinting(false), 1500);
    } catch {
      cleanup();
      toast.error('PDF hazırlanamadı. Sayfayı yenileyip tekrar dene.');
    }
  };

  const handleDownloadImage = async () => {
    if (!reportRef.current) return;
    try {
      setIsGenerating(true);
      // Wait a moment for DOM to update with isGenerating classes and base64 images
      // Ultimate Optimization: Use double requestAnimationFrame to wait for the exact moment the browser paints the new layout, 0ms idle time.
      await waitForPaint();
      // Görsel kütüphanesi yalnızca indirme anında yüklenir (açılış paketinde yok)
      const htmlToImage = await import("html-to-image");
      const node = reportRef.current;
      const dataUrl = await withExportSafeText(node, () => htmlToImage.toPng(node, {
        backgroundColor: "#0B0C10",
        pixelRatio: 2,
        imagePlaceholder: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
        filter: (node) => {
          if (node.classList && node.classList.contains('no-print')) {
            return false;
          }
          return true;
        }
      }));
      
      await saveBlob(dataUrlToBlob(dataUrl), `${fileSlug(activeTitle)}.png`);
      toast.success("Rapor indirildi.");
    } catch (error) {
      console.error('Failed to generate image:', error);
      toast.error("Rapor oluşturulamadı, tekrar dene.");
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <>
      {createPortal(
    <AnimatePresence
      onExitComplete={() => {
        if (!isOpen) {
          setDisplayedTrades([]);
        }
      }}
    >
      {isOpen && (
        <motion.div
          key="print-report-modal-backdrop"
          {...MODAL_BACKDROP}
          className="fixed inset-0 modal-layer modal-dim z-[3500] overflow-y-auto no-print flex flex-col justify-start items-center p-4 md:p-8"
          onClick={onClose}
        >
        <AnimatePresence>
        {isGenerating && (
          <motion.div
            key="print-generating"
            {...MODAL_BACKDROP}
            className="fixed inset-0 modal-layer bg-zinc-950/95 z-[3600] flex flex-col items-center justify-center font-sans no-print">
            <div role="status" className="flex items-center gap-3 text-sm text-zinc-200">
              <Loader2 size={20} className="animate-spin text-blue-400 shrink-0" aria-hidden /> Görüntü hazırlanıyor
            </div>
          </motion.div>
        )}
        </AnimatePresence>
        <motion.div
          key="print-report-modal-content"
          {...MODAL_PANEL}
          className="w-full max-w-4xl rounded-2xl bg-zinc-900 border border-zinc-700/70 shadow-2xl flex flex-col relative overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          
          {/* Header */}
          <div className="modal-header">
            <h2 className="text-lg font-semibold text-zinc-100">İşlem raporu</h2>
            <div className="flex items-center gap-1 shrink-0 -mr-2">
              <button type="button" onClick={() => void handlePrintPdf()} aria-label="PDF olarak kaydet / yazdır" disabled={isGenerating || isPrinting || activeTrades.length === 0} className="btn-primary mr-1">
                {isPrinting ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />} PDF
              </button>
              <button type="button" onClick={handleDownloadImage} aria-label="Görsel olarak indir (PNG)" title="Görsel olarak indir" disabled={isGenerating} className="btn-icon">
                {isGenerating ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
              </button>
              <button type="button" aria-label="Kapat" onClick={onClose} className="btn-icon"><X size={19} /></button>
            </div>
          </div>

          {/* Paper Frame */}
          <div className={`w-full bg-zinc-950/40 text-zinc-100 ${isGenerating ? "h-auto overflow-visible" : "max-h-[calc(100dvh-var(--nav-h)-9rem)] overflow-y-auto overflow-x-auto custom-scrollbar"}`}>
            
            <div id="print-report-root" ref={reportRef} className={`w-full min-h-full text-zinc-200 select-text p-6 md:p-10 mx-auto bg-zinc-950 ${isGenerating ? "overflow-visible min-w-[1024px]" : "overflow-hidden"}`}>
              <header className="flex flex-col md:flex-row justify-between items-start gap-x-8 gap-y-2 pb-7">
                <div>
                  <h1 className="text-3xl font-semibold text-zinc-50">{activeTitle}</h1>
                  <p className="mt-1.5 text-sm text-zinc-400">{ACCOUNT_KIND_LABELS[reportKind]}, {activeDateRangeText}{span && activeDateRangeText !== span ? ` (${span})` : ''}</p>
                </div>
                <p className="text-sm text-zinc-500 md:text-right">Trading Journal<br className="max-md:hidden" /> {trNow().toLocaleDateString('tr-TR')}</p>
              </header>

              <dl className="grid grid-cols-2 md:grid-cols-4 gap-x-8 gap-y-6 py-6 border-y border-zinc-800">
                {[
                  { label: 'Net R', value: formatR(totalR), cls: totalR > 0 ? 'text-emerald-400' : totalR < 0 ? 'text-rose-400' : 'text-zinc-100', sub: 'toplam' },
                  { label: 'İşlem', value: String(totalTrades), cls: 'text-zinc-100', sub: `${longs} Long, ${shorts} Short` },
                  { label: 'Kazanma oranı', value: `%${winRate.toFixed(1)}`, cls: 'text-zinc-100', sub: `${wins} kazanç, ${losses} kayıp${breakevens ? `, ${breakevens} BE` : ''}${beWinRate !== null ? `, başabaş %${beWinRate.toFixed(0)}` : ''}` },
                  { label: 'İşlem başı', value: formatR(totalTrades > 0 ? totalR / totalTrades : 0), cls: totalR > 0 ? 'text-emerald-400' : totalR < 0 ? 'text-rose-400' : 'text-zinc-100', sub: 'ortalama' },
                ].map((x) => (
                  <div key={x.label}>
                    <dt className="text-sm text-zinc-400">{x.label}</dt>
                    <dd className={`mt-0.5 text-2xl font-semibold tabular-nums ${x.cls}`}>{x.value}</dd>
                    <dd className="mt-1 text-label text-zinc-500 tabular-nums">{x.sub}</dd>
                  </div>
                ))}
              </dl>

              <table className="w-full text-left border-collapse text-sm mt-5">
                <thead>
                  <tr className="text-label text-zinc-500 select-none">
                    {['Tarih', 'Parite', 'Yön', 'İşlem tipi', 'Giriş (Türkiye)', 'Session'].map((h) => <th key={h} className="py-3 pr-4 font-medium">{h}</th>)}
                    <th className="py-3 text-right font-medium">R</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80 border-t border-zinc-800/80">
                  {activeTrades.length === 0 ? (
                    <tr><td colSpan={7} className="py-8 text-zinc-500">Seçili aralıkta işlem yok.</td></tr>
                  ) : (
                    activeTrades.map((trade) => {
                      const r = typeof trade.rr === 'number' && Number.isFinite(trade.rr) ? trade.rr : 0;
                      return (
                        <tr key={trade.id} className="whitespace-nowrap">
                          <td className="py-2.5 pr-4 text-zinc-400 tabular-nums">{nyWallDate(trade.createdAt).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' })}</td>
                          <td className="py-2.5 pr-4 font-medium text-zinc-100">{trade.asset}</td>
                          <td className={`py-2.5 pr-4 ${trade.type === 'LONG' ? 'text-emerald-300' : 'text-rose-300'}`}>{trade.type === 'LONG' ? 'Long' : 'Short'}</td>
                          <td className="py-2.5 pr-4 text-zinc-300" lang="en">{trade.trend || '—'}</td>
                          <td className="py-2.5 pr-4 text-zinc-300 tabular-nums">{trade.entryClock || '—'}</td>
                          <td className="py-2.5 pr-4 text-zinc-300" lang="en">{trade.session || '—'}</td>
                          <td className={`py-2.5 text-right font-semibold tabular-nums ${r > 0 ? 'text-emerald-400' : r < 0 ? 'text-rose-400' : 'text-zinc-300'}`}>{r === 0 ? 'BE' : formatR(r)}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </motion.div>
      </motion.div>
      )}
    </AnimatePresence>,
    document.body
  )}
    </>
  );
};
