import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ImageOff } from 'lucide-react';
import { Trade } from '../../types';
import {
  resolveChartImage,
  recoverChartImage,
  chartCrossOrigin,
  markChartNoCors,
  normalizeChartLink,
  isChartShareLink,
  isHttpLink } from '../../lib/chartLink';
import { chartRatio, DEFAULT_CHART_RATIO, rememberChartRatio } from '../../lib/chartRatio';
import { isImageRef } from '../../lib/imageStore';
import { marketRecord, reasonOf } from '../../lib/market/stored';
import { rText, rTone } from '../../lib/tone';
import { rOrNull } from '../../lib/tradeModel';
import { nyWallDate } from '../../lib/tradingTime';

/**
 * İşlem listelerinde grafik önizlemesi (masaüstü, fare). Satırın üzerinde kısa süre durunca grafiğin küçük hali satıra
 * bağlı olarak açılır: imleci izlemez, satırın üstünde (yer yoksa altında) tablonun sağ kenarına hizalı durur. Böylece
 * üzerinde durulan satırı ve solda okunan tarih / parite / R sütunlarını kapatmaz. Önizleme açıkken satırdan satıra
 * geçişte kısa bir kaymayla yeni satıra gider; yeni grafik hazır olunca içerik yumuşakça değişir (arada boş kare yok).
 * Tıklama, kaydırma, tuşa basma ya da pencereden çıkınca kapanır. Tek bir katman bütün listelere hizmet eder.
 * İşlemin TradingView görseli varsa o, yoksa fiyattan çizilen grafiği görünür.
 */

type Peek = { trade: Trade; link: string; anchor: HTMLElement };
type Ready = { src: string; noCors: boolean; aspect: number };
type View = { trade: Trade; link: string; src: string; noCors: boolean; aspect: number; state: 'ok' | 'loading' | 'error' };

const SHOW_DELAY = 300; // ilk açılış: satırın üzerinde bu kadar durunca (gezinirken açılıp kapanmasın)
const HIDE_DELAY = 140; // satırlar arası boşluktan geçerken titremesin
const WARM_MS = 500; // kapandıktan hemen sonra başka satıra gelinirse beklemeden açılır
const SWAP_WAIT = 140; // yeni grafik bu süre içinde hazır olursa doğrudan o gösterilir (arada "yükleniyor" görünmez)
const SETTLE = 70; // fiyat grafiği fare satırda bu kadar durunca çizilir: hızla geçilen satırlarınki çizilmez
const GAP = 8; // satır ile önizleme arası
const EDGE = 12; // ekran kenarı payı
const PAD = 8; // çerçevenin iç boşluğu
const CAPTION_H = 34;
const FRAME = 2; // çerçeve çizgisi (üst + alt)
const MIN_W = 300;
const MAX_W = 460;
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
  if (current === p || (current && p && current.trade === p.trade && current.link === p.link && current.anchor === p.anchor)) return;
  current = p;
  subs.forEach((f) => f());
};

let showTimer = 0;
let hideTimer = 0;
let drawTimer = 0;
// Farenin son gerçek yeri ve altına kendiliğinden kaymış satır (kaydetme, silme, pencere kapanması, kaydırma)
let last: { x: number; y: number } | null = null;
let waiting: Trade | null = null;
if (typeof window !== 'undefined') {
  const mark = (e: PointerEvent) => {
    last = { x: e.clientX, y: e.clientY };
  };
  window.addEventListener('pointermove', mark, { capture: true, passive: true });
  window.addEventListener('pointerdown', mark, { capture: true, passive: true });
}
let warmUntil = 0;

/** Önizlenebilir grafik linki (kayıtlı görsel, data URL, paylaşım linki ya da düz görsel adresi); yoksa boş */
const shotLinkOf = (t: Trade): string => {
  const raw = (t.screenshot || '').trim();
  if (!raw) return '';
  if (raw.startsWith('data:image') || isImageRef(raw)) return raw;
  const url = normalizeChartLink(raw);
  return isChartShareLink(url) || isHttpLink(url) ? url : '';
};

