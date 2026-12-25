import React from 'react';
import { ArrowLeftRight, Check, X } from 'lucide-react';
import type { Trade } from '../../types';
import { rnum } from '../../lib/format';
import { levelName } from '../../lib/market/levels';
import { REASONS } from '../../lib/market/reason';
import { leftRows, leftTone, stepsOf } from '../../lib/market/steps';
import { marketRecord, reasonOf } from '../../lib/market/stored';
import type { TradeFact } from '../../lib/tradeFacts';

/** İşlem penceresinin sol sütunu ve indirilen işlem sayfası: girdiler, Kural Kontrolü, masada kalan R */

/** Sol sütun sıkılığı: 0 normal · 1 sık satırlar · 2 daha sık (cetvel gizli) · 3 en sık (çok kısa ekran). Pencere sığmazsa kademeli artar */
export const DenseCtx = React.createContext(0);
const useGap = () => { const d = React.useContext(DenseCtx); return d >= 3 ? 'pt-2 mt-2' : d === 2 ? 'pt-2.5 mt-2.5' : d ? 'pt-3 mt-3' : 'pt-4 mt-4'; };
const LINE = 'border-t border-zinc-800/80';

/** Bölüm: ad solda, özeti sağda */
function Section({ title, side, className = '', children }: { title: string; side?: React.ReactNode; className?: string; children: React.ReactNode }) {
  const gap = useGap();
  return (
    <section aria-label={title} className={`${LINE} ${gap} ${className}`}>
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="text-sm font-semibold text-zinc-200">{title}</h3>
        {side && <span className="text-label text-zinc-500 tabular-nums">{side}</span>}
      </div>
      {children}
    </section>
  );
}

/** Girdiler: üç sütun, ad üstte değer altta. Uzun değer satırın tamamını alır */
export function FactGrid({ facts, className = '', children }: { facts: readonly TradeFact[]; className?: string; children?: React.ReactNode }) {
  const dense = React.useContext(DenseCtx);
  if (!facts.length && !children) return null;
  return (
    <div className={`${LINE} ${useGap()} ${className}`}>
      <dl className={`grid grid-cols-3 gap-x-4 ${dense >= 2 ? 'gap-y-1.5' : dense ? 'gap-y-2.5' : 'gap-y-3.5'}`}>
        {facts.map((f) => (
          <div key={f.key} className={`min-w-0 ${f.value.length > 16 ? 'col-span-3' : ''}`}>
            <dt className="text-label text-zinc-500 truncate">{f.label}</dt>
            <dd lang="en" className={`text-sm break-words tabular-nums ${f.value ? 'font-medium text-zinc-100' : 'text-zinc-600'}`}>{f.value || '—'}</dd>
          </div>
        ))}
      </dl>
      {children}
    </div>
  );
}

/** Kural Kontrolü: modelin üç adımı, fiyattan. Giriş sebebi yanlış bulunduysa dokununca değişir */
export function RulesPanel({ trade, onReason, className }: { trade: Trade; onReason?: (id: string, reason: string | undefined) => void; className?: string }) {
  const dense = React.useContext(DenseCtx);
  const steps = stepsOf(trade);
  if (!steps) return null;
  const next = () => {
    const at = REASONS.indexOf(reasonOf(trade) as (typeof REASONS)[number]);
    const reason = REASONS[(at + 1) % REASONS.length];
    // Fiyattan bulunana dönülünce düzeltme kalkar
    onReason?.(trade.id, reason === marketRecord(trade)?.reason ? undefined : reason);
  };
  return (
    <Section title="Kural Kontrolü" side={`${steps.filter((s) => s.ok).length} / ${steps.length}`} className={className}>
      <ul className={dense >= 2 ? 'mt-1' : 'mt-2'}>
        {steps.map((s) => (
          <li key={s.key} className={`flex items-center gap-2.5 text-sm ${dense >= 3 ? 'min-h-6' : dense === 2 ? 'min-h-7' : 'min-h-8'}`}>
            {s.ok ? <Check size={15} strokeWidth={2.4} className="shrink-0 text-emerald-400" aria-label="Uydu" /> : <X size={15} strokeWidth={2.4} className="shrink-0 text-rose-400" aria-label="Uymadı" />}
            <span className="shrink-0 text-zinc-400">{s.label}</span>
            <span lang="en" className={`ml-auto min-w-0 text-right tabular-nums ${s.ok ? 'font-medium text-zinc-100' : 'text-zinc-400'}`}>
              {s.key === 'reason' && onReason ? (
                <button type="button" aria-label={`Giriş Sebebi: ${s.value}, Değiştir`} onClick={next} className="relative inline-flex items-center gap-1.5 text-right cursor-pointer hover:text-blue-300 after:absolute after:-inset-2">
                  {s.value} <ArrowLeftRight size={13} className="shrink-0 text-zinc-500" />
                </button>
              ) : s.value}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Masada kalan R: hedefe kadar tutulsaydı, onay beklenseydi. Sarı masada kaldı, yeşil erken davranmak kazandırdı */
export function LeftPanel({ trade, className }: { trade: Trade; className?: string }) {
  const dense = React.useContext(DenseCtx);
  const rows = leftRows(trade);
  const record = marketRecord(trade);
  if (!rows?.length || !record) return null;
  const goal = record.plan?.goal;
  const risk = record.stop === null ? 0 : Math.abs(record.entry - record.stop);
  return (
    <Section title="Masada Kalan R" side={goal && risk > 0 ? `Hedef ${levelName(goal)}, ${rnum(Math.abs(goal.price - record.entry) / risk, 1)}R` : undefined} className={className}>
      <ul className={`flex flex-col ${dense >= 2 ? 'mt-1 gap-1' : 'mt-2 gap-2.5'}`}>
        {rows.map((x) => (
          <li key={x.key}>
            <p className="flex items-baseline justify-between gap-4 text-sm">
              <span className="text-zinc-400">{x.label}</span>
              <b className={`font-semibold tabular-nums ${leftTone(x)}`}>{x.amount}</b>
            </p>
            {dense < 3 && <p className="text-label text-zinc-500">{x.text}</p>}
          </li>
        ))}
      </ul>
    </Section>
  );
}
