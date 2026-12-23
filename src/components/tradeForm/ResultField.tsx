import React, { useEffect, useRef, useState } from 'react';
import { keyToR, posToR, R_HI, R_LO, rToPos } from '../../lib/rScale';
import { roundR, statusOfR } from '../../lib/tradeModel';
import { formatR } from '../../lib/format';
import type { Num, SetState } from './shared';

/**
 * Sonuç (R): solda yazılan sayı, sağda sürüklenen cetvel. İkisi aynı değeri gösterir. Durum (kazanç / kayıp / breakeven) ayrıca
 * seçilmez, R'nin işaretinden gelir.
 */

const TICKS = Array.from({ length: R_HI - R_LO + 1 }, (_, i) => R_LO + i);
const TEXT = { WIN: 'text-emerald-300', LOSS: 'text-rose-300', BREAKEVEN: 'text-zinc-100', EMPTY: 'text-zinc-500' } as const;
const FILL = { WIN: 'bg-emerald-400', LOSS: 'bg-rose-400', BREAKEVEN: 'bg-zinc-300', EMPTY: 'bg-zinc-600' } as const;

/** Yazılan metin → R büyüklüğü; yarım giriş ("1.") bozulmaz */
const toNumber = (v: string): Num => {
  if (v === '' || v === '.') return '';
  const n = Number(v);
  return Number.isFinite(n) ? n : '';
};

