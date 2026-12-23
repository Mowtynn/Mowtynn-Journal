import React, { useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useAnchoredPopup } from '../../hooks/useAnchoredPopup';
import { usePhone } from '../../hooks/useMedia';
import { Dialog, DialogHead } from './Dialog';
import { Popover } from './Popover';

/**
 * Bir düğmeye ya da alana bağlı küçük katman (tarih, saat, indirme menüsü): bilgisayarda onun yanında açılır, telefonda
 * başparmağın altına, alttan gelir. Sayfanın gövdesine çizilir: kısa kart ya da pencere onu kesmez.
 */
export function AnchoredPanel({
  open,
  close,
  anchorRef,
  label,
  estimate,
  width = 300,
  align = 'left',
  className = 'rounded-2xl p-4',
  children,
}: {
  open: boolean;
  close: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  label: string;
  /** Katman henüz çizilmemişken kullanılacak yükseklik */
  estimate: number;
  width?: number;
  /** Hangi kenarı alanla aynı hizada */
  align?: 'left' | 'right';
  className?: string;
  children: React.ReactNode;
}) {
  const phone = usePhone();
  const popupRef = useRef<HTMLDivElement>(null);
  const pos = useAnchoredPopup({ open: open && !phone, close, anchorRef, popupRef, width, estimate, align });
  if (phone) {
    return (
      <Dialog open={open} onClose={close} label={label} layer={99999}>
        <DialogHead title={label} onClose={close} />
        <div className="dlg-body select-none">{children}</div>
      </Dialog>
    );
  }
  return createPortal(
    <Popover ref={popupRef} open={open && !!pos} role="dialog" aria-label={label} onClick={(e) => e.stopPropagation()} style={{ position: 'fixed', ...pos, zIndex: 99999 }} className={`menu select-none ${className}`}>
      {children}
    </Popover>,
    document.body,
  );
}
