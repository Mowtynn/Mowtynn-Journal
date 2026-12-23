import React, { useRef } from 'react';
import { useExitMount } from '../../hooks/useExitMount';

/**
 * Açılır menü ve küçük katmanların tek hareketi: kısa bir kaymayla belirir, kapanırken hızla solar (index.css: .pop). Kapanırken
 * içerik boşalabilir; son görünen içerik kapanış bitene kadar durur.
 */
export function Popover({ open, up = false, children, className = '', ...rest }: { open: boolean; /** Alttan çıkan çubuk */ up?: boolean; ref?: React.Ref<HTMLDivElement> } & React.HTMLAttributes<HTMLDivElement>) {
  const mounted = useExitMount(open, 210);
  const last = useRef<React.ReactNode>(null);
  if (open) last.current = children;
  if (!mounted) return null;
  return (
    <div {...rest} className={`pop ${up ? 'pop-up' : ''} ${className}`} data-open={open ? '' : undefined} inert={!open}>
      {open ? children : last.current}
    </div>
  );
}