export const ResultField = React.memo(function ResultField({ value, onChange, label, error }: { value: Num; onChange: SetState<Num>; label: string; error?: boolean }) {
  // Alan büyüklüğü tutar (2.5), işaret yanındaki düğmede. Yazarken "-" ya da "+" ile başlamak da işareti çevirir.
  const [neg, setNeg] = useState(value !== '' && Number(value) < 0);
  const [text, setText] = useState(value === '' ? '' : String(Math.abs(Number(value))));
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // Dışarıdan gelen değer (cetvel, düzenleme) alandakinden farklıysa alan ve işaret güncellenir
    const current = text === '' ? '' : (neg ? -1 : 1) * Number(text);
    if (current === value || (current !== '' && value !== '' && Number(current) === Number(value))) return;
    if (value === '') {
      setText('');
      return;
    }
    const n = Number(value);
    setText(String(Math.abs(n)));
    if (n !== 0) setNeg(n < 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const rounded = value === '' ? null : roundR(Number(value));
  const tone = rounded === null ? 'EMPTY' : statusOfR(rounded);

  const onType = (raw: string) => {
    let v = raw.replace(',', '.').replace(/\s/g, '');
    let nextNeg = neg;
    if (/^[-−]/.test(v)) { nextNeg = true; v = v.slice(1); }
    else if (v.startsWith('+')) { nextNeg = false; v = v.slice(1); }
    v = v.replace(/[^\d.]/g, '');
    if (!/^\d*\.?\d*$/.test(v)) return;
    // Kayıt tek ondalıklı: fazlası alınmaz, yazılan ile kaydedilen aynı kalır
    v = v.replace(/^(\d*\.\d)\d+$/, '$1');
    setNeg(nextNeg);
    setText(v);
    const n = toNumber(v);
    onChange(n === '' ? '' : nextNeg ? -n : n);
  };
  const flip = () => {
    const next = !neg;
    setNeg(next);
    const n = toNumber(text);
    if (n !== '' && n !== 0) onChange(next ? -n : n);
    inputRef.current?.focus();
  };

  /* ---- cetvel ---- */
  const track = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);
  const last = useRef<number | null>(null);
  const fromPointer = (e: React.PointerEvent) => {
    const r = track.current!.getBoundingClientRect();
    const v = posToR((e.clientX - r.left) / r.width);
    if (v === last.current) return;
    // Parmakla sürüklerken tam sayılarda çok kısa bir dokunuş hissi (destekleyen telefonlarda)
    if (e.pointerType === 'touch' && Number.isInteger(v)) navigator.vibrate?.(4);
    last.current = v;
    onChange(v);
  };
  const zero = rToPos(0) * 100;
  const pos = rounded === null ? zero : rToPos(rounded) * 100;

  return (
    // Formun dörtlü ızgarası: sayı ilk sütunda, cetvel kalan üçünde
    <div className="grid sm:grid-cols-[10.5rem_minmax(0,1fr)] lg:grid-cols-4 gap-x-4 gap-y-4 items-center">
      <div
        className={`grid grid-cols-[2.5rem_minmax(0,1fr)_2.5rem] items-center h-16 max-sm:h-14 rounded-2xl border bg-zinc-950/60 px-2 cursor-text transition-colors ${error ? 'border-rose-400/70' : 'border-zinc-800 hover:border-zinc-700 focus-within:border-blue-400/60!'}`}
        onClick={() => inputRef.current?.focus()}
      >
        <button type="button" onClick={(e) => { e.stopPropagation(); flip(); }} aria-label={neg ? 'Kazanca Çevir' : 'Kayba Çevir'} className={`h-11 rounded-xl text-2xl font-semibold leading-none cursor-pointer hover:bg-zinc-800 ${TEXT[tone]}`}>
          {neg ? '−' : '+'}
        </button>
        <input
          ref={inputRef}
          id="tf-result-r"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          aria-label={`${label} (R)`}
          aria-invalid={error || undefined}
          value={text}
          onChange={(e) => onType(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={() => value !== '' && setText(String(Math.abs(roundR(Number(value)))))}
          className={`min-h-0! w-full min-w-0 bg-transparent p-0 text-center text-3xl font-semibold focus:outline-none placeholder:text-zinc-700 ${TEXT[tone]}`}
        />
        <span className="text-center text-xl font-medium text-zinc-500" aria-hidden>R</span>
      </div>

      {/* Kenar payı düğmenin yarısı kadar: uçtayken düğme de uç etiketleri de alanların kenarında durur */}
      <div className="px-3 lg:col-span-3">
        <div
          ref={track}
          role="slider"
          tabIndex={0}
          aria-label={`${label} Cetveli`}
          aria-valuemin={R_LO}
          aria-valuemax={R_HI}
          aria-valuenow={rounded ?? 0}
          aria-valuetext={rounded === null ? 'Seçilmedi' : rounded === 0 ? 'Breakeven' : formatR(rounded)}
          onPointerDown={(e) => {
            if (e.button) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            last.current = null;
            setDrag(true);
            fromPointer(e);
          }}
          onPointerMove={(e) => drag && fromPointer(e)}
          onPointerUp={() => setDrag(false)}
          onPointerCancel={() => setDrag(false)}
          onKeyDown={(e) => {
            const v = keyToR(e.key, rounded);
            if (v === null) return;
            e.preventDefault();
            onChange(v);
          }}
          className="r-slider relative h-9 flex items-center cursor-pointer rounded-lg"
          data-drag={drag ? '' : undefined}
        >
          <span className="absolute inset-x-0 h-2 rounded-full bg-zinc-800" />
          {TICKS.map((t) => (
            <span key={t} className={`absolute -translate-x-1/2 w-px ${t === 0 ? 'h-5 bg-zinc-500' : 'h-3 bg-zinc-700'}`} style={{ left: `${rToPos(t) * 100}%` }} />
          ))}
          {rounded !== null && rounded !== 0 && <span className={`r-fill absolute h-2 rounded-full ${FILL[tone]}`} style={{ left: `${Math.min(zero, pos)}%`, width: `${Math.abs(pos - zero)}%` }} />}
          <span className={`r-knob absolute w-6 h-6 -ml-3 rounded-full border-[5px] border-zinc-900 ring-1 ring-zinc-600 ${FILL[tone]}`} style={{ left: `${pos}%` }} />
        </div>
        {/* Tek dokunuş: en sık sonuçlar tam sayılar */}
        <div className="relative h-8 mt-0.5" role="group" aria-label="Hazır Sonuçlar">
          {TICKS.map((t) => {
            const on = rounded === t;
            const edge = t === R_LO ? 'left' : t === R_HI ? 'right' : null;
            return (
              <button
                key={t}
                type="button"
                aria-pressed={on}
                onClick={() => onChange(t)}
                className={`absolute h-8 rounded-lg text-label cursor-pointer hover:bg-zinc-800 ${edge ? 'px-1.5' : '-translate-x-1/2 min-w-9 px-1'} ${on ? `font-semibold ${TEXT[tone]}` : t === 0 ? 'text-zinc-300' : 'text-zinc-500 hover:text-zinc-200'}`}
                style={edge ? { [edge]: '-1.125rem' } : { left: `${rToPos(t) * 100}%` }}
              >
                {t === 0 ? 'BE' : formatR(t)}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
