import React, { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Undo2, X } from 'lucide-react';
import { POPOVER_UP } from '../../lib/motion';

/**
 * Silmeden sonra kısa süreli "Geri al" çubuğu (alt ortada). Süre dolunca kendiliğinden kapanır ve silme kalıcı olur.
 * Üzerine gelince ya da içinde odak varken süre durur; alttaki ince çizgi kalan süreyi gösterir.
 * Notlar ve işlemler aynı çubuğu kullanır.
 */
export function UndoBar({
  open,
  token,
  children,
  onUndo,
  onClose,
  duration = 7000,
  layer = 'z-[60]',
}: {
  open: boolean;
  /** Her yeni silmede değişir: süre baştan başlar */
  token?: string | number;
  /** "EURUSD silindi" gibi kısa metin */
  children: React.ReactNode;
  onUndo: () => void;
  onClose: () => void;
  duration?: number;
  /** Katman (z-index sınıfı): pencerelerin üstünde görünmesi gerekirse yükseltilir */
  layer?: string;
}) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const timer = useRef(0);
  const left = useRef(duration);
  const startedAt = useRef(0);
  const paused = useRef(false);

  const run = () => {
    window.clearTimeout(timer.current);
    paused.current = false;
    startedAt.current = Date.now();
    timer.current = window.setTimeout(() => closeRef.current(), left.current);
  };
  const pause = () => {
    if (paused.current) return;
    paused.current = true;
    window.clearTimeout(timer.current);
    left.current = Math.max(0, left.current - (Date.now() - startedAt.current));
  };

  useEffect(() => {
    if (!open) return;
    left.current = duration;
    run();
    return () => window.clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, token, duration]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="undo-bar"
          {...POPOVER_UP}
          role="status"
          aria-live="polite"
          onPointerEnter={pause}
          onPointerLeave={(e) => {
            if (!e.currentTarget.contains(document.activeElement)) run();
          }}
          onFocus={pause}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) run();
          }}
          className={`undo-bar group fixed ${layer} left-1/2 -translate-x-1/2 bottom-[calc(var(--dock-h)+max(18px,env(safe-area-inset-bottom)))] flex items-center gap-4 overflow-hidden rounded-xl border border-zinc-700 bg-zinc-800 shadow-2xl pl-5 pr-2 py-2 max-w-[calc(100vw-24px)]`}
        >
          <span className="text-sm text-zinc-100 truncate">{children}</span>
          <button
            type="button"
            onClick={onUndo}
            className="btn-secondary h-9 px-3.5 shrink-0"
          >
            <Undo2 size={15} /> Geri al
          </button>
          <button type="button" aria-label="Kapat" onClick={onClose} className="btn-icon">
            <X size={16} />
          </button>
          {/* Kalan süre */}
          <span key={token} aria-hidden className="undo-progress" style={{ animationDuration: `${duration}ms` }} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
