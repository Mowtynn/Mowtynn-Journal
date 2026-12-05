import React, { useMemo, useState, useRef, useCallback } from 'react';
import { CalendarCheck, TrendingUp, CalendarRange } from 'lucide-react';
import type { Trade } from '../../types';
import { smartUpper } from '../../constants/constants';
import { MIN_SAMPLE } from '../../lib/sampleSize';
import { formatR, rsigned, formatDateKey } from '../../lib/format';
import { nyDateKey } from '../../lib/tradingTime';
import { computeDayOrder, rollingExpectancy, periodStats, type GroupStats, type PeriodStats } from '../../lib/edgeAnalytics';
import { LowSampleBadge, rTone } from '../common/LowSampleBadge';
import { TurkishDatePicker } from '../TurkishDateTimePicker';

type OpenList = (title: string, list: Trade[]) => void;
const newestFirst = (list: Trade[]) => [...list].sort((a, z) => z.createdAt - a.createdAt);

function PanelHead({ icon, title, low, right }: { icon: React.ReactNode; title: string; low?: boolean; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 min-h-6 mb-2.5">
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="p-1.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center">{icon}</span>
        <h3 className="heading-3 text-zinc-400 tracking-wider font-sans truncate min-w-0">{smartUpper(title)}</h3>
        {low && <LowSampleBadge all />}
      </div>
      {right}
    </div>
  );
}

const pct = (g: GroupStats) => (g.n ? `%${g.wr.toFixed(0)}` : '—');

/* ───────────────────────── Günün işlem sırası ───────────────────────── */

/**
 * Günün 1. işlemi, ilk işlem stop/BE olduktan sonraki 2. işlem, ilk işlem kazandıktan sonraki 2. işlem ve 3.+ işlemler.
 * Gün: NY günü × hesap türü; sıra: giriş zamanı. Kart tıklanınca o işlemler listelenir.
 */
