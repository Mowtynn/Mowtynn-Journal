import React, { useRef } from 'react';
import { useExitMount } from '../../hooks/useExitMount';

/**
 * Yerinde açılıp kapanan bölüm (şerit, sıralama paneli, ekleme formu): yükseklik, saydamlık ve kendinden sonraki boşluk birlikte
 * geçer, altındaki içerik zıplamadan kayar. `gap`: içinde durduğu sütunun aralığı (kapanınca o boşluk da kapanır).
 * Sayfa açılırken zaten açıksa geçiş oynamaz. Kapanırken `children` boşalabilir: son görünen içerik kapanış bitene kadar durur.
 */
export function Collapse({ open, gap, className = '', children }: { open: boolean; gap?: string; className?: string; children: React.ReactNode }) {
  const mounted = useExitMount(open);
  const last = useRef<React.ReactNode>(null);
  const still = useRef(open);
  if (open) last.current = children;
  else still.current = false;
  if (!mounted) return null;
  return (
    <div className={`collapse-y ${className}`} data-open={open ? '' : undefined} data-still={still.current ? '' : undefined} inert={!open} style={gap ? ({ '--gap': gap } as React.CSSProperties) : undefined}>
      <div>{open ? children : last.current}</div>
    </div>
  );
}
