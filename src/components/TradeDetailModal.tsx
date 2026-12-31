import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import toast from "react-hot-toast";
import { Trade, TradeFix, DefinitionTitles } from "../types";
import { DEFAULT_DEFINITION_TITLES, cleanDefinitionTitleString } from "../constants/constants";
import { fileSlug } from "../utils/exportTrades";
import { saveSheet } from "../lib/sheetImage";
import { useExitMount } from "../hooks/useExitMount";
import { useSwipe } from "../hooks/useSwipe";
import { chartAsData, isChartShareLink, resolveChartImage, recoverChartImage, chartCrossOrigin, markChartNoCors, prefetchChart } from "../lib/chartLink";
import { chartFrame, chartRatio, DEFAULT_CHART_RATIO, fitChart, frameRatioOf, rememberChartRatio } from "../lib/chartRatio";
import { AlertCircle, ChevronLeft, ChevronRight, Download, ExternalLink, Loader2, Maximize2, Monitor, Pencil, Trash2, X } from "lucide-react";
import { Direction } from "./tradeList/TradeTable";
import { resultTone, rText } from "../lib/tone";
import { nyWallDate, nyDateKey } from "../lib/tradingTime";
import { ResultPanel } from "./tradeDetail/TradeInsightPanels";
import { DenseCtx, FactGrid, LeftPanel } from "./tradeDetail/SidePanels";
import { BAR_BUTTON, ChartBar, TradeChart, type ChartView } from "./tradeDetail/TradeChart";
import { hasAfter } from "./tradeDetail/chartEngine";
import { priceChartAsData } from "./tradeDetail/chartPicture";
import { TradeSheet, tradeSheetWidth } from "./tradeDetail/TradeSheet";
import { ChartZoom } from "./tradeDetail/ChartZoom";
import { PaneLoader } from "./common/PaneLoader";
import { Dialog } from "./ui/Dialog";
import { exactClocks } from "../lib/dayOrder";
import { tradeFacts } from "../lib/tradeFacts";
import { rOf, rOrNull } from "../lib/tradeModel";
import { ideasOf, ideaWith, partsOf } from "../lib/ideas";
import { expectancyWithout } from "../lib/tradeInsight";
import { useAllTrades, useStatsStart } from "../lib/allTradesContext";
import { sinceStart } from "../lib/statsStart";
import { dayContextOf } from "../lib/dayContext";
import { tpOf } from "../lib/market/left";
import { dueMarket, marketRecord, trendOf } from "../lib/market/stored";
import { KINDS } from "../lib/market/model";
import { retryMarket, useOpenedMarket } from "../hooks/useMarketRecords";
import { PRICES_KEPT } from "../lib/market/query";
import { marketOf } from "../lib/market/sources";

interface TradeDetailModalProps {
  trade: Trade | null;
  onClose: () => void;
  onEdit: (trade: Trade) => void;
  onDelete?: (id: string) => void;
  definitionTitles?: DefinitionTitles;
  /** Gezinme listesi (ekranda görünen sırayla); verilirse ← / → ile işlemler arası geçilir */
  navList?: Trade[] | null;
  onNavigate?: (trade: Trade) => void;
  /** Fiyattan bulunan İşlem Tipi yanlışsa düzeltilir */
  onFix?: (id: string, fix: TradeFix) => void;
}

/**
 * Notlar kutusunun en küçük yüksekliği: 2-3 cümle (kısa ekranda biraz daha az); pencere ölçümünde bu değer sayılır.
 * Sıkı yerleşimde (dense) daha az: sol sütun hiçbir ekranda kaymasın, uzun not kendi kutusunda kayar.
 */
const notesBoxMinH = (vh: number, dense = 0) => (dense >= 3 ? 20 : dense === 2 ? 26 : dense === 1 ? 44 : vh < 820 ? 52 : 72);
/** Not bölümünün metin dışındaki yüksekliği: başlık satırı + aradaki boşluk + üst boşluk */
const notesCardChrome = (dense = 0) => (dense ? 46 : 52);

