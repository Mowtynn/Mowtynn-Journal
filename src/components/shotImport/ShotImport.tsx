import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Check, ImageUp, RotateCw, ScanText } from 'lucide-react';
import type { AccountCategory, Trade } from '../../types';
import { fillPatch, toDrafts, unknownPairs, type ShotDraft } from '../../lib/shotImport';
import type { ShotResult } from '../../lib/shotText';
import { roundR, statusOfR } from '../../lib/tradeModel';
import { readShot, type ReadStep } from '../../lib/shotReader';
import { nyWallDate } from '../../lib/tradingTime';
import { rText, rTone } from '../../lib/tone';
import { Direction } from '../tradeList/TradeTable';
import { Dialog, DialogHead } from '../ui/Dialog';
import { Segmented } from '../ui/Segmented';
import { EmptyState } from '../ui/EmptyState';

/**
 * Ekran görüntüsünden kayıt (telefonda MT5, bilgisayarda Atlas ve The5ers tablosu): görüntülerdeki işlemler okunur, listelenir ve
 * birlikte kaydedilir. Elle seçilen yalnızca İşlem Tipi'dir; stop yazmayan ekranda sonuç da satırda yazılır. Journal'da zaten olan işlem
 * yeniden eklenmez; saati ve fiyatları eksikse tamamlanır (grafiği ve analizleri bununla çıkar).
 */
interface ShotImportProps {
  open: boolean;
  onClose: () => void;
  /** Paylaşılan, yapıştırılan ya da seçilen görüntüler; sırayla okunur */
  files: Blob[] | null;
  onPick: () => void;
  trades: Trade[];
  assets: string[];
  trendTypes: string[];
  defaultAccountKind?: AccountCategory | null;
  /** Yeni işlemler ve kayıtlı işlemlere eklenecek saat / fiyatlar */
  onSave: (trades: Partial<Trade>[], patches: Partial<Trade>[]) => void;
  /** Tek işlemi formda aç: yanlış okunan alan orada düzeltilir */
  onEdit: (draft: Partial<Trade>) => void;
}

const DAY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', weekday: 'short' });
const dayText = (ts: number) => {
  const parts = DAY.formatToParts(nyWallDate(ts));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')} ${get('month')} ${get('weekday')}`;
};

