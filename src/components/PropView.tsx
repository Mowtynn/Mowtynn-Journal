import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, type Transition } from 'motion/react';
import { EASE } from '../lib/motion';
import toast from 'react-hot-toast';
import { Check, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import type { Payout, Trade } from '../types';
import { ChallengeSimulator } from './analysis/ChallengeSimulator';
import { trNow, newTradeDateInput } from '../lib/tradingTime';
import { formatMoney } from '../lib/format';
import { newPayoutId, summarizePayouts, sortPayouts, yearRhythm, type YearRhythm, type QuarterRow, type PayoutGroup } from '../lib/payouts';
import { titleCase } from '../constants/constants';
import { TurkishDatePicker } from './TurkishDatePicker';
import { AnimatedNumber } from './ui/AnimatedNumber';
import { EmptyState } from './ui/EmptyState';
import { Segmented } from './ui/Segmented';

/**
 * Prop sekmesi: alınan payout'lar (tarih, tutar, firma, not) ve kendi R geçmişinden challenge simülatörü. Hesap / bakiye takibi yok.
 */
interface PropViewProps {
  payouts: Payout[];
  onChange: (payouts: Payout[]) => void;
  /** Challenge simülatörünün dayanağı (seçili hesap kapsamındaki işlemler) */
  trades?: Trade[];
  scopeName?: string;
}

const money = (v: number) => formatMoney(v);
/** Silinen satırın kapanışı: önce solar, yükseklik yumuşak (ease-in-out) kapanır; komşular kaymadan yukarı gelir */
const COLLAPSE: Transition = { opacity: { duration: 0.16, ease: 'easeOut' }, height: { duration: 0.28, ease: [0.4, 0, 0.2, 1] } };
const todayInput = () => {
  const d = trNow();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fmtDate = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
};

type Draft = { id: string | null; date: string; amount: string; firm: string; note: string };
const emptyDraft = (firm = ''): Draft => ({ id: null, date: todayInput(), amount: '', firm, note: '' });

/* ---------- ekleme / düzenleme ---------- */
function PayoutForm({
  draft, setDraft, firms, onSave, onCancel,
}: {
  draft: Draft;
  setDraft: (patch: Partial<Draft>) => void;
  firms: string[];
  onSave: () => void;
  onCancel: () => void;
}) {
  const amountRef = useRef<HTMLInputElement>(null);
  const label = 'block mb-2 text-sm text-zinc-400';
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
      onKeyDown={(e) => e.key === 'Escape' && onCancel()}
      aria-label={draft.id ? 'Payout düzenle' : 'Payout ekle'}
      className="px-5 sm:px-7 py-6 border-b border-zinc-800 bg-zinc-950/30 flex flex-col gap-5"
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-5">
        <div>
          <span className={label}>Tarih</span>
          <TurkishDatePicker value={draft.date} onChange={(v) => v && setDraft({ date: v })} className="w-full" />
        </div>
        <label>
          <span className={label}>Eline geçen ($)</span>
          <input ref={amountRef} autoFocus className="field tabular-nums" type="number" inputMode="decimal" min="0" step="any" placeholder="0" value={draft.amount} onChange={(e) => setDraft({ amount: e.target.value })} />
        </label>
        <label className="max-lg:col-span-2">
          <span className={label}>Firma</span>
          <input className="field" list="payout-firms" placeholder="ör. FTMO" value={draft.firm} onChange={(e) => setDraft({ firm: e.target.value })} />
          <datalist id="payout-firms">
            {firms.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </label>
        <label className="max-lg:col-span-2">
          <span className={label}>Not</span>
          <input className="field" placeholder="İstersen" value={draft.note} onChange={(e) => setDraft({ note: e.target.value })} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {/* Daha önce girilen firmalar tek dokunuşla */}
        {firms.slice(0, 5).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={draft.firm.trim().toLowerCase() === f.toLowerCase()}
            onClick={() => {
              setDraft({ firm: f });
              if (!draft.amount) amountRef.current?.focus();
            }}
            className="chip"
          >
            {f}
          </button>
        ))}
        <span className="ml-auto flex items-center gap-3 max-sm:w-full max-sm:mt-2">
          <button type="button" onClick={onCancel} className="btn-secondary max-sm:flex-1">Vazgeç</button>
          <button type="submit" className="btn-primary max-sm:flex-1"><Check size={16} /> Kaydet</button>
        </span>
      </div>
    </form>
  );
}

/* ---------- özet: toplam ve yılın çeyrekleri ---------- */
const QUARTER_MONTHS = ['Oca–Mar', 'Nis–Haz', 'Tem–Eyl', 'Eki–Ara'];

