import { useEffect, useRef } from 'react';
import { pushLayer } from '../lib/layers';

/**
 * Pencere, menü ve küçük katmanlar: Escape ve telefonun geri tuşu her basışta yalnızca en üstteki katmanı kapatır (lib/layers).
 */
export function useEscapeLayer(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => (open ? pushLayer({ close: () => closeRef.current() }) : undefined), [open]);
}

/** Yalnızca telefonun geri tuşu: başka sekmedeyken uygulamadan çıkmak yerine Ana Panel'e döner */
export function useBackLayer(on: boolean, back: () => void) {
  const backRef = useRef(back);
  backRef.current = back;
  useEffect(() => (on ? pushLayer({ close: () => backRef.current(), page: true }) : undefined), [on]);
}
