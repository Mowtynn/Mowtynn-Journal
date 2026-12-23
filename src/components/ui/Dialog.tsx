import React, { useEffect, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { useEscapeLayer } from '../../hooks/useEscapeLayer';
import { useExitMount } from '../../hooks/useExitMount';
import { useSheetDrag } from '../../hooks/useSheetDrag';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Açılınca odak pencereye geçer, Tab içinde döner; kapanınca pencereyi açan öğeye geri verilir */
function useDialogFocus(panelRef: RefObject<HTMLElement | null>, open: boolean) {
  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    const opener = document.activeElement as HTMLElement | null;
    const raf = requestAnimationFrame(() => {
      if (!panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const list = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!list.length) return;
      const [first, last] = [list[0], list[list.length - 1]];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    panel.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      panel.removeEventListener('keydown', onKey);
      // Telefonda bir yazı alanına geri odaklanmak klavyeyi açardı
      const typing = !!opener && /^(INPUT|TEXTAREA|SELECT)$/.test(opener.tagName);
      if (!opener?.isConnected || opener === document.body || (typing && window.matchMedia('(pointer: coarse)').matches)) return;
      if (document.activeElement === document.body || panel.contains(document.activeElement)) opener.focus({ preventScroll: true });
    };
  }, [open, panelRef]);
}

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  /** Ekran okuyucuya okunan ad */
  label: string;
  /** Masaüstünde en büyük genişlik (sınıf) */
  width?: string;
  /** Katman sırası (z-index): üst üste açılan pencereler */
  layer?: number;
  /** Kapalıyken de bağlı kalır: içerik hazır bekler, açılış yalnızca geçiştir (işlem formu) */
  keep?: boolean;
  /** false dönerse arka plana dokunmak ve aşağı çekmek kapatmaz (yarım kalmış form) */
  canDismiss?: () => boolean;
  panelRef?: RefObject<HTMLDivElement | null>;
  panelClass?: string;
  panelStyle?: React.CSSProperties;
  className?: string;
  children: React.ReactNode;
}

/**
 * Projedeki bütün pencereler: masaüstünde ortada, telefonda alttan gelen ve aşağı çekilerek kapanan sayfa. Üst çubuk pencere
 * açıkken de görünür kalır. Hareket CSS'tedir (index.css, PENCERE): ağır içerik yüklenirken bile takılmaz. Escape ve telefonun
 * geri tuşu en üstteki pencereyi kapatır.
 */
export function Dialog({ open, onClose, label, width = 'sm:max-w-2xl', layer = 1500, keep = false, canDismiss, panelRef, panelClass = '', panelStyle, className = '', children }: DialogProps) {
  const mounted = useExitMount(open);
  const rootRef = useRef<HTMLDivElement>(null);
  const ownRef = useRef<HTMLDivElement>(null);
  const panel = panelRef ?? ownRef;
  useBodyScrollLock(open);
  useEscapeLayer(open, onClose);
  useDialogFocus(panel, open);
  useSheetDrag({ rootRef, panelRef: panel, open, onClose, canClose: canDismiss });
  if (!mounted && !keep) return null;
  return createPortal(
    <div ref={rootRef} className={`dlg ${className}`} data-open={open ? '' : undefined} aria-hidden={!open || undefined} inert={!open} style={{ zIndex: layer }}>
      <div
        className="dlg-dim"
        onClick={() => {
          if (canDismiss?.() ?? true) onClose();
        }}
      />
      <div ref={panel} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className={`dlg-panel ${width} ${panelClass}`} style={panelStyle}>
        <span className="dlg-grip" aria-hidden />
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Pencere başlığı: ad solda, eylemler ve kapatma sağda. Her pencerede aynı boy ve aynı hiza */
export function DialogHead({ title, sub, onClose, children }: { title: React.ReactNode; sub?: React.ReactNode; onClose: () => void; children?: React.ReactNode }) {
  return (
    <div className="dlg-head">
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-semibold text-zinc-100 truncate">{title}</h2>
        {sub && <p className="text-sm text-zinc-400">{sub}</p>}
      </div>
      <div className="dlg-head-actions">
        {children}
        <button type="button" aria-label="Kapat" onClick={onClose} className="btn-icon"><X size={19} /></button>
      </div>
    </div>
  );
}
