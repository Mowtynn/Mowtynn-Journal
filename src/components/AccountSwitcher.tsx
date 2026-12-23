import React from 'react';
import { motion } from 'motion/react';
import { AccountCategory } from '../types';
import { SPRING } from '../lib/motion';

/** Üst çubuktaki hesap kapsamı: Prop · Hesapsız. İşlem listesini, analizi ve haftalık değerlendirmeyi birlikte kapsar. */
interface AccountSwitcherProps {
  activeCategory: AccountCategory;
  onSelect: (category: AccountCategory) => void;
  counts: Record<AccountCategory, number>;
}

const OPTIONS: { id: AccountCategory; label: string; on: string; count: string }[] = [
  { id: 'PROP', label: 'Prop', on: 'text-zinc-50', count: 'text-blue-300' },
  { id: 'DEMO', label: 'Hesapsız', on: 'text-zinc-50', count: 'text-amber-300' },
];

export const AccountSwitcher: React.FC<AccountSwitcherProps> = React.memo(({ activeCategory, onSelect, counts }) => (
  <div role="radiogroup" aria-label="Hesap türü" className="seg shrink-0 select-none">
    {OPTIONS.map((o) => {
      const sel = activeCategory === o.id;
      return (
        <button key={o.id} type="button" role="radio" aria-checked={sel} onClick={() => onSelect(o.id)} className={`seg-item h-8 px-3 ${sel ? o.on : ''}`}>
          {sel && <motion.span layoutId="accountScopeSlide" aria-hidden transition={SPRING.indicator} className="seg-mark" />}
          <span className="relative z-10 flex items-baseline gap-2">
            {o.label}
            <span className={`text-label tabular-nums ${sel ? o.count : 'text-zinc-500'}`}>{counts[o.id]}</span>
          </span>
        </button>
      );
    })}
  </div>
));

AccountSwitcher.displayName = 'AccountSwitcher';
