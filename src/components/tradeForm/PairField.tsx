import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown } from 'lucide-react';
import { POPOVER } from '../../lib/motion';
import { canonicalAsset } from '../../lib/tradeModel';
import type { SetState } from './shared';

/** Parite: yazarak ya da listeden. Öneriler odakla değil, tıklama / yazma / ok tuşuyla açılır (form açılırken alan kendiliğinden odaklanır) */
export const PairField = React.memo(function PairField({
  assets,
  value,
  onChange,
  error,
  inputRef,
  open,
  setOpen,
  label,
}: {
  assets: string[];
  value: string;
  onChange: (v: string) => void;
  error: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  open: boolean;
  setOpen: SetState<boolean>;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState(0);
  // Seçili parite tam yazılıyken bütün liste görünür: değiştirmek için silmek gerekmez
  const matches = useMemo(() => {
    const q = canonicalAsset(value);
    return assets.some((a) => canonicalAsset(a) === q) ? assets : assets.filter((a) => canonicalAsset(a).includes(q));
  }, [assets, value]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open, setOpen]);

  const show = () => {
    if (open) return;
    setOpen(true);
    setCursor(Math.max(0, matches.findIndex((a) => canonicalAsset(a) === canonicalAsset(value))));
  };
  const pick = (a: string) => {
    onChange(a);
    setOpen(false);
  };

  return (
    <div className="relative" ref={box}>
      <input
        ref={inputRef}
        type="text"
        placeholder="Parite"
        value={value}
        autoComplete="off"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-invalid={error || undefined}
        onChange={(e) => {
          onChange(e.target.value.toUpperCase());
          setOpen(true);
          setCursor(0);
        }}
        onClick={show}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) return show();
            const n = matches.length;
            if (n) setCursor((i) => (e.key === 'ArrowDown' ? (i + 1) % n : (i - 1 + n) % n));
          } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && open && matches.length) {
            e.preventDefault();
            pick(matches[Math.min(cursor, matches.length - 1)]);
          } else if (e.key === 'Tab') setOpen(false);
        }}
        className={`field pr-9 font-medium ${error ? 'border-rose-400/70!' : ''}`}
      />
      <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" aria-hidden />
      <AnimatePresence>
        {open && (
          <motion.div key="pairs" {...POPOVER} className="menu origin-top absolute z-30 w-full min-w-40 mt-1.5 max-h-60 overflow-y-auto custom-scrollbar" role="listbox" aria-label={label}>
            {matches.length === 0 ? (
              <p className="px-3 py-2.5 text-sm text-zinc-500">Yeni Parite Olarak Kaydedilir</p>
            ) : (
              matches.map((a, i) => {
                const sel = canonicalAsset(a) === canonicalAsset(value);
                return (
                  <div
                    key={a}
                    role="option"
                    aria-selected={sel}
                    onMouseEnter={() => setCursor(i)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pick(a);
                    }}
                    className={`menu-item justify-between ${i === cursor ? 'bg-zinc-800' : ''} ${sel ? 'text-blue-200' : ''}`}
                  >
                    {a}
                    {sel && <Check size={16} className="text-blue-300 shrink-0" />}
                  </div>
                );
              })
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
});
