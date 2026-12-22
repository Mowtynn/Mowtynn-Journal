import React, { useMemo, useState } from 'react';
import { FilterChip } from '../filters/FilterControls';
import { ClipboardList, Info, Search } from 'lucide-react';
import { Trade } from '../../types';
import {
  buildSetupScorecard, DEFAULT_SETUP_DIMENSIONS, SETUP_DIMENSIONS, SETUP_MIN_SAMPLE,
  type SetupDimension, type SetupRow, type SetupVerdict,
} from '../../lib/setupScorecard';
import { formatR, rnum } from '../../lib/format';
import { formatPF } from '../../lib/statMath';

const STORAGE_KEY = 'tj_setup_scorecard_dims';
const MAX_DIMS = 3;
/** Kurulum · işlem · kazanma · beklenti · net R · PF · hüküm */
const COLS = 'lg:grid-cols-[minmax(0,1fr)_52px_72px_160px_76px_52px_200px]';
/** Bundan çok satır olunca arama kutusu görünür */
const SEARCH_FROM = 8;

export const VERDICT: Record<SetupVerdict, { label: string; cls: string; hint: string }> = {
  EDGE: { label: 'Kanıtlı edge', cls: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10', hint: 'Beklentinin %95 güven aralığı tamamen sıfırın üstünde' },
  PROMISING: { label: 'Umut verici', cls: 'text-blue-300 border-blue-500/30 bg-blue-500/10', hint: 'Beklenti pozitif ama henüz kesin değil (kanıt için en az 30 işlem ve sıfırın üstünde güven aralığı)' },
  WEAK: { label: 'Zayıf', cls: 'text-amber-300 border-amber-500/30 bg-amber-500/10', hint: 'Beklenti sıfır ya da negatif, henüz kesin değil' },
  LEAK: { label: 'Sızıntı', cls: 'text-rose-300 border-rose-500/30 bg-rose-500/10', hint: 'Beklentinin %95 güven aralığı tamamen sıfırın altında' },
  LOW_SAMPLE: { label: 'Az örneklem', cls: 'text-zinc-400 border-zinc-700 bg-zinc-800/60', hint: `En az ${SETUP_MIN_SAMPLE} işlem gerekli` },
};

const fmt = (v: number, d = 2) => v.toLocaleString('en-US', { maximumFractionDigits: d });
const sR = (v: number) => formatR(v);

function loadDims(): SetupDimension[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const ids = SETUP_DIMENSIONS.map((d) => d.id);
      const v = (JSON.parse(raw) as string[]).filter((x): x is SetupDimension => ids.includes(x as SetupDimension));
      if (v.length) return v.slice(0, MAX_DIMS);
    }
  } catch {
    /* tarayıcı depolaması yoksa varsayılan */
  }
  return DEFAULT_SETUP_DIMENSIONS;
}

