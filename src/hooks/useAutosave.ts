import { useCallback, useEffect, useRef, useState } from 'react';

export type AutosaveStatus = 'idle' | 'pending' | 'saved';

/**
 * Yazarken kendiliğinden kaydetme: son değişiklikten `delay` ms sonra kaydeder.
 * Bekleyen kayıt; bileşen kapanırken (başka nota / haftaya / sekmeye geçiş), sayfa gizlenirken ya da kapanırken
 * ve flush() çağrılınca beklemeden yapılır. Kayıt işi, çağıran tarafın o anki bağlamını (hangi not, hangi hafta)
 * taşıyan bir fonksiyondur: bağlam sonradan değişse de doğru kayda yazılır.
 */
export function useAutosave(delay = 800) {
  const job = useRef<(() => void) | null>(null);
  const timer = useRef(0);
  const alive = useRef(true);
  const [status, setStatus] = useState<AutosaveStatus>('idle');
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const run = job.current;
    job.current = null;
    if (!run) return false;
    run();
    if (alive.current) {
      setStatus('saved');
      setSavedAt(Date.now());
    }
    return true;
  }, []);

  const schedule = useCallback(
    (run: () => void) => {
      job.current = run;
      setStatus('pending');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, delay);
    },
    [delay, flush],
  );

  /** Bekleyen kaydı yapmadan bırakır (ör. not silinirken: silinen not yeniden yazılmasın) */
  const cancel = useCallback(() => {
    window.clearTimeout(timer.current);
    job.current = null;
    setStatus('idle');
  }, []);

  /** Az önce doğrudan yapılan bir kaydı duruma yansıtır (bekleyen iş yoksa) */
  const markSaved = useCallback(() => {
    window.clearTimeout(timer.current);
    job.current = null;
    setStatus('saved');
    setSavedAt(Date.now());
  }, []);

  const isPending = useCallback(() => job.current !== null, []);

  useEffect(() => {
    alive.current = true;
    const onHidden = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHidden);
      alive.current = false;
      flush();
    };
  }, [flush]);

  return { status, savedAt, schedule, flush, cancel, markSaved, isPending };
}