export default function ShotImport({ open, onClose, files, onPick, trades, assets, trendTypes, defaultAccountKind = null, onSave, onEdit }: ShotImportProps) {
  const [result, setResult] = useState<ShotResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [progress, setProgress] = useState<{ p: number; step: ReadStep }>({ p: 0, step: 'read' });
  const [round, setRound] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  /** Okunan görüntünün sırası */
  const [at, setAt] = useState(0);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [kind, setKind] = useState<AccountCategory | ''>(defaultAccountKind ?? '');
  const [type, setType] = useState('');
  const [own, setOwn] = useState<Record<string, string>>({});
  /** Elle yazılan sonuç (işaretsiz): işaret işlemin kâr / zararından gelir */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);

  // Yeni görüntüler baştan okunur; okuma sürerken pencere kapanırsa sonuç yazılmaz
  useEffect(() => {
    if (!open || !files?.length) return;
    let live = true;
    let src = '';
    setResult(null);
    setFailed(false);
    setProgress({ p: 0, step: 'read' });
    setOff(new Set());
    setOwn({});
    setTyped({});
    setTried(false);
    (async () => {
      const all: ShotResult = { positions: [], skipped: 0 };
      for (const [i, file] of files.entries()) {
        if (src) URL.revokeObjectURL(src);
        src = URL.createObjectURL(file);
        if (!live) return;
        setUrl(src);
        setAt(i);
        const res = await readShot(file, (p, step) => live && setProgress((old) => {
          const whole = step === 'load' ? p : (i + p) / files.length;
          return { step, p: old.step === step ? Math.max(old.p, whole) : whole };
        }));
        all.positions.push(...res.positions);
        all.skipped += res.skipped;
      }
      if (live) setResult(all);
    })().catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [open, files, round]);

  const drafts = useMemo(() => (result ? toDrafts(result.positions, trades, assets) : []), [result, trades, assets]);
  const unread = result ? result.skipped + unknownPairs(result.positions) : 0;
  const fresh = drafts.filter((d) => !d.existing);
  const picked = fresh.filter((d) => !off.has(d.key));
  const patches = drafts.flatMap((d) => fillPatch(d) ?? []);
  const typeOf = (d: ShotDraft) => own[d.key] ?? type;
  const rOf = (d: ShotDraft): number | null => {
    if (d.r !== null) return d.r;
    const v = parseFloat((typed[d.key] ?? '').replace(',', '.'));
    return Number.isFinite(v) ? roundR(signOf(d) * v) : null;
  };
  const missing = [
    !kind && 'Hesap',
    picked.some((d) => !typeOf(d)) && 'İşlem Tipi',
    picked.some((d) => rOf(d) === null) && 'Sonuç',
  ].filter(Boolean) as string[];

  const record = (d: ShotDraft): Partial<Trade> => {
    const r = rOf(d);
    return {
      ...d.trade,
      ...(r === null ? {} : { rr: r, status: statusOfR(r) }),
      trend: typeOf(d) || undefined,
      prop: kind === 'PROP' ? true : undefined,
      accountCategory: kind === 'DEMO' ? 'DEMO' : undefined,
      fill: d.fill,
    } as Partial<Trade>;
  };

  const toggle = (key: string) => setOff((s) => {
    const next = new Set(s);
    if (!next.delete(key)) next.add(key);
    return next;
  });
  const save = () => {
    if (picked.length && missing.length) return setTried(true);
    onSave(picked.map(record), patches);
  };

  const reading = !result && !failed;
  const empty = failed || (result !== null && drafts.length === 0);

  return (
    <Dialog open={open} onClose={onClose} label="Görüntüden Kayıt" width="sm:max-w-md" panelClass="max-sm:h-full" layer={2600}>
      <DialogHead title="Görüntüden Kayıt" onClose={onClose} />
      {reading ? (
        <Reading url={url} {...progress} count={files && files.length > 1 ? `${at + 1} / ${files.length}` : ''} />
      ) : empty ? (
        <div className="dlg-body grid place-items-center">
          <EmptyState
            icon={<ScanText size={22} />}
            title={failed ? 'Görüntü Okunamadı' : 'İşlem Bulunamadı'}
            action={failed
              ? <button type="button" onClick={() => setRound((n) => n + 1)} className="btn-primary"><RotateCw size={16} /> Yeniden Dene</button>
              : <button type="button" onClick={onPick} className="btn-primary"><ImageUp size={17} /> Başka Görüntü Seç</button>}
          >
            {failed ? 'Okuyucu inmedi ya da görüntü açılmadı. Bağlantını kontrol edip yeniden dene.' : 'Telefonda MT5’in Geçmiş ekranı, bilgisayarda Atlas’ın Trade History ya da The5ers’ın Trades tablosu görünürken ekran görüntüsü al.'}
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="dlg-body pane-content-in custom-scrollbar">
            <p className="text-xl font-semibold text-zinc-50">{fresh.length ? `${fresh.length} Yeni İşlem` : 'Hepsi Zaten Kayıtlı'}</p>
            {fresh.length < drafts.length && fresh.length > 0 && <p className="text-sm text-zinc-400">{drafts.length - fresh.length} İşlem Zaten Kayıtlı</p>}
            {patches.length > 0 && <p className="mt-1 text-sm text-blue-300">{patches.length} Kayıtlı İşlemin Giriş Saati ve Fiyatları Tamamlanacak</p>}
            {unread > 0 && <p className="text-sm text-amber-300">{unread} Satır Okunamadı, Elle Ekle</p>}
            {fresh.length > 0 && (
              <div className="mt-5 grid gap-4">
                <Pick label="Hesap" error={tried && !kind}>
                  <Segmented<AccountCategory> label="Hesap" value={kind} onChange={setKind} className={tried && !kind ? 'border-rose-400/70!' : ''} options={[{ value: 'PROP', label: 'Prop' }, { value: 'DEMO', label: 'Demo' }]} />
                </Pick>
                <Pick label="İşlem Tipi" error={tried && missing.includes('İşlem Tipi')}>
                  <Segmented lang="en" label="İşlem Tipi" value={type} onChange={(v) => { setType(v); setOwn({}); }} className={tried && missing.includes('İşlem Tipi') ? 'border-rose-400/70!' : ''} options={trendTypes.map((v) => ({ value: v, label: v }))} />
                </Pick>
              </div>
            )}
            <ul className="mt-5 -mx-(--card-x) border-t border-zinc-800 divide-y divide-zinc-800/80">
              {drafts.map((d) => (
                <Row
                  key={d.key}
                  d={d}
                  on={!off.has(d.key)}
                  type={typeOf(d)}
                  r={rOf(d)}
                  typed={typed[d.key] ?? ''}
                  wanted={tried && !off.has(d.key) && rOf(d) === null}
                  onR={(v) => setTyped((o) => ({ ...o, [d.key]: v }))}
                  onToggle={() => toggle(d.key)}
                  onType={() => setOwn((o) => ({ ...o, [d.key]: trendTypes[(trendTypes.indexOf(typeOf(d)) + 1) % trendTypes.length] }))}
                  onOpen={() => onEdit(record(d))}
                />
              ))}
            </ul>
          </div>
          <div className="dlg-foot flex-col items-stretch!">
            {tried && missing.length > 0 && <p role="alert" className="text-sm text-rose-300">Eksik: {missing.join(', ')}</p>}
            {fresh.length || patches.length ? (
              <button type="button" onClick={save} disabled={!picked.length && !patches.length} className="btn-primary h-12 text-base">
                <Check size={18} /> {picked.length > 1 ? `${picked.length} İşlemi Kaydet` : picked.length ? 'İşlemi Kaydet' : `${patches.length} İşlemi Tamamla`}
              </button>
            ) : (
              <button type="button" onClick={onClose} className="btn-secondary h-12">Kapat</button>
            )}
          </div>
        </>
      )}
    </Dialog>
  );
}

