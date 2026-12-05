import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Trade } from '../../types';
import {
  resolveChartImage,
  recoverChartImage,
  chartCrossOrigin,
  markChartNoCors,
  normalizeChartLink,
  isChartShareLink,
  isHttpLink,
} from '../../lib/chartLink';
import { isImageRef } from '../../lib/imageStore';
import { nyWallDate } from '../../lib/tradingTime';
import { RBadge } from './TradeBadges';

/**
 * İşlem listelerinde grafik önizlemesi (masaüstü, fare). Satırın üzerinde kısa süre durunca imlecin yanında grafiğin
 * küçük hali açılır; önizleme açıkken satırdan satıra geçişte beklemeden değişir. Tıklama, kaydırma, tuşa basma ya da
 * pencereden çıkınca kapanır. Tek bir katman bütün listelere hizmet eder: satırlar yalnızca olay bildirir, yeniden çizilmez.
 */

type Peek = { trade: Trade; link: string };

const SHOW_DELAY = 300; // ilk açılış: satırın üzerinde bu kadar durunca (gezinirken açılıp kapanmasın)
const HIDE_DELAY = 140; // satırlar arası boşluktan geçerken titremesin
const WARM_MS = 500; // kapandıktan hemen sonra başka satıra gelinirse beklemeden açılır
const CAPTION_H = 30;
const GAP = 18;
const EDGE = 12;
const DEFAULT_ASPECT = 16 / 9;
const MAX_IMG_H = 300;

let current: Peek | null = null;
const subs = new Set<() => void>();
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
const getSnapshot = () => current;
const setPeek = (p: Peek | null) => {
  if (current === p || (current && p && current.trade === p.trade && current.link === p.link)) return;
  current = p;
  subs.forEach((f) => f());
};

const pointer = { x: 0, y: 0 };
let showTimer = 0;
let hideTimer = 0;
let warmUntil = 0;
let raf = 0;
let place: (() => void) | null = null;
const schedulePlace = () => {
  if (raf || !place) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    place?.();
  });
};

/** Önizlenebilir grafik linki (kayıtlı görsel, data URL, paylaşım linki ya da düz görsel adresi); yoksa boş */
const chartLinkOf = (t: Trade): string => {
  const raw = (t.screenshot || '').trim();
  if (!raw) return '';
  if (raw.startsWith('data:image') || isImageRef(raw)) return raw;
  const url = normalizeChartLink(raw);
  return isChartShareLink(url) || isHttpLink(url) ? url : '';
};

const isMouse = (e: React.PointerEvent) => e.pointerType === 'mouse';

export function peekEnter(trade: Trade, e: React.PointerEvent) {
  if (!isMouse(e)) return;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  window.clearTimeout(hideTimer);
  window.clearTimeout(showTimer);
  const link = chartLinkOf(trade);
  if (!link) {
    // Grafiksiz satır: açık önizleme kapanır, bir sonraki grafikli satırda beklemeden açılır
    if (current) warmUntil = Date.now() + WARM_MS;
    setPeek(null);
    return;
  }
  const next = { trade, link };
  if (current || Date.now() < warmUntil) {
    setPeek(next);
    schedulePlace();
    return;
  }
  showTimer = window.setTimeout(() => setPeek(next), SHOW_DELAY);
}

export function peekMove(e: React.PointerEvent) {
  if (!isMouse(e)) return;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  if (current) schedulePlace();
}

export function peekLeave() {
  window.clearTimeout(showTimer);
  window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    if (current) warmUntil = Date.now() + WARM_MS;
    setPeek(null);
  }, HIDE_DELAY);
}

export function peekHide() {
  window.clearTimeout(showTimer);
  window.clearTimeout(hideTimer);
  warmUntil = 0;
  setPeek(null);
}

/** Satıra bağlanacak olaylar (masaüstü tablo satırı). Tıklama önizlemeyi kapatır, ardından satırın kendi işi çalışır. */
export const peekRowProps = (trade: Trade) => ({
  onPointerEnter: (e: React.PointerEvent) => peekEnter(trade, e),
  onPointerMove: peekMove,
  onPointerLeave: peekLeave,
  onPointerDown: peekHide,
});

const ASPECTS = new Map<string, number>();
const clampAspect = (a: number) => Math.min(3.2, Math.max(0.9, a));
const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });

