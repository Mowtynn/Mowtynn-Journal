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

/**
 * Sayfa içi alt sekmeler (Detaylı Analiz, Notlar, Strateji Lab): tek görünüm, kayan gösterge, ok / Home / End tuşları.
 * `quiet`: üçüncü düzey sekme (Strateji Lab). Mavi yalnızca üst düzeylerde kalır; hangi satırın üst menü olduğu ayrılır.
 */
export function SubTabs<T extends string>({
  items,
  active,
  onChange,
  label,
  indicatorId,
  quiet = false,
}: {
  items: ReadonlyArray<SubTab<T>>;
  active: T;
  onChange: (id: T) => void;
  label: string;
  /** Kayan göstergenin kimliği: sayfadaki her sekme çubuğunda farklı olmalı */
  indicatorId: string;
  quiet?: boolean;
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
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={`grid grid-cols-2 ${items.length > 2 ? 'md:grid-cols-4' : ''} gap-1 p-1 rounded-2xl border ${
        quiet ? 'bg-zinc-950/60 border-zinc-800/80' : 'bg-zinc-900/90 border-zinc-800/80'
      }`}
    >
      {items.map((t) => {
        const Icon = t.icon;
        const on = active === t.id;
        const tone = on ? (quiet ? 'text-zinc-100' : 'text-blue-300') : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60';
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={t.controls}
            tabIndex={on ? 0 : -1}
            title={t.title}
            onClick={() => onChange(t.id)}
            className={`relative min-w-0 px-2 ${quiet ? 'h-9 sm:h-8' : 'h-9'} text-xs font-bold rounded-xl transition-ui cursor-pointer select-none ${tone}`}
          >
            {on && (
              <motion.div
                layoutId={indicatorId}
                className={`absolute inset-0 rounded-xl border ${quiet ? 'bg-zinc-800/90 border-zinc-700/80' : 'bg-blue-500/15 border-blue-500/30'}`}
                transition={SPRING.indicator}
              />
            )}
            <span className="relative z-10 flex items-center justify-center gap-1.5 min-w-0">
              <Icon size={14} className={`shrink-0 max-[359px]:hidden ${on ? (quiet ? 'text-zinc-300' : 'text-blue-400') : 'text-zinc-500'}`} />
              {t.short ? (
                <>
                  <span className="truncate sm:hidden">{t.short}</span>
                  <span className="truncate hidden sm:inline">{t.label}</span>
                </>
              ) : (
                <span className="truncate">{t.label}</span>
              )}
              {t.dot && <span className="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" title={t.dot} aria-label={t.dot} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
