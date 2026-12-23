import { saveBlob, dataUrlToBlob, waitForPaint, withExportSafeText } from "../lib/download";
import { fileSlug } from "../utils/exportTrades";
import { EASE } from '../lib/motion';
import { MODAL_BACKDROP, MODAL_PANEL } from '../lib/motion';

/** İşlemler arası geçiş eğrisi: expo'dan daha yumuşak başlayan, uzun süzülen bir yavaşlama */

import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, animate } from "motion/react";
import toast from "react-hot-toast";
import { Trade, DefinitionTitles } from "../types";
import { DEFAULT_DEFINITION_TITLES, cleanDefinitionTitleString } from "../constants/constants";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { useEscapeLayer } from "../hooks/useEscapeLayer";
import { isChartShareLink, resolveChartImage, recoverChartImage, chartCrossOrigin, markChartNoCors, prefetchChart } from "../lib/chartLink";
import { chartFrame, chartRatio, DEFAULT_CHART_RATIO, fitChart, frameRatioOf, rememberChartRatio } from "../lib/chartRatio";
import { AlertCircle, ChevronLeft, ChevronRight, Download, ExternalLink, Loader2, Maximize2, Monitor, Pencil, Trash2, X } from "lucide-react";
import { Direction, rText, rTone } from "./tradeList/TradeTable";
import { nyWallDate, nyDateKey } from "../lib/tradingTime";
import { ResultPanel } from "./tradeDetail/TradeInsightPanels";
import { expectancyWithout } from "../lib/tradeInsight";
import { asksEntryClock, tradeConfirmations } from "../lib/tradeModel";
import { useAllTrades } from "../lib/allTradesContext";
import { dayContextOf } from "../lib/dayContext";
import { formatR } from "../lib/format";

interface TradeDetailModalProps {
  trade: Trade | null;
  onClose: () => void;
  onEdit: (trade: Trade) => void;
  onDelete?: (id: string) => void;
  definitionTitles?: DefinitionTitles;
  /** Gezinme listesi (ekranda görünen sırayla); verilirse ← / → ile işlemler arası geçilir */
  navList?: Trade[] | null;
  onNavigate?: (trade: Trade) => void;
}

/**
 * Notlar kutusunun en küçük yüksekliği: 2-3 cümle (kısa ekranda biraz daha az); pencere ölçümünde bu değer sayılır.
 * Sıkı yerleşimde (dense) daha az: sol sütun hiçbir ekranda kaymasın, uzun not kendi kutusunda kayar.
 */
const notesBoxMinH = (vh: number, dense = 0) => (dense >= 3 ? 20 : dense === 2 ? 26 : dense === 1 ? 44 : vh < 820 ? 52 : 72);
/** Sol sütun sıkılığı: 0 normal · 1 sık satırlar · 2 daha sık (cetvel ve eksik listesi gizli) · 3 en sık (çok kısa ekran). Pencere sığmazsa kademeli artar. */
const DenseCtx = React.createContext(0);
/** Not bölümünün metin dışındaki yüksekliği: başlık satırı + aradaki boşluk + üst boşluk */
const notesCardChrome = (dense = 0) => (dense ? 46 : 52);

/** Sol sütunun en dolu hali (aynı gün kartı, eski kayıtların alanları, not), sık yerleşimde: üst kenar bu boya göre de seçilir */
const LEFT_FULL = 520;
/** Çok dar ya da çok geniş görselde kutu bu oranda kalır (görsel içine sığar, kırpılmaz) */
const clampAspect = (a: number) => Math.min(2.6, Math.max(1.2, a));

const T = (v: string | undefined, fallback: string) => cleanDefinitionTitleString(v) || fallback;