/** Önizleme katmanı: uygulamada bir kez çizilir (gövdeye taşınır) */
export function ChartPeekLayer() {
  const peek = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const boxRef = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<{ link: string; src: string; noCors: boolean; state: 'loading' | 'ok' | 'error' } | null>(null);
  const [aspect, setAspect] = useState(DEFAULT_ASPECT);
  const [vw, setVw] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1280));

  const link = peek?.link || '';

  // Görsel adresi: listede üzerine gelinince ön yüklenen grafikle aynı önbellekten
  useEffect(() => {
    if (!link) return;
    let alive = true;
    setAspect(ASPECTS.get(link) ?? DEFAULT_ASPECT);
    setImg({ link, src: '', noCors: false, state: 'loading' });
    resolveChartImage(link).then((src) => {
      if (!alive) return;
      if (!src) setImg({ link, src: '', noCors: false, state: 'error' });
      else setImg({ link, src, noCors: !chartCrossOrigin(src), state: 'loading' });
    });
    return () => {
      alive = false;
    };
  }, [link]);

  // Açıkken: kaydırma, tuş, tıklama, pencere değişimi kapatır; boyut değişince yerleşim yenilenir
  const visible = !!peek;
  useEffect(() => {
    if (!visible) return;
    const hide = () => peekHide();
    const onResize = () => setVw(window.innerWidth);
    window.addEventListener('scroll', hide, { capture: true, passive: true });
    window.addEventListener('wheel', hide, { passive: true });
    window.addEventListener('keydown', hide);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('blur', hide);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('scroll', hide, { capture: true });
      window.removeEventListener('wheel', hide);
      window.removeEventListener('keydown', hide);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('blur', hide);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [visible]);

  const width = Math.round(Math.min(440, Math.max(300, vw * 0.26)));
  const imgH = Math.round(Math.min(MAX_IMG_H, width / aspect));
  const height = imgH + CAPTION_H;

  // İmlecin sağ altında; ekrana sığmazsa soluna / üstüne geçer, kenarlardan taşmaz
  useLayoutEffect(() => {
    if (!visible) {
      place = null;
      return;
    }
    place = () => {
      const el = boxRef.current;
      if (!el) return;
      const W = window.innerWidth;
      const H = window.innerHeight;
      let left = pointer.x + GAP;
      if (left + width > W - EDGE) left = pointer.x - GAP - width;
      left = Math.max(EDGE, Math.min(left, W - width - EDGE));
      let top = pointer.y + GAP;
      if (top + height > H - EDGE) top = pointer.y - GAP - height;
      top = Math.max(EDGE, Math.min(top, H - height - EDGE));
      el.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
    };
    place();
    return () => {
      place = null;
    };
  }, [visible, width, height]);

  if (!peek || typeof document === 'undefined') return null;
  const t = peek.trade;
  const shown = img && img.link === link ? img : null;
  const date = Number.isFinite(t.createdAt) ? dateFmt.format(nyWallDate(t.createdAt)) : '';

  return createPortal(
    <div
      ref={boxRef}
      aria-hidden="true"
      className="fixed left-0 top-0 z-[2000] pointer-events-none"
      style={{ width, transform: 'translate3d(-9999px, -9999px, 0)' }}
    >
      <div className="chart-peek-in overflow-hidden rounded-[12px] border border-zinc-800/90 bg-zinc-950 shadow-[0_18px_48px_-14px_rgba(0,0,0,0.8)]">
        <div className="relative bg-zinc-950" style={{ height: imgH }}>
          {shown?.src && (
            <img
              key={`${shown.src}|${shown.noCors ? 'plain' : 'cors'}`}
              src={shown.src}
              alt=""
              decoding="async"
              referrerPolicy="no-referrer"
              crossOrigin={shown.noCors ? undefined : 'anonymous'}
              className={`absolute inset-0 w-full h-full object-contain transition-opacity duration-150 ${shown.state === 'ok' ? 'opacity-100' : 'opacity-0'}`}
              onLoad={(e) => {
                const im = e.currentTarget;
                if (im.naturalWidth > 0 && im.naturalHeight > 0) {
                  const a = clampAspect(im.naturalWidth / im.naturalHeight);
                  ASPECTS.set(link, a);
                  setAspect((prev) => (Math.abs(prev - a) < 0.01 ? prev : a));
                }
                setImg((p) => (p && p.link === link ? { ...p, state: 'ok' } : p));
              }}
              onError={() => {
                const failed = shown.src;
                // Önce CORS'suz denenir (görsel sunucusu CORS başlığı göndermiyorsa), sonra linkten tahmin edilen adres sunucuya sorulur
                if (!shown.noCors) {
                  markChartNoCors(failed);
                  setImg((p) => (p && p.link === link ? { ...p, noCors: true } : p));
                  return;
                }
                recoverChartImage(link, failed).then((alt) => {
                  setImg((p) => {
                    if (!p || p.link !== link) return p;
                    return alt ? { link, src: alt, noCors: !chartCrossOrigin(alt), state: 'loading' } : { ...p, state: 'error' };
                  });
                });
              }}
            />
          )}
          {shown?.state !== 'ok' && (
            <div className="absolute inset-0 flex items-center justify-center bg-zinc-900/40 text-label font-sans text-zinc-500">
              {shown?.state === 'error' ? 'Grafik yüklenemedi' : 'Grafik yükleniyor…'}
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 px-2.5 border-t border-zinc-800/80 bg-zinc-900/60" style={{ height: CAPTION_H }}>
          <span className="min-w-0 truncate text-label font-sans">
            <span className="font-bold uppercase text-zinc-200">{t.asset}</span>
            {date && <span className="text-zinc-500"> · {date}</span>}
          </span>
          <RBadge rr={t.rr} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
