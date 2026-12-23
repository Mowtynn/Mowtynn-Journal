import React from 'react';
import { motion } from 'motion/react';
import { createPortal } from 'react-dom';
import { FileText, LayoutDashboard, LineChart, Plus, Wallet } from 'lucide-react';
import { SPRING } from '../../lib/motion';
import { usePhone } from '../../hooks/useMedia';

export type MainTab = 'dashboard' | 'deep-analysis' | 'notes' | 'prop';

/** Sekme sırası: 1–4 kısayolları bu sırayı kullanır */
export const MAIN_TAB_ORDER: MainTab[] = ['dashboard', 'deep-analysis', 'notes', 'prop'];

/** `short`: telefonda dört sekme birden sığsın diye (eskiden Notlar ve Prop ekran dışında kalıyordu) */
const TABS: { id: MainTab; label: string; short: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Ana Panel', short: 'Panel', icon: LayoutDashboard },
  { id: 'deep-analysis', label: 'Detaylı Analiz', short: 'Analiz', icon: LineChart },
  { id: 'notes', label: 'Notlar', short: 'Notlar', icon: FileText },
  { id: 'prop', label: 'Prop', short: 'Prop', icon: Wallet },
];

const onArrow = (e: React.KeyboardEvent<HTMLElement>) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
  const tabs = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const idx = tabs.findIndex((el) => el === document.activeElement);
  if (idx < 0) return;
  e.preventDefault();
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next].focus();
  tabs[next].click();
};

/**
 * Ana bölümler. Masaüstünde sayfanın üstünde sekme; telefonda başparmağın altında duran alt çubuk, ortasında işlem ekleme.
 * ← / → / Home / End ile, sayfanın herhangi bir yerinden 1–4 ile gezilir.
 */
export const MainTabs = React.memo(function MainTabs({ current, onChange, onAdd, aside }: { current: MainTab; onChange: (tab: MainTab) => void; onAdd: () => void; aside?: React.ReactNode }) {
  const phone = usePhone();
  if (phone) {
    const item = (tab: (typeof TABS)[number]) => {
      const on = current === tab.id;
      const Icon = tab.icon;
      return (
        <button key={tab.id} type="button" role="tab" aria-selected={on} aria-label={tab.label} tabIndex={on ? 0 : -1} onClick={() => onChange(tab.id)} className={`flex flex-col items-center justify-center gap-1 h-full cursor-pointer select-none ${on ? 'text-blue-300' : 'text-zinc-500'}`}>
          <Icon size={21} strokeWidth={on ? 2.1 : 1.8} />
          <span className="text-[11.5px] leading-none font-medium">{tab.short}</span>
        </button>
      );
    };
    return (
      <>
        {aside && <div className="shell pt-4">{aside}</div>}
        {createPortal(
          <nav id="navigation-tabs" role="tablist" aria-label="Ana bölümler" onKeyDown={onArrow} className="dock grid grid-cols-5">
            {TABS.slice(0, 2).map(item)}
            <span className="grid place-items-center">
              <button type="button" aria-label="İşlem ekle" onClick={onAdd} className="btn-primary w-12 h-12 p-0 rounded-2xl">
                <Plus size={24} strokeWidth={2.2} />
              </button>
            </span>
            {TABS.slice(2).map(item)}
          </nav>,
          document.body,
        )}
      </>
    );
  }
  return (
    <div className="shell pt-5 flex flex-col xl:flex-row xl:items-center gap-x-8 gap-y-3">
      <div id="navigation-tabs" role="tablist" aria-label="Ana bölümler" onKeyDown={onArrow} className="flex items-center gap-1 w-fit max-w-full">
        {TABS.map((tab, i) => {
          const Icon = tab.icon;
          const on = current === tab.id;
          return (
            <button key={tab.id} type="button" role="tab" aria-selected={on} aria-label={tab.label} tabIndex={on ? 0 : -1} title={`Kısayol: ${i + 1}`} onClick={() => onChange(tab.id)} className={`relative h-10 px-4 rounded-xl text-sm font-medium whitespace-nowrap cursor-pointer select-none ${on ? 'text-zinc-50' : 'text-zinc-400 hover:text-zinc-200'}`}>
              {on && <motion.span layoutId="activeNavTabIndicator" className="absolute inset-0 rounded-xl bg-zinc-800/80" transition={SPRING.indicator} aria-hidden />}
              <span className="relative z-10 flex items-center gap-2.5">
                <Icon size={17} className={`shrink-0 ${on ? 'text-blue-300' : 'text-zinc-500'}`} />
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
      {aside}
    </div>
  );
});
