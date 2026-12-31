import React, { useDeferredValue, useMemo, useState } from 'react';
import type { Trade } from '../../types';
import { formatR, formatShare, rnum } from '../../lib/format';
import { useStatsStart } from '../../lib/allTradesContext';
import { statsStartFrom } from '../../lib/statsStart';
import { daysFromTrades, daysPerWeek, passRange, simulateChallenge, type SimPlan, type SimResult } from '../../lib/challengeSim';
import { Segmented } from '../ui/Segmented';

/**
 * Challenge simülatörü (Prop sekmesi): kendi R geçmişinden rastgele gün dizileriyle bir planı binlerce kez dener. Az kayıtta tek yüzde
 * yanıltır (aynı trader 20 işlemden sonra %5 de %95 de görebilir), bu yüzden önde aralık durur, kayıtlı günlerin tekrarından çıkan oran arkasında.
 * Vaat ya da öneri yok. Plan bu cihazda saklanır.
 */

type Form = { risk: string; target1: string; target2: string; maxDd: string; dailyDd: string; maxDays: string; trailing: boolean };
const DEFAULT_FORM: Form = { risk: '1.25', target1: '8', target2: '', maxDd: '10', dailyDd: '', maxDays: '', trailing: false };
const KEY = 'tj.sim';
const RUNS = 4000;
const NO_LIMIT_DAYS = 365;
const RISK_STEPS = [0.5, 0.8, 1, 1.25, 1.5, 2];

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
const count = (n: number) => n.toLocaleString('tr-TR');

function Field({ label, value, onChange, placeholder, suffix }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; suffix?: string }) {
  return (
    <label className="min-w-0">
      <span className="block mb-2 text-label text-zinc-400 truncate">{label}</span>
      <span className="relative block">
        <input type="text" inputMode="decimal" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value.replace(/[^0-9.,]/g, ''))} className={`field ${suffix ? 'pr-8' : ''}`} />
        {suffix && <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-label text-zinc-500 pointer-events-none">{suffix}</span>}
      </span>
    </label>
  );
}

/** Sayı ve altında açıklaması */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dd className="text-lg font-semibold text-zinc-100">{children}</dd>
      <dt className="text-label text-zinc-500">{label}</dt>
    </div>
  );
}