export function DayOrderPanel({ trades, onOpen }: { trades: Trade[]; onOpen: OpenList }) {
  const d = useMemo(() => computeDayOrder(trades), [trades]);
  if (!d.days) return null;
  const cells: Array<{ id: string; label: string; hint: string; g: GroupStats }> = [
    { id: 'first', label: 'Günün 1. işlemi', hint: 'Her günün ilk işlemi', g: d.first },
    { id: 'stop', label: 'Stop / BE sonrası', hint: 'İlk işlem stop ya da BE olduktan sonra alınan 2. işlem', g: d.afterStop },
    { id: 'win', label: 'Kazanç sonrası', hint: 'İlk işlem kazandıktan sonra alınan 2. işlem', g: d.afterWin },
    { id: 'later', label: '3. ve sonrası', hint: 'Günün 3. ve sonraki işlemleri', g: d.later },
  ];
  const visible = cells.filter((c) => c.id !== 'later' || c.g.n > 0);
  const allLow = visible.every((c) => c.g.n < MIN_SAMPLE);
  return (
    <section className="p-3.5 sm:p-4 flex flex-col" aria-label="Günün işlem sırası">
      <PanelHead
        icon={<CalendarCheck size={12} />}
        title="Günün İşlem Sırası"
        low={allLow}
        right={
          <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap shrink-0">
            {d.days} gün · <span className="text-zinc-300 font-bold">{d.multiDays}</span> gün birden çok işlem
          </span>
        }
      />
      <p className="text-label text-zinc-500 -mt-1 mb-2.5">
        2. işlem, günün ilk işleminin sonucuna göre ayrılır. Gün: NY günü ve hesap türü. İşlemleri görmek için karta tıkla.
      </p>
      <div className={`grid grid-cols-1 min-[480px]:grid-cols-2 ${visible.length > 3 ? 'lg:grid-cols-4' : 'md:grid-cols-3'} gap-2.5`}>
        {visible.map(({ id, label, hint, g }) => (
          <button
            key={id}
            type="button"
            disabled={!g.n}
            title={hint}
            onClick={() => onOpen(`${label} · ${g.n} işlem`, newestFirst(g.trades))}
            className="text-left rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 flex flex-col gap-2 min-w-0 transition-ui duration-150 enabled:cursor-pointer enabled:hover:border-zinc-700 enabled:hover:bg-zinc-900/70 disabled:opacity-60"
          >
            <div className="flex items-center justify-between gap-2 min-w-0 h-5">
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="text-xs font-extrabold text-zinc-100 uppercase tracking-wider truncate">{label}</span>
                {!allLow && g.n > 0 && g.n < MIN_SAMPLE && <LowSampleBadge />}
              </span>
              <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap shrink-0">{g.n} işlem</span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className={`text-xl font-bold tabular-nums leading-none ${rTone(g.netR)}`}>
                {g.n ? rsigned(g.netR) : '—'}
                {g.n > 0 && <span className="text-label font-bold ml-0.5 opacity-70">R</span>}
              </span>
              <span className="text-sm font-bold tabular-nums leading-none text-zinc-200 whitespace-nowrap">
                {pct(g)} <span className="text-label font-bold text-zinc-500">WR</span>
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-label text-zinc-500 whitespace-nowrap">
              <span className="tabular-nums">
                İşlem başı <span className={`font-bold ${rTone(g.avgR)}`}>{g.n ? formatR(g.avgR) : '—'}</span>
              </span>
              <span className="tabular-nums truncate">
                {g.wins ? formatR(g.avgWin) : '—'} / {g.losses ? formatR(g.avgLoss) : '—'}
              </span>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}

/* ───────────────────────── Kayan beklenti ───────────────────────── */

const WINDOWS = [10, 20, 30] as const;
const readWindow = (): number => {
  try {
    const v = Number(localStorage.getItem('tj.rollWin'));
    return (WINDOWS as readonly number[]).includes(v) ? v : 20;
  } catch {
    return 20;
  }
};
const SHORT_DATE = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'America/New_York' });

/** Son N işlemin işlem başına R'si, işlem sırasıyla. Kesikli: 0R ve tüm geçmişin ortalaması; pencere dolmadan önceki kısım soluk. */
export function RollingExpectancyPanel({ trades }: { trades: Trade[] }) {
  const [win, setWin] = useState<number>(readWindow);
  const [hover, setHover] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const { points, overall } = useMemo(() => rollingExpectancy(trades, win), [trades, win]);
  const clipId = `re${React.useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const pick = (w: number) => {
    setWin(w);
    try { localStorage.setItem('tj.rollWin', String(w)); } catch { /* yok say */ }
  };
  const onMove = useCallback(
    (e: React.PointerEvent) => {
      const el = boxRef.current;
      if (!el || points.length < 2) return;
      const r = el.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      setHover(Math.round(f * (points.length - 1)));
    },
    [points.length],
  );
  if (!points.length) return null;

  const W = 600;
  const H = 120;
  const vals = points.map((p) => p.value);
  const min = Math.min(0, overall, ...vals);
  const max = Math.max(0, overall, ...vals);
  const span = max - min || 1;
  const x = (i: number) => (points.length > 1 ? (i / (points.length - 1)) * W : W / 2);
  const y = (v: number) => H - 6 - ((v - min) / span) * (H - 12);
  const path = (from: number, to: number) =>
    points
      .slice(from, to + 1)
      .map((p, k) => `${k ? 'L' : 'M'}${x(from + k).toFixed(1)},${y(p.value).toFixed(1)}`)
      .join(' ');
  const lastPartial = points.reduce((acc, p, i) => (p.partial ? i : acc), -1);
  const full = lastPartial + 1;
  const zero = y(0);
  const cur = points[hover ?? points.length - 1];
  const area = `${path(0, points.length - 1)} L${x(points.length - 1).toFixed(1)},${zero.toFixed(1)} L0,${zero.toFixed(1)} Z`;
  const low = points.length < MIN_SAMPLE;

  return (
    <section className="p-3.5 sm:p-4 flex flex-col" aria-label="Kayan beklenti">
      <PanelHead
        icon={<TrendingUp size={12} />}
        title="Kayan Beklenti"
        low={low}
        right={
          <div className="flex items-center gap-0.5 p-0.5 rounded-[8px] border border-zinc-800 bg-zinc-950/60 shrink-0" role="group" aria-label="Pencere">
            {WINDOWS.map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={win === w}
                onClick={() => pick(w)}
                className={`px-2 py-0.5 rounded-[6px] text-label font-bold tabular-nums transition-ui duration-150 ${win === w ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}
              >
                Son {w}
              </button>
            ))}
          </div>
        }
      />
      <p className="text-label text-zinc-500 -mt-1 mb-2">
        Her noktada son {win} işlemin işlem başına R'si. Kesikli çizgiler 0R ve tüm geçmişin ortalaması; ilk {win} işleme kadar olan kısım soluk.
      </p>
      <div className="flex items-baseline justify-between gap-3 mb-1.5 text-label text-zinc-500 tabular-nums min-h-5">
        <span className="truncate">
          {hover === null ? 'Şu an' : `#${cur.index} · ${SHORT_DATE.format(new Date(cur.createdAt))}`}
          {' · '}son {Math.min(cur.index, win)}:{' '}
          <span className={`text-sm font-bold ${rTone(cur.value)}`}>{formatR(cur.value)}</span>
          {cur.partial && <span className="ml-1 text-zinc-600">(pencere dolmadı)</span>}
        </span>
        <span className="shrink-0">
          Genel <span className={`font-bold ${rTone(overall)}`}>{formatR(overall)}</span> · {points.length} işlem
        </span>
      </div>
      <div
        ref={boxRef}
        className="relative h-[120px] rounded-[10px] border border-zinc-800/80 bg-zinc-950/60 touch-pan-y"
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 w-full h-full" aria-hidden="true">
          <defs>
            <clipPath id={`${clipId}-up`}><rect x="0" y="0" width={W} height={zero} /></clipPath>
            <clipPath id={`${clipId}-dn`}><rect x="0" y={zero} width={W} height={H - zero} /></clipPath>
          </defs>
          <path d={area} className="fill-emerald-500/10" clipPath={`url(#${clipId}-up)`} />
          <path d={area} className="fill-rose-500/10" clipPath={`url(#${clipId}-dn)`} />
          <line x1="0" x2={W} y1={zero} y2={zero} className="stroke-zinc-700" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
          <line x1="0" x2={W} y1={y(overall)} y2={y(overall)} className="stroke-zinc-500" strokeDasharray="6 4" vectorEffect="non-scaling-stroke" opacity="0.7" />
          {lastPartial >= 0 && (
            <path d={path(0, Math.min(points.length - 1, full))} fill="none" className="stroke-zinc-500" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" opacity="0.6" />
          )}
          {full < points.length && (
            <path d={path(full, points.length - 1)} fill="none" className="stroke-zinc-200" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          )}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={H} className="stroke-zinc-600" vectorEffect="non-scaling-stroke" />}
        </svg>
        {points.length === 1 || hover !== null ? (
          <span
            className={`absolute w-2 h-2 -ml-1 -mt-1 rounded-full ring-2 ring-zinc-950 pointer-events-none ${cur.value >= 0 ? 'bg-emerald-400' : 'bg-rose-400'}`}
            style={{ left: `${(x(cur.index - 1) / W) * 100}%`, top: `${(y(cur.value) / H) * 100}%` }}
          />
        ) : null}
        <span className="absolute right-1.5 top-1 text-label text-zinc-600 tabular-nums pointer-events-none">{formatR(max)}</span>
        <span className="absolute right-1.5 bottom-1 text-label text-zinc-600 tabular-nums pointer-events-none">{formatR(min)}</span>
      </div>
    </section>
  );
}

