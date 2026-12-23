import React, { useId } from 'react';
import { motion } from 'motion/react';
import { SPRING } from '../../lib/motion';

export interface SegmentOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
  /** Seçiliyken yazı ve zemin rengi (yön ve sonuç gibi anlamı olan seçimler) */
  tone?: 'win' | 'loss';
  title?: string;
}

const MARK: Record<string, string> = {
  win: 'bg-emerald-500/20 border border-emerald-400/35',
  loss: 'bg-rose-500/20 border border-rose-400/35',
};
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
  const id = useId();
  return (
    <div role="group" aria-label={label} className={`seg ${className}`}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" lang={lang} title={o.title} aria-pressed={on} onClick={() => onChange(o.value)} className={`seg-item min-w-0 ${itemClassName}`}>
            {on && <motion.span layoutId={id} transition={SPRING.indicator} className={`absolute inset-0 rounded-lg ${o.tone ? MARK[o.tone] : 'seg-mark'}`} aria-hidden />}
            <span className={`relative z-10 inline-flex items-center gap-1.5 min-w-0 ${on && o.tone ? TEXT[o.tone] : ''}`}>
              {o.icon}
              <span className="truncate">{o.label}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
