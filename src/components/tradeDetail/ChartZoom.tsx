import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Popover } from '../ui/Popover';
import { useEscapeLayer } from '../../hooks/useEscapeLayer';

const MAX = 6;
const TAP_MS = 280;
type View = { s: number; x: number; y: number };
const HOME: View = { s: 1, x: 0, y: 0 };

/**
 * Tam ekran grafik. Telefonda iki parmakla ya da çift dokunuşla büyür, büyükken sürüklenir; büyük değilken aşağı çekince ya da
 * dokununca kapanır. Bilgisayarda tekerlekle büyür, tıklayınca kapanır.
 */
export function ChartZoom({ open, onClose, src, noCors, caption }: { open: boolean; onClose: () => void; src: string; noCors: boolean; caption: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEscapeLayer(open, onClose);

  useEffect(() => {
    const box = boxRef.current;
    const img = imgRef.current;
    if (!open || !box || !img) return;
    let view = HOME;
    const touches = new Map<number, { x: number; y: number }>();
    let base: { view: View; cx: number; cy: number; d: number } | null = null;
    let moved = false;
    let tapAt = 0;
    let tapTimer = 0;

    /** Büyükken görselin kenarı ekranın ortasını geçmez */
    const put = (v: View, smooth = false) => {
      const s = Math.min(MAX, Math.max(1, v.s));
      const lim = (size: number) => (size * (s - 1)) / 2;
      const clamp = (n: number, m: number) => Math.max(-m, Math.min(m, n));
      view = s === 1 && !v.y ? HOME : { s, x: s === 1 ? 0 : clamp(v.x, lim(img.offsetWidth)), y: s === 1 ? v.y : clamp(v.y, lim(img.offsetHeight)) };
      img.style.transition = smooth ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
      img.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.s})`;
    };
    /** (px, py) ekran noktası yerinde kalacak biçimde büyütür */
    const zoomAt = (from: View, s: number, px: number, py: number, smooth = false) => {
      const r = box.getBoundingClientRect();
      const cx = px - (r.left + r.width / 2);
      const cy = py - (r.top + r.height / 2);
      const next = Math.min(MAX, Math.max(1, s));
      const k = next / from.s;
      put({ s: next, x: cx - (cx - from.x) * k, y: next === 1 ? 0 : cy - (cy - from.y) * k }, smooth);
    };
    const grab = () => {
      const p = [...touches.values()];
      const cx = p.reduce((a, b) => a + b.x, 0) / p.length;
      const cy = p.reduce((a, b) => a + b.y, 0) / p.length;
      base = { view, cx, cy, d: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 };
    };
    const onDown = (e: PointerEvent) => {
      if (e.button || (e.target as Element).closest('button')) return;
      box.setPointerCapture(e.pointerId);
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 1) moved = false;
      grab();
    };
    const onMove = (e: PointerEvent) => {
      const t = touches.get(e.pointerId);
      if (!t || !base) return;
      t.x = e.clientX;
      t.y = e.clientY;
      const p = [...touches.values()];
      const cx = p.reduce((a, b) => a + b.x, 0) / p.length;
      const cy = p.reduce((a, b) => a + b.y, 0) / p.length;
      if (!moved && p.length === 1 && Math.hypot(cx - base.cx, cy - base.cy) < 6) return;
      moved = true;
      if (p.length > 1 && base.d) {
        const s = base.view.s * (Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / base.d);
        zoomAt({ ...base.view, x: base.view.x + cx - base.cx, y: base.view.y + cy - base.cy }, s, cx, cy);
      } else if (base.view.s > 1) put({ s: base.view.s, x: base.view.x + cx - base.cx, y: base.view.y + cy - base.cy });
      else if (e.pointerType === 'touch') put({ s: 1, x: 0, y: Math.max(0, cy - base.cy) });
    };
    const onUp = (e: PointerEvent) => {
      if (!touches.delete(e.pointerId)) return;
      if (touches.size) {
        grab();
        return;
      }
      if (moved) {
        if (view.s === 1 && view.y > 90) closeRef.current();
        else if (view.s === 1) put(HOME, true);
        return;
      }
      if (e.type === 'pointercancel') return;
      if (e.pointerType !== 'touch') {
        closeRef.current();
        return;
      }
      // Tek dokunuş kapatır, çift dokunuş büyütür / eski haline döner
      const now = Date.now();
      window.clearTimeout(tapTimer);
      if (now - tapAt < TAP_MS) {
        tapAt = 0;
        if (view.s > 1) put(HOME, true);
        else zoomAt(view, 2.6, e.clientX, e.clientY, true);
        return;
      }
      tapAt = now;
      tapTimer = window.setTimeout(() => view.s === 1 && closeRef.current(), TAP_MS);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(view, view.s * Math.exp(-e.deltaY * 0.0022), e.clientX, e.clientY);
    };
    put(HOME);
    box.addEventListener('pointerdown', onDown);
    box.addEventListener('pointermove', onMove);
    box.addEventListener('pointerup', onUp);
    box.addEventListener('pointercancel', onUp);
    box.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.clearTimeout(tapTimer);
      box.removeEventListener('pointerdown', onDown);
      box.removeEventListener('pointermove', onMove);
      box.removeEventListener('pointerup', onUp);
      box.removeEventListener('pointercancel', onUp);
      box.removeEventListener('wheel', onWheel);
    };
  }, [open, src]);

  return createPortal(
    <Popover ref={boxRef} open={open} role="dialog" aria-modal="true" aria-label="Grafik (Büyük)" className="chart-zoom">
      <img ref={imgRef} src={src} alt="Grafik (Büyük)" draggable={false} referrerPolicy="no-referrer" crossOrigin={noCors ? undefined : 'anonymous'} className="max-w-full max-h-full object-contain select-none" />
      <button type="button" aria-label="Kapat" onClick={onClose} className="btn-icon absolute right-3 top-[calc(0.75rem+env(safe-area-inset-top,0px))] w-11 h-11 bg-zinc-900/80"><X size={19} /></button>
      <span className="absolute left-1/2 -translate-x-1/2 bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] text-label text-zinc-400 whitespace-nowrap bg-zinc-950/70 rounded-lg px-2.5 py-1 pointer-events-none">{caption}</span>
    </Popover>,
    document.body,
  );
}
