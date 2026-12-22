import React from 'react';
import { motion } from 'motion/react';
import { BarChart3, FileText, LayoutDashboard, Wallet } from 'lucide-react';
import { SPRING } from '../../lib/motion';

export type MainTab = 'dashboard' | 'deep-analysis' | 'notes' | 'prop';

/** Sekme sırası: 1–4 kısayolları bu sırayı kullanır */
export const MAIN_TAB_ORDER: MainTab[] = ['dashboard', 'deep-analysis', 'notes', 'prop'];

/** `short`: telefonda dört sekme birden sığsın diye (eskiden Notlar ve Prop ekran dışında kalıyordu) */
const TABS: { id: MainTab; label: string; short: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'ANA PANEL', short: 'PANEL', icon: LayoutDashboard },
  { id: 'deep-analysis', label: 'DETAYLI ANALİZ', short: 'ANALİZ', icon: BarChart3 },
  { id: 'notes', label: 'NOTLAR', short: 'NOTLAR', icon: FileText },
  { id: 'prop', label: 'PROP', short: 'PROP', icon: Wallet },
];

/** Ana bölüm sekmeleri; ← / → / Home / End ile, sayfanın herhangi bir yerinden 1–4 ile gezilir */
export const MainTabs = React.memo(function MainTabs({ current, onChange, aside }: { current: MainTab; onChange: (tab: MainTab) => void; aside?: React.ReactNode }) {
  return (
    <div className="max-w-6xl mx-auto px-4 pt-3 mb-1 flex flex-col xl:flex-row xl:items-center gap-x-6 gap-y-2">
      <div
        id="navigation-tabs"
        role="tablist"
        aria-label="Ana bölümler"
        className="grid grid-cols-4 sm:flex sm:items-center gap-1 w-full sm:w-fit max-w-full whitespace-nowrap bg-zinc-900/90 border border-zinc-800/80 p-1 rounded-2xl shadow-sm"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
          const tabsEls = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
          const idx = tabsEls.findIndex((el) => el === document.activeElement);
          if (idx < 0) return;
          e.preventDefault();
          const next =
            e.key === 'Home' ? 0 : e.key === 'End' ? tabsEls.length - 1 : (idx + (e.key === 'ArrowRight' ? 1 : -1) + tabsEls.length) % tabsEls.length;
          tabsEls[next].focus();
          tabsEls[next].click();
        }}
      >
        {TABS.map((tab, i) => {
          const Icon = tab.icon;
          const isActive = current === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              aria-label={tab.label}
              title={`Kısayol: ${i + 1}`}
              onClick={() => onChange(tab.id)}
              className={`relative px-1 sm:px-3 h-9 text-xs font-bold tracking-wide rounded-xl transition-ui flex items-center justify-center cursor-pointer select-none min-w-0 ${
                isActive ? 'text-blue-400' : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
              }`}
            >
              {isActive && (
                <motion.div
                  layoutId="activeNavTabIndicator"
                  className="absolute inset-0 bg-blue-500/15 rounded-xl border border-blue-500/30 shadow-xs"
                  transition={SPRING.indicator}
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5 sm:gap-2">
                <Icon size={14} className={`shrink-0 max-[349px]:hidden ${isActive ? 'text-blue-400' : 'text-zinc-500'}`} />
                <span className="sm:hidden">{tab.short}</span>
                <span className="hidden sm:inline">{tab.label}</span>
              </span>
            </button>
          );
        })}
      </div>
      {aside}
    </div>
  );
});
