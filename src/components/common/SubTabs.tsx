import React from 'react';
import { motion } from 'motion/react';
import { SPRING } from '../../lib/motion';

export interface SubTab<T extends string> {
  id: T;
  label: string;
  /** Telefonda gösterilecek kısa ad */
  short?: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  title?: string;
  /** Etiketin yanında "bekliyor" noktası; değeri ekran okuyucuya okunur */
  dot?: string;
  /** Sekmenin açtığı bölümün kimliği (aria-controls) */
  controls?: string;
}

/** Sayfa içi alt sekmeler (Detaylı Analiz, Notlar): masaüstünde içeriği kadar, telefonda tam genişlik. Ok / Home / End ile gezilir. */
export function SubTabs<T extends string>({
  items,
  active,
  onChange,
  label,
  indicatorId,
}: {
  items: ReadonlyArray<SubTab<T>>;
  active: T;
  onChange: (id: T) => void;
  label: string;
  /** Kayan göstergenin kimliği: sayfadaki her sekme çubuğunda farklı olmalı */
  indicatorId: string;
}) {
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
    const els = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const idx = els.findIndex((el) => el === document.activeElement);
    if (idx < 0) return;
    e.preventDefault();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? els.length - 1 : (idx + (e.key === 'ArrowRight' ? 1 : -1) + els.length) % els.length;
    els[next].focus();
    els[next].click();
  };
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="seg sm:w-fit">
      {items.map((t) => {
        const Icon = t.icon;
        const on = active === t.id;
        return (
          <button key={t.id} type="button" role="tab" aria-selected={on} aria-controls={t.controls} tabIndex={on ? 0 : -1} title={t.title} onClick={() => onChange(t.id)} className="seg-item min-w-0 sm:px-5 select-none">
            {on && <motion.span layoutId={indicatorId} className="seg-mark" transition={SPRING.indicator} aria-hidden />}
            <span className="relative z-10 flex items-center justify-center gap-2 min-w-0">
              <Icon size={16} className={`shrink-0 ${on ? 'text-blue-300' : 'text-zinc-500'}`} />
              <span className={`truncate ${t.short ? 'max-sm:hidden' : ''}`}>{t.label}</span>
              {t.short && <span className="truncate sm:hidden">{t.short}</span>}
              {t.dot && <span className="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" title={t.dot} aria-label={t.dot} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
