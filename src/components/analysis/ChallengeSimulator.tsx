import { useDeferredValue, useMemo, useState } from 'react';
import { FlaskConical } from 'lucide-react';
import type { Trade } from '../../types';
import { EDGE_PROOF_MIN } from '../../lib/sampleSize';
import { formatR } from '../../lib/format';
import { daysFromTrades, simulateChallenge, type SimPlan, type SimResult } from '../../lib/challengeSim';
import { LowSampleBadge } from '../common/LowSampleBadge';

/**
 * Challenge simülatörü (Prop sekmesi): kendi R geçmişinden rastgele gün dizileriyle bir planı binlerce kez dener.
 * Kural ya da öneri yok: yalnızca girilen plana göre oranlar. Plan bu cihazda saklanır.
 */

type Form = { risk: string; target1: string; target2: string; maxDd: string; dailyDd: string; maxDays: string; trailing: boolean };
const DEFAULT_FORM: Form = { risk: '1', target1: '8', target2: '', maxDd: '10', dailyDd: '', maxDays: '', trailing: false };
const KEY = 'tj.sim';
const RUNS = 4000;
const NO_LIMIT_DAYS = 365;
const RISK_STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2];

const readForm = (): Form => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v === 'object') {
      const f = { ...DEFAULT_FORM };
      for (const k of Object.keys(DEFAULT_FORM) as Array<keyof Form>) {
        if (k === 'trailing') f.trailing = v.trailing === true;
        else if (typeof v[k] === 'string') f[k] = v[k];
      }
      return f;
    }
  } catch { /* yok say */ }
  return DEFAULT_FORM;
};
const num = (s: string): number | null => {
  const v = Number(String(s).replace(',', '.').trim());
  return s.trim() !== '' && Number.isFinite(v) && v > 0 ? v : null;
};
const pctTxt = (v: number) => `%${(v * 100).toFixed(v > 0 && v < 0.01 ? 1 : 0)}`;
const fmtNum = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');

const inputCls =
  'w-full h-9 bg-zinc-950/80 border border-zinc-700/70 hover:border-zinc-500 focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 rounded-xl px-3 text-xs text-zinc-100 focus:outline-none placeholder-zinc-500 font-bold tabular-nums';
const labelCls = 'text-label font-bold text-zinc-400 mb-1 block';

function Field({ label, value, onChange, placeholder, suffix, hint }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; suffix?: string; hint?: string }) {
  return (
    <label className="min-w-0" title={hint}>
      <span className={labelCls}>{label}</span>
      <span className="relative block">
        <input
          type="text"
          inputMode="decimal"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, ''))}
          className={`${inputCls} ${suffix ? 'pr-7' : ''}`}
        />
        {suffix && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-label text-zinc-500 pointer-events-none">{suffix}</span>}
      </span>
    </label>
  );
}