const Pick = ({ label, error, children }: { label: string; error: boolean; children: React.ReactNode }) => (
  <div className="grid grid-cols-[5.25rem_minmax(0,1fr)] items-center gap-3">
    <span className={`text-sm ${error ? 'text-rose-300' : 'text-zinc-400'}`}>{label}</span>
    {children}
  </div>
);

/** Okunurken: görüntünün kendisi, üzerinden geçen yumuşak bir ışık ve ince ilerleme çizgisi */
function Reading({ url, p, step, count }: { url: string | null; p: number; step: ReadStep; count: string }) {
  return (
    <div className="dlg-body flex flex-col items-center justify-center gap-6" aria-live="polite">
      <div className="shot-frame relative overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
        {url && <img src={url} alt="" className="block max-h-[52dvh] w-auto max-w-full opacity-60" />}
        <span className="shot-beam" aria-hidden />
      </div>
      <div className="w-44">
        <p className="text-center text-sm text-zinc-300 tabular-nums">{step === 'load' ? 'Okuyucu İniyor' : `Okunuyor ${count}`}</p>
        <span className="mt-2.5 block h-1 rounded-full bg-zinc-800 overflow-hidden" aria-hidden>
          <span key={step} className="block h-full rounded-full bg-blue-400 origin-left transition-transform duration-300" style={{ transform: `scaleX(${p})` }} />
        </span>
        <p className={`mt-2.5 text-center text-label text-zinc-500 ${step === 'load' ? '' : 'invisible'}`}>Yalnızca İlk Seferde</p>
      </div>
    </div>
  );
}

/** Fiyat işlemin yönünde mi gitti */
const signOf = (d: ShotDraft) => ((d.trade.type === 'LONG' ? 1 : -1) * (d.fill.exit - d.fill.entry) < 0 ? -1 : 1);

