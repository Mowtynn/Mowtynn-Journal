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
import { DEFAULT_DEFINITION_TITLES, cleanDefinitionTitleString, smartUpper, keepCase } from "../constants/constants";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { isChartShareLink, resolveChartImage, recoverChartImage, chartCrossOrigin, markChartNoCors, prefetchChart } from "../lib/chartLink";
import { chartFrame, chartRatio, DEFAULT_CHART_RATIO, fitChart, frameRatioOf, rememberChartRatio } from "../lib/chartRatio";
import {
  X, Edit3, Trash2, Calendar, Clock, Maximize2,
  Compass, Flag, TrendingUp, Globe, Timer, Scale, ArrowUpRight, ArrowDownRight,
  ExternalLink, Image as ImageIcon, FileText,
  Activity, Monitor, AlertCircle,
  Download, Loader2, Crosshair, PenLine,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Target,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { FlowProgress, flowSteps } from "./setupFlow/SetupFlow";
import { nyWallDate, nyDateKey } from "../lib/tradingTime";
import { ResultPanel } from "./tradeDetail/TradeInsightPanels";
import { computeTradeInsight } from "../lib/tradeInsight";
import { asksEntryClock, tradeConfirmations } from "../lib/tradeModel";
import { useAllTrades } from "../lib/allTradesContext";
import { dayContextOf } from "../lib/dayContext";
import { usdSideLabel } from "../lib/usdExposure";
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
const notesBoxMinH = (vh: number, dense = 0) => (dense >= 3 ? 0 : dense === 2 ? 24 : dense === 1 ? 40 : vh < 820 ? 56 : 72);
/** Sol sütun sıkılığı: 0 normal · 1 sık satırlar · 2 daha sık (cetvel ve eksik listesi gizli) · 3 en sık (çok kısa ekran). Pencere sığmazsa kademeli artar. */
const DenseCtx = React.createContext(0);
/** Notlar kartının metin dışındaki yüksekliği: başlık satırı + aradaki boşluk + iç boşluk + çerçeve */
const notesCardChrome = (dense = 0) => (dense ? 66 : 82);

/** Sol sütunun en dolu hali (aynı gün kartı, eski kayıtların alanları, not), sık yerleşimde: üst kenar bu boya göre de seçilir */
const LEFT_FULL = 600;
/** Çok dar ya da çok geniş görselde kutu bu oranda kalır (görsel içine sığar, kırpılmaz) */
const clampAspect = (a: number) => Math.min(2.6, Math.max(1.2, a));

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

  useEffect(() => {
    if (trade) {
      setDisplayedTrade(trade);
    }
  }, [trade]);

  const currentTrade = trade || displayedTrade;
  // Ortalama R beklentisi için tüm işlemler (App'ten)
  const allTrades = useAllTrades();
  const insight = React.useMemo(
    () => (currentTrade && allTrades ? computeTradeInsight(currentTrade, allTrades) : null),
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
    const fixedR = BORDER + 34 + 40; // grafik kutusunun kenarı + "Grafik" başlığı + panelin iç boşluğu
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
        backgroundColor: "#0A0A0A",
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
      toast.error("Görsel oluşturulamadı. Harici URL'den gelen görseller (CORS) buna sebep olabilir.");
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
    const handleEsc = (e: KeyboardEvent) => {
      if (zoomOpen) {
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setZoomOpen(false); }
        return;
      }
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const el = e.target as HTMLElement | null;
        if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
        e.preventDefault();
        if (e.key === 'ArrowLeft') goPrev(); else goNext();
        return;
      }
      if (e.key === 'Escape' && trade) onClose();
    };
    if (trade) {
      window.addEventListener('keydown', handleEsc);
    }
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose, trade, goPrev, goNext, zoomOpen]);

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
              className={`w-full modal-content detail-soft relative ${
                isExporting 
                  ? 'max-w-6xl h-auto max-h-none overflow-visible shadow-none rounded-none border-0 m-0 p-0 bg-zinc-950' 
                  // Yükseklik = üst çubuğun altındaki alan − katmanın iç boşluğu (mobil 0.5rem, masaüstü 1rem; üst + alt).
                  // Eskiden 96vh / genel sınır yalnızca 1rem düşüyordu: masaüstünde pencere 16px taşıp katmanı kaydırıyordu.
                  : 'max-w-6xl xl:max-w-7xl 2xl:max-w-[1440px] h-[calc(100dvh_-_var(--nav-h,0px)_-_1rem)] sm:h-[calc(100dvh_-_var(--nav-h,0px)_-_2rem)] overflow-hidden'
              }`}
            >
              {/* Header */}
              <div ref={headerRef} className="modal-header gap-3 relative">
                <div ref={headInfoRef} className="flex flex-col xl:flex-row xl:items-center gap-1 xl:gap-5 min-w-0 flex-1">
                  <div className="flex items-center gap-x-3 min-w-0">
                    <h2 className="heading-1 flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                        <Activity size={16} />
                      </div>
                      {currentTrade.asset}
                    </h2>
                    <div className="flex gap-2 shrink-0">
                      <span className={`flex items-center gap-1 text-sm font-bold tracking-wider font-sans ${currentTrade.type === 'LONG' ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {currentTrade.type === 'LONG' ? <ArrowUpRight size={16} strokeWidth={2.5} /> : <ArrowDownRight size={16} strokeWidth={2.5} />}
                        {currentTrade.type}
                      </span>
                      {/* Durum rozeti yok: sonuç kartı R ile birlikte Kazanç / Kayıp / Breakeven gösteriyor */}
                    </div>
                  </div>
                  <div className="hidden xl:block w-px h-8 bg-zinc-800"></div>
                  <div className={`flex ${isExporting ? '' : 'flex-wrap'} items-center gap-x-2.5 gap-y-0.5 text-zinc-300 text-xs xl:text-sm font-sans min-w-0`}>
                    <span className="flex items-center gap-1.5 whitespace-nowrap">
                      <Calendar size={14} className="text-zinc-500 shrink-0"/>
                      {formatDate(currentTrade.createdAt)}
                    </span>
                    {(currentTrade.entryClock || currentTrade.session) && (
                      <span className="flex items-center gap-1.5 whitespace-nowrap">
                        <Clock size={13} className="shrink-0 text-zinc-500" />
                        {currentTrade.entryClock && <span className="tabular-nums text-zinc-200">{currentTrade.entryClock}</span>}
                        {currentTrade.session && <span lang="en">{currentTrade.session}</span>}
                      </span>
                    )}
                  </div>
                </div>
                
                <div className="flex items-center gap-2 shrink-0 no-export">
                  {canNav && (
                    <>
                      <div className="hidden sm:flex items-center gap-1">
                        <button type="button" aria-label="Önceki işlem" onClick={goPrev} disabled={!prevTrade}
                          className="btn-icon disabled:opacity-30 disabled:cursor-not-allowed">
                          <ChevronLeft size={16} />
                        </button>
                        {/* Sayaç oklarla aynı yükseklikte ortalı ve hareketsiz: genişlik toplam sayının hane sayısından kurulur
                            (rakamlar eşit genişlikli), böylece 9 → 10 → 100'e geçerken oklar yerinden oynamaz */}
                        <span
                          aria-live="polite"
                          className="flex h-9 items-center justify-center whitespace-nowrap text-label font-semibold leading-none tabular-nums text-zinc-500"
                          style={{ minWidth: `${String(navList!.length).length * 2 + 3}ch` }}
                        >
                          {navIndex + 1} / {navList!.length}
                        </span>
                        <button type="button" aria-label="Sonraki işlem" onClick={goNext} disabled={!nextTrade}
                          className="btn-icon disabled:opacity-30 disabled:cursor-not-allowed">
                          <ChevronRight size={16} />
                        </button>
                      </div>
                      <div className="w-px h-6 bg-zinc-800 mx-1 hidden sm:block"></div>
                    </>
                  )}
                  <button aria-label="Düzenle"
                    onClick={() => { onEdit(currentTrade); onClose(); }}
                    className="hidden sm:flex items-center justify-center w-9 h-9 rounded-xl border transition-colors cursor-pointer shrink-0 text-blue-400 bg-blue-500/10 hover:bg-blue-500/20 border-blue-500/20"
                  >
                    <Edit3 size={16} />
                  </button>
                  {onDelete && (
                    <button aria-label="Sil"
                      onClick={() => { onDelete?.(currentTrade.id); onClose(); }}
                      className="hidden sm:flex items-center justify-center w-9 h-9 rounded-xl border transition-colors cursor-pointer shrink-0 text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 border-rose-500/20"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                  <button
                    onClick={handleDownload}
                    aria-label="Görsel olarak indir (PNG)"
                    disabled={isDownloading}
                    className="hidden sm:flex items-center justify-center w-9 h-9 rounded-xl border transition-colors cursor-pointer shrink-0 text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/20 disabled:opacity-50"
                  >
                    {isDownloading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                  </button>
                  <div className="w-px h-6 bg-zinc-800 mx-1 hidden sm:block"></div>
                  <button aria-label="Kapat"
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onClose();
                    }}
                    className="btn-icon"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
              {/* Main Content Layout */}
              <div ref={bodyRef} onTouchStart={onSwipeStart} onTouchEnd={onSwipeEnd} className={`flex flex-col lg:flex-row flex-1 min-h-0 max-lg:p-4 max-lg:bg-zinc-950/40 ${isExporting ? 'overflow-hidden' : 'overflow-y-auto lg:overflow-hidden custom-scrollbar'}`}>
                
                {/* Sol sütun. Telefon / tablette sütun kabı kalkar (contents): kartlar tek akışta sonuç → grafik → kurulum → not sırasıyla dizilir */}
                <div ref={leftColRef} style={fit?.leftW ? { width: fit.leftW } : undefined} className={`max-lg:contents max-lg:[&>*]:order-3 w-full lg:w-[40%] bg-zinc-950/40 border-r border-zinc-800/60 ${dense >= 3 ? 'p-2.5 space-y-1.5' : dense ? 'p-3 space-y-2' : 'p-4 space-y-3 lg:[@media(max-height:820px)]:space-y-2.5'} shrink-0 flex flex-col ${isExporting ? 'overflow-visible' : 'lg:overflow-y-auto custom-scrollbar'}`}>
                  <DenseCtx.Provider value={isExporting ? 0 : dense}>
                  
                  {/* Hızlı kayıt: ayrıntılar eksik */}
                  {currentTrade.quickEntry === true && !isExporting && (() => {
                    const missing = [
                      !currentTrade.trend && (cleanDefinitionTitleString(definitionTitles.trendTypes) || "İşlem Tipi"),
                      !currentTrade.entryClock && asksEntryClock(currentTrade) && (cleanDefinitionTitleString(definitionTitles.entryClock) || "Giriş Saati"),
                    ].filter(Boolean) as string[];
                    return (
                      <div className={`max-lg:order-none! flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 ${dense ? 'px-3 py-2' : 'p-3'}`}>
                        <PenLine size={14} className="text-amber-300 shrink-0 mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <p className="text-label font-bold text-amber-200">Hızlı kayıt · ayrıntılar tamamlanmadı</p>
                          {missing.length > 0 && dense < 2 && (
                            <p className="text-label text-amber-200/70 mt-0.5">Eksik: {missing.join(", ")}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => { onEdit(currentTrade); onClose(); }}
                          className="shrink-0 px-2.5 py-1 rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 text-label font-bold uppercase text-amber-200 cursor-pointer transition-colors"
                        >
                          Tamamla
                        </button>
                      </div>
                    );
                  })()}

                  {/* Sonuç kartı: R, durum, hesap, risk ve hesaba dolar etkisi */}
                  <ResultPanel dense={isExporting ? 0 : dense} expectancy={insight?.expectancy ?? null} trade={currentTrade} realizedR={typeof currentTrade.rr === "number" && Number.isFinite(currentTrade.rr) ? currentTrade.rr : 0} />

                  {/* Aynı gün: o günün diğer işlemleri (tıklayınca o işleme geçilir), gün toplamı ve USD yönü. İndirilen görselde yok */}
                  {dayCtx && !isExporting && (
                    <section className={`rounded-2xl border border-zinc-800/80 bg-zinc-900/45 flex flex-col ${dense ? 'px-3.5 py-2 gap-1.5' : 'px-4 py-2.5 gap-2'}`}>
                      <div className="flex items-center gap-2 min-w-0">
                        <CalendarDays size={14} className="text-zinc-400 shrink-0" />
                        <span className={`${CARD_TITLE} whitespace-nowrap`}>Aynı gün</span>
                        {dayCtx.usdAll ? (
                          <span className="text-label text-zinc-400 truncate">hepsi {usdSideLabel(dayCtx.usdAll)}</span>
                        ) : dayCtx.usdLong + dayCtx.usdShort > 0 ? (
                          <span className="text-label text-zinc-500 truncate">
                            {[dayCtx.usdLong && `${dayCtx.usdLong} USD long`, dayCtx.usdShort && `${dayCtx.usdShort} USD short`, dayCtx.usdOther && `${dayCtx.usdOther} USD dışı`].filter(Boolean).join(' · ')}
                          </span>
                        ) : null}
                        <span className="ml-auto text-label text-zinc-500 whitespace-nowrap shrink-0">
                          gün toplamı <b className={`font-bold tabular-nums ${dayCtx.netR > 1e-9 ? 'text-emerald-400' : dayCtx.netR < -1e-9 ? 'text-rose-400' : 'text-zinc-300'}`}>{formatR(dayCtx.netR)}</b>
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {dayCtx.others.map((o) => {
                          const r = typeof o.rr === "number" && Number.isFinite(o.rr) ? o.rr : null;
                          return (
                            <button
                              key={o.id}
                              type="button"
                              disabled={!onNavigate}
                              onClick={() => {
                                if (!onNavigate) return;
                                navDirRef.current = o.createdAt < currentTrade.createdAt ? -1 : 1;
                                onNavigate(o);
                              }}
                              title={onNavigate ? `${o.asset} işlemine geç` : undefined}
                              className="inline-flex items-center gap-1.5 h-7 px-2 rounded-lg border border-zinc-800 bg-zinc-950/50 text-label font-sans transition-colors enabled:cursor-pointer enabled:hover:border-zinc-600 enabled:hover:bg-zinc-900"
                            >
                              <span className="font-bold uppercase tracking-wide text-zinc-200">{o.asset}</span>
                              <span className={o.type === 'LONG' ? 'text-emerald-400/80' : 'text-rose-400/80'}>{o.type === 'LONG' ? 'Long' : 'Short'}</span>
                              <span className={`font-bold tabular-nums ${r === null ? 'text-zinc-500' : r > 0 ? 'text-emerald-400' : r < 0 ? 'text-rose-400' : 'text-blue-300'}`}>
                                {r === null ? '—' : r === 0 ? 'BE' : formatR(r)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {/* KURULUM: okunaklı bir özet tablosu — her satır bir girdi (simge · başlık solda, değer sağda), formdaki sırayla.
                      Eksik değer soluk tire; başlıkta kaç girdinin dolu olduğu. */}
                  {(() => {
                    const T = (v: string | undefined, fb: string) => smartUpper(cleanDefinitionTitleString(v) || fb);
                    const conf = tradeConfirmations(currentTrade);
                    const steps = flowSteps(currentTrade);
                    return (
                      <section className={cardCls(dense)}>
                        <div className={headCls(dense)}>
                          <Crosshair size={14} className="text-blue-400 shrink-0" />
                          <span className={CARD_TITLE}>{T(definitionTitles.setupCard, "KURULUM")}</span>
                          <FlowProgress steps={steps} />
                        </div>
                        <dl className="flex flex-col -my-1">
                          <SpecRow icon={TrendingUp} label={T(definitionTitles.trendTypes, "İŞLEM TİPİ")} empty={!currentTrade.trend}>
                            <SpecValue>{currentTrade.trend}</SpecValue>
                          </SpecRow>
                          {/* Giriş saati sorulmadan önceki işlemlerde (eski kayıtlar) satır yalnızca doluysa görünür */}
                          {(currentTrade.entryClock || asksEntryClock(currentTrade)) && (
                            <SpecRow icon={Clock} label={T(definitionTitles.entryClock, "GİRİŞ SAATİ")} empty={!currentTrade.entryClock}>
                              <span className="text-base font-bold tabular-nums text-zinc-100">{currentTrade.entryClock}</span>
                            </SpecRow>
                          )}
                          <SpecRow icon={Globe} label={T(definitionTitles.sessions, "SESSION")} empty={!currentTrade.session}>
                            <span lang="en" className="text-sm font-bold uppercase tracking-wide font-sans text-blue-300">{currentTrade.session}</span>
                          </SpecRow>
                          {/* Formdan kalkan alanlar (Seviye, POI Sweep Time, Target, Confirmations, Asia Range): yalnızca değeri olan eski işlemlerde görünür */}
                          {currentTrade.level && (
                            <SpecRow icon={Target} label={T(definitionTitles.levels, "SEVİYE")} empty={false}>
                              <SpecValue>{currentTrade.level}</SpecValue>
                            </SpecRow>
                          )}
                          {currentTrade.sweepTime && (
                            <SpecRow icon={Timer} label={T(definitionTitles.sweepTime, "POI SWEEP TIME")} empty={false}>
                              <span className="text-base font-bold tabular-nums text-zinc-100">{currentTrade.sweepTime}</span>
                            </SpecRow>
                          )}
                          {currentTrade.target && (
                            <SpecRow icon={Flag} label={T(definitionTitles.target, "TARGET")} empty={false}>
                              <SpecValue>{currentTrade.target}</SpecValue>
                            </SpecRow>
                          )}
                          {/* Tek satırda: sığmayanlar "…" ile kısalır, tamamı üzerine gelince görünür; başlıkta adet */}
                          {conf.length > 0 && (
                            <SpecRow
                              icon={Scale}
                              label={T(definitionTitles.premiumDiscounts, "CONFIRMATIONS")}
                              empty={false}
                              aside={conf.length > 1 ? <span className="text-label font-bold tabular-nums text-zinc-500">{conf.length}</span> : undefined}
                            >
                              <span lang="en" title={conf.join(", ")} className={`block min-w-0 text-right font-bold uppercase tracking-wide font-sans text-zinc-100 ${isExporting ? 'whitespace-normal' : 'truncate'} ${conf.length > 2 ? 'text-xs' : 'text-[13px]'}`}>
                                {conf.join(", ")}
                              </span>
                            </SpecRow>
                          )}
                          {currentTrade.asiaRange && (
                            <SpecRow icon={Compass} label={T(definitionTitles.asiaRange, "ASIA RANGE")} empty={false}>
                              <SpecValue>{currentTrade.asiaRange}</SpecValue>
                            </SpecRow>
                          )}
                        </dl>
                      </section>
                    );
                  })()}


                  {/* Notlar: kart; en az 2-3 cümlelik alan, sol sütunda yer kalırsa onu doldurur, daha uzun not kendi içinde kayar */}
                  {/* Kart en az başlık + en küçük not alanı kadar yer kaplar (sütun dolarsa sol sütun kayar; metin kartın dışına taşmaz) */}
                  {/* İndirilen görselde not yoksa kart hiç çizilmez ("eklemek için dokun" görüntüye girmez) */}
                  {(currentTrade.notes || !isExporting) && (
                  <section
                    data-notes="1"
                    style={isExporting ? undefined : { minHeight: notesBoxMinH(viewport.h, dense) + notesCardChrome(dense) }}
                    className={`${cardCls(isExporting ? 0 : dense)} ${isExporting ? '' : 'lg:flex-1 lg:min-h-0 overflow-hidden'}`}
                  >
                    <div className={`${headCls(isExporting ? 0 : dense)} shrink-0`}>
                      <FileText size={14} className="text-zinc-400 shrink-0" />
                      <span className={CARD_TITLE}>{smartUpper(cleanDefinitionTitleString(definitionTitles.notesCard) || "Analiz & Notlar")}</span>
                    </div>
                    <div className={isExporting ? 'overflow-visible' : 'overflow-x-hidden max-h-[220px] lg:max-h-none flex-1 min-h-0 overflow-y-auto custom-scrollbar'}>
                      {currentTrade.notes ? (
                        <p className="text-zinc-200 text-sm leading-6 whitespace-pre-wrap break-words font-sans">
                          {currentTrade.notes}
                        </p>
                      ) : (
                        <button
                          type="button"
                          onClick={() => { onEdit(currentTrade); onClose(); }}
                          className={`w-full h-full ${dense >= 2 ? 'min-h-[22px] flex-row' : 'min-h-[40px] flex-col'} flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-zinc-800 text-zinc-500 hover:text-zinc-300 hover:border-zinc-700 transition-colors cursor-pointer`}
                        >
                          <PenLine size={14} />
                          <span className="text-xs">Not yok · eklemek için dokun</span>
                        </button>
                      )}
                    </div>
                  </section>
                  )}
                  </DenseCtx.Provider>
                </div>

                {/* Sağ panel: teknik analiz görseli (masaüstünde tüm yükseklik) */}
                <div style={fit?.leftW ? { width: 'auto', flex: '1 1 0%' } : undefined} className={`max-lg:order-2 max-lg:mb-3 max-lg:p-0 w-full lg:w-[60%] min-w-0 lg:bg-zinc-950 flex flex-col p-5 space-y-4 shrink-0 lg:shrink lg:min-h-0 ${isExporting ? 'overflow-visible' : 'lg:overflow-y-auto custom-scrollbar'}`}>
                  
                  {/* Technical Chart — masaüstünde sağ sütunun tüm yüksekliğini kaplar */}
                  <section style={fit?.cw ? { width: fit.cw + 2, alignSelf: 'center' } : undefined} className={`flex flex-col ${isExporting || fit?.cw ? 'flex-none' : 'flex-shrink-0 lg:flex-1 lg:min-h-0'}`}>
                    <div className="flex justify-between items-center mb-2">
                      <h4 className="heading-2">
                        <ImageIcon size={12}/> GRAFİK
                      </h4>
                      {currentTrade.screenshot && !imageError && (
                        <a href={/^https?:\/\//i.test(currentTrade.screenshot || "") ? currentTrade.screenshot! : undefined} target="_blank" rel="noopener noreferrer" className="no-export text-label text-blue-400 hover:text-blue-300 flex items-center gap-1 font-sans uppercase font-bold bg-blue-500/10 px-2.5 py-1 rounded-md transition-colors">
                          Tam Boyut <ExternalLink size={10}/>
                        </a>
                      )}
                    </div>
                    
                    <div style={fit?.cw && fit.ch ? { height: fit.ch + 2, flex: 'none', minHeight: 0, padding: 0 } : phoneChart ? { minHeight: 0, maxHeight: 'none', padding: 0, aspectRatio: String(imgAspect ?? frameRatio.current) } : undefined} className={`bg-zinc-900/40 border border-zinc-800/60 rounded-xl overflow-hidden relative group w-full flex items-center justify-center p-2 ${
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
                            <AlertCircle size={32} className="mb-3 opacity-50" />
                            <p className="text-sm font-bold font-sans">Görsel yüklenemedi</p>
                            <p className="text-xs text-zinc-500 mt-2 max-w-sm leading-relaxed font-sans">
                              URL geçersiz, erişim engellendi veya çapraz köken (CORS) politikası tarafından engellendi.
                            </p>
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
                          <button
                            type="button"
                            aria-label="Grafiği büyüt"
                            onClick={() => setZoomOpen(true)}
                            className="no-export absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-zinc-700/70 bg-zinc-950/90 text-label font-bold uppercase text-zinc-300 hover:text-white hover:border-zinc-500 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
                          >
                            <Maximize2 size={12} /> Büyüt
                          </button>
                        )}
                      </>
                    ) : (
                      // Telefonda tek satır (boş kutu ekranı kaplamasın), masaüstünde grafik alanının ortasında
                      <div className="flex items-center justify-between gap-3 w-full px-2 py-1 lg:w-auto lg:flex-col lg:justify-center lg:p-6 lg:text-center">
                        <Monitor size={32} className="hidden lg:block text-zinc-700" />
                        <p className="text-sm font-medium text-zinc-400">Grafik linki yok</p>
                        <button type="button" onClick={() => { onEdit(currentTrade); onClose(); }} className="h-9 px-4 text-xs font-bold text-blue-300 bg-blue-500/10 border border-blue-500/25 rounded-xl hover:bg-blue-500/20 transition-colors cursor-pointer">
                          Link ekle
                        </button>
                      </div>
                    )}
                    </div>
                  </section>

                </div>
              </div>
              
              {/* Telefon alt çubuğu: gezinme solda (başparmağın altında), işlem düğmeleri sağda */}
              <div className="sm:hidden flex items-center justify-between gap-2 max-[379px]:gap-1 px-3 max-[379px]:px-2 py-2.5 border-t border-zinc-800/80 bg-zinc-950/80 shrink-0 no-export max-[379px]:[&_button]:w-10">
                {canNav ? (
                  <div className="flex items-center gap-1">
                    <button type="button" aria-label="Önceki işlem" onClick={goPrev} disabled={!prevTrade} className="btn-icon w-11 h-11 disabled:opacity-30">
                      <ChevronLeft size={18} />
                    </button>
                    <span className="text-label font-semibold tabular-nums text-zinc-400 text-center whitespace-nowrap" style={{ minWidth: `${String(navList!.length).length * 2 + 3}ch` }}>
                      {navIndex + 1} / {navList!.length}
                    </span>
                    <button type="button" aria-label="Sonraki işlem" onClick={goNext} disabled={!nextTrade} className="btn-icon w-11 h-11 disabled:opacity-30">
                      <ChevronRight size={18} />
                    </button>
                  </div>
                ) : <span />}
                <div className="flex items-center gap-2 max-[379px]:gap-1.5">
                  <button aria-label="Düzenle" onClick={() => { onEdit(currentTrade); onClose(); }} className="flex items-center justify-center w-11 h-11 rounded-xl border cursor-pointer text-blue-300 bg-blue-500/10 border-blue-500/25 active:bg-blue-500/20">
                    <Edit3 size={17} />
                  </button>
                  {onDelete && (
                    <button aria-label="Sil" onClick={() => { onDelete?.(currentTrade.id); onClose(); }} className="flex items-center justify-center w-11 h-11 rounded-xl border cursor-pointer text-rose-300 bg-rose-500/10 border-rose-500/25 active:bg-rose-500/20">
                      <Trash2 size={17} />
                    </button>
                  )}
                  <button onClick={handleDownload} aria-label="Görsel olarak indir (PNG)" disabled={isDownloading} className="flex items-center justify-center w-11 h-11 rounded-xl border cursor-pointer text-emerald-300 bg-emerald-500/10 border-emerald-500/25 active:bg-emerald-500/20 disabled:opacity-50">
                    {isDownloading ? <Loader2 size={17} className="animate-spin" /> : <Download size={17} />}
                  </button>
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
              alt="Grafik (büyük)"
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
              {currentTrade.asset} · {formatDate(currentTrade.createdAt)}<span className="max-sm:hidden"> · kapatmak için tıkla</span>
            </span>
          </motion.div>
        )}
      </AnimatePresence>

    </>,
    document.body
  );
});

