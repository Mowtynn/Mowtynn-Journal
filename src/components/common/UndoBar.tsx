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
          className={`undo-bar group fixed ${layer} left-1/2 -translate-x-1/2 bottom-[max(16px,env(safe-area-inset-bottom))] flex items-center gap-3 overflow-hidden rounded-xl border border-zinc-700/80 bg-zinc-900 shadow-2xl pl-3.5 pr-1.5 py-1.5 max-w-[calc(100vw-24px)]`}
        >
          <span className="text-xs text-zinc-300 truncate">{children}</span>
          <button
            type="button"
            onClick={onUndo}
            className="h-8 px-3 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Undo2 size={13} /> Geri al
          </button>
          <button type="button" aria-label="Kapat" onClick={onClose} className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-200 cursor-pointer shrink-0">
            <X size={13} />
          </button>
          {/* Kalan süre */}
          <span key={token} aria-hidden className="undo-progress" style={{ animationDuration: `${duration}ms` }} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
