import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Undo2, X } from 'lucide-react';
import { closeUndo, useUndo } from '../../lib/undo';
import { Popover } from '../ui/Popover';

const DURATION = 7000;

/**
 * "Geri Al" çubuğu (alt ortada, uygulamada tek). Süre dolunca kendiliğinden kapanır ve değişiklik kalıcı olur. Üzerine gelince ya da
 * içinde odak varken süre durur; alttaki ince çizgi kalan süreyi gösterir.
 */
export function UndoBar() {
  const undo = useUndo();
  const token = undo?.token;
  const timer = useRef(0);
  const left = useRef(DURATION);
  const startedAt = useRef(0);
  const paused = useRef(false);

  const run = () => {
    window.clearTimeout(timer.current);
    paused.current = false;
    startedAt.current = Date.now();
    timer.current = window.setTimeout(() => closeUndo(), left.current);
  };
  const pause = () => {
    if (paused.current) return;
    paused.current = true;
    window.clearTimeout(timer.current);
    left.current = Math.max(0, left.current - (Date.now() - startedAt.current));
  };

  useEffect(() => {
    if (token === undefined) return;
    left.current = DURATION;
    run();
    return () => window.clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return createPortal(
    <Popover
      up
      open={!!undo}
      role="status"
      aria-live="polite"
      onPointerEnter={(e) => e.pointerType === 'mouse' && pause()}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse' && !e.currentTarget.contains(document.activeElement)) run();
      }}
      onFocus={pause}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) run();
      }}
      className="undo-bar"
    >
      <span className="text-sm text-zinc-200 truncate">{undo?.text}</span>
      <button
        type="button"
        onClick={() => {
          undo?.run();
          closeUndo();
        }}
        className="btn-secondary h-9 px-3.5 shrink-0"
      >
        <Undo2 size={15} /> Geri Al
      </button>
      <button type="button" aria-label="Kapat" onClick={() => closeUndo()} className="btn-icon -ml-2"><X size={16} /></button>
      <span key={token} aria-hidden className="undo-progress" style={{ animationDuration: `${DURATION}ms` }} />
    </Popover>,
    document.body,
  );
}