/** Sol sütun kartları: işlem ekleme formundaki kartlarla aynı dil (başlık · çizgi · içerik) */
const DETAIL_CARD = "rounded-2xl border border-zinc-800/80 bg-zinc-900/45 p-4 flex flex-col gap-3 shadow-sm";
const CARD_HEAD = "flex items-center gap-2 pb-2.5 border-b border-zinc-800/60";
/** Sıkı yerleşimde kart iç boşluğu ve başlık alt boşluğu daralır */
const cardCls = (dense: number) => (dense ? "rounded-2xl border border-zinc-800/80 bg-zinc-900/45 px-3.5 py-3 flex flex-col gap-2 shadow-sm" : DETAIL_CARD);
const headCls = (dense: number) => (dense ? "flex items-center gap-2 pb-2 border-b border-zinc-800/60" : CARD_HEAD);
const CARD_TITLE = "text-xs font-bold text-zinc-200 uppercase tracking-wider font-sans";

/* Kurulum tablosu satırı: solda simge + başlık, sağda değer; değer yoksa soluk tire. Çok satırlı değerde başlık üstte hizalanır. */
function SpecRow({
  icon: Icon,
  label,
  empty,
  top = false,
  stacked = false,
  aside,
  children,
}: {
  icon: LucideIcon;
  label: string;
  empty: boolean;
  top?: boolean;
  /** Uzun değer: başlık üstte, değer altta tam genişlikte */
  stacked?: boolean;
  /** Başlık satırının sağında küçük bilgi (ör. adet) */
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  const dense = React.useContext(DenseCtx);
  if (stacked && !empty) {
    return (
      <div className="py-2.5 border-b border-zinc-800/50 last:border-b-0">
        <dt className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider font-sans text-zinc-400 mb-1.5">
          <Icon size={14} className="text-blue-400/80" />
          {label}
          {aside && <span className="ml-auto">{aside}</span>}
        </dt>
        <dd className="min-w-0">{children}</dd>
      </div>
    );
  }
  return (
    <div className={`flex ${top ? "items-start" : "items-center"} justify-between gap-4 border-b border-zinc-800/50 last:border-b-0 ${dense >= 3 ? "py-0.5 min-h-[28px]" : dense === 2 ? "py-0.5 min-h-[31px]" : dense ? "py-1 min-h-[34px]" : "py-1.5 min-h-[40px]"}`}>
      <dt className={`flex items-center gap-2 shrink-0 text-xs font-bold uppercase tracking-wider font-sans ${top ? "pt-0.5" : ""} ${empty ? "text-zinc-500" : "text-zinc-400"}`}>
        <Icon size={14} className={empty ? "text-zinc-600" : "text-blue-400/80"} />
        {label}
        {aside && !empty && aside}
      </dt>
      <dd className="min-w-0 flex-1 flex justify-end text-right">
        {empty ? <span className="text-sm text-zinc-500">—</span> : children}
      </dd>
    </div>
  );
}

function SpecValue({ children }: { children: React.ReactNode }) {
  return <span lang="en" className={`text-sm font-bold ${typeof children === "string" && keepCase(children) ? "" : "uppercase"} tracking-wide font-sans text-zinc-100 truncate`}>{children}</span>;
}

export default TradeDetailModal;