/** Sol sütunun en dolu hali (girdiler, masada kalan R, aynı gün, not), sık yerleşimde: üst kenar bu boya göre de seçilir */
const LEFT_FULL = 600;
/** Fiyat kaydı varsa grafik kutusunun üstündeki satır: görsel / fiyat grafiği düğmeleri */
const CHART_BAR = 40;
/** Çok dar ya da çok geniş görselde kutu bu oranda kalır (görsel içine sığar, kırpılmaz) */
const clampAspect = (a: number) => Math.min(2.6, Math.max(1.2, a));

const T = (v: string | undefined, fallback: string) => cleanDefinitionTitleString(v) || fallback;

const TradeDetailModal = React.memo(function TradeDetailModal({
  trade: opened,
  onClose,
  onEdit,
  onDelete,
  definitionTitles = DEFAULT_DEFINITION_TITLES,
  navList,
  onNavigate,
  onFix,
}: TradeDetailModalProps) {
  // Grafiği uygulamanın içinde tam ekran büyütme (Esc / tıklama ile kapanır)
  const [zoomOpen, setZoomOpen] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [isImageLoading, setIsImageLoading] = useState(true);
  const [isDownloading, setIsDownloading] = useState(false);
  const [resolvedImageUrl, setResolvedImageUrl] = useState<string | null>(null);
  // Görsel sunucusu CORS başlığı göndermiyorsa (ör. OpenMarket) crossOrigin olmadan yeniden denenir
  const [noCors, setNoCors] = useState(false);

  // Kaydın güncel hali: detay açıkken başka sekmede ya da cihazda değişen işlem burada da değişir, düzenleme eskisiyle başlamaz
  const allTrades = useAllTrades();
  const trade = React.useMemo(() => (opened ? allTrades?.find((t) => t.id === opened.id) ?? opened : null), [opened, allTrades]);
  // Kapanırken son görünen işlem durur
  const [displayedTrade, setDisplayedTrade] = useState<Trade | null>(trade);

  const mounted = useExitMount(!!trade);
  useEffect(() => {
    if (trade) setDisplayedTrade(trade);
    else if (!mounted) setDisplayedTrade(null);
  }, [trade, mounted]);

  const currentTrade = trade || displayedTrade;
  // Kayıt riski bölünmüş bir işlemin girişi olabilir: istatistiklere işlemin sonucu girer
  const idea = currentTrade && (allTrades ? ideaWith(currentTrade, allTrades) : currentTrade);
  // Ortalama, Ana Panel'deki "İşlem Başı" ile aynı işlemlerden: başlangıç günü seçiliyse o günden bu yana. Tek bir giriş işlemlerle kıyaslanmaz
  const { day: statsStart } = useStatsStart();
  const expectancy = React.useMemo(
    () => (idea && allTrades && partsOf(idea).length === 1 ? expectancyWithout(idea, sinceStart(ideasOf(allTrades), statsStart)) : null),
    [idea, allTrades, statsStart],
  );
  // Aynı dakikada açılmış başka işlem varsa giriş saati saniyesiyle yazar
  const clock = (currentTrade && allTrades && exactClocks(allTrades).get(currentTrade.id)) || currentTrade?.entryNy;
  const facts = React.useMemo(() => (currentTrade ? tradeFacts(currentTrade, definitionTitles, clock, idea ?? undefined) : []), [currentTrade, definitionTitles, clock, idea]);
  // Aynı gün açılan diğer işlemler (aynı hesap türünde)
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

  // Fiyat grafiği: mumlar ve seviyeler işlemle birlikte saklanır. Kendi TradingView görseli varsa önce o görünür; seçim gezerken kalır
  const record = currentTrade ? marketRecord(currentTrade) : null;
  // Kaydı henüz hazırlanmamış işlem açılınca sıranın başına geçer
  // Kaydı yenilenecek işlem de (yeni sürüm, devamı yaşanan işlem) açılınca sıranın başına geçer; o sırada eldeki kayıt görünür
  const due = !!currentTrade && !!dueMarket(currentTrade, Date.now());
  const preparing = due && !record;
  const trouble = useOpenedMarket(trade ? currentTrade?.id : undefined, due);
  const [chartView, setChartView] = useState<ChartView | null>(null);
  // İşlemden sonraki iki gün: açıkken işlemler arasında gezilince de açık kalır, görsele dönünce kapanır
  const [afterOn, setAfterOn] = useState(false);
  const more = React.useMemo(() => !!record && hasAfter(record), [record]);
  const after = afterOn && more;
  const showView = (v: ChartView) => { if (v === 'shot') setAfterOn(false); setChartView(v); };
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
  // Pencere kapanırken link değişmez: grafik sönüp yeniden yüklenmeden pencereyle birlikte gider
  const screenshot = currentTrade?.screenshot;
  React.useEffect(() => {
    setImageError(false);
    setNoCors(false);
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
  }, [screenshot]);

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
  }, [currentTrade?.id]);
  const [fit, setFit] = useState<{ w?: number; h: number; top?: number; leftW?: number; cw?: number; ch?: number } | null>(null);
  const [dense, setDense] = useState(0);
  const denseKeyRef = useRef('');
  // Görsel yüklenirken de grafik alanı ayrılır; oran sabit olduğu için görsel gelince pencere yeniden boyutlanmaz. Yalnızca hata olursa grafik yok sayılır
  const shotKey = currentTrade?.screenshot || '';
  const hasShot = !!(shotKey && !imageError);
  const priceView = !!record && !(hasShot && (chartView ?? 'shot') === 'shot');
  const hasChart = hasShot || priceView;
  const barH = record ? CHART_BAR : 0;
  // Telefon / tablet: görsel kutunun tam genişliğinde, kutu görselin yüksekliği kadar (üst / alt boşluk yok)
  const phoneChart = hasChart && viewport.w < 1024;
  useLayoutEffect(() => {
    const left = leftColRef.current;
    const header = headerRef.current;
    if (!currentTrade || !left || !header || viewport.w < 1024) {
      setFit(null);
      if (dense) setDense(0);
      return;
    }
    // Yeni işlem / ekran boyutu: önce normal yerleşimle ölç
    const denseKey = `${currentTrade.id}|${viewport.w}|${viewport.h}|${hasChart}|${barH}`;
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
    const leftW = Math.round(Math.min(420, Math.max(400, viewport.w * 0.3)));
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
    // Grafik panelinin iç boşluğu (p-5, iki yan): yazı boyuna göre büyür
    const pad = 2.5 * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
    const fixedR = BORDER + pad + barH; // grafik kutusunun kenarı + panelin iç boşluğu + görünüm satırı
    const frame = chartFrame({
      ratio: frameRatio.current,
      maxW: maxW - leftW - pad - BORDER * 2,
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
    const w = leftW + frame.w + BORDER + pad + BORDER;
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
  }, [currentTrade?.id, hasChart, barH, viewport.w, viewport.h, measureTick, imgAspect, dense]);

  // Görsel, pencereden değil kendi sayfasından alınır (TradeSheet): indirirken pencere kıpırdamaz, her cihazda aynı görsel iner
  const handleDownload = async () => {
    if (!currentTrade || isDownloading) return;
    const t = currentTrade;
    setIsDownloading(true);
    try {
      // Ekranda hangisi görünüyorsa o iner; görsel açılmazsa fiyat grafiği yerine geçer
      const shot = t.screenshot && !priceView ? await chartAsData(t.screenshot) : null;
      const chart = shot ?? (record ? await priceChartAsData(t, record, after, chartView === 'shot' ? null : chartView) : null);
      await saveSheet(<TradeSheet trade={t} facts={facts} chart={chart} expectancy={expectancy} />, tradeSheetWidth(!!chart), `${fileSlug(t.asset || "Islem")}_${nyDateKey(t.createdAt)}.png`);
      if ((t.screenshot || record) && !chart) toast.error("Grafik Açılmadı, Görsel Grafiksiz İndirildi");
      else toast.success("Görsel İndirildi");
    } catch (error) {
      console.error("Görsel oluşturulurken hata:", error);
      toast.error("Görsel Oluşturulamadı, Tekrar Dene");
    } finally {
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
      if (zoomOpen) return;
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
    // Pencere ve zemin sabit kalır; içerik geldiği yönden kısa bir kaymayla yerine oturur. Art arda ok tuşuyla gezerken her basış
    // öncekini keser. Sayaç (n / toplam) hareket etmez.
    const phone = window.innerWidth < 640;
    const moves = [
      bodyRef.current?.animate([{ opacity: phone ? 0.2 : 0.5, transform: `translateX(${dir * (phone ? 36 : 8)}px)` }, { opacity: 1, transform: 'none' }], { duration: phone ? 260 : 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }),
      headInfoRef.current?.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' }),
    ];
    return () => moves.forEach((m) => m?.cancel());
  }, [currentTrade?.id]);

  // Dokunmatik ekranda yatay kaydırmayla işlemler arası geçiş (sola: sonraki, sağa: önceki)
  const swipe = useSwipe((d) => (d > 0 ? goNext() : goPrev()));

  if (!currentTrade) return null;

  // Görseli de fiyat kaydı da olmayan işlem: grafik hazırlanıyor ya da hazırlanamadı, giriş saatini bekliyor, ya da (eski işlem) yalnızca linkle eklenir
  const recent = Date.now() - currentTrade.createdAt < PRICES_KEPT && !!marketOf(currentTrade.asset);
  const edit = () => { onEdit(currentTrade); onClose(); };
  const empty: { title: string; hint?: string; button?: string; onClick?: () => void } = preparing
    ? trouble === 'retry' && !navigator.onLine
      ? { title: 'İnternet Yok', hint: 'Bağlantı gelince grafik kendiliğinden hazırlanır.', button: 'Yeniden Dene', onClick: retryMarket }
      : trouble === 'retry'
        ? { title: 'Fiyat Alınamadı', hint: 'Fiyat kaynağı yanıt vermedi, birazdan yeniden denenecek.', button: 'Yeniden Dene', onClick: retryMarket }
        : trouble === 'none'
          ? { title: 'Fiyat Bulunamadı', hint: 'Yazdığın giriş anında piyasa kapalı görünüyor. Günü ve saati kontrol et.', button: 'Düzenle', onClick: edit }
          : { title: 'Grafik Hazırlanıyor', hint: 'Mumlar ve seviyeler birkaç saniyede burada olur.' }
    : recent && !currentTrade.entryNy
      ? { title: 'Grafik Yok', hint: 'Giriş saatini yazınca grafik kendiliğinden çizilir.', button: 'Saati Ekle', onClick: edit }
      : { title: 'Grafik Linki Yok', button: 'Link Ekle', onClick: edit };

  /** Öteki tip; fiyattan bulunana dönülünce elle seçim kalkar */
  const switchType = () => {
    const next = /^rev/i.test(trendOf(currentTrade) ?? '') ? KINDS[1] : KINDS[0];
    onFix?.(currentTrade.id, { trend: next === record?.kind ? undefined : next });
  };

  const formatDate = (timestamp: number) => {
    return nyWallDate(timestamp).toLocaleDateString('tr-TR', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  return (
    <>
      <Dialog
        open={!!trade}
        onClose={onClose}
        label={`${currentTrade.asset} ${currentTrade.type === "LONG" ? "Long" : "Short"}`}
        layer={2500}
        className="lg:p-3"
        width={fit?.w ? "" : "sm:max-w-[1080px]"}
        panelRef={contentRef}
        panelClass="h-full"
        panelStyle={fit ? { height: fit.h, ...(fit.w ? { width: fit.w, marginTop: fit.top, marginBottom: "auto" } : {}) } : undefined}
      >
        {/* Başlık: işlem solda, gezinme ve eylemler sağda */}
        <div ref={headerRef} className="dlg-head">
          <div ref={headInfoRef} className="flex min-w-0 flex-1 gap-x-5 gap-y-0.5 max-xl:flex-col xl:items-baseline">
            <h2 className="flex items-baseline gap-3 text-lg font-semibold text-zinc-100 whitespace-nowrap">
              {currentTrade.asset}
              <span className="text-sm font-medium"><Direction type={currentTrade.type} /></span>
            </h2>
            <p className="text-sm text-zinc-400 truncate">
              {[formatDate(currentTrade.createdAt), clock].filter(Boolean).join(' ')}
            </p>
          </div>

          <div className="dlg-head-actions">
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
            <button type="button" aria-label="Düzenle" onClick={() => { onEdit(currentTrade); onClose(); }} className="btn-icon max-sm:hidden"><Pencil size={16} /></button>
            {onDelete && (
              <button type="button" aria-label="Sil" onClick={() => { onDelete?.(currentTrade.id); onClose(); }} className="btn-icon max-sm:hidden hover:text-rose-300!"><Trash2 size={16} /></button>
            )}
            <button type="button" onClick={() => void handleDownload()} aria-label="Görsel Olarak İndir" disabled={isDownloading} className="btn-icon">
              {isDownloading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            </button>
            <button type="button" aria-label="Kapat" onClick={onClose} className="btn-icon"><X size={19} /></button>
          </div>
        </div>

        <div ref={bodyRef} {...swipe} className="flex flex-col lg:flex-row flex-1 min-h-0 overflow-y-auto lg:overflow-hidden custom-scrollbar">
          {/* Sol sütun: kutusuz, ince ayraçlı. Telefonda sütun kabı kalkar (contents): sonuç, grafik, bilgiler, not sırası */}
          <div ref={leftColRef} style={fit?.leftW ? { width: fit.leftW } : undefined} className={`max-lg:contents max-lg:[&>*]:order-3 max-lg:[&>*]:px-(--card-x) w-full lg:w-[40%] shrink-0 border-r border-zinc-800 px-(--card-x) ${dense >= 3 ? 'py-3' : dense ? 'py-4' : 'py-5'} flex flex-col lg:overflow-y-auto custom-scrollbar`}>
            <DenseCtx.Provider value={dense}>
              {currentTrade.quickEntry === true && (
                <div className="max-lg:order-none! max-lg:mt-4 lg:mb-4 flex items-center gap-3 text-sm text-amber-200">
                  <span className="flex-1 min-w-0">Hızlı Kayıt, Ayrıntısı Eksik</span>
                  <button type="button" onClick={() => { onEdit(currentTrade); onClose(); }} className="btn-secondary h-9">Tamamla</button>
                </div>
              )}

              <ResultPanel className="max-lg:order-1! max-lg:pt-5" dense={dense} expectancy={expectancy} realizedR={rOf(currentTrade)} />

              {/* Girdiler, formdaki sırayla; ardından fiyattan bulunanlar. Formdan kalkan alanlar yalnızca değeri olan eski işlemlerde görünür */}
              <FactGrid facts={facts} onType={onFix && switchType} className="max-lg:border-t-0 max-lg:mt-0! max-lg:pt-0! max-lg:mx-(--card-x) max-lg:px-0!" />
              <LeftPanel trade={currentTrade} className="max-lg:mx-(--card-x) max-lg:px-0!" />
              {/* O günün diğer işlemleri: tıklayınca o işleme geçilir */}
              {dayCtx && (
                <div className={`border-t border-zinc-800/80 max-lg:mx-(--card-x) max-lg:px-0! flex items-baseline justify-between gap-5 text-sm ${dense >= 2 ? 'mt-2 pt-2' : 'mt-3.5 pt-3.5'}`}>
                  <span className="shrink-0 text-zinc-400">Aynı Gün</span>
                  <span className="flex flex-wrap justify-end gap-x-4 gap-y-1 font-medium text-zinc-100">
                    {dayCtx.others.slice(0, 3).map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        disabled={!onNavigate}
                        onClick={() => {
                          if (!onNavigate) return;
                          navDirRef.current = o.createdAt < currentTrade.createdAt ? -1 : 1;
                          onNavigate(o);
                        }}
                        className="inline-flex items-baseline gap-1.5 rounded-md enabled:cursor-pointer enabled:hover:text-blue-300"
                      >
                        {o.asset} <span className={resultTone(rOrNull(o))}>{rText(rOrNull(o))}</span>
                      </button>
                    ))}
                    {dayCtx.others.length > 3 && <span className="text-zinc-500">+{dayCtx.others.length - 3}</span>}
                  </span>
                </div>
              )}

              {/* Not: kalan yeri doldurur, uzunsa kendi içinde kayar */}
              <section
                data-notes="1"
                style={{ minHeight: notesBoxMinH(viewport.h, dense) + notesCardChrome(dense) }}
                className={`flex flex-col border-t border-zinc-800/80 ${dense >= 2 ? 'mt-2 pt-2' : dense ? 'mt-3 pt-3' : 'mt-4 pt-4'} max-lg:mx-(--card-x) max-lg:px-0! max-lg:pb-6 lg:flex-1 lg:min-h-0 overflow-hidden`}
              >
                {currentTrade.notes ? (
                  <>
                    <h3 className="text-sm text-zinc-400 shrink-0">{T(definitionTitles.notesCard, "Not")}</h3>
                    <div className="mt-1.5 overflow-x-hidden max-h-[260px] lg:max-h-none flex-1 min-h-0 overflow-y-auto custom-scrollbar">
                      <p className="selectable text-zinc-200 text-sm leading-relaxed whitespace-pre-wrap break-words">{currentTrade.notes}</p>
                    </div>
                  </>
                ) : (
                  <button type="button" onClick={() => { onEdit(currentTrade); onClose(); }} className="self-start text-sm text-zinc-500 hover:text-blue-300 cursor-pointer">Not Ekle</button>
                )}
              </section>
            </DenseCtx.Provider>
          </div>

          {/* Grafik: görselin kendi oranında, sütunun tamamı */}
          <div style={fit?.leftW ? { width: 'auto', flex: '1 1 0%' } : undefined} className="max-lg:order-2 max-lg:p-0 max-lg:my-4 w-full lg:w-[60%] min-w-0 flex flex-col p-5 shrink-0 lg:shrink lg:min-h-0 bg-zinc-950/40 max-lg:bg-transparent lg:overflow-y-auto custom-scrollbar">
            <section style={fit?.cw ? { width: fit.cw + 2, alignSelf: 'center' } : undefined} className={`flex flex-col ${fit?.cw ? 'flex-none' : 'flex-shrink-0 lg:flex-1 lg:min-h-0'}`}>
              <div
                style={fit?.cw && fit.ch ? { height: fit.ch + barH + 2, flex: 'none', minHeight: 0 } : phoneChart ? { minHeight: 0, maxHeight: 'none', ...(priceView ? { height: 'min(28rem, 52dvh)' } : {}) } : undefined}
                className={`bg-zinc-950 border border-zinc-800 rounded-xl max-lg:rounded-none max-lg:border-x-0 overflow-hidden relative group w-full flex flex-col ${
                  currentTrade.screenshot || record
                    ? 'min-h-[240px] max-h-[min(440px,45vh)] lg:max-h-none lg:flex-1 lg:min-h-[260px]'
                    : 'lg:flex-1 lg:min-h-[180px]'
                }`}
              >
              {priceView ? (
                <TradeChart
                  record={record!}
                  asset={currentTrade.asset}
                  type={currentTrade.type}
                  target={tpOf(currentTrade)}
                  minutes={chartView === 'shot' ? null : chartView}
                  onView={showView}
                  shot={hasShot}
                  after={after}
                  onAfter={more ? setAfterOn : undefined}
                />
              ) : (
              <>
              {record && (
                <ChartBar record={record} view="shot" onView={showView} shot onAfter={more ? () => { setAfterOn(true); setChartView(15); } : undefined}>
                  {/^https?:\/\//i.test(shotKey) && <a href={shotKey} target="_blank" rel="noopener noreferrer" aria-label="Grafiği Kaynağında Aç" className={BAR_BUTTON}><ExternalLink size={16} /></a>}
                  <button type="button" aria-label="Grafiği Büyüt" onClick={() => setZoomOpen(true)} disabled={isImageLoading} className={BAR_BUTTON}><Maximize2 size={16} /></button>
                </ChartBar>
              )}
              <div style={fit?.cw ? { padding: 0 } : phoneChart ? { padding: 0, aspectRatio: String(imgAspect ?? frameRatio.current) } : undefined} className="relative flex-1 min-h-0 flex items-center justify-center p-2">
              {currentTrade.screenshot ? (
                <>
                  {/* Kutunun ortasında durur, boyunu değiştirmez; hazır bekleyen grafikte hiç görünmez */}
                  {isImageLoading && !imageError && (
                    <div className="absolute inset-0 z-10 grid place-items-center pointer-events-none">
                      <PaneLoader key={currentTrade.id} minHeight={0} label={isChartShareLink(currentTrade.screenshot) && !resolvedImageUrl ? 'Grafik Aranıyor' : 'Grafik Yükleniyor'} />
                    </div>
                  )}

                  {imageError ? (
                    <div className="flex flex-col items-center justify-center p-10 text-center text-rose-400 h-full">
                      <AlertCircle size={24} className="mb-3" />
                      <p className="text-sm font-medium text-zinc-200">Grafik Açılmadı</p>
                      <p className="text-label text-zinc-400 mt-1.5 max-w-xs">Link silinmiş ya da kapalı olabilir. Düzenleyip linki yeniden yapıştır.</p>
                    </div>
                  ) : resolvedImageUrl ? (
                    <img
                      decoding="async"
                      fetchPriority="high"
                      key={noCors ? 'plain' : 'cors'}
                      src={resolvedImageUrl}
                      alt={`${currentTrade.asset} Grafiği`}
                      onClick={() => { if (!isImageLoading) setZoomOpen(true); }}
                      style={fit?.cw ? { padding: 0 } : phoneChart ? { position: 'absolute', inset: 0, width: '100%', height: '100%', maxHeight: 'none', borderRadius: 0 } : undefined}
                      className={`object-contain rounded-lg transition-opacity duration-200 cursor-zoom-in w-auto h-auto max-w-full max-h-[min(420px,43vh)] lg:absolute lg:inset-0 lg:m-auto lg:w-full lg:h-full lg:max-h-none lg:p-2 ${isImageLoading ? 'opacity-0' : 'opacity-100'}`}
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
                  {!record && resolvedImageUrl && !imageError && !isImageLoading && (
                    <span className="absolute top-3 right-3 z-10 flex gap-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-85 transition-opacity">
                      {/^https?:\/\//i.test(currentTrade.screenshot) && (
                        <a href={currentTrade.screenshot} target="_blank" rel="noopener noreferrer" aria-label="Grafiği Kaynağında Aç" className="btn-icon bg-zinc-900/90 border border-zinc-700/70"><ExternalLink size={16} /></a>
                      )}
                      <button type="button" aria-label="Grafiği Büyüt" onClick={() => setZoomOpen(true)} className="btn-icon bg-zinc-900/90 border border-zinc-700/70"><Maximize2 size={16} /></button>
                    </span>
                  )}
                </>
              ) : (
                // Telefonda tek satır, pencerenin diğer yazılarıyla aynı hizada; masaüstünde grafik alanının ortasında
                <div className="flex items-center justify-between gap-3 w-full px-[calc(var(--card-x)-0.5rem)] py-1 lg:w-auto lg:flex-col lg:justify-center lg:p-6 lg:text-center">
                  {preparing && !empty.button ? <Loader2 size={24} className="max-lg:order-last shrink-0 animate-spin text-zinc-500 lg:mb-1" /> : <Monitor size={32} className="hidden lg:block text-zinc-700" />}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-zinc-400">{empty.title}</p>
                    {empty.hint && <p className="mt-1 text-label text-zinc-500 lg:max-w-60">{empty.hint}</p>}
                  </div>
                  {empty.button && (
                    <button type="button" onClick={empty.onClick} className="btn-secondary shrink-0">{empty.button}</button>
                  )}
                </div>
              )}
              </div>
              </>
              )}
              </div>
            </section>

          </div>
        </div>
              
        {/* Telefon alt çubuğu: gezinme solda (başparmağın altında), eylemler sağda */}
        <div className="sm:hidden flex items-center justify-between gap-1 pr-(--card-x) py-2 border-t border-zinc-800 shrink-0">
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
      </Dialog>

      {resolvedImageUrl && <ChartZoom open={zoomOpen && !!trade} onClose={() => setZoomOpen(false)} src={resolvedImageUrl} noCors={noCors} caption={`${currentTrade.asset}, ${formatDate(currentTrade.createdAt)}`} />}
    </>
  );
});

export default TradeDetailModal;
