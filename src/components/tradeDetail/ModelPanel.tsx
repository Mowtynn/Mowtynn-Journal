import React from 'react';
import { ArrowLeftRight, Check, X } from 'lucide-react';
import type { Trade } from '../../types';
import { rnum } from '../../lib/format';
import { levelName } from '../../lib/market/levels';
import { leftRows, leftTone, stepsOf } from '../../lib/market/steps';
import { marketRecord } from '../../lib/market/stored';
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

/** Girdiler: üç sütun, ad üstte değer altta. Uzun değer satırın tamamını alır. `onType`: İşlem Tipi'ne dokununca öteki tip */
export function FactGrid({ facts, onType, className = '', children }: { facts: readonly TradeFact[]; onType?: () => void; className?: string; children?: React.ReactNode }) {
  const dense = React.useContext(DenseCtx);
  if (!facts.length && !children) return null;
  return (
    <div className={`${LINE} ${useGap()} ${className}`}>
      <dl className={`grid grid-cols-3 gap-x-4 ${dense >= 2 ? 'gap-y-1.5' : dense ? 'gap-y-2.5' : 'gap-y-3.5'}`}>
        {facts.map((f) => (
          <div key={f.key} className={`min-w-0 ${f.value.length > 16 ? 'col-span-3' : ''}`}>
            <dt className="text-label text-zinc-500 truncate">{f.label}</dt>
            <dd lang="en" className={`text-sm break-words tabular-nums ${f.value ? 'font-medium text-zinc-100' : 'text-zinc-600'}`}>
              {onType && f.key === 'trendTypes' ? (
                <button type="button" onClick={onType} aria-label={`${f.label}: ${f.value || 'Boş'}, Değiştir`} className="group relative inline-flex items-center gap-1.5 cursor-pointer transition-ui hover:text-blue-300 after:absolute after:-inset-x-2 after:-inset-y-2.5">
                  {f.value || '—'}<ArrowLeftRight size={12} className="shrink-0 text-zinc-500 transition-ui group-hover:text-blue-300" />
                </button>
              ) : f.value || '—'}
            </dd>
          </div>
        ))}
      </dl>
      {children}
    </div>
  );
}

/** Kural Kontrolü: modelin iki adımı, fiyattan */
export function RulesPanel({ trade, className }: { trade: Trade; className?: string }) {
  const dense = React.useContext(DenseCtx);
  const steps = stepsOf(trade);
  if (!steps?.length) return null;
  return (
    <Section title="Kural Kontrolü" side={`${steps.filter((s) => s.ok).length} / ${steps.length}`} className={className}>
      <ul className={dense >= 2 ? 'mt-1' : 'mt-2 max-lg:mt-1'}>
        {steps.map((s) => (
          <li key={s.key} className={`flex items-center gap-2.5 text-sm ${dense >= 3 ? 'min-h-6' : dense === 2 ? 'min-h-7' : 'min-h-8'}`}>
            {s.ok ? <Check size={15} strokeWidth={2.4} className="shrink-0 text-emerald-400" aria-label="Uydu" /> : <X size={15} strokeWidth={2.4} className="shrink-0 text-rose-400" aria-label="Uymadı" />}
            <span className="shrink-0 text-zinc-400">{s.label}</span>
            <span lang="en" className={`ml-auto min-w-0 text-right tabular-nums ${s.ok ? 'font-medium text-zinc-100' : 'text-zinc-400'}`}>{s.value}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Masada kalan R: pozisyon daha geç kapansaydı. Sarı masada kaldı, yeşil erken kapamak korudu. Sonu yaşanmadıysa beklendiği yazar */
export function LeftPanel({ trade, className }: { trade: Trade; className?: string }) {
  const dense = React.useContext(DenseCtx);
  const rows = leftRows(trade);
  const record = marketRecord(trade);
  const waiting = !!record?.left?.wait;
  if (!rows || !record || (!rows.length && !waiting)) return null;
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
        {waiting && <li className="text-label text-zinc-500">Fiyat henüz hedefe de stopa da varmadı, varınca burada yazar.</li>}
      </ul>
    </Section>
  );
}
