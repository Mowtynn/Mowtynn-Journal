import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { canonicalAsset } from '../../lib/tradeModel';
import { useEscapeLayer } from '../../hooks/useEscapeLayer';
import { useOutsideClose } from '../../hooks/useOutsideClose';
import { usePhone } from '../../hooks/useMedia';
import { Popover } from '../ui/Popover';
import { Dialog, DialogHead } from '../ui/Dialog';

interface PairFieldProps {
  assets: string[];
  value: string;
  onChange: (v: string) => void;
  error: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  label: string;
}

const same = (a: string, b: string) => canonicalAsset(a) === canonicalAsset(b);

/** Parite: bilgisayarda yazarak ya da listeden, telefonda alttan gelen listeden (ekran klavyesi yalnızca yeni parite yazarken açılır) */
export const PairField = React.memo(function PairField(props: PairFieldProps) {
  return usePhone() ? <PairSheet {...props} /> : <PairCombo {...props} />;
});

/** Öneriler odakla değil, tıklama / yazma / ok tuşuyla açılır (form açılırken alan kendiliğinden odaklanır) */
function PairCombo({ assets, value, onChange, error, inputRef, label }: PairFieldProps) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  // Seçili parite tam yazılıyken bütün liste görünür: değiştirmek için silmek gerekmez
  const matches = useMemo(() => {
    const q = canonicalAsset(value);
    return assets.some((a) => canonicalAsset(a) === q) ? assets : assets.filter((a) => canonicalAsset(a).includes(q));
  }, [assets, value]);
  const close = useCallback(() => setOpen(false), []);
  useOutsideClose(open, box, close);
  useEscapeLayer(open, close);

  const show = () => {
    if (open) return;
    setOpen(true);
    setCursor(Math.max(0, matches.findIndex((a) => same(a, value))));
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
      <Popover open={open} className="menu absolute z-30 w-full min-w-40 mt-1.5 max-h-60 overflow-y-auto custom-scrollbar" role="listbox" aria-label={label}>
        {matches.length === 0 ? (
          <p className="px-3 py-2.5 text-sm text-zinc-500">Yeni Parite Olarak Kaydedilir</p>
        ) : (
          matches.map((a, i) => {
            const sel = same(a, value);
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
      </Popover>
    </div>
  );
}

function PairSheet({ assets, value, onChange, error, label }: PairFieldProps) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const close = useCallback(() => setOpen(false), []);
  const pick = (a: string) => {
    onChange(a);
    setTyped('');
    setOpen(false);
  };
  // Listede olmayan (elle yazılmış) seçili parite de görünür
  const list = value.trim() && !assets.some((a) => same(a, value)) ? [value.trim(), ...assets] : assets;
  return (
    <>
      <button type="button" aria-label={`${label}: ${value || 'Seçilmedi'}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => { setTyped(''); setOpen(true); }} className={`field flex items-center justify-between gap-2 cursor-pointer ${error ? 'border-rose-400/70!' : ''}`}>
        <span className={`truncate font-medium ${value ? 'text-zinc-100' : 'text-zinc-500'}`}>{value || 'Seç'}</span>
        <ChevronDown size={16} className="shrink-0 text-zinc-500" aria-hidden />
      </button>
      <Dialog open={open} onClose={close} label={label} layer={99999}>
        <DialogHead title={label} onClose={close} />
        <div className="dlg-body">
          <ul className="divide-y divide-zinc-800/80 -mt-3">
            {list.map((a) => {
              const sel = same(a, value);
              return (
                <li key={a}>
                  <button type="button" aria-pressed={sel} onClick={() => pick(a)} className={`w-full h-13 flex items-center justify-between text-base font-medium ${sel ? 'text-blue-200' : 'text-zinc-200'}`}>
                    {a}
                    {sel && <Check size={18} className="text-blue-300" />}
                  </button>
                </li>
              );
            })}
          </ul>
          <form
            className="flex gap-2.5 mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (typed.trim()) pick(typed.trim().toUpperCase());
            }}
          >
            <input type="text" autoComplete="off" autoCapitalize="characters" placeholder="Başka Parite" aria-label="Başka Parite" value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase())} className="field flex-1 min-w-0" />
            <button type="submit" disabled={!typed.trim()} className="btn-secondary h-11"><Plus size={16} /> Seç</button>
          </form>
        </div>
      </Dialog>
    </>
  );
}
