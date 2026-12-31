import React from 'react';
import { ArrowLeftRight, Check, Minus, X } from 'lucide-react';
import type { Trade } from '../../types';
import { rnum } from '../../lib/format';
import { leftOf } from '../../lib/market/left';
import { leftRows, leftTone, stepsOf, stepsSummary, VERDICT_TEXT, type Verdict } from '../../lib/market/steps';
import { stopSource } from '../../lib/market/stored';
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

const VERDICT_ICON: Record<Verdict, { Icon: typeof Check; tone: string }> = {
  ok: { Icon: Check, tone: 'text-emerald-400' }, bad: { Icon: X, tone: 'text-rose-400' }, open: { Icon: Minus, tone: 'text-zinc-500' }, none: { Icon: Minus, tone: 'text-zinc-700' },
};

/** Kural Kontrolü: modelin iki adımı, giriş anında bilinenlerden. Belirsiz adım uymuş da uymamış da sayılmaz */
export function RulesPanel({ trade, className }: { trade: Trade; className?: string }) {
  const dense = React.useContext(DenseCtx);
  const steps = stepsOf(trade);
  if (!steps) return null;
  return (
    <Section title="Kural Kontrolü" side={stepsSummary(steps)} className={className}>
      <ul className={dense >= 2 ? 'mt-1' : 'mt-2 max-lg:mt-1'}>
        {steps.map((s) => {
          const { Icon, tone } = VERDICT_ICON[s.verdict];
          return (
            <li key={s.key} className={`flex items-center gap-2.5 text-sm ${dense >= 3 ? 'min-h-6' : dense === 2 ? 'min-h-7' : 'min-h-8'}`}>
              <Icon size={15} strokeWidth={2.4} className={`shrink-0 ${tone}`} aria-label={VERDICT_TEXT[s.verdict]} />
              <span className="shrink-0 text-zinc-400">{s.label}</span>
              <span lang="en" className={`ml-auto min-w-0 text-right tabular-nums ${s.verdict === 'ok' ? 'font-medium text-zinc-100' : s.verdict === 'bad' ? 'font-medium text-rose-300' : 'text-zinc-400'}`}>{s.value}</span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/**
 * Masada kalan R: pozisyon daha geç kapansaydı. Sarı masada kaldı, yeşil erken kapamak korudu. Neye göre ölçüldüğü başlığın yanında durur:
 * platformdaki TP ya da fiyattan bulunan referans hedef. Sonu yaşanmadıysa beklendiği yazar
 */
export function LeftPanel({ trade, className }: { trade: Trade; className?: string }) {
  const dense = React.useContext(DenseCtx);
  const rows = leftRows(trade);
  const view = leftOf(trade);
  if (!rows || !view || (!rows.length && !view.wait)) return null;
  const { aim, wait, est } = view;
  return (
    <Section title="Masada Kalan R" side={aim ? `${aim.source === 'tp' ? '' : 'Referans '}${aim.name}, ${rnum(aim.r, 1)}R` : undefined} className={className}>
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
        {wait && <li className="text-label text-zinc-500">Fiyat henüz hedefe de stopa da varmadı, varınca burada yazar.</li>}
        {est && <li className="text-label text-amber-200/80">{stopSource(trade) === 'result' ? 'Platformda stop yazmıyor. Stop kayıtlı sonuçtan hesaplandı, buradaki R tahmindir.' : 'Giriş ve stop fiyattan tahmin edildi, buradaki R tahmindir.'}</li>}
      </ul>
    </Section>
  );
}