export function ChallengeSimulator({ trades, scopeName }: { /** İstatistiğe giren işlemler */ trades: Trade[]; scopeName?: string }) {
  const { day: statsStart } = useStatsStart();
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
  const range = useMemo(() => (deferredPlan ? passRange(days, deferredPlan, RUNS) : null), [days, deferredPlan]);
  const tempo = useMemo(() => daysPerWeek(trades), [trades]);
  const weeks = (s: SimResult | null): string => (s?.medianDays && tempo ? String(Math.max(1, Math.round(s.medianDays / tempo))) : '—');
  // Yan yana riskler planın kendi riskine bakmaz: yalnızca risk değişince yeniden hesaplanmazlar
  const rest = deferredPlan && JSON.stringify({ ...deferredPlan, riskPct: 0 });
  const sensitivity = useMemo(
    () => (rest ? RISK_STEPS.map((r) => ({ r, res: simulateChallenge(days, { ...(JSON.parse(rest) as SimPlan), riskPct: r }, RUNS) })) : []),
    [days, rest],
  );
  const twoPhase = !!plan?.target2;
  const timeLimited = !!num(form.maxDays);
  const tradeCount = days.reduce((s, d) => s + d.length, 0);
  const basis = `${days.length} işlem günündeki ${tradeCount} kayıttan türetildi`;

  const [low, high] = range ? [range.lo, range.hi].map((n) => formatShare(n, RUNS)) : ['—', '—'];

  const segs = res
    ? [
        { k: 'pass', label: 'Geçti', v: res.pass, cls: 'bg-emerald-400/80' },
        { k: 'max', label: 'Azami Düşüş', v: res.failMax, cls: 'bg-rose-400/80' },
        { k: 'daily', label: 'Günlük Sınır', v: res.failDaily, cls: 'bg-rose-400/40' },
        { k: 'time', label: timeLimited ? 'Süre Doldu' : `${NO_LIMIT_DAYS} Günde Bitmedi`, v: res.timeout, cls: 'bg-zinc-600' },
      ].filter((s) => s.k === 'pass' || s.v > 0)
    : [];

  return (
    <section className="card card-body flex flex-col gap-6" aria-label="Challenge Simülatörü">
      <div>
        <h3 className="heading-1">Challenge Simülatörü</h3>
        <p className="mt-1 text-label text-zinc-500">
          {days.length ? `${days.length} işlem gününden (${tradeCount} kayıt${scopeName ? `, ${scopeName}` : ''}${statsStart ? `, ${statsStartFrom(statsStart)} beri` : ''})` : 'İşlem günlerinden'} rastgele günler seçilir, plan {count(RUNS)} kez denenir. Geçmişin tekrarıdır, geçeceğini söylemez.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-5">
        <Field label="İşlem Başı Risk" value={form.risk} onChange={(v) => setForm({ risk: v })} suffix="%" />
        <Field label="1. Aşama Hedefi" value={form.target1} onChange={(v) => setForm({ target1: v })} suffix="%" />
        <Field label="2. Aşama Hedefi" value={form.target2} onChange={(v) => setForm({ target2: v })} placeholder="Yok" suffix={form.target2 ? '%' : undefined} />
        <Field label="Azami Düşüş" value={form.maxDd} onChange={(v) => setForm({ maxDd: v })} suffix="%" />
        <Field label="Günlük Sınır" value={form.dailyDd} onChange={(v) => setForm({ dailyDd: v })} placeholder="Yok" suffix={form.dailyDd ? '%' : undefined} />
        <Field label="İşlem Günü Sınırı" value={form.maxDays} onChange={(v) => setForm({ maxDays: v.replace(/[.,]/g, '') })} placeholder="Yok" />
      </div>
      <Segmented<'static' | 'trailing'>
        label="Düşüş Türü"
        value={form.trailing ? 'trailing' : 'static'}
        onChange={(v) => setForm({ trailing: v === 'trailing' })}
        className="sm:w-fit"
        itemClassName="sm:px-5"
        options={[
          { value: 'static', label: 'Sabit Düşüş' },
          { value: 'trailing', label: 'Takipli Düşüş' },
        ]}
      />

      {!days.length ? (
        <p className="text-sm text-zinc-500">{statsStart ? `${statsStartFrom(statsStart)} Beri İşlem Yok` : 'Bu Kapsamda İşlem Yok'}</p>
      ) : !plan || !res ? (
        <p className="text-sm text-zinc-500">Risk, Hedef ve Azami Düşüşü Sıfırdan Büyük Gir</p>
      ) : !range ? (
        <p className="text-sm text-zinc-500">Geçme aralığı için kayıtlarda hem kazanç hem kayıp olmalı.</p>
      ) : (
        <>
          <div className="grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-x-12 gap-y-6 pt-6 border-t border-zinc-800">
            <div>
              <p className="flex flex-wrap items-baseline gap-x-3">
                <span className="text-4xl font-semibold text-zinc-100 whitespace-nowrap tabular-nums">{low === high ? low : `${low} – ${high}`}</span>
                <span className="text-sm text-zinc-400">Geçen Deneme Aralığı</span>
              </p>
              {/* Aralığın ne olduğu hesaplandığı gibi yazar: ortalamanın güven aralığı, kişinin geçme olasılığı değil */}
              <p className="mt-1.5 text-sm text-zinc-400">{days.length} işlem gününe göre işlem başı ortalamanın %80 güven aralığı {formatR(range.mean[0])} ile {formatR(range.mean[1])}. İki oran, ortalaman bu uçlardayken geçen denemelerin payıdır; gelecekteki geçme olasılığın değildir. İşlem arttıkça aralık daralır.</p>
              <p className="mt-5 flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                <span className="font-medium text-zinc-200 whitespace-nowrap">Kayıtlı Günler Tekrarlanınca</span>
                <span className="text-zinc-500 whitespace-nowrap tabular-nums">{twoPhase && `1. Aşama ${formatShare(res.phase1, res.runs)}, `}Geçen <b className="font-semibold text-zinc-100">{formatShare(res.pass, res.runs)}</b></span>
              </p>
              <div className="mt-2 flex gap-0.5 h-2 rounded-full overflow-hidden" role="img" aria-label={segs.map((s) => `${s.label} ${count(s.v)}`).join(', ')}>
                {segs.map((s) => <span key={s.k} className={`${s.cls} h-full min-w-1`} style={{ width: `${(s.v / res.runs) * 100}%` }} />)}
              </div>
              <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-label text-zinc-400 tabular-nums">
                {segs.map((s) => (
                  <span key={s.k} className="flex items-center gap-2 whitespace-nowrap"><span className={`w-2 h-2 rounded-full ${s.cls}`} aria-hidden />{s.label} {count(s.v)}</span>
                ))}
              </p>
              {/* Oran, dayanağından ayrı okunmasın: kaç deneme, kaç günün tekrarı */}
              <p className="mt-1 text-label text-zinc-500 tabular-nums">{count(res.runs)} deneme, {basis}</p>
            </div>
            <div className="flex flex-col justify-center gap-3">
              <dl className="grid grid-cols-3 gap-5 [&>div]:flex [&>div]:flex-col">
                <Fact label="Hafta">{weeks(res)}</Fact>
                <Fact label="İşlem">{res.medianTrades ?? '—'}</Fact>
                <Fact label="En Derin Düşüş">%{rnum(res.ddP95)}</Fact>
              </dl>
              <p className="text-label text-zinc-500">Geçen denemelerin yarısı en çok bu kadar sürdü. Hafta senin tempona göre{tempo !== null && ` (haftada ${rnum(tempo, 1)} işlem günü)`}. Bütün denemelerin %95’inde düşüş bunu aşmadı.</p>
            </div>
          </div>

          {/* Aynı plan, farklı risk: tıklayınca plan ona geçer */}
          <div>
            <p className="text-label text-zinc-500 mb-2">Kayıtlı Günler Tekrarlanınca, İşlem Başı Riske Göre Geçen Deneme ve Süresi</p>
            {/* Kutular iki yana 0.75rem taşar: yazıları üstteki yazılarla aynı hizada */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 -mx-3">
              {sensitivity.map(({ r, res: sample }: { r: number; res: SimResult | null }) => {
                const active = plan.riskPct === r;
                // Seçili risk yukarıdaki oranın kendisidir: iki yerde iki farklı sayı görünmez
                const s = deferredPlan?.riskPct === r ? res : sample;
                return (
                  <button key={r} type="button" aria-pressed={active} onClick={() => setForm({ risk: String(r) })} className={`rounded-xl px-3 py-3 text-left cursor-pointer ${active ? 'bg-zinc-800' : 'hover:bg-zinc-800/50'}`}>
                    <span className="block text-label text-zinc-500">%{rnum(r)}</span>
                    <span className={`block text-base font-semibold ${active ? 'text-zinc-50' : 'text-zinc-300'}`}>{s ? formatShare(s.pass, s.runs) : '—'}</span>
                    <span className="block text-label text-zinc-500 whitespace-nowrap">{weeks(s)} Hafta</span>
                    <span className="mt-2 block h-1 rounded-full bg-zinc-700/70 overflow-hidden" aria-hidden><span className="block h-full rounded-full bg-emerald-400/80" style={{ width: `${s ? (s.pass / s.runs) * 100 : 0}%` }} /></span>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
