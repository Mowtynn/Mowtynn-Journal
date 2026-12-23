import { useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import type { Payout, Trade } from '../types';
import { ChallengeSimulator } from './analysis/ChallengeSimulator';
import { trToday } from '../lib/tradingTime';
import { formatMoney } from '../lib/format';
import { newPayoutId, summarizePayouts, sortPayouts, yearRhythm, type YearRhythm, type QuarterRow, type PayoutGroup } from '../lib/payouts';
import { titleCase } from '../constants/constants';
import { offerUndo } from '../lib/undo';
import { rowMotion, useExitList } from '../hooks/useExitList';
import { TurkishDatePicker } from './TurkishDatePicker';
import { AnimatedNumber } from './ui/AnimatedNumber';
import { Collapse } from './ui/Collapse';
import { Dialog, DialogHead } from './ui/Dialog';
import { EmptyState } from './ui/EmptyState';
import { Segmented } from './ui/Segmented';

/**
 * Prop sekmesi: alınan payout'lar (tarih, tutar, firma, not) ve kendi R geçmişinden challenge simülatörü. Hesap / bakiye takibi yok.
 */
interface PropViewProps {
  payouts: Payout[];
  onChange: (payouts: Payout[]) => void;
  /** Challenge simülatörünün dayanağı (seçili hesap kapsamının istatistiğe giren işlemleri) */
  trades?: Trade[];
  scopeName?: string;
}

/** Listenin satırı: yıl başlığı (birden çok yıl varsa) ya da payout */
type PayoutLine = { key: string; year: string; count: number; total: number } | { key: string; payout: Payout };

const money = (v: number) => formatMoney(v);
/** Alt alta gelen tutarlar: birinde kuruş varsa hepsi iki haneli yazılır (nokta aynı hizada) */
const moneyIn = (list: Payout[]) => (list.some((p) => !Number.isInteger(p.amount)) ? (v: number) => `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : money);
const fmtDate = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
};

type Draft = { id: string | null; date: string; amount: string; firm: string; note: string };
const emptyDraft = (firm = ''): Draft => ({ id: null, date: trToday(), amount: '', firm, note: '' });

/* ---------- ekleme / düzenleme ---------- */
const coarse = () => !!window.matchMedia?.('(pointer: coarse)').matches;

function PayoutForm({ draft, setDraft, firms, onSave, onCancel }: { draft: Draft; setDraft: (patch: Partial<Draft>) => void; firms: string[]; onSave: () => void; onCancel: () => void }) {
  const amountRef = useRef<HTMLInputElement>(null);
  const label = 'block mb-2 text-sm text-zinc-400';
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
      className="flex flex-col min-h-0"
    >
      <DialogHead title={draft.id ? 'Payout Düzenle' : 'Payout Ekle'} onClose={onCancel} />
      <div className="dlg-body grid grid-cols-2 gap-x-4 gap-y-5 content-start">
        <label>
          <span className={label}>Eline Geçen ($)</span>
          {/* Telefonda klavye kendiliğinden açılmaz */}
          <input ref={amountRef} autoFocus={!coarse()} className="field" type="number" inputMode="decimal" min="0" step="any" placeholder="0" value={draft.amount} onChange={(e) => setDraft({ amount: e.target.value })} />
        </label>
        <div>
          <span className={label}>Tarih</span>
          <TurkishDatePicker value={draft.date} onChange={(v) => v && setDraft({ date: v })} className="w-full" />
        </div>
        <div className="col-span-2">
          <label>
            <span className={label}>Firma</span>
            <input className="field" list="payout-firms" placeholder="Ör. FTMO" value={draft.firm} onChange={(e) => setDraft({ firm: e.target.value })} />
            <datalist id="payout-firms">
              {firms.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
          </label>
          {/* Daha önce girilen firmalar tek dokunuşla */}
          {firms.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {firms.slice(0, 5).map((f) => (
                <button key={f} type="button" aria-pressed={draft.firm.trim().toLowerCase() === f.toLowerCase()} onClick={() => setDraft({ firm: f })} className="chip">{f}</button>
              ))}
            </div>
          )}
        </div>
        <label className="col-span-2">
          <span className={label}>Not</span>
          <input className="field" placeholder="İstersen" value={draft.note} onChange={(e) => setDraft({ note: e.target.value })} />
        </label>
      </div>
      <div className="dlg-foot justify-end!">
        <button type="button" onClick={onCancel} className="btn-secondary h-11 max-sm:hidden">Vazgeç</button>
        <button type="submit" className="btn-primary h-11 px-6 max-sm:flex-1"><Check size={17} /> Kaydet</button>
      </div>
    </form>
  );
}

/* ---------- özet: toplam ve yılın çeyrekleri ---------- */
const QUARTER_MONTHS = ['Oca–Mar', 'Nis–Haz', 'Tem–Eyl', 'Eki–Ara'];

function PayoutSummary({ payouts, total, count, years, defaultYear }: { payouts: Payout[]; total: number; count: number; years: string[]; defaultYear: string }) {
  const [year, setYear] = useState(defaultYear);
  const today = trToday();
  const r: YearRhythm = useMemo(() => yearRhythm(payouts, year, today), [payouts, year, today]);
  const max = Math.max(...r.quarters.map((q: QuarterRow) => q.total), 0);
  return (
    <section className="card grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] overflow-hidden" aria-label="Payout Özeti">
      <div className="card-body">
        <p className="text-sm text-zinc-400">Toplam Payout</p>
        <p className="mt-0.5 text-4xl font-semibold text-emerald-400"><AnimatedNumber value={total} format={money} /></p>
        <p className="mt-3 text-label text-zinc-500">{count} Payout, Ortalama {money(total / count)}</p>
      </div>
      <div className="card-body border-t lg:border-t-0 lg:border-l border-zinc-800 flex flex-col gap-5">
        <div className="flex items-start justify-between gap-4 min-h-9">
          <p className="text-sm text-zinc-400">
            {year}: <b className="font-semibold text-zinc-100">{money(r.total)}</b>
            {r.monthlyAvg !== null && <span className="block text-label text-zinc-500">Ayda Ortalama {money(r.monthlyAvg)}</span>}
          </p>
          {years.length > 1 && <Segmented label="Yıl" value={year} onChange={setYear} options={years.map((y) => ({ value: y, label: y }))} itemClassName="h-8" />}
        </div>
        <div className="grid grid-cols-4 gap-3 sm:gap-5">
          {r.quarters.map((q: QuarterRow) => (
            <div key={q.q} className="min-w-0">
              <span className="block h-1.5 rounded-full bg-zinc-800 overflow-hidden" aria-hidden>
                <span className="bar-grow block h-full rounded-full bg-emerald-400/80" style={{ width: `${max > 0 ? (q.total / max) * 100 : 0}%` }} />
              </span>
              <span className={`block mt-2 text-sm font-medium truncate ${q.total ? 'text-zinc-100' : 'text-zinc-600'}`}>{q.months ? money(q.total) : '—'}</span>
              <span className="block text-label text-zinc-500 truncate">{QUARTER_MONTHS[q.q - 1]}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------- satır ---------- */
function PayoutRow({ p, amount, onEdit, onDelete }: { p: Payout; amount: string; onEdit: (p: Payout) => void; onDelete: (p: Payout) => void }) {
  return (
    <div>
      <div className="flex items-center gap-4 sm:gap-6 card-x min-h-15 py-2.5 min-w-0 border-t border-zinc-800/80">
        <span className="hidden sm:block w-24 shrink-0 text-sm text-zinc-400 tabular-nums">{fmtDate(p.date)}</span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium text-zinc-100 truncate">{p.firm}</span>
          {/* Telefonda tarih firmanın altında: firma adı kesilmez */}
          <span className="sm:hidden block text-label text-zinc-500">{fmtDate(p.date)}{p.note ? `, ${p.note}` : ''}</span>
          {p.note && <span className="hidden sm:block text-label text-zinc-500 truncate">{p.note}</span>}
        </span>
        <span className="shrink-0 text-base font-semibold text-emerald-400 tabular-nums">{amount}</span>
        <span className="shrink-0 flex items-center -mr-2">
          <button type="button" aria-label="Düzenle" onClick={() => onEdit(p)} className="btn-icon"><Pencil size={15} /></button>
          <button type="button" aria-label="Sil" onClick={() => onDelete(p)} className="btn-icon hover:text-rose-300!"><Trash2 size={15} /></button>
        </span>
      </div>
    </div>
  );
}

/* ---------- sayfa ---------- */
const NO_TRADES: Trade[] = [];

export function PropView({ payouts, onChange, trades = NO_TRADES, scopeName }: PropViewProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const payoutsRef = useRef(payouts);
  payoutsRef.current = payouts;
  // Pencere kapanırken yazılanlar yerinde durur
  const lastDraft = useRef<Draft | null>(null);
  if (draft) lastDraft.current = draft;
  const formDraft = draft ?? lastDraft.current;

  const sorted = useMemo(() => sortPayouts(payouts), [payouts]);
  const summary = useMemo(() => summarizePayouts(payouts), [payouts]);
  const firms = useMemo(() => summary.byFirm.map((g) => g.key), [summary]);
  const thisYear = trToday().slice(0, 4);
  const lines = useMemo<PayoutLine[]>(() => {
    const many = summary.byYear.length > 1;
    const out: PayoutLine[] = [];
    let year = '';
    sorted.forEach((p) => {
      const y = p.date.slice(0, 4);
      if (many && y !== year) {
        const g = summary.byYear.find((x: PayoutGroup) => x.key === y);
        out.push({ key: `y-${y}`, year: y, count: g?.count || 0, total: g?.total || 0 });
      }
      year = y;
      out.push({ key: p.id, payout: p });
    });
    return out;
  }, [sorted, summary]);
  const rows = useExitList(lines, (x) => x.key);
  const rowMoney = useMemo(() => moneyIn(payouts), [payouts]);

  const startAdd = () => setDraft(emptyDraft(sorted[0]?.firm || ''));
  const startEdit = (p: Payout) => setDraft({ id: p.id, date: p.date, amount: String(p.amount), firm: p.firm, note: p.note || '' });

  const save = () => {
    if (!draft) return;
    const amount = Number(draft.amount);
    const firm = titleCase(draft.firm.trim());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) return toast.error('Tarih Seç');
    if (!(amount > 0)) return toast.error('Eline Geçen Tutarı Gir');
    if (!firm) return toast.error('Firmayı Yaz');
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
    toast.success(prev ? 'Payout Güncellendi' : `${firm} ${money(amount)} Kaydedildi`);
    setDraft(null);
  };

  // Hemen silinir, satır yumuşakça kapanır; alttaki çubuktan geri alınır (işlem ve notlardaki gibi)
  const remove = (p: Payout) => {
    if (draft?.id === p.id) setDraft(null);
    onChange(payoutsRef.current.filter((x) => x.id !== p.id));
    offerUndo(<><span className="font-semibold text-zinc-100">{p.firm} {money(p.amount)}</span> Silindi</>, () => onChange([p, ...payoutsRef.current.filter((x) => x.id !== p.id)]));
  };

  return (
    <div className="stack">
      <Collapse open={summary.count > 0} gap="var(--page-gap)">
        <PayoutSummary
          payouts={payouts}
          total={summary.total}
          count={summary.count}
          years={[...new Set<string>([thisYear, ...summary.byYear.map((g: PayoutGroup) => g.key)])].sort().reverse().slice(0, 4)}
          defaultYear={thisYear}
        />
      </Collapse>

      <section className="card overflow-hidden" aria-label="Payout'lar">
        <div className="card-head">
          <h3 className="heading-1">Payout'lar</h3>
          {sorted.length > 0 && <button type="button" onClick={startAdd} className="btn-secondary"><Plus size={16} /> Payout Ekle</button>}
        </div>
        <Collapse open={rows.length === 0}>
          <EmptyState icon={<Wallet size={22} />} title="Henüz Payout Yok" className="border-t border-zinc-800" action={<button type="button" onClick={startAdd} className="btn-primary"><Plus size={17} /> Payout Ekle</button>}>
            Aldığın her payout'u tarih, tutar ve firmayla kaydet. Toplamlar burada birikir.
          </EmptyState>
        </Collapse>

        <ul>
          {rows.map((x) => (
            <li key={x.key} {...rowMotion(x)}>
              {'payout' in x.item ? (
                <PayoutRow p={x.item.payout} amount={rowMoney(x.item.payout.amount)} onEdit={startEdit} onDelete={remove} />
              ) : (
                <div>
                  <p className="flex items-baseline justify-between card-x pt-5 pb-2.5 border-t border-zinc-800 text-label text-zinc-500">
                    <span className="text-zinc-300">{x.item.year}</span>
                    <span>{x.item.count} Payout, {money(x.item.total)}</span>
                  </p>
                </div>
              )}
            </li>
          ))}
        </ul>

        {/* Birden fazla firma varsa: hangi firmadan ne kadar */}
        {summary.byFirm.length > 1 && (
          <p className="card-x py-4 border-t border-zinc-800 flex flex-wrap gap-x-6 gap-y-1 text-label text-zinc-500">
            {summary.byFirm.map((g) => (
              <span key={g.key}>{g.key} <span className="text-zinc-300">{money(g.total)}</span></span>
            ))}
          </p>
        )}
      </section>

      <ChallengeSimulator trades={trades} scopeName={scopeName} />

      <Dialog open={!!draft} onClose={() => setDraft(null)} label={formDraft?.id ? 'Payout Düzenle' : 'Payout Ekle'} width="sm:max-w-md">
        {formDraft && <PayoutForm draft={formDraft} setDraft={(p) => setDraft((d) => (d ? { ...d, ...p } : d))} firms={firms} onSave={save} onCancel={() => setDraft(null)} />}
      </Dialog>
    </div>
  );
}

export default PropView;