/** Fiyattan çizilen grafiğin anahtarı: kayıt yenilenince değişir, görüntü baştan çizilir */
const PRICE = 'fiyat:';
const priceKeyOf = (t: Trade): string => {
  const r = marketRecord(t);
  return r ? `${PRICE}${t.id}|${r.key}|${r.v}|${r.next}|${t.reason ?? ''}|${t.confirmed ?? ''}` : '';
};
const chartLinkOf = (t: Trade): string => shotLinkOf(t) || priceKeyOf(t);

export function peekEnter(trade: Trade, e: React.PointerEvent) {
  if (e.pointerType !== 'mouse') return;
  // Fare yerinden oynamadan gelen satır: önizleme kendiliğinden açılmaz, fare o satırda kıpırdayınca açılır (peekMove)
  waiting = last && last.x === e.clientX && last.y === e.clientY ? trade : null;
  if (!waiting) schedule(trade, e.currentTarget as HTMLElement);
}

function schedule(trade: Trade, anchor: HTMLElement) {
  window.clearTimeout(hideTimer);
  window.clearTimeout(showTimer);
  window.clearTimeout(drawTimer);
  const link = chartLinkOf(trade);
  if (!link) {
    // Grafiksiz satır: açık önizleme kapanır, bir sonraki grafikli satırda beklemeden açılır
    if (current) warmUntil = Date.now() + WARM_MS;
    setPeek(null);
    return;
  }
  const next = { trade, link, anchor };
  if (current || Date.now() < warmUntil) {
    setPeek(next);
    return;
  }
  showTimer = window.setTimeout(() => setPeek(next), SHOW_DELAY);
  // Fare satırda dururken grafik çizilir: önizleme hazır açılır
  if (link.startsWith(PRICE)) drawTimer = window.setTimeout(() => void prepareChart(trade, link), SETTLE);
}

/** Farenin altına kayan satırda ilk gerçek hareket: önizleme artık açılabilir */
export function peekMove(trade: Trade, e: React.PointerEvent) {
  if (waiting !== trade) return;
  waiting = null;
  schedule(trade, e.currentTarget as HTMLElement);
}

export function peekLeave() {
  waiting = null;
  window.clearTimeout(drawTimer);
  window.clearTimeout(showTimer);
  window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    if (current) warmUntil = Date.now() + WARM_MS;
    setPeek(null);
  }, HIDE_DELAY);
}

export function peekHide() {
  window.clearTimeout(drawTimer);
  window.clearTimeout(showTimer);
  window.clearTimeout(hideTimer);
  warmUntil = 0;
  setPeek(null);
}

/* ---------- Görsel hazırlığı: adres çözülür, indirilir ve çözümlenir (decode); gösterim ancak sonra ---------- */

const READY = new Map<string, Ready>();
const READY_MAX = 150;
const clampAspect = (a: number) => Math.min(3.2, Math.max(0.9, a));
const aspectOf = (link: string) => (link.startsWith(PRICE) ? PRICE_W / PRICE_H : clampAspect(chartRatio(link) ?? DEFAULT_CHART_RATIO));

/** Görseli bellekte hazırlar; en/boy oranını, yüklenemezse null döndürür */
function decodeImage(src: string, co: 'anonymous' | undefined): Promise<number | null> {
  return new Promise((resolve) => {
    const im = new Image();
    if (co) im.crossOrigin = co;
    im.referrerPolicy = 'no-referrer';
    im.decoding = 'async';
    let done = false;
    const finish = (v: number | null) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    im.onload = () => {
      const ratio = im.naturalWidth > 0 && im.naturalHeight > 0 ? im.naturalWidth / im.naturalHeight : DEFAULT_CHART_RATIO;
      if (typeof im.decode === 'function') im.decode().then(() => finish(ratio), () => finish(ratio));
      else finish(ratio);
    };
    im.onerror = () => finish(null);
    im.src = src;
  });
}

/** Önce CORS'lu denenir (PNG indirmede grafik görünsün), olmazsa CORS'suz; sonuç: [oran, CORS'suz mu] */
async function decodeWithFallback(src: string): Promise<[number, boolean] | null> {
  const co = chartCrossOrigin(src);
  const ratio = await decodeImage(src, co);
  if (ratio !== null) return [ratio, !co];
  if (!co) return null;
  markChartNoCors(src);
  const plain = await decodeImage(src, undefined);
  return plain === null ? null : [plain, true];
}