export function ChallengeSimulator({ trades, scopeName }: { trades: Trade[]; scopeName?: string }) {
  const [form, setFormState] = useState<Form>(readForm);
  const setForm = (patch: Partial<Form>) =>
    setFormState((f) => {
      const next = { ...f, ...patch };
      try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* yok say */ }
      return next;
    });
  const days = useMemo(() => daysFromTrades(trades), [trades]);
  const plan: SimPlan | null = useMemo(() => {
    const risk = num(form.risk), t1 = num(form.target1), dd = num(form.maxDd);
    if (risk === null || t1 === null || dd === null) return null;
    const md = num(form.maxDays);
    return {
      riskPct: risk,
      target1: t1,
      target2: num(form.target2),
      maxDd: dd,
      dailyDd: num(form.dailyDd),
      trailing: form.trailing,
      maxDays: md ? Math.min(Math.round(md), 1000) : NO_LIMIT_DAYS,
    };
  }, [form]);
  const deferredPlan = useDeferredValue(plan);
  const res = useMemo(() => (deferredPlan ? simulateChallenge(days, deferredPlan, RUNS) : null), [days, deferredPlan]);
  const sensitivity = useMemo(
    () => (deferredPlan ? RISK_STEPS.map((r) => ({ r, res: simulateChallenge(days, { ...deferredPlan, riskPct: r }, 1500) })) : []),
    [days, deferredPlan],
  );
  const twoPhase = !!plan?.target2;
  const timeLimited = !!num(form.maxDays);
  // Oran, geçmişteki işlemlerin tekrarıdır: az işlemde (ör. 12 işlemde 11 kazanç) %100 çıkabilir ve yanıltır
  const tradeCount = days.reduce((s, d) => s + d.length, 0);
  const low = tradeCount < EDGE_PROOF_MIN;

  const segs = res
    ? [
        { k: 'pass', label: 'Geçti', v: res.pass, cls: 'bg-emerald-500/70', dot: 'bg-emerald-500/70' },
        { k: 'max', label: 'Azami düşüş', v: res.failMax, cls: 'bg-rose-500/70', dot: 'bg-rose-500/70' },
        { k: 'daily', label: 'Günlük sınır', v: res.failDaily, cls: 'bg-rose-500/35', dot: 'bg-rose-500/35' },
        { k: 'time', label: timeLimited ? 'Süre doldu' : `${NO_LIMIT_DAYS} günde bitmedi`, v: res.timeout, cls: 'bg-zinc-600', dot: 'bg-zinc-600' },
      ].filter((s) => s.k === 'pass' || s.v > 0)
    : [];

  return (
    <section className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-4 flex flex-col gap-3" aria-label="Challenge simülatörü">
      <div className="flex items-center justify-between gap-2 min-h-6">
        <h3 className="text-xs font-bold text-zinc-300 uppercase tracking-wider flex items-center gap-2 min-w-0">
          <span className="p-1.5 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center"><FlaskConical size={12} /></span>
          <span className="truncate">Challenge simülatörü</span>
          {low && tradeCount > 0 && <LowSampleBadge hint={`${EDGE_PROOF_MIN} işlemden az: oran güvenilir değil`} />}
        </h3>
      </div>
      <p className="text-label text-zinc-500 -mt-1.5">
        Kendi işlem günlerin rastgele sırayla {RUNS.toLocaleString('tr-TR')} kez denenir{scopeName ? ` (kapsam: ${scopeName})` : ''}. Risk, başlangıç bakiyesinin yüzdesi. Geçmişin tekrarıdır, gelecek garantisi değildir.
      </p>
      {low && tradeCount > 0 && (
        <p className="text-label text-amber-200 -mt-1.5">
          Dayanak yalnızca {tradeCount} işlem. En az {EDGE_PROOF_MIN} işlem olmadan bu oran gerçekte olduğundan çok daha iyi görünebilir.
        </p>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        <Field label="Risk / işlem" value={form.risk} onChange={(v) => setForm({ risk: v })} suffix="%" />
        <Field label="Hedef (1. aşama)" value={form.target1} onChange={(v) => setForm({ target1: v })} suffix="%" />
        <Field label="Hedef (2. aşama)" value={form.target2} onChange={(v) => setForm({ target2: v })} placeholder="Yok" suffix={form.target2 ? '%' : undefined} hint="Boş bırakılırsa tek aşamalı" />
        <Field label="Azami düşüş" value={form.maxDd} onChange={(v) => setForm({ maxDd: v })} suffix="%" />
        <Field label="Günlük sınır" value={form.dailyDd} onChange={(v) => setForm({ dailyDd: v })} placeholder="Yok" suffix={form.dailyDd ? '%' : undefined} hint="Gün başı bakiyesine göre; boşsa sınır yok" />
        <Field label="Süre (işlem günü)" value={form.maxDays} onChange={(v) => setForm({ maxDays: v.replace(/[.,]/g, '') })} placeholder="Sınırsız" hint="İşlem açılan gün sayısı; boşsa sınırsız" />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-label font-bold text-zinc-400 mr-1">Düşüş türü</span>
        {[
          { v: false, label: 'Sabit', hint: 'Sınır başlangıç bakiyesine göre sabit' },
          { v: true, label: 'Takipli', hint: 'Sınır en yüksek bakiyeyle yükselir, başlangıç bakiyesinde durur' },
        ].map((o) => (
          <button
            key={o.label}
            type="button"
            title={o.hint}
            aria-pressed={form.trailing === o.v}
            onClick={() => setForm({ trailing: o.v })}
            className={`px-3 h-8 rounded-lg border text-label font-bold transition-ui cursor-pointer ${form.trailing === o.v ? 'border-zinc-600 bg-zinc-800 text-zinc-100' : 'border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'}`}
          >
            {o.label}
          </button>
        ))}
      </div>

      {!days.length ? (
        <p className="text-xs text-zinc-500 bg-zinc-950/40 border border-zinc-800/80 rounded-xl p-3">Simülasyon için bu kapsamda işlem yok.</p>
      ) : !plan || !res ? (
        <p className="text-xs text-zinc-500 bg-zinc-950/40 border border-zinc-800/80 rounded-xl p-3">Risk, hedef ve azami düşüşü sıfırdan büyük gir.</p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-3">
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 flex flex-col gap-2.5 min-w-0">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-label font-bold text-zinc-400">Geçme olasılığı</span>
                {twoPhase && <span className="text-label text-zinc-500 tabular-nums">1. aşama {pctTxt(res.phase1)}</span>}
              </div>
              <span className="text-3xl font-bold tabular-nums leading-none text-zinc-100">{pctTxt(res.pass)}</span>
              <div className="flex h-2 rounded-full overflow-hidden bg-zinc-900" role="img" aria-label={segs.map((s) => `${s.label} ${pctTxt(s.v)}`).join(', ')}>
                {segs.map((s) => (
                  <span key={s.k} className={`${s.cls} h-full`} style={{ width: `${s.v * 100}%` }} />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-label text-zinc-400 tabular-nums">
                {segs.map((s) => (
                  <span key={s.k} className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className={`w-2 h-2 rounded-[3px] ${s.dot}`} />
                    {s.label} <span className="font-bold text-zinc-200">{pctTxt(s.v)}</span>
                  </span>
                ))}
              </div>
            </div>
            <dl className="rounded-xl border border-zinc-800/80 bg-zinc-950/60 p-3 grid grid-cols-2 gap-x-3 gap-y-2.5 min-w-0 text-label">
              <div className="min-w-0">
                <dt className="text-zinc-500">Geçenlerde süre (medyan)</dt>
                <dd className="text-sm font-bold text-zinc-100 tabular-nums">{res.medianDays !== null ? `${res.medianDays} işlem günü` : '—'}</dd>
                {res.p25Days !== null && res.p75Days !== null && res.p25Days !== res.p75Days && (
                  <dd className="text-zinc-500 tabular-nums">çoğunlukla {res.p25Days}–{res.p75Days} gün</dd>
                )}
              </div>
              <div className="min-w-0">
                <dt className="text-zinc-500">Geçenlerde işlem (medyan)</dt>
                <dd className="text-sm font-bold text-zinc-100 tabular-nums">{res.medianTrades !== null ? res.medianTrades : '—'}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-zinc-500" title="Denemelerin %95'inde zirveden düşüş bundan az kaldı">Zirveden düşüş (%95)</dt>
                <dd className="text-sm font-bold text-zinc-100 tabular-nums">%{fmtNum(res.ddP95)}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-zinc-500">Dayanak</dt>
                <dd className="text-zinc-300 tabular-nums">
                  {res.basis.trades} işlem · {res.basis.days} gün
                </dd>
                <dd className="text-zinc-500 tabular-nums">
                  işlem başı {formatR(res.basis.avgR)} · günde {fmtNum(res.basis.tradesPerDay)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-label font-bold text-zinc-400">Aynı planda risk / işlem değişirse (geçme olasılığı)</span>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
              {sensitivity.map(({ r, res: s }: { r: number; res: SimResult | null }) => {
                const active = plan.riskPct === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setForm({ risk: String(r) })}
                    title={s ? `Azami düşüş ${pctTxt(s.failMax)} · günlük ${pctTxt(s.failDaily)} · süre ${pctTxt(s.timeout)}` : undefined}
                    className={`rounded-xl border px-3 py-2 flex flex-col items-start gap-1 transition-ui cursor-pointer ${active ? 'border-zinc-600 bg-zinc-800/80' : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700'}`}
                  >
                    <span className="text-label text-zinc-500 tabular-nums">%{fmtNum(r)} risk</span>
                    <span className="text-xs font-bold text-zinc-100 tabular-nums">{s ? pctTxt(s.pass) : '—'}</span>
                    <span className="block w-full h-1 rounded-full bg-zinc-800/80 overflow-hidden">
                      <span className="block h-full bg-emerald-500/60 rounded-full" style={{ width: `${(s?.pass || 0) * 100}%` }} />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