const TradeDetailModal = React.memo(function TradeDetailModal({ 
  trade, 
  onClose, 
  onEdit, 
  onDelete,
  definitionTitles = DEFAULT_DEFINITION_TITLES,
  navList,
  onNavigate,
}: TradeDetailModalProps) {
  // Grafiği uygulamanın içinde tam ekran büyütme (Esc / tıklama ile kapanır)
  const [zoomOpen, setZoomOpen] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [isImageLoading, setIsImageLoading] = useState(true);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [resolvedImageUrl, setResolvedImageUrl] = useState<string | null>(null);
  // Görsel sunucusu CORS başlığı göndermiyorsa (ör. OpenMarket) crossOrigin olmadan yeniden denenir; görsel görünür, indirilen PNG'de boş kalabilir
  const [noCors, setNoCors] = useState(false);

  // Preserve displayedTrade so that content remains intact during exit animation when trade prop is cleared
  const [displayedTrade, setDisplayedTrade] = useState<Trade | null>(trade);

  useBodyScrollLock(!!(trade || displayedTrade));
  // Escape önce büyütülmüş grafiği, sonra detayı kapatır
  useEscapeLayer(!!trade, onClose);
  useEscapeLayer(!!trade && zoomOpen, () => setZoomOpen(false));

  useEffect(() => {
    if (trade) {
      setDisplayedTrade(trade);
    }
  }, [trade]);

  const currentTrade = trade || displayedTrade;
  // Ortalama R beklentisi için tüm işlemler (App'ten)
  const allTrades = useAllTrades();
  const expectancy = React.useMemo(
    () => (currentTrade && allTrades ? expectancyWithout(currentTrade, allTrades) : null),
    [currentTrade, allTrades],
  );
  // Aynı gün açılan diğer işlemler (NY günü × hesap türü), gün toplamı ve USD yönü
  const dayCtx = React.useMemo(() => (currentTrade ? dayContextOf(currentTrade, allTrades) : null), [currentTrade, allTrades]);
  // İşlemler arası geçiş: liste ekrandaki sırayı izler (← önceki, → sonraki)
  const navIndex = React.useMemo(
    () => (navList && currentTrade ? navList.findIndex((t) => t.id === currentTrade.id) : -1),
    [navList, currentTrade],
  );
  const canNav = !!onNavigate && !!navList && navIndex >= 0 && navList.length > 1;
  const prevTrade = canNav && navIndex > 0 ? navList![navIndex - 1] : null;
  const nextTrade = canNav && navIndex < navList!.length - 1 ? navList![navIndex + 1] : null;
  // İşlemler arası geçiş yönü: içerik geldiği yönden hafifçe kayarak belirir (← önceki, → sonraki)
  const navDirRef = React.useRef(0);
  // Önceki / sonraki işlemin grafiği arka planda hazırlanır: oklarla geçişte görsel beklemeden gelir
  React.useEffect(() => {
    if (!trade) return;
    const t = window.setTimeout(() => {
      prefetchChart(nextTrade?.screenshot);
      prefetchChart(prevTrade?.screenshot);
    }, 150);
    return () => window.clearTimeout(t);
  }, [trade, prevTrade?.screenshot, nextTrade?.screenshot]);
  const goPrev = React.useCallback(() => { if (prevTrade && onNavigate) { navDirRef.current = -1; onNavigate(prevTrade); } }, [prevTrade, onNavigate]);
  const goNext = React.useCallback(() => { if (nextTrade && onNavigate) { navDirRef.current = 1; onNavigate(nextTrade); } }, [nextTrade, onNavigate]);

  const [imgAspect, setImgAspect] = useState<number | null>(null);
  // Pencerenin çerçevesi listedeki grafiklerin ortanca oranına göre, yalnızca açılışta seçilir: gezerken değişmez
  const wasOpen = useRef(false);
  const frameRatio = useRef(DEFAULT_CHART_RATIO);
  if (!!trade !== wasOpen.current) {
    wasOpen.current = !!trade;
    if (trade) frameRatio.current = frameRatioOf((navList?.length ? navList : [trade]).map((t) => t.screenshot));
  }
  // Görseli gösterilen link: geç gelen kurtarma sonucu başka işleme geçildiyse uygulanmaz
  const shotRef = useRef('');
  React.useEffect(() => {
    setImageError(false);
    setNoCors(false);
    const screenshot = trade?.screenshot || (!trade ? displayedTrade?.screenshot : undefined);
    shotRef.current = screenshot || '';
    const known = chartRatio(screenshot);
    setImgAspect(known === null ? null : clampAspect(known));
    if (!screenshot) {
      setResolvedImageUrl(null);
      setIsImageLoading(false);
      return;
    }
    
    setIsImageLoading(true);
    let alive = true;
    resolveChartImage(screenshot).then((url) => {
      if (!alive) return;
      if (!url) {
        // Kayıtlı görsel bulunamadı (silinmiş / erişim yok): sonsuz yükleniyor yerine hata göster
        setResolvedImageUrl(null);
        setIsImageLoading(false);
        setImageError(true);
        return;
      }
      // CORS'suz olduğu bilinen sunucuda görsel ilk denemede düz istekle alınır (iki kez indirilmez)
      setNoCors(!chartCrossOrigin(url));
      setResolvedImageUrl(url);
    });
    return () => {
      alive = false;
    };
  }, [trade?.screenshot, displayedTrade?.screenshot]);

  const contentRef = React.useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const leftColRef = useRef<HTMLDivElement>(null);

  /**
   * Masaüstü (≥1024px) boyutlandırma.
   * - Genişlik ve üst kenar her işlemde aynı (ekrana ve başvuru oranına bağlı): gezerken pencere zıplamaz, oklar yerinde kalır.
   * - Grafik kutusu tam olarak görselin oranında (kutunun içinde boşluk yok); oran farkı yalnızca alt kenarı oynatır.
   * - Yükseklik: grafik ya da sol sütun, hangisi uzunsa. Sol sütunun doğal yüksekliği çocukların toplamıdır
   *   (notlar en küçük boyutuyla sayılır).
   */
  const [viewport, setViewport] = useState(() => ({ w: typeof window !== 'undefined' ? window.innerWidth : 0, h: typeof window !== 'undefined' ? window.innerHeight : 0 }));
  useEffect(() => {
    let raf = 0;
    const onResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setViewport({ w: window.innerWidth, h: window.innerHeight }));
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
    };
  }, []);
  // İçerik boyutu değişince (yazı tipi yüklenmesi, işlem değişimi, düzen) ölçüm yenilenir; notlar izlenmez (esneyen alan)
  const [measureTick, setMeasureTick] = useState(0);
  useEffect(() => {
    const left = leftColRef.current;
    const header = headerRef.current;
    if (!left || !header || typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setMeasureTick((t) => t + 1));
    });
    ro.observe(header);
    Array.from(left.children).forEach((k) => {
      if (!(k as HTMLElement).dataset.notes) ro.observe(k);
    });
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [currentTrade?.id, isExporting]);
  const [fit, setFit] = useState<{ w?: number; h: number; top?: number; leftW?: number; cw?: number; ch?: number } | null>(null);
  const [dense, setDense] = useState(0);
  const denseKeyRef = useRef('');
  // Görsel yüklenirken de grafik alanı ayrılır; oran sabit olduğu için görsel gelince pencere yeniden boyutlanmaz. Yalnızca hata olursa grafik yok sayılır
  const shotKey = currentTrade?.screenshot || '';
  const hasChart = !!(shotKey && !imageError);
  // Telefon / tablet: görsel kutunun tam genişliğinde, kutu görselin yüksekliği kadar (üst / alt boşluk yok)
  const phoneChart = hasChart && !isExporting && viewport.w < 1024;
  useLayoutEffect(() => {
    const left = leftColRef.current;
    const header = headerRef.current;
    if (!currentTrade || isExporting || !left || !header || viewport.w < 1024) {
      setFit(null);
      if (dense) setDense(0);
      return;
    }
    // Yeni işlem / ekran boyutu: önce normal yerleşimle ölç
    const denseKey = `${currentTrade.id}|${viewport.w}|${viewport.h}|${hasChart}`;
    if (denseKeyRef.current !== denseKey) {
      denseKeyRef.current = denseKey;
      if (dense) {
        setDense(0);
        return;
      }
    }
    // Kullanılabilir alan: pencereyi taşıyan katmanın iç boyutu (kaydırma çubuğu, iç boşluk ve üst çubuk düşülmüş)
    const overlay = contentRef.current?.parentElement;
    const navH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h')) || 0;
    // Pencere ekranın en çok %90'ı kadar geniş (kenarlarda nefes payı), çok geniş ekranlarda en çok 1600px
    let maxW = Math.min(viewport.w - 24, 1600, Math.round(viewport.w * 0.9));
    let maxH = viewport.h - navH - 24;
    if (overlay) {
      const os = getComputedStyle(overlay);
      maxW = Math.min(maxW, overlay.clientWidth - parseFloat(os.paddingLeft) - parseFloat(os.paddingRight));
      maxH = Math.min(maxH, overlay.clientHeight - parseFloat(os.paddingTop) - parseFloat(os.paddingBottom));
    }
    const headerH = header.offsetHeight;
    const leftW = Math.round(Math.min(450, Math.max(400, viewport.w * 0.3)));
    // Sol sütunun doğal yüksekliği (notlar en küçük yüksekliğiyle)
    const kids = Array.from(left.children) as HTMLElement[];
    const cs = getComputedStyle(left);
    // +2: offsetHeight tam sayıya yuvarlar; birkaç kartın küsuratı toplanınca sütun 1px taşıp kaydırma çubuğu çıkarmasın
    let leftNeed = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + 2;
    kids.forEach((k) => {
      const ks = getComputedStyle(k);
      const m = (parseFloat(ks.marginTop) || 0) + (parseFloat(ks.marginBottom) || 0);
      // Notlar: başlık + en küçük kutu (bölüm esnediği için kendi yüksekliği ölçülmez)
      // Notlar kartı stilindeki en küçük yüksekliğin aynısı sayılır (ölçüm ile yerleşim birebir)
      leftNeed += m + (k.dataset.notes ? notesBoxMinH(viewport.h, dense) + notesCardChrome(dense) : k.offsetHeight);
    });
    const BORDER = 2;
    const padX = 40;
    const fixedR = BORDER + 40; // grafik kutusunun kenarı + panelin iç boşluğu
    const frame = chartFrame({
      ratio: frameRatio.current,
      maxW: maxW - leftW - padX - BORDER * 2,
      maxH: maxH - headerH - fixedR - BORDER,
      chrome: headerH + fixedR + BORDER,
      room: maxH,
      tallest: headerH + LEFT_FULL + BORDER,
    });
    // Sol sütun pencereye sığmıyorsa bir kademe sıklaştır ve yeniden ölç (en çok 3 kademe). İlk kademe üst kenarı korumak için
    if (dense < 3 && headerH + leftNeed + BORDER > maxH - (dense === 0 ? frame.top : 0) + 0.5) {
      setDense(dense + 1);
      return;
    }
    if (frame.w < 200) {
      setFit({ h: Math.min(maxH, headerH + leftNeed + BORDER) });
      return;
    }
    const w = leftW + frame.w + BORDER + padX + BORDER;
    // Grafik kutusu görselin kendi oranında: etrafında boşluk kalmaz (görsel yoksa ya da açılmadıysa kutu çerçeveyi doldurur)
    const { w: cw, h: ch } = fitChart(frame, hasChart ? imgAspect ?? frameRatio.current : frameRatio.current);
    // Sol sütun grafikten uzunsa en çok iki kademe sıklaşır (grafiğin altında boşluk kalmasın)
    if (dense < 2 && leftNeed > ch + fixedR + 24) {
      setDense(dense + 1);
      return;
    }
    const h = Math.min(maxH, headerH + Math.max(leftNeed, ch + fixedR) + BORDER);
    const top = Math.max(0, Math.min(frame.top, maxH - h));
    setFit(hasChart ? { w, h, top, leftW, cw, ch } : { w, h, top, leftW });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTrade?.id, hasChart, viewport.w, viewport.h, isExporting, measureTick, imgAspect, dense]);

  const handleDownload = async () => {
    if (!contentRef.current) return;
    try {
      setIsDownloading(true);
      setIsExporting(true); // Triggers layout changes
      
      // Wait a moment for DOM to update with isExporting classes and base64 image
      // Ultimate Optimization: Use double requestAnimationFrame to wait for the exact moment the browser paints the new layout, 0ms idle time.
      await waitForPaint();
      // Görsel kütüphanesi yalnızca indirme anında yüklenir (açılış paketinde yok)
      const htmlToImage = await import("html-to-image");
      const node = contentRef.current;
      if (!node) return; // pencere bu arada kapandıysa
      const dataUrl = await withExportSafeText(node, () => htmlToImage.toPng(node, {
        backgroundColor: "#14161C",
        pixelRatio: 2,
        // Removed cacheBust: true to prevent TradingView S3 403 Forbidden errors
        imagePlaceholder: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
        filter: (node: HTMLElement) => {
          if (node.classList && node.classList.contains('no-export')) {
            return false;
          }
          return true;
        }
      }));
      
      const dateStr = currentTrade?.createdAt ? nyDateKey(currentTrade.createdAt) : 'export';
      await saveBlob(dataUrlToBlob(dataUrl), `${fileSlug(currentTrade?.asset || 'Trade')}_${dateStr}.png`);
    } catch (error) {
      console.error("Görsel oluşturulurken hata:", error);
      toast.error("Görsel oluşturulamadı. Grafik linki açılmıyor olabilir, tekrar dene.");
    } finally {
      setIsExporting(false);
      setIsDownloading(false);
    }
  };

  useEffect(() => {
    if (trade) {
      setImageError(false);
    } else {
      setZoomOpen(false);
    }
  }, [trade]);

  useEffect(() => {
    const handleKeys = (e: KeyboardEvent) => {
      if (zoomOpen) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setZoomOpen(false); }
        return;
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const el = e.target as HTMLElement | null;
        if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
        e.preventDefault();
        if (e.key === 'ArrowLeft') goPrev(); else goNext();
        return;
      }
    };
    if (trade) {
      window.addEventListener('keydown', handleKeys);
    }
    return () => window.removeEventListener('keydown', handleKeys);
  }, [trade, goPrev, goNext, zoomOpen]);

  const bodyRef = React.useRef<HTMLDivElement>(null);
  const headInfoRef = React.useRef<HTMLDivElement>(null);
  // Yeni işleme geçince paneller en üstten başlasın; gezinmeyle gelindiyse hafif yönlü geçiş
  // (yalnızca opacity + transform; içerik yeniden bağlanmaz, görseller yeniden yüklenmez)
  React.useEffect(() => {
    contentRef.current?.querySelectorAll<HTMLElement>('.custom-scrollbar').forEach((el) => { el.scrollTop = 0; });
    const dir = navDirRef.current;
    navDirRef.current = 0;
    if (!dir || typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    // Geçiş: pencere ve zemin sabit kalır. İçerik tek parça halinde, geldiği yönden kısa bir kaymayla ve
    // hızlı bir solmayla yerine oturur (kademesiz, 0,16 sn): art arda ok tuşuyla gezerken bile takılmaz,
    // her basış önceki animasyonu keser. Sayaç (n / toplam) hareket etmez: oklarla aynı hizada sabit durur.
    const controls = [
      bodyRef.current && animate(bodyRef.current, { opacity: [0.5, 1], x: [dir * 6, 0] }, { duration: 0.16, ease: EASE }),
      headInfoRef.current && animate(headInfoRef.current, { opacity: [0.5, 1] }, { duration: 0.16, ease: 'easeOut' }),
    ];
    return () => controls.forEach((c) => c && c.stop());
  }, [currentTrade?.id]);

  // Dokunmatik ekranda yatay kaydırmayla işlemler arası geçiş (sola: sonraki, sağa: önceki); dikey kaydırma etkilenmez
  const swipeRef = React.useRef<{ x: number; y: number; t: number } | null>(null);
  const onSwipeStart = (e: React.TouchEvent) => {
    const p = e.touches[0];
    swipeRef.current = e.touches.length === 1 ? { x: p.clientX, y: p.clientY, t: Date.now() } : null;
  };
  const onSwipeEnd = (e: React.TouchEvent) => {
    const s0 = swipeRef.current;
    swipeRef.current = null;
    if (!s0 || !canNav) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - s0.x;
    const dy = p.clientY - s0.y;
    if (Date.now() - s0.t > 600 || Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (dx < 0) goNext(); else goPrev();
  };

  if (!currentTrade) return null;


  // Tarih New York gününe göre gösterilir (saat tutulmuyor)
  const formatDate = (timestamp: number) => {
    return nyWallDate(timestamp).toLocaleDateString('tr-TR', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  return createPortal(
    <>
      <AnimatePresence
        onExitComplete={() => {
          if (!trade) setDisplayedTrade(null);
        }}
      >
        {trade && (
          <motion.div 
            key="trade-detail-backdrop"
            {...MODAL_BACKDROP}
            onClick={onClose}
             className="modal-overlay modal-layer modal-dim !p-2 sm:!p-4 lg:!p-3"
          >
            <motion.div 
              key="trade-detail-content"
              ref={contentRef}
              {...MODAL_PANEL}
              style={{ 
                // Dışa aktarırken pencere ekran yüksekliğiyle sınırlanmaz (.modal-layer > * kuralı): uzun notlar PNG'de kesilmesin
                ...(isExporting ? { margin: 0, padding: 0, boxShadow: 'none', borderRadius: 0, border: 'none', transform: 'none', maxHeight: 'none' } : {}),
                ...(fit && !isExporting ? { height: fit.h, ...(fit.w ? { width: fit.w, maxWidth: 'none', marginTop: fit.top, marginBottom: 'auto' } : { maxWidth: 1080 }) } : {}),
              }}
              onClick={(e) => e.stopPropagation()}
              // İşlem ekleme penceresiyle aynı boyut: aynı genişlik basamakları ve ekranın %96'sına kadar yükseklik
              className={`w-full modal-content relative ${
                isExporting 
                  ? 'max-w-6xl h-auto max-h-none overflow-visible shadow-none rounded-none border-0 m-0 p-0 bg-zinc-950' 
                  // Yükseklik = üst çubuğun altındaki alan − katmanın iç boşluğu (mobil 0.5rem, masaüstü 1rem; üst + alt).
                  // Eskiden 96vh / genel sınır yalnızca 1rem düşüyordu: masaüstünde pencere 16px taşıp katmanı kaydırıyordu.
                  : 'max-w-6xl xl:max-w-7xl 2xl:max-w-[1440px] h-[calc(100dvh_-_var(--nav-h,0px)_-_1rem)] sm:h-[calc(100dvh_-_var(--nav-h,0px)_-_2rem)] overflow-hidden'
              }`}
            >
              {/* Başlık: işlem solda, gezinme ve eylemler sağda */}
              <div ref={headerRef} className="flex items-center justify-between gap-3 px-5 sm:px-6 py-3.5 border-b border-zinc-800">
                <div ref={headInfoRef} className={`flex min-w-0 flex-1 gap-x-5 gap-y-0.5 ${isExporting ? 'flex-wrap items-baseline' : 'max-xl:flex-col xl:items-baseline'}`}>
                  <h2 className="flex items-baseline gap-3 text-lg font-semibold text-zinc-100 whitespace-nowrap">
                    {currentTrade.asset}
                    <span className="text-sm font-medium self-center"><Direction type={currentTrade.type} /></span>
                  </h2>
                  <p className={`text-sm text-zinc-400 whitespace-nowrap ${isExporting ? '' : 'truncate'}`}>
                    {formatDate(currentTrade.createdAt)}
                    {currentTrade.entryClock && <span>, {currentTrade.entryClock}</span>}
                    {currentTrade.session && <span lang="en"> {currentTrade.session}</span>}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0 no-export">
                  {canNav && (
                    <div className="hidden sm:flex items-center mr-2">
                      <button type="button" aria-label="Önceki İşlem" onClick={goPrev} disabled={!prevTrade} className="btn-icon"><ChevronLeft size={19} /></button>
                      {/* Sayacın genişliği toplam sayının hanesinden: 9 → 10 → 100'e geçerken oklar yerinden oynamaz */}
                      <span aria-live="polite" className="text-center whitespace-nowrap text-label tabular-nums text-zinc-500" style={{ minWidth: `${String(navList!.length).length * 2 + 3}ch` }}>
                        {navIndex + 1} / {navList!.length}
                      </span>
                      <button type="button" aria-label="Sonraki İşlem" onClick={goNext} disabled={!nextTrade} className="btn-icon"><ChevronRight size={19} /></button>
                    </div>
                  )}
                  <button type="button" aria-label="Düzenle" title="Düzenle" onClick={() => { onEdit(currentTrade); onClose(); }} className="btn-icon max-sm:hidden"><Pencil size={16} /></button>
                  {onDelete && (
                    <button type="button" aria-label="Sil" title="Sil" onClick={() => { onDelete?.(currentTrade.id); onClose(); }} className="btn-icon max-sm:hidden hover:text-rose-300!"><Trash2 size={16} /></button>
                  )}
                  <button type="button" onClick={handleDownload} aria-label="Görsel Olarak İndir (PNG)" title="Görsel Olarak İndir" disabled={isDownloading} className="btn-icon">
                    {isDownloading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                  </button>
                  <button type="button" aria-label="Kapat" onClick={(e) => { e.stopPropagation(); onClose(); }} className="btn-icon"><X size={19} /></button>
                </div>
              </div>

              <div ref={bodyRef} onTouchStart={onSwipeStart} onTouchEnd={onSwipeEnd} className={`flex flex-col lg:flex-row flex-1 min-h-0 ${isExporting ? 'overflow-hidden' : 'overflow-y-auto lg:overflow-hidden custom-scrollbar'}`}>
                {/* Sol sütun: kutusuz, ince ayraçlı. Telefonda sütun kabı kalkar (contents): sonuç, grafik, bilgiler, not sırası */}
                <div ref={leftColRef} style={fit?.leftW ? { width: fit.leftW } : undefined} className={`max-lg:contents max-lg:[&>*]:order-3 max-lg:[&>*]:px-5 w-full lg:w-[40%] shrink-0 border-r border-zinc-800 ${dense >= 3 ? 'px-6 py-3' : dense ? 'px-6 py-4' : 'px-6 py-5'} ${isExporting ? 'overflow-visible' : 'flex flex-col lg:overflow-y-auto custom-scrollbar'}`}>
                  <DenseCtx.Provider value={isExporting ? 0 : dense}>
                    {currentTrade.quickEntry === true && !isExporting && (
                      <div className="max-lg:order-none! max-lg:mt-4 lg:mb-4 flex items-center gap-3 text-sm text-amber-200">
                        <span className="flex-1 min-w-0">Hızlı kayıt, ayrıntısı eksik.</span>
                        <button type="button" onClick={() => { onEdit(currentTrade); onClose(); }} className="btn-secondary h-9">Tamamla</button>
                      </div>
                    )}

                    <ResultPanel dense={isExporting ? 0 : dense} expectancy={expectancy} realizedR={typeof currentTrade.rr === "number" && Number.isFinite(currentTrade.rr) ? currentTrade.rr : 0} />

                    {/* Girdiler, formdaki sırayla. Formdan kalkan alanlar yalnızca değeri olan eski işlemlerde görünür */}
                    <dl className={`divide-y divide-zinc-800/80 border-t border-zinc-800/80 ${dense ? 'mt-3' : 'mt-5'} max-lg:mt-2 max-lg:mx-5 max-lg:px-0!`}>
                      <Fact label={T(definitionTitles.trendTypes, "İşlem Tipi")}>{currentTrade.trend}</Fact>
                      {(currentTrade.entryClock || asksEntryClock(currentTrade)) && <Fact label={T(definitionTitles.entryClock, "Giriş Saati")}>{currentTrade.entryClock}</Fact>}
                      <Fact label={T(definitionTitles.sessions, "Session")}>{currentTrade.session}</Fact>
                      {currentTrade.level && <Fact label={T(definitionTitles.levels, "Seviye")}>{currentTrade.level}</Fact>}
                      {currentTrade.sweepTime && <Fact label={T(definitionTitles.sweepTime, "POI Sweep Time")}>{currentTrade.sweepTime}</Fact>}
                      {currentTrade.target && <Fact label={T(definitionTitles.target, "Target")}>{currentTrade.target}</Fact>}
                      {tradeConfirmations(currentTrade).length > 0 && <Fact label={T(definitionTitles.premiumDiscounts, "Confirmations")}>{tradeConfirmations(currentTrade).join(", ")}</Fact>}
                      {currentTrade.asiaRange && <Fact label={T(definitionTitles.asiaRange, "Asia Range")}>{currentTrade.asiaRange}</Fact>}
                      {/* O günün diğer işlemleri: tıklayınca o işleme geçilir */}
                      {dayCtx && !isExporting && (
                        <Fact label="Aynı Gün" title={`Gün toplamı ${formatR(dayCtx.netR)}`}>
                          <span className="flex flex-wrap justify-end gap-x-4 gap-y-1">
                            {dayCtx.others.slice(0, 3).map((o) => (
                              <button
                                key={o.id}
                                type="button"
                                disabled={!onNavigate}
                                title={onNavigate ? `${o.asset} işlemine geç` : undefined}
                                onClick={() => {
                                  if (!onNavigate) return;
                                  navDirRef.current = o.createdAt < currentTrade.createdAt ? -1 : 1;
                                  onNavigate(o);
                                }}
                                className="inline-flex items-baseline gap-1.5 rounded-md enabled:cursor-pointer enabled:hover:text-blue-300"
                              >
                                {o.asset} <span className={`${rTone(o.rr)}`}>{rText(typeof o.rr === 'number' ? o.rr : null)}</span>
                              </button>
                            ))}
                            {dayCtx.others.length > 3 && <span className="text-zinc-500">+{dayCtx.others.length - 3}</span>}
                          </span>
                        </Fact>
                      )}
                    </dl>

                    {/* Not: kalan yeri doldurur, uzunsa kendi içinde kayar. İndirilen görselde not yoksa bölüm çizilmez */}
                    {(currentTrade.notes || !isExporting) && (
                      <section
                        data-notes="1"
                        style={isExporting ? undefined : { minHeight: notesBoxMinH(viewport.h, dense) + notesCardChrome(dense) }}
                        className={`flex flex-col border-t border-zinc-800/80 ${dense ? 'pt-3' : 'pt-4'} max-lg:mx-5 max-lg:px-0! max-lg:pb-6 ${isExporting ? '' : 'lg:flex-1 lg:min-h-0 overflow-hidden'}`}
                      >
                        {currentTrade.notes ? (
                          <>
                            <h3 className="text-sm text-zinc-400 shrink-0">{T(definitionTitles.notesCard, "Not")}</h3>
                            <div className={`mt-1.5 ${isExporting ? 'overflow-visible' : 'overflow-x-hidden max-h-[260px] lg:max-h-none flex-1 min-h-0 overflow-y-auto custom-scrollbar'}`}>
                              <p className="text-zinc-200 text-sm leading-relaxed whitespace-pre-wrap break-words">{currentTrade.notes}</p>
                            </div>
                          </>
                        ) : (
                          <button type="button" onClick={() => { onEdit(currentTrade); onClose(); }} className="self-start text-sm text-zinc-500 hover:text-blue-300 cursor-pointer">Not Ekle</button>
                        )}
                      </section>
                    )}
                  </DenseCtx.Provider>
                </div>

                {/* Grafik: görselin kendi oranında, sütunun tamamı */}
                <div style={fit?.leftW ? { width: 'auto', flex: '1 1 0%' } : undefined} className={`max-lg:order-2 max-lg:p-0 max-lg:my-4 w-full lg:w-[60%] min-w-0 flex flex-col p-5 shrink-0 lg:shrink lg:min-h-0 bg-zinc-950/40 max-lg:bg-transparent ${isExporting ? 'overflow-visible' : 'lg:overflow-y-auto custom-scrollbar'}`}>
                  <section style={fit?.cw ? { width: fit.cw + 2, alignSelf: 'center' } : undefined} className={`flex flex-col ${isExporting || fit?.cw ? 'flex-none' : 'flex-shrink-0 lg:flex-1 lg:min-h-0'}`}>
                    <div style={fit?.cw && fit.ch ? { height: fit.ch + 2, flex: 'none', minHeight: 0, padding: 0 } : phoneChart ? { minHeight: 0, maxHeight: 'none', padding: 0, aspectRatio: String(imgAspect ?? frameRatio.current) } : undefined} className={`bg-zinc-950 border border-zinc-800 rounded-xl max-lg:rounded-none max-lg:border-x-0 overflow-hidden relative group w-full flex items-center justify-center p-2 ${
                      isExporting 
                        ? 'h-auto max-h-none' 
                        : currentTrade.screenshot 
                          ? 'min-h-[240px] max-h-[min(440px,45vh)] lg:max-h-none lg:flex-1 lg:min-h-[260px]' 
                          : 'lg:flex-1 lg:min-h-[180px]'
                    }`}>
                    {currentTrade.screenshot ? (
                      <>
                        {/* Consistent Loading Overlay - Prevents container shrinking/jumping */}
                        {isImageLoading && !imageError && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center text-zinc-400 bg-zinc-950/60 z-10">
                            <div className="w-8 h-8 border-2 border-zinc-700 border-t-blue-400 rounded-full animate-spin mb-3"></div>
                            <p className="text-xs text-zinc-400 font-sans">
                              {isChartShareLink(currentTrade.screenshot) && !resolvedImageUrl
                                ? 'Görsel çözümleniyor...'
                                : 'Görsel yükleniyor...'}
                            </p>
                          </div>
                        )}

                        {imageError ? (
                          <div className="flex flex-col items-center justify-center p-10 text-center text-rose-400 h-full">
                            <AlertCircle size={24} className="mb-3" />
                            <p className="text-sm font-medium text-zinc-200">Grafik Açılmadı</p>
                            <p className="text-label text-zinc-400 mt-1.5 max-w-xs">Link silinmiş ya da kapalı olabilir. Düzenleyip linki yeniden yapıştır.</p>
                          </div>
                        ) : resolvedImageUrl ? (
                          <img decoding="async" 
                            fetchPriority="high"
                            loading="eager"
                            key={noCors ? 'plain' : 'cors'}
                            src={resolvedImageUrl} 
                            alt="Trading chart" 
                            onClick={() => { if (!isExporting && !isImageLoading) setZoomOpen(true); }}
                            style={fit?.cw ? { padding: 0 } : phoneChart ? { position: 'absolute', inset: 0, width: '100%', height: '100%', maxHeight: 'none', borderRadius: 0 } : undefined}
                            className={`object-contain rounded-lg transition-opacity duration-200 ${isExporting ? '' : 'cursor-zoom-in'} ${isExporting ? 'w-auto h-auto max-w-full' : 'w-auto h-auto max-w-full max-h-[min(420px,43vh)] lg:absolute lg:inset-0 lg:m-auto lg:w-full lg:h-full lg:max-h-none lg:p-2'} ${isImageLoading ? 'opacity-0' : 'opacity-100'}`}
                            crossOrigin={noCors ? undefined : "anonymous"}
                            referrerPolicy="no-referrer"
                            onLoad={(e) => {
                              setIsImageLoading(false);
                              setImageError(false);
                              const im = e.currentTarget;
                              if (im.naturalWidth > 0 && im.naturalHeight > 0) {
                                const a = clampAspect(im.naturalWidth / im.naturalHeight);
                                rememberChartRatio(currentTrade?.screenshot, im.naturalWidth, im.naturalHeight);
                                setImgAspect((prev) => (prev && Math.abs(prev - a) < 0.01 ? prev : a));
                              }
                            }}
                            onError={() => {
                              if (!noCors) { if (resolvedImageUrl) markChartNoCors(resolvedImageUrl); setNoCors(true); return; }
                              // Linkten tahmin edilen TradingView adresi açılmadıysa asıl adres bir kez sunucuya sorulur
                              const shot = shotRef.current;
                              const failed = resolvedImageUrl;
                              if (shot && failed) {
                                recoverChartImage(shot, failed).then((alt) => {
                                  if (shotRef.current !== shot) return;
                                  if (alt) { setNoCors(!chartCrossOrigin(alt)); setResolvedImageUrl(alt); return; }
                                  setImageError(true);
                                  setIsImageLoading(false);
                                });
                                return;
                              }
                              setImageError(true);
                              setIsImageLoading(false);
                            }}
                          />
                        ) : null}
                        {resolvedImageUrl && !imageError && !isImageLoading && !isExporting && (
                          <span className="no-export absolute top-3 right-3 z-10 flex gap-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-85 transition-opacity">
                            {/^https?:\/\//i.test(currentTrade.screenshot) && (
                              <a href={currentTrade.screenshot} target="_blank" rel="noopener noreferrer" aria-label="Grafiği Kaynağında Aç" title="Kaynağında Aç" className="btn-icon bg-zinc-900/90 border border-zinc-700/70"><ExternalLink size={16} /></a>
                            )}
                            <button type="button" aria-label="Grafiği Büyüt" title="Büyüt" onClick={() => setZoomOpen(true)} className="btn-icon bg-zinc-900/90 border border-zinc-700/70"><Maximize2 size={16} /></button>
                          </span>
                        )}
                      </>
                    ) : (
                      // Telefonda tek satır (boş kutu ekranı kaplamasın), masaüstünde grafik alanının ortasında
                      <div className="flex items-center justify-between gap-3 w-full px-2 py-1 lg:w-auto lg:flex-col lg:justify-center lg:p-6 lg:text-center">
                        <Monitor size={32} className="hidden lg:block text-zinc-700" />
                        <p className="text-sm font-medium text-zinc-400">Grafik Linki Yok</p>
                        <button type="button" onClick={() => { onEdit(currentTrade); onClose(); }} className="btn-secondary">
                          Link Ekle
                        </button>
                      </div>
                    )}
                    </div>
                  </section>

                </div>
              </div>
              
              {/* Telefon alt çubuğu: gezinme solda (başparmağın altında), eylemler sağda */}
              <div className="sm:hidden flex items-center justify-between gap-1 px-3 py-2 border-t border-zinc-800 shrink-0 no-export">
                {canNav ? (
                  <div className="flex items-center">
                    <button type="button" aria-label="Önceki İşlem" onClick={goPrev} disabled={!prevTrade} className="btn-icon w-11 h-11"><ChevronLeft size={22} /></button>
                    <span className="text-label tabular-nums text-zinc-500 text-center whitespace-nowrap max-[349px]:hidden" style={{ minWidth: `${String(navList!.length).length * 2 + 3}ch` }}>
                      {navIndex + 1} / {navList!.length}
                    </span>
                    <button type="button" aria-label="Sonraki İşlem" onClick={goNext} disabled={!nextTrade} className="btn-icon w-11 h-11"><ChevronRight size={22} /></button>
                  </div>
                ) : <span />}
                <div className="flex items-center">
                  {onDelete && <button type="button" aria-label="Sil" onClick={() => { onDelete?.(currentTrade.id); onClose(); }} className="btn-icon w-11 h-11"><Trash2 size={19} /></button>}
                  <button type="button" aria-label="Düzenle" onClick={() => { onEdit(currentTrade); onClose(); }} className="btn-secondary h-11 ml-1"><Pencil size={16} /> Düzenle</button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Grafik büyütme: tam ekran, görsel oranı korunur; dışarı tıklama / Esc / ✕ kapatır */}
      <AnimatePresence>
        {zoomOpen && resolvedImageUrl && trade && (
          <motion.div
            key="trade-chart-zoom"
            {...MODAL_BACKDROP}
            onClick={() => setZoomOpen(false)}
            className="fixed inset-0 z-[4600] flex items-center justify-center p-3 sm:p-6 bg-black/90 cursor-zoom-out"
          >
            <img
              src={resolvedImageUrl}
              alt="Grafik (Büyük)"
              referrerPolicy="no-referrer"
              crossOrigin={noCors ? undefined : "anonymous"}
              className="max-w-full max-h-full object-contain rounded-xl shadow-2xl"
            />
            <button
              type="button"
              aria-label="Kapat"
              onClick={(e) => { e.stopPropagation(); setZoomOpen(false); }}
              className="btn-icon absolute top-4 right-4"
            >
              <X size={16} />
            </button>
            <span className="absolute bottom-4 left-1/2 -translate-x-1/2 text-label text-zinc-400 whitespace-nowrap bg-zinc-950/70 border border-zinc-800 rounded-lg px-2.5 py-1 select-none">
              {currentTrade.asset}, {formatDate(currentTrade.createdAt)}<span className="max-sm:hidden">. Kapatmak için tıkla</span>
            </span>
          </motion.div>
        )}
      </AnimatePresence>

    </>,
    document.body
  );
});

/** Girdi satırı: ad solda, değer sağda; boşsa soluk tire */
function Fact({ label, title, children }: { label: string; title?: string; children?: React.ReactNode }) {
  const dense = React.useContext(DenseCtx);
  const empty = children === undefined || children === null || children === '';
  return (
    <div title={title} className={`flex items-center justify-between gap-5 ${dense >= 3 ? 'min-h-[28px]' : dense === 2 ? 'min-h-[33px]' : dense ? 'min-h-[38px] py-1' : 'min-h-[46px] py-1.5'}`}>
      <dt className="text-sm text-zinc-400 shrink-0">{label}</dt>
      <dd lang="en" className={`min-w-0 text-sm text-right break-words ${empty ? 'text-zinc-600' : 'font-medium text-zinc-100'}`}>{empty ? '—' : children}</dd>
    </div>
  );
}

export default TradeDetailModal;
