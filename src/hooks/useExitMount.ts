import { useEffect, useState } from 'react';

/** Pencerenin en uzun kapanış geçişi (index.css: .dlg, telefonda 260 ms) */
const DIALOG_EXIT_MS = 300;

/**
 * `{open && <Pencere/>}` kapanış geçişini keser (bileşen anında sökülür). Bu kanca `open` false olduktan sonra geçiş bitene kadar
 * `true` döner: pencere kapanışını oynatır, sonra sökülür.
 */
export function useExitMount(open: boolean, exitMs: number = DIALOG_EXIT_MS): boolean {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const t = window.setTimeout(() => setMounted(false), exitMs);
    return () => window.clearTimeout(t);
  }, [open, exitMs]);
  return open || mounted;
}