interface RowProps {
  d: ShotDraft;
  on: boolean;
  type: string;
  r: number | null;
  typed: string;
  /** Kaydet'e basıldı ama sonuç yazılmadı */
  wanted: boolean;
  onR: (v: string) => void;
  onToggle: () => void;
  onType: () => void;
  onOpen: () => void;
}

function Row({ d, on, type, r, typed, wanted, onR, onToggle, onType, onOpen }: RowProps) {
  const t = d.trade;
  const known = !!d.existing;
  const name = `${t.asset} ${t.type === 'LONG' ? 'Long' : 'Short'}`;
  const lost = signOf(d) < 0;
  return (
    <li className={`flex items-center pr-(--card-x) ${known ? `${fillPatch(d) ? '' : 'opacity-55'} pl-(--card-x)` : 'pl-[calc(var(--card-x)-0.7rem)]'} ${!known && !on ? 'opacity-45' : ''}`}>
      {!known && (
        <button type="button" role="checkbox" aria-checked={on} aria-label={`${name} Kaydedilsin`} onClick={onToggle} className="grid place-items-center w-11 h-14 shrink-0 cursor-pointer">
          <span className={`grid place-items-center w-[1.35rem] h-[1.35rem] rounded-md border transition-ui ${on ? 'border-blue-400/70 bg-blue-500 text-white' : 'border-zinc-600 text-transparent'}`}><Check size={14} strokeWidth={3} /></span>
        </button>
      )}
      <div className="flex-1 min-w-0 grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 py-3">
        <button type="button" disabled={known} onClick={onOpen} aria-label={`${name} Formda Aç`} className="flex items-baseline gap-2.5 min-w-0 text-left">
          <b className="text-base font-semibold text-zinc-100">{t.asset}</b>
          <span className="text-sm"><Direction type={t.type} /></span>
        </button>
        {d.r === null && !known ? (
          <label className={`flex items-baseline justify-end gap-0.5 border-b text-lg font-semibold leading-none tabular-nums transition-ui ${wanted ? 'border-rose-400/70' : 'border-zinc-700 focus-within:border-blue-400/70'} ${typed ? (lost ? 'text-rose-300' : 'text-emerald-300') : 'text-zinc-500'}`}>
            <span aria-hidden>{lost ? '-' : '+'}</span>
            <input type="text" inputMode="decimal" value={typed} placeholder="0.0" aria-label={`${name} Sonuç, R`} onChange={(e) => onR(e.target.value.replace(/[^0-9.,]/g, '').slice(0, 5))} style={{ width: `${Math.max(3, typed.length)}ch` }} className="bg-transparent text-right outline-none py-0.5 placeholder:text-zinc-600" />
            <span aria-hidden>R</span>
          </label>
        ) : (
          <b className={`text-lg font-semibold leading-none text-right tabular-nums ${rTone(r)}`}>{rText(r)}</b>
        )}
        <span className="text-label text-zinc-400 tabular-nums">{dayText(t.createdAt)} {t.entryNy}</span>
        {known ? (
          <span className="text-label text-zinc-400">{fillPatch(d) ? 'Fiyatı Eklenecek' : 'Zaten Kayıtlı'}</span>
        ) : type ? (
          <button type="button" onClick={onType} aria-label={`İşlem Tipi: ${type}, Değiştir`} className="relative inline-flex items-center gap-1.5 text-label text-zinc-300 cursor-pointer after:absolute after:-inset-2.5"><span lang="en">{type}</span> <ArrowLeftRight size={12} className="text-zinc-500" /></button>
        ) : <span />}
        {d.suspect && !known && (
          <span className="col-span-2 text-label text-amber-300 tabular-nums">Kontrol Et: Giriş {d.fill.entry}, Çıkış {d.fill.exit}{d.fill.stop ? `, Stop ${d.fill.stop}` : ''}</span>
        )}
      </div>
    </li>
  );
}