const keep = (link: string, ready: Ready): Ready => {
  READY.set(link, ready);
  if (READY.size > READY_MAX) {
    const [old, { src }] = READY.entries().next().value!;
    READY.delete(old);
    if (old.startsWith(PRICE)) URL.revokeObjectURL(src);
  }
  return ready;
};

/** Fiyat grafiği önizlemenin en geniş boyunda çizilir */
const PRICE_W = MAX_W - PAD * 2;
const PRICE_H = 268;
const drawing = new Map<string, Promise<Ready | null>>();
function preparePrice(trade: Trade, link: string): Promise<Ready | null> {
  let p = drawing.get(link);
  if (!p) {
    p = (async () => {
      const record = marketRecord(trade);
      const { chartShot } = await import('../tradeDetail/chartShot');
      const src = record && (await chartShot(trade, record, PRICE_W, PRICE_H));
      if (!src) return null;
      await decodeImage(src, undefined);
      return keep(link, { src, noCors: true, aspect: PRICE_W / PRICE_H });
    })().catch((e) => {
      console.error('Grafik önizlemesi çizilemedi:', e);
      return null;
    }).finally(() => drawing.delete(link));
    drawing.set(link, p);
  }
  return p;
}

async function prepareChart(trade: Trade, link: string): Promise<Ready | null> {
  const hit = READY.get(link);
  if (hit) return hit;
  if (link.startsWith(PRICE)) return preparePrice(trade, link);
  const shot = await prepareShot(link);
  if (shot) return shot;
  // TradingView görseli açılmadı: işlemin fiyat grafiği yerine geçer
  const own = priceKeyOf(trade);
  return own ? READY.get(own) ?? preparePrice(trade, own) : null;
}

async function prepareShot(link: string): Promise<Ready | null> {
  const src = await resolveChartImage(link);
  if (!src) return null;
  let finalSrc = src;
  let got = await decodeWithFallback(src);
  if (!got) {
    // Linkten tahmin edilen adres tutmadıysa sunucuya sorulur (bir kez)
    const alt = await recoverChartImage(link, src);
    if (alt) {
      finalSrc = alt;
      got = await decodeWithFallback(alt);
    }
  }
  if (!got) return null;
  rememberChartRatio(link, got[0], 1);
  return keep(link, { src: finalSrc, noCors: got[1], aspect: clampAspect(got[0]) });
}

/* ---------- Yerleşim ---------- */

type Side = 'above' | 'below';

/**
 * Önizlemenin yeri: satırın üstü (yer yoksa altı), tablonun sağ kenarına hizalı. İkisine de sığmazsa daha geniş
 * taraf seçilir ve önizleme o boşluğa sığacak kadar küçülür (satırın üzerine binmez).
 * Dönen x / y çapa noktasıdır: kartın sağ kenarı ve üstteyken alt, alttayken üst kenarı.
 */
function layout(anchor: DOMRect, aspect: number, W: number, H: number) {
  const height = (w: number) => Math.min(MAX_IMG_H, (w - PAD * 2) / aspect) + PAD * 2 + CAPTION_H + FRAME;
  let width = Math.min(W - EDGE * 2, Math.max(MIN_W, Math.min(MAX_W, Math.round(anchor.width * 0.42))));
  // Dar (dikine) görselde kart görselin genişliğine iner: yanlarda boş şerit kalmaz
  width = Math.max(240, Math.min(width, Math.floor(MAX_IMG_H * aspect + PAD * 2)));
  const roomAbove = anchor.top - GAP - EDGE;
  const roomBelow = H - anchor.bottom - GAP - EDGE;
  const h = height(width);
  let side: Side = h <= roomAbove ? 'above' : h <= roomBelow ? 'below' : roomAbove >= roomBelow ? 'above' : 'below';
  const room = side === 'above' ? roomAbove : roomBelow;
  if (h > room) {
    const imgH = room - PAD * 2 - CAPTION_H - FRAME;
    const w = Math.floor(imgH * aspect + PAD * 2);
    if (w >= 220) width = Math.min(width, w);
  }
  const boxH = height(width);
  const x = Math.max(EDGE + width, Math.min(anchor.right, W - EDGE));
  let y = side === 'above' ? anchor.top - GAP : anchor.bottom + GAP;
  // Hiç sığmıyorsa ekranın içinde kalır
  y = side === 'above' ? Math.max(y, EDGE + boxH) : Math.min(y, H - EDGE - boxH);
  if (side === 'below' && y < EDGE) {
    side = 'above';
    y = Math.min(H - EDGE, EDGE + boxH);
  }
  return { width, side, x: Math.round(x), y: Math.round(y) };
}

