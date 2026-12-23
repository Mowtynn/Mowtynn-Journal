import React from 'react';
import { AccountCategory } from '../types';
import { SlideMark } from './ui/SlideMark';

/** Üst çubuktaki hesap kapsamı: Prop · Demo. İşlem listesini, analizi ve haftalık değerlendirmeyi birlikte kapsar. */
interface AccountSwitcherProps {
  activeCategory: AccountCategory;
  onSelect: (category: AccountCategory) => void;
  counts: Record<AccountCategory, number>;
}

const OPTIONS: { id: AccountCategory; label: string; on: string; count: string }[] = [
  { id: 'PROP', label: 'Prop', on: 'text-zinc-50', count: 'text-blue-300' },
  { id: 'DEMO', label: 'Demo', on: 'text-zinc-50', count: 'text-amber-300' },
];

export const AccountSwitcher: React.FC<AccountSwitcherProps> = React.memo(({ activeCategory, onSelect, counts }) => (
  <div role="radiogroup" aria-label="Hesap Türü" className="seg shrink-0 select-none">
    <SlideMark at={activeCategory} />
    {OPTIONS.map((o) => {
      const sel = activeCategory === o.id;
      return (
        <button key={o.id} type="button" role="radio" aria-checked={sel} data-on={sel ? '' : undefined} onClick={() => onSelect(o.id)} className={`seg-item h-8 px-3 ${sel ? o.on : ''}`}>
          <span className="relative flex items-baseline gap-2">
            {o.label}
            <span className={`text-label ${sel ? o.count : 'text-zinc-500'}`}>{counts[o.id]}</span>
          </span>
        </button>
      );
    })}
  </div>
));

AccountSwitcher.displayName = 'AccountSwitcher';