/* ───────────────────────── Dönem karşılaştırması ───────────────────────── */

const shiftKey = (key: string, days: number): string => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const monthStart = (key: string) => `${key.slice(0, 8)}01`;
const prevMonthRange = (key: string): [string, string] => {
  const end = shiftKey(monthStart(key), -1);
  return [monthStart(end), end];
};

type Range = { from: string; to: string };
const PRESETS: Array<{ id: string; label: string; make: (today: string) => [Range, Range] }> = [
  {
    id: '30',
    label: 'Son 30 gün / önceki 30',
    make: (t) => [{ from: shiftKey(t, -29), to: t }, { from: shiftKey(t, -59), to: shiftKey(t, -30) }],
  },
  {
    id: 'month',
    label: 'Bu ay / geçen ay',
    make: (t) => {
      const [pf, pt] = prevMonthRange(t);
      return [{ from: monthStart(t), to: t }, { from: pf, to: pt }];
    },
  },
  {
    id: '7',
    label: 'Bu hafta / geçen hafta',
    make: (t) => {
      const [y, m, d] = t.split('-').map(Number);
      const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Pazartesi = 0
      const mon = shiftKey(t, -dow);
      return [{ from: mon, to: t }, { from: shiftKey(mon, -7), to: shiftKey(mon, -1) }];
    },
  },
];

