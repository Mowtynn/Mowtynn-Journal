import React from 'react';
import { SlideMark } from './SlideMark';

export interface SegmentOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  /** Seçiliyken yazı ve zemin rengi (yön ve sonuç gibi anlamı olan seçimler) */
  tone?: 'win' | 'loss';
}

const TEXT: Record<string, string> = { win: 'text-emerald-200', loss: 'text-rose-200' };

/** Tek seçimli bölmeli düğme: seçim göstergesi seçeneğe kayar. Boş değer hiçbirini seçili göstermez */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className = '',
  itemClassName = '',
  lang,
}: {
  options: SegmentOption<T>[];
  value: T | '';
  onChange: (v: T) => void;
  label: string;
  className?: string;
  itemClassName?: string;
  lang?: string;
}) {
  return (
    <div role="group" aria-label={label} className={`seg ${className}`}>
      <SlideMark at={value} tone={options.find((o) => o.value === value)?.tone} />
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" lang={lang} aria-pressed={on} data-on={on ? '' : undefined} onClick={() => onChange(o.value)} className={`seg-item min-w-0 ${itemClassName}`}>
            <span className={`relative inline-flex items-center gap-1.5 min-w-0 ${on && o.tone ? TEXT[o.tone] : ''}`}>
              {o.icon}
              <span className="truncate">{o.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
