import { MODAL_BACKDROP, MODAL_PANEL } from '../lib/motion';
import { smartUpper, getTradeAccountKind, ACCOUNT_KIND_LABELS } from '../constants/constants';
import React, { useEffect, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Download, RefreshCw, X, FileText, Loader2, Printer } from 'lucide-react';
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
        html, body { background: #0a0a0a !important; margin: 0; }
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
        backgroundColor: "#0a0a0a",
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
      toast.success("Rapor başarıyla indirildi.");
    } catch (error) {
      console.error('Failed to generate image:', error);
      toast.error("Rapor oluşturulurken bir hata oluştu.");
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
          className="fixed inset-0 modal-layer modal-dim z-[3500] overflow-y-auto  no-print flex flex-col justify-start items-center p-4 md:p-8"
          onClick={onClose}
        >
        <AnimatePresence>
        {isGenerating && (
          <motion.div
            key="print-generating"
            {...MODAL_BACKDROP}
            className="fixed inset-0 modal-layer bg-zinc-950/95 z-[3600] flex flex-col items-center justify-center font-sans no-print">
            <div role="status" className="px-5 py-4 bg-zinc-900 rounded-2xl flex items-center gap-3 shadow-2xl border border-zinc-700/80">
              <RefreshCw size={18} className="animate-spin text-blue-400 shrink-0" aria-hidden />
              <div className="text-left">
                <h3 className="text-sm font-bold text-zinc-100">Görüntü hazırlanıyor</h3>
                <p className="text-xs text-zinc-400 mt-0.5">Birkaç saniye sürebilir, pencereyi kapatma.</p>
              </div>
            </div>
          </motion.div>
        )}
        </AnimatePresence>
        <motion.div
          key="print-report-modal-content"
          {...MODAL_PANEL}
          className="w-full max-w-4xl rounded-2xl bg-zinc-900 border border-zinc-700/50 shadow-2xl flex flex-col relative overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          
          {/* Header */}
          <div className="modal-header">
            <h2 className="heading-1 flex items-center gap-3">
              <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0 max-sm:hidden">
                <FileText size={16} />
              </div>
              İşlem Raporu
            </h2>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => void handlePrintPdf()}
                aria-label="PDF olarak kaydet / yazdır"
                disabled={isGenerating || isPrinting || activeTrades.length === 0}
                className="btn-primary h-9 px-3.5"
              >
                {isPrinting ? <Loader2 size={15} className="animate-spin" /> : <Printer size={15} />} PDF
              </button>
              <button
                onClick={handleDownloadImage}
                aria-label="Görsel olarak indir (PNG)"
                disabled={isGenerating}
                className="flex items-center justify-center w-9 h-9 rounded-xl border transition-colors cursor-pointer shrink-0 text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/20 disabled:opacity-50"
              >
                {isGenerating ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
              </button>
              <div className="w-px h-6 bg-zinc-800 mx-1 hidden sm:block"></div>
              <button aria-label="Kapat"
                onClick={onClose}
                className="btn-icon"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          
          {/* Paper Frame */}
          <div className={`w-full bg-zinc-950/40 text-zinc-100 ${isGenerating ? "h-auto overflow-visible" : "max-h-[calc(100dvh-var(--nav-h)-9rem)] overflow-y-auto overflow-x-auto custom-scrollbar"}`}>
            
            {/* START OF PRINT REPORT WRAPPER */}
            <div id="print-report-root" ref={reportRef} className={`w-full min-h-full text-zinc-100 select-text p-6 md:p-8 relative mx-auto bg-[#0a0a0a] ${isGenerating ? "overflow-visible min-w-[1024px]" : "overflow-hidden"}`}>
              
              <div className="relative z-10">
                {/* Header Branding Section */}
                <div className="flex flex-col md:flex-row justify-between items-start border-b border-white/10 pb-6 mb-6">
                  <div>
                    <h3 className="text-label font-bold text-zinc-500 uppercase tracking-widest mb-1 font-sans">Performans Raporu · {ACCOUNT_KIND_LABELS[reportKind]}</h3>
                    <h1 className="text-3xl font-black text-white tracking-tight">{activeTitle}</h1>
                    <div className="flex items-center gap-4 mt-2">
                      <p className="text-label text-zinc-400 font-medium">
                        <span className="text-zinc-500">Kapsam:</span> <span className="text-zinc-300 font-semibold">{activeDateRangeText}{span && activeDateRangeText !== span ? ` · ${span}` : ''}</span>
                      </p>
                      <p className="text-label text-zinc-400 font-medium">
                        <span className="text-zinc-500">Oluşturulma Tarihi:</span> <span className="text-zinc-300 font-semibold">{trNow().toLocaleDateString('tr-TR')}</span>
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 md:mt-0 text-right">
                    <div className="text-lg font-black tracking-tight text-white flex items-center justify-end">
                      Trading Journal <span className="text-blue-400 ml-1">by Mowtynn</span>
                    </div>
                  </div>
                </div>

                {/* Grid Metric Cards Dashboard Block */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
                  {/* Total Trades Card */}
                  <div className="border border-zinc-800 bg-zinc-900/60 rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-1.5 relative overflow-hidden">
                    <span className="text-label font-bold tracking-wider text-zinc-400 font-sans uppercase">TOPLAM İŞLEM</span>
                    <span className="text-3xl font-black text-zinc-100 font-sans tracking-tight">{totalTrades}</span>
                    <div className="text-label text-zinc-400 font-medium mt-1">
                      <span className="text-emerald-400 font-bold">{longs} L</span> <span className="text-zinc-500 sm:mx-1">/</span> <span className="text-rose-400 font-bold">{shorts} S</span>
                    </div>
                  </div>
                  {/* Win Rate Card */}
                  <div className="border border-zinc-800 bg-zinc-900/60 rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-1.5 relative overflow-hidden">
                    <span className="text-label font-bold tracking-wider text-zinc-400 font-sans uppercase">KAZANMA ORANI</span>
                    <span className={`text-3xl font-black font-sans tracking-tight ${(beWinRate === null ? totalR >= 0 : winRate >= beWinRate) ? 'text-emerald-400' : 'text-rose-400'}`}>%{winRate.toFixed(1)}</span>
                    {beWinRate !== null && <span className="text-label text-zinc-500">başabaş %{beWinRate.toFixed(0)}</span>}
                    <div className="text-label text-zinc-400 font-medium mt-1">
                      <span className="text-emerald-400 font-bold">{wins} W</span> <span className="text-zinc-500 sm:mx-1">/</span> <span className="text-rose-400 font-bold">{losses} L</span> <span className="text-zinc-500 sm:mx-1">/</span> <span className="text-zinc-400 font-bold">{breakevens} BE</span>
                    </div>
                  </div>
                  {/* Net Profit Card */}
                  <div className="border border-zinc-800 bg-zinc-900/60 rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-1.5 relative overflow-hidden">
                    <span className="text-label font-bold tracking-wider text-zinc-400 font-sans uppercase">BEKLENTİ</span>
                    <span className={`text-3xl font-black font-sans tracking-tight ${totalR > 0 ? 'text-emerald-400' : totalR < 0 ? 'text-rose-400' : 'text-zinc-300'}`}>{formatR(totalTrades > 0 ? totalR / totalTrades : 0)}</span>
                    <span className="text-label text-zinc-400 font-medium mt-1">İşlem başına</span>
                  </div>
                  {/* Net R multiple Card */}
                  <div className="border border-zinc-800 bg-zinc-900/60 rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-1.5 relative overflow-hidden">
                    <span className="text-label font-bold tracking-wider text-zinc-400 font-sans uppercase">NET R</span>
                    <span className={`text-3xl font-black font-sans tracking-tight ${totalR > 0 ? 'text-emerald-400' : totalR < 0 ? 'text-rose-400' : 'text-zinc-300'}`}>
                      {formatR(totalR)}
                    </span>
                    <span className="text-label text-zinc-400 font-medium mt-1">Toplam R</span>
                  </div>
                </div>

              {/* Transactions Table Section */}
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2.5">
                  <h4 className="text-xs font-bold text-zinc-400 uppercase tracking-widest font-sans flex items-center gap-1.5">
                    {smartUpper("İŞLEM GEÇMİŞİ")}
                  </h4>
                  <div className="text-label font-medium text-zinc-500 font-sans tracking-wider">
                    Toplam <strong className="text-zinc-300">{activeTrades.length}</strong> işlem
                  </div>
                </div>
                
                <div className={`bg-zinc-900/60 border border-white/10 rounded-2xl p-2 sm:p-3 shadow-inner ${isGenerating ? 'overflow-visible' : 'overflow-hidden'}`}>
                  <table className="w-full text-left border-collapse text-label font-sans">
                    <thead>
                      <tr className="border-b border-zinc-800 text-label text-zinc-400 uppercase tracking-widest font-sans select-none">
                        <th className="py-2.5 px-3 text-left font-bold">TARİH</th>
                        <th className="py-2.5 px-2 text-left font-bold">PARİTE</th>
                        <th className="py-2.5 px-2 text-center font-bold">YÖN</th>
                        <th className="py-2.5 px-2 text-left font-bold">İŞLEM TİPİ</th>
                        <th className="py-2.5 px-2 text-left font-bold">GİRİŞ (TSİ) · SESSION</th>
                        <th className="py-2.5 px-3 text-right font-bold">R</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-800/80">
                      {activeTrades.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-zinc-500 font-medium">
                            Seçili tarih aralığında kaydedilmiş herhangi bir işlem bulunamadı.
                          </td>
                        </tr>
                      ) : (
                        activeTrades.map((trade) => {
                          const dateObj = nyWallDate(trade.createdAt);
                          const dateStr = dateObj.toLocaleDateString('tr-TR', {
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                          });
                          
                          const r = typeof trade.rr === 'number' && Number.isFinite(trade.rr) ? trade.rr : 0;
                          return (
                            <tr key={trade.id} className="hover:bg-white/[0.02] transition-colors group">
                              {/* Date */}
                              <td className="py-2.5 px-3 text-zinc-300 font-medium font-sans whitespace-nowrap">
                                {dateStr}
                              </td>
                              
                              {/* Asset */}
                              <td className="py-2.5 px-2 font-bold text-white uppercase tracking-wide">
                                {trade.asset}
                              </td>

                              {/* Direction (Yön) */}
                              <td className="py-2.5 px-2 text-center whitespace-nowrap">
                                {trade.type === 'LONG' ? (
                                  <span className="whitespace-nowrap inline-flex items-center justify-center min-w-[50px] px-2.5 py-0.5 rounded-md border border-emerald-500/20 bg-emerald-500/10 text-label font-black text-emerald-400 uppercase tracking-wider font-sans">LONG</span>
                                ) : (
                                  <span className="whitespace-nowrap inline-flex items-center justify-center min-w-[50px] px-2.5 py-0.5 rounded-md border border-rose-500/20 bg-rose-500/10 text-label font-black text-rose-400 uppercase tracking-wider font-sans">SHORT</span>
                                )}
                              </td>

                              <td className="py-2.5 px-2 text-zinc-300 font-medium whitespace-nowrap" lang="en">{trade.trend || '—'}</td>
                              <td className="py-2.5 px-2 text-zinc-300 font-medium whitespace-nowrap tabular-nums" lang="en">
                                {[trade.entryClock, trade.session].filter(Boolean).join(' · ') || '—'}
                              </td>
                              <td className={`py-2.5 px-3 text-right font-bold tabular-nums whitespace-nowrap ${r > 0 ? 'text-emerald-400' : r < 0 ? 'text-rose-400' : 'text-blue-300'}`}>
                                {r === 0 ? 'BE' : formatR(r)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Quality Guarantee/Report Footer Info */}
              <div className="border-t border-white/10 pt-3 mt-6 flex flex-col sm:flex-row justify-between items-center text-label text-zinc-500 font-medium">
                <div>
                  © {trNow().getFullYear()} Trading Journal by Mowtynn. Bu rapor otomatik oluşturulmuştur.
                </div>
                <div className="mt-1 sm:mt-0 italic">
                  {totalTrades} işlem · Oluşturulma: {trNow().toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>
              
              </div> {/* END OF RELATIVE Z-10 */}
            </div>
            {/* END OF PRINT REPORT WRAPPER */}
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