type Row = { label: string; get: (s: PeriodStats) => number; fmt: (v: number, s: PeriodStats) => string; diff?: (v: number) => string; better?: boolean; tone?: boolean };
const ROWS: Row[] = [
  { label: 'İşlem', get: (s) => s.n, fmt: (v) => String(v), diff: (v) => (v > 0 ? `+${v}` : String(v)) },
  { label: 'Gün', get: (s) => s.days, fmt: (v) => String(v), diff: (v) => (v > 0 ? `+${v}` : String(v)) },
  { label: 'WR', get: (s) => s.wr, fmt: (v, s) => (s.n ? `%${v.toFixed(0)}` : '—'), diff: (v) => `${v > 0 ? '+' : ''}${v.toFixed(0)} puan`, better: true },
  { label: 'İşlem başı R', get: (s) => s.avgR, fmt: (v, s) => (s.n ? formatR(v) : '—'), diff: (v) => formatR(v), better: true, tone: true },
  { label: 'Ort. kazanç', get: (s) => s.avgWin, fmt: (v, s) => (s.wins ? formatR(v) : '—'), diff: (v) => formatR(v), better: true },
  { label: 'Ort. kayıp', get: (s) => s.avgLoss, fmt: (v, s) => (s.losses ? formatR(v) : '—'), diff: (v) => formatR(v), better: true },
  { label: 'Net R', get: (s) => s.netR, fmt: (v, s) => (s.n ? formatR(v) : '—'), diff: (v) => formatR(v), better: true, tone: true },
];

const rangeLabel = (r: Range) => (r.from || r.to ? `${r.from ? formatDateKey(r.from) : '…'} – ${r.to ? formatDateKey(r.to) : '…'}` : 'Tüm geçmiş');