const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Önizleme katmanı: uygulamada bir kez çizilir (gövdeye taşınır) */
export function ChartPeekLayer() {
  const peek = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const pinRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  // Gösterilen içerik: yeni grafik hazır olana (ya da kısa bekleme dolana) kadar önceki satırınki kalır
  const [shown, setShown] = useState<{ cur: View; prev: View | null } | null>(null);

  const trade = peek?.trade;
  const link = peek?.link || '';
  useEffect(() => {
    if (!trade || !link) {
      setShown(null);
      return;
    }
    let alive = true;
    const show = (cur: View) =>
      setShown((s) => {
        if (s && s.cur.link === cur.link && s.cur.trade === cur.trade && s.cur.state === cur.state && s.cur.src === cur.src) return s;
        // Önceki görsel, yenisi belirene kadar altta kalır (çapraz geçiş); hareket azaltıldıysa beklemez
        const prev = s && s.cur.state === 'ok' && s.cur.src !== cur.src && cur.state === 'ok' && !reducedMotion() ? s.cur : null;
        return { cur, prev };
      });
    const fallback = window.setTimeout(() => {
      if (alive) show({ trade, link, src: '', noCors: false, aspect: aspectOf(link), state: 'loading' });
    }, SWAP_WAIT);
    const open = () => void prepareChart(trade, link).then((r) => {
      if (!alive) return;
      window.clearTimeout(fallback);
      show(r ? { trade, link, ...r, state: 'ok' } : { trade, link, src: '', noCors: false, aspect: aspectOf(link), state: 'error' });
    });
    // Açık önizlemeyle satırlar arasında hızla gezerken aradaki satırların grafiği çizilmez
    const settle = link.startsWith(PRICE) && !READY.has(link) && !drawing.has(link) ? window.setTimeout(open, SETTLE) : (open(), 0);
    return () => {
      alive = false;
      window.clearTimeout(fallback);
      window.clearTimeout(settle);
    };
  }, [trade, link]);

  // Açıkken: kaydırma, tuş, tıklama, pencere değişimi kapatır
  const visible = !!peek;
  useEffect(() => {
    if (!visible) return;
    const hide = () => peekHide();
    window.addEventListener('scroll', hide, { capture: true, passive: true });
    window.addEventListener('wheel', hide, { passive: true });
    window.addEventListener('keydown', hide);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('blur', hide);
    window.addEventListener('resize', hide);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('scroll', hide, { capture: true });
      window.removeEventListener('wheel', hide);
      window.removeEventListener('keydown', hide);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('blur', hide);
      window.removeEventListener('resize', hide);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [visible]);

  // Yerleşim: hedef satıra göre (içerik bir an geride kalsa da kart yeni satıra hemen gider)
  const aspect = shown?.cur.aspect ?? DEFAULT_CHART_RATIO;
  const anchor = peek?.anchor ?? null;
  const open = !!(anchor && shown);
  useLayoutEffect(() => {
    const pin = pinRef.current;
    const card = cardRef.current;
    if (!open || !pin || !card || !anchor) return;
    if (!anchor.isConnected) {
      peekHide();
      return;
    }
    const rect = anchor.getBoundingClientRect();
    if (!rect.width && !rect.height) {
      peekHide();
      return;
    }
    const { width, side, x, y } = layout(rect, aspect, window.innerWidth, window.innerHeight);
    // İlk açılışta ve taraf değişince kayma olmaz (kart yerinde belirir); satırdan satıra geçişte kısa bir kayma
    const jump = pin.dataset.ready !== '1' || pin.dataset.side !== side;
    if (jump) pin.dataset.ready = '0';
    pin.dataset.side = side;
    card.style.width = `${width}px`;
    pin.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    if (jump) {
      void pin.offsetWidth; // konum uygulanır, geçiş ancak bundan sonraki değişikliklerde çalışır
      const raf = requestAnimationFrame(() => {
        if (pinRef.current === pin) pin.dataset.ready = '1';
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [open, anchor, aspect]);

  if (!open || !shown || typeof document === 'undefined') return null;
  const { cur, prev } = shown;
  const t = cur.trade;
  const date = Number.isFinite(t.createdAt) ? dateFmt.format(nyWallDate(t.createdAt)) : '';
  const long = t.type === 'LONG';
  const reason = reasonOf(t);

  return createPortal(
    <div ref={pinRef} aria-hidden="true" className="chart-peek fixed left-0 top-0 z-[2000] pointer-events-none" style={{ transform: 'translate3d(-9999px, -9999px, 0)' }}>
      <div
        ref={cardRef}
        className="chart-peek-card absolute right-0 rounded-2xl bg-zinc-900 p-2 ring-1 ring-zinc-700/80 shadow-[0_22px_44px_-14px_rgba(0,0,0,0.85),0_6px_16px_-6px_rgba(0,0,0,0.55)]"
      >
        <div className="relative overflow-hidden rounded-lg bg-zinc-950" style={{ aspectRatio: String(cur.aspect), maxHeight: MAX_IMG_H }}>
          {/* Aynı görsel aynı öğede kalır (adrese göre anahtarlı): önceki görsel altta beklerken yeniden yüklenmez */}
          {(cur.state === 'ok' ? (prev ? [prev, cur] : [cur]) : []).map((v) => (
            <PeekImage
              key={v.src}
              view={v}
              fadeIn={v === cur}
              onShown={v === cur ? () => setShown((s) => (s && s.cur === cur && s.prev ? { cur, prev: null } : s)) : undefined}
            />
          ))}
          {cur.state === 'loading' && (
            <div className="absolute inset-0 flex items-center justify-center">
              <span className="h-full w-full bg-zinc-900/70" />
            </div>
          )}
          {cur.state === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-zinc-500">
              <ImageOff size={18} strokeWidth={1.75} />
              <span className="text-label font-sans">Grafik Yüklenemedi</span>
            </div>
          )}
          {/* İnce iç kenar: görsel çerçeveye oturur */}
          <div className="pointer-events-none absolute inset-0 rounded-lg ring-1 ring-inset ring-white/[0.04]" />
        </div>
        <div className="flex items-center justify-between gap-3 px-1.5 pt-1" style={{ height: CAPTION_H }}>
          <span className="flex min-w-0 items-baseline gap-2 truncate font-sans text-label">
            <span className="font-bold text-zinc-100">{t.asset}</span>
            <span className={`font-semibold ${long ? 'text-emerald-400/80' : 'text-rose-400/80'}`}>{long ? 'Long' : 'Short'}</span>
            {date && <span className="text-zinc-500">{date}</span>}
            {reason && <span className="text-zinc-500">{reason}</span>}
          </span>
          <b className={`font-semibold text-label ${rTone(rOrNull(t))}`}>{rText(rOrNull(t))}</b>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Hazırlanmış (bellekte çözülmüş) görsel: önbellekten anında çizilir; geçişte yenisi kısa bir solmayla belirir */
const PeekImage = React.memo(function PeekImage({ view, fadeIn = false, onShown }: { view: View; fadeIn?: boolean; onShown?: () => void }) {
  return (
    <img
      src={view.src}
      alt=""
      decoding="sync"
      referrerPolicy="no-referrer"
      crossOrigin={view.noCors ? undefined : 'anonymous'}
      className={`absolute inset-0 h-full w-full object-contain ${fadeIn ? 'peek-img-in' : ''}`}
      onAnimationEnd={onShown}
    />
  );
});