function PayoutSummary({ payouts, total, count, years, defaultYear }: { payouts: Payout[]; total: number; count: number; years: string[]; defaultYear: string }) {
  const [year, setYear] = useState(defaultYear);
  const today = newTradeDateInput(Date.now()).slice(0, 10);
  const r: YearRhythm = useMemo(() => yearRhythm(payouts, year, today), [payouts, year, today]);
  const max = Math.max(...r.quarters.map((q: QuarterRow) => q.total), 0);
  return (
    <section className="card grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] overflow-hidden" aria-label="Payout özeti">
      <div className="p-5 sm:p-7">
        <p className="text-sm text-zinc-400">Toplam payout</p>
        <p className="mt-0.5 text-4xl font-semibold tabular-nums text-emerald-400"><AnimatedNumber value={total} format={money} /></p>
        <p className="mt-3 text-label text-zinc-500 tabular-nums">{count} payout, ortalama {money(total / count)}</p>
      </div>
      <div className="p-5 sm:p-7 border-t lg:border-t-0 lg:border-l border-zinc-800 flex flex-col gap-5">
        <div className="flex items-start justify-between gap-4 min-h-9">
          <p className="text-sm text-zinc-400 tabular-nums">
            {year}: <b className="font-semibold text-zinc-100">{money(r.total)}</b>
            {r.monthlyAvg !== null && <span className="block text-label text-zinc-500" title="Yılın toplamı ÷ geçen ay sayısı">ayda ortalama {money(r.monthlyAvg)}</span>}
          </p>
          {years.length > 1 && <Segmented label="Yıl" value={year} onChange={setYear} options={years.map((y) => ({ value: y, label: y }))} itemClassName="h-8 tabular-nums" />}
        </div>
        <div className="grid grid-cols-4 gap-3 sm:gap-5">
          {r.quarters.map((q: QuarterRow) => (
            <div key={q.q} title={q.months ? `${q.count} payout, ayda ${money(q.monthlyAvg || 0)}` : 'Henüz gelmedi'} className="min-w-0">
              <span className="block h-1.5 rounded-full bg-zinc-800 overflow-hidden" aria-hidden>
                <span className="bar-grow block h-full rounded-full bg-emerald-400/80" style={{ width: `${max > 0 ? (q.total / max) * 100 : 0}%` }} />
              </span>
              <span className={`block mt-2 text-sm font-medium tabular-nums truncate ${q.total ? 'text-zinc-100' : 'text-zinc-600'}`}>{q.months ? money(q.total) : '—'}</span>
              <span className="block text-label text-zinc-500 truncate">{QUARTER_MONTHS[q.q - 1]}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------- sayfa ---------- */
const NO_TRADES: Trade[] = [];

export function PropView({ payouts, onChange, trades = NO_TRADES, scopeName }: PropViewProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  // Onay süresi: tek zamanlayıcı (art arda tıklamalarda eskisi iptal edilir, sayfadan çıkınca temizlenir)
  const confirmTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(confirmTimer.current), []);

  const sorted = useMemo(() => sortPayouts(payouts), [payouts]);
  const summary = useMemo(() => summarizePayouts(payouts), [payouts]);
  const firms = useMemo(() => summary.byFirm.map((g) => g.key), [summary]);
  const thisYear = String(trNow().getFullYear());
  const byYear = useMemo(() => {
    const m = new Map<string, Payout[]>();
    sorted.forEach((p) => {
      const y = p.date.slice(0, 4);
      (m.get(y) || m.set(y, []).get(y)!).push(p);
    });
    return [...m.entries()];
  }, [sorted]);

  const startAdd = () => setDraft(emptyDraft(sorted[0]?.firm || ''));
  const startEdit = (p: Payout) => setDraft({ id: p.id, date: p.date, amount: String(p.amount), firm: p.firm, note: p.note || '' });

  const save = () => {
    if (!draft) return;
    const amount = Number(draft.amount);
    const firm = titleCase(draft.firm.trim());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) return toast.error('Tarih seç.');
    if (!(amount > 0)) return toast.error('Elime geçen tutarı gir.');
    if (!firm) return toast.error('Firmayı yaz.');
    const prev = draft.id ? payouts.find((p) => p.id === draft.id) : undefined;
    const record: Payout = {
      id: draft.id || newPayoutId(),
      date: draft.date,
      amount,
      firm,
      note: draft.note.trim() || undefined,
      createdAt: prev?.createdAt || Date.now(),
    };
    onChange(prev ? payouts.map((p) => (p.id === prev.id ? record : p)) : [record, ...payouts]);
    toast.success(prev ? 'Payout güncellendi.' : `${firm} ${money(amount)} kaydedildi.`);
    setDraft(null);
  };

  const remove = (id: string) => {
    window.clearTimeout(confirmTimer.current);
    if (confirmDelete !== id) {
      setConfirmDelete(id);
      confirmTimer.current = window.setTimeout(() => setConfirmDelete((c) => (c === id ? null : c)), 3000);
      return;
    }
    setConfirmDelete(null);
    onChange(payouts.filter((p) => p.id !== id));
    toast.success('Payout silindi.');
  };

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      {summary.count > 0 && (
        <PayoutSummary
          payouts={payouts}
          total={summary.total}
          count={summary.count}
          years={[...new Set<string>([thisYear, ...summary.byYear.map((g: PayoutGroup) => g.key)])].sort().reverse().slice(0, 4)}
          defaultYear={thisYear}
        />
      )}

      <section className="card overflow-hidden" aria-label="Payout'lar">
        {(summary.count > 0 || draft) && (
          <div className="flex items-center justify-between gap-3 px-5 sm:px-7 py-4 border-b border-zinc-800">
            <h3 className="heading-1">{draft ? (draft.id ? 'Payout düzenle' : 'Payout ekle') : "Payout'lar"}</h3>
            {!draft && <button type="button" onClick={startAdd} className="btn-secondary"><Plus size={16} /> Payout ekle</button>}
          </div>
        )}
        {draft && <PayoutForm draft={draft} setDraft={(p) => setDraft((d) => (d ? { ...d, ...p } : d))} firms={firms} onSave={save} onCancel={() => setDraft(null)} />}
        {sorted.length === 0 && !draft && (
          <EmptyState icon={<Wallet size={22} />} title="Henüz payout yok" action={<button type="button" onClick={startAdd} className="btn-primary"><Plus size={17} /> Payout ekle</button>}>
            Aldığın her payout'u tarih, tutar ve firmayla kaydet. Toplamlar burada birikir.
          </EmptyState>
        )}

        {/* Satır eklenip silinirken yükseklik yumuşakça açılır / kapanır; komşu satırlar zıplamaz */}
        <AnimatePresence initial={false}>
          {byYear.map(([year, list]) => {
            const g = summary.byYear.find((y) => y.key === year);
            return (
              <motion.div
                key={year}
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto', transition: { duration: 0.18, ease: EASE } }}
                exit={{ opacity: 0, height: 0, transition: COLLAPSE }}
                className="overflow-hidden"
              >
                {byYear.length > 1 && (
                  <p className="flex items-baseline justify-between px-5 sm:px-7 pt-5 pb-2 text-label text-zinc-500 tabular-nums">
                    <span>{year}</span>
                    <span>{g?.count || 0} payout, {money(g?.total || 0)}</span>
                  </p>
                )}
                <ul className="divide-y divide-zinc-800/80">
                  <AnimatePresence initial={false}>
                    {list.map((p) => (
                      <motion.li
                        key={p.id}
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto', transition: { duration: 0.18, ease: EASE } }}
                        exit={{ opacity: 0, height: 0, transition: COLLAPSE }}
                        className="overflow-hidden"
                      >
                        <div className="flex items-center gap-4 sm:gap-6 pl-5 sm:pl-7 pr-3 sm:pr-5 py-3.5 min-w-0">
                          <span className="hidden sm:block w-24 shrink-0 text-sm text-zinc-400 tabular-nums">{fmtDate(p.date)}</span>
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm font-medium text-zinc-100 truncate">{p.firm}</span>
                            {/* Telefonda tarih firmanın altında: firma adı kesilmez */}
                            <span className="sm:hidden block text-label text-zinc-500 tabular-nums">{fmtDate(p.date)}{p.note ? `, ${p.note}` : ''}</span>
                            {p.note && <span className="hidden sm:block text-label text-zinc-500 truncate">{p.note}</span>}
                          </span>
                          <span className="shrink-0 text-base font-semibold text-emerald-400 tabular-nums">{money(p.amount)}</span>
                          <span className="shrink-0 flex items-center">
                            <button type="button" aria-label="Düzenle" onClick={() => startEdit(p)} className="btn-icon"><Pencil size={15} /></button>
                            {/* İlk dokunuş onay ister (3 sn). Düğme genişliği sabit, satır kaymaz */}
                            <button
                              type="button"
                              aria-label={confirmDelete === p.id ? 'Silmeyi onayla' : 'Sil'}
                              onClick={() => remove(p.id)}
                              className={`btn-icon w-12 ${confirmDelete === p.id ? 'text-label font-semibold text-rose-300! bg-rose-500/15!' : ''}`}
                            >
                              {confirmDelete === p.id ? 'Sil?' : <Trash2 size={15} />}
                            </button>
                          </span>
                        </div>
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
              </motion.div>
            );
          })}
        </AnimatePresence>

        {/* Birden fazla firma varsa: hangi firmadan ne kadar */}
        {summary.byFirm.length > 1 && !draft && (
          <p className="px-5 sm:px-7 py-4 border-t border-zinc-800 flex flex-wrap gap-x-6 gap-y-1 text-label text-zinc-500 tabular-nums">
            {summary.byFirm.map((g) => (
              <span key={g.key}>{g.key} <span className="text-zinc-300">{money(g.total)}</span></span>
            ))}
          </p>
        )}
      </section>

      <ChallengeSimulator trades={trades} scopeName={scopeName} />
    </div>
  );
}

export default PropView;