/** İki tarih aralığını yan yana karşılaştırır (NY günü, uçlar dahil). Fark = 1. dönem − 2. dönem. */
export function PeriodComparePanel({ trades, onOpen }: { trades: Trade[]; onOpen: OpenList }) {
  const today = useMemo(() => nyDateKey(Date.now()), []);
  const [preset, setPreset] = useState<string>('30');
  const [ranges, setRanges] = useState<[Range, Range]>(() => PRESETS[0].make(nyDateKey(Date.now())));
  const a = useMemo(() => periodStats(trades, ranges[0].from, ranges[0].to), [trades, ranges]);
  const b = useMemo(() => periodStats(trades, ranges[1].from, ranges[1].to), [trades, ranges]);
  if (!trades.length) return null;
  const setRange = (i: 0 | 1, patch: Partial<Range>) => {
    setPreset('');
    setRanges((rs) => {
      const next: [Range, Range] = [{ ...rs[0] }, { ...rs[1] }];
      next[i] = { ...next[i], ...patch };
      return next;
    });
  };
  const applyPreset = (id: string) => {
    const p = PRESETS.find((x) => x.id === id);
    if (!p) return;
    setPreset(id);
    setRanges(p.make(today));
  };
  const both = [a, b];
  const low = a.n < MIN_SAMPLE || b.n < MIN_SAMPLE;
  const pickerBtn = 'h-8 text-label';

  return (
    <section className="p-3.5 sm:p-4 flex flex-col" aria-label="Dönem karşılaştırması">
      <PanelHead icon={<CalendarRange size={12} />} title="Dönem Karşılaştırması" low={low} />
      <div className="flex flex-wrap gap-1.5 -mt-1 mb-2.5" role="group" aria-label="Hazır dönemler">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={preset === p.id}
            onClick={() => applyPreset(p.id)}
            className={`px-2 py-1 rounded-[8px] border text-label font-bold transition-ui duration-150 ${preset === p.id ? 'border-zinc-600 bg-zinc-800 text-zinc-100' : 'border-zinc-800 bg-zinc-950/60 text-zinc-500 hover:text-zinc-300 hover:border-zinc-700'}`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 mb-3">
        {([0, 1] as const).map((i) => (
          <div key={i} className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-2.5 flex flex-col gap-1.5 min-w-0">
            <span className="text-label font-bold text-zinc-400 uppercase tracking-wider">{i === 0 ? '1. dönem' : '2. dönem'}</span>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
              <TurkishDatePicker value={ranges[i].from} onChange={(v) => setRange(i, { from: v })} className="w-full" buttonClassName={pickerBtn} placeholder="Başlangıç" showPresets={false} />
              <span className="text-label text-zinc-600">–</span>
              <TurkishDatePicker value={ranges[i].to} onChange={(v) => setRange(i, { to: v })} className="w-full" buttonClassName={pickerBtn} placeholder="Bitiş" showPresets={false} />
            </div>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-label tabular-nums border-collapse">
          <colgroup>
            <col className="w-[31%]" />
            <col className="w-[23%]" />
            <col className="w-[23%]" />
            <col className="w-[23%]" />
          </colgroup>
          <thead>
            <tr className="text-zinc-500 border-b border-zinc-800/80">
              <th className="text-left font-bold py-1.5 pr-2" scope="col">Ölçü</th>
              {both.map((_s, i) => (
                <th key={i} className="text-right font-bold py-1.5 px-2" scope="col">
                  <span className="block text-zinc-300">{i === 0 ? '1. dönem' : '2. dönem'}</span>
                  <span className="hidden sm:block font-normal text-zinc-600 truncate">{rangeLabel(ranges[i])}</span>
                </th>
              ))}
              <th className="text-right font-bold py-1.5 pl-2" scope="col">Fark</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => {
              const va = row.get(a);
              const vb = row.get(b);
              const comparable = row.label === 'Ort. kazanç' ? a.wins > 0 && b.wins > 0 : row.label === 'Ort. kayıp' ? a.losses > 0 && b.losses > 0 : row.better ? a.n > 0 && b.n > 0 : true;
              const d = Math.round((va - vb) * 1e6) / 1e6;
              return (
                <tr key={row.label} className="border-b border-zinc-800/50 last:border-0">
                  <th scope="row" className="text-left font-bold text-zinc-400 py-1.5 pr-2">{row.label}</th>
                  {both.map((s, i) => (
                    <td key={i} className={`text-right py-1.5 px-1.5 sm:px-2 font-bold ${row.tone && s.n ? rTone(row.get(s)) : 'text-zinc-200'}`}>
                      {row.label === 'İşlem' && s.n > 0 ? (
                        <button
                          type="button"
                          className="underline decoration-zinc-700 underline-offset-2 hover:decoration-zinc-400 cursor-pointer"
                          title="İşlemleri gör"
                          onClick={() => onOpen(`${i === 0 ? '1. dönem' : '2. dönem'} · ${rangeLabel(ranges[i])} · ${s.n} işlem`, newestFirst(s.trades))}
                        >
                          {s.n}
                        </button>
                      ) : (
                        row.fmt(row.get(s), s)
                      )}
                    </td>
                  ))}
                  <td className={`text-right py-1.5 pl-2 font-bold ${row.better && comparable ? rTone(d) : 'text-zinc-500'}`}>
                    {comparable && row.diff ? row.diff(d) : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