export const SetupScorecardTab = React.memo(function SetupScorecardTab({ trades }: { trades: Trade[] }) {
  const [dims, setDims] = useState<SetupDimension[]>(loadDims);
  const [hideLowSample, setHideLowSample] = useState(false);
  // İşlem öncesi kontrol: aklındaki kurulumu yaz, karnesini gör (eski Pre-Trade sekmesinin yerini alır)
  const [query, setQuery] = useState('');

  const toggleDim = (d: SetupDimension) => {
    setDims((prev) => {
      const next = prev.includes(d) ? prev.filter((x) => x !== d) : prev.length >= MAX_DIMS ? [...prev.slice(1), d] : [...prev, d];
      const safe = next.length ? next : prev;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(safe));
      } catch {
        /* yoksay */
      }
      return safe;
    });
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const result = useMemo(() => buildSetupScorecard(trades, dims), [trades, dims]);
  const judged = result.rows.filter((r) => r.verdict !== 'LOW_SAMPLE');
  // Arama ve "az örneklemi gizle" yalnızca işe yaradığında görünür (varsayılan İşlem Tipi · Session birkaç satırdır)
  const searchable = result.rows.length > SEARCH_FROM;
  const hasLowSample = judged.length < result.rows.length;
  const tokens = searchable ? query.toLocaleLowerCase('tr').split(/\s+/).filter(Boolean) : [];
  const matches = (r: SetupRow) => {
    const hay = r.labels.join(' ').toLocaleLowerCase('tr');
    return tokens.every((tk) => hay.includes(tk));
  };
  const rows = (hideLowSample && hasLowSample ? judged : result.rows).filter((r) => !tokens.length || matches(r));
  const dimLabel = (d: SetupDimension) => SETUP_DIMENSIONS.find((x) => x.id === d)?.label || d;

  return (
    <div className="space-y-3">
      {/* Boyut seçimi */}
      <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-zinc-100 font-sans flex items-center gap-2">
              <ClipboardList size={16} className="text-blue-400" /> Kurulum Karnesi
            </h3>
            <p className="text-label text-zinc-500 mt-0.5">
              {result.total} işlem, seçtiğin alanların birleşimine göre (en fazla {MAX_DIMS} alan). {SETUP_MIN_SAMPLE} işlemden azına hüküm verilmez.
              {result.unspecifiedCount > 0 ? ` ${result.unspecifiedCount} işlemde bu alanların hiçbiri girilmemiş.` : ''}
            </p>
          </div>
          {hasLowSample && (
            <label className="flex items-center gap-2 text-label font-semibold text-zinc-400 cursor-pointer select-none">
              <input type="checkbox" className="accent-blue-500" checked={hideLowSample} onChange={(e) => setHideLowSample(e.target.checked)} />
              Az örneklemi gizle
            </label>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SETUP_DIMENSIONS.map((d) => {
            const on = dims.includes(d.id);
            return (
              <FilterChip key={d.id} check={false} active={on} title={d.short ? d.label : undefined} onClick={() => toggleDim(d.id)}>
                {`${on ? `${dims.indexOf(d.id) + 1}. ` : ''}${d.short || d.label}`}
              </FilterChip>
            );
          })}
        </div>
        {searchable && (
          <div className="relative">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Kurulum ara (ör. Reversal London)"
              aria-label="Kurulum ara"
              className="w-full h-9 bg-zinc-950/70 border border-zinc-800 hover:border-zinc-600 focus:border-blue-500/60 focus:ring-1 focus:ring-blue-500/20 rounded-xl pl-8 pr-3 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* Tam liste */}
      <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-2xl overflow-hidden">
        <div className={`hidden lg:grid ${COLS} gap-3 px-4 py-2 border-b border-zinc-800/80 text-label text-zinc-500`}>
          <span>{dims.map(dimLabel).join(' · ')}</span>
          <span className="text-right">İşlem</span>
          <span className="text-right">Kazanma</span>
          <span className="text-right">Beklenti (%95 GA)</span>
          <span className="text-right">Net R</span>
          <span className="text-right">PF</span>
          <span className="text-right">Hüküm</span>
        </div>
        {rows.length === 0 ? (
          <div className="p-6 text-center text-label text-zinc-500 flex flex-col items-center gap-2">
            <Info size={16} className="text-zinc-600" />
            {tokens.length ? 'Bu kurulumla eşleşen geçmiş işlem yok.' : 'Bu alanlarla gruplanacak işlem yok. İşlem formunda bu alanları doldurdukça karne dolar.'}
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/60 lg:max-h-[560px] lg:overflow-y-auto custom-scrollbar">
            {rows.map((r) => {
              const v = VERDICT[r.verdict];
              const e = r.edge;
              const rTone = e.expectancy > 0 ? 'text-emerald-300' : e.expectancy < 0 ? 'text-rose-300' : 'text-zinc-400';
              const badge = <span title={v.hint} className={`whitespace-nowrap shrink-0 px-2 py-0.5 rounded-lg border text-label font-semibold ${v.cls}`}>{v.label}</span>;
              const drift = r.drift.ready && r.drift.direction !== 'STABLE' && (
                <span
                  title={r.drift.strength === 'CONFIRMED' ? 'Son 10 işlem öncekilerden belirgin farklı' : 'Son 10 işlemdeki fark henüz kesin değil'}
                  className={`text-label tabular-nums whitespace-nowrap ${r.drift.strength !== 'CONFIRMED' ? 'text-zinc-500' : r.drift.direction === 'WEAKENING' ? 'text-rose-300' : 'text-emerald-300'}`}
                >
                  Son 10 {r.drift.direction === 'WEAKENING' ? '↓' : '↑'} {sR(r.drift.recent!.expectancy)}
                </span>
              );
              const labels = (
                <span className="min-w-0 flex flex-wrap gap-1">
                  {r.labels.map((l, i) => (
                    <span key={i} lang="en" className={`px-1.5 py-0.5 rounded-md border text-label font-bold truncate max-w-full ${l === 'Belirtilmemiş' ? 'border-zinc-800 text-zinc-500' : 'border-zinc-700 text-zinc-200 bg-zinc-950/40'}`}>
                      {l}
                    </span>
                  ))}
                </span>
              );
              return (
                <div key={r.key} className="px-4 py-2.5 text-xs">
                  {/* Dar ekran: ad ve hüküm üstte, sayılar altta adlarıyla */}
                  <div className="lg:hidden flex flex-col gap-1.5">
                    <div className="flex items-start justify-between gap-2">{labels}{badge}</div>
                    <div className="flex items-baseline justify-between gap-2 text-label text-zinc-400 tabular-nums">
                      <span className="min-w-0">{e.n} işlem · %{fmt(e.winRate, 0)} · PF {formatPF(e.profitFactor)}</span>
                      <span className="shrink-0"><b className={`text-xs ${rTone}`}>{sR(e.expectancy)}</b>/işlem</span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 text-label text-zinc-500 tabular-nums">
                      <span className="min-w-0">Net {sR(e.netR)}{e.n >= SETUP_MIN_SAMPLE ? ` · %95: ${rnum(e.expLo)} – ${rnum(e.expHi)}` : ''}</span>
                      {drift}
                    </div>
                  </div>
                  <div className={`hidden lg:grid ${COLS} gap-3 items-center`}>
                    {labels}
                    <span className="text-right text-zinc-300 tabular-nums">{e.n}</span>
                    <span className="text-right text-zinc-300 tabular-nums">%{fmt(e.winRate, 0)}</span>
                    <span className={`text-right tabular-nums font-bold ${rTone}`}>
                      {sR(e.expectancy)}
                      {e.n >= SETUP_MIN_SAMPLE && <span className="text-label font-normal text-zinc-500 whitespace-nowrap"> {rnum(e.expLo)} – {rnum(e.expHi)}</span>}
                    </span>
                    <span className={`text-right tabular-nums ${e.netR > 0 ? 'text-emerald-300' : e.netR < 0 ? 'text-rose-300' : 'text-zinc-400'}`}>{sR(e.netR)}</span>
                    <span className="text-right text-zinc-400 tabular-nums">{formatPF(e.profitFactor)}</span>
                    <span className="flex items-center justify-end gap-2">{drift}{badge}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
});
