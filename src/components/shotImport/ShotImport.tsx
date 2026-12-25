import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Check, ImageUp, RotateCw, ScanText } from 'lucide-react';
import type { AccountCategory, Trade } from '../../types';
import { fillPatch, guessR, toDrafts, unknownPairs, type ShotDraft } from '../../lib/shotImport';
import { checkShots, wakeServer } from '../../lib/shotMatch';
import { priceText } from '../../lib/market/sources';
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
 * Ekran görüntüsünden kayıt (MT5, Atlas, The5ers ve işlem geçmişini tablo olarak gösteren öteki platformlar): görüntülerdeki işlemler
 * okunur, listelenir ve birlikte kaydedilir. Elle seçilen yalnızca İşlem Tipi'dir; stop yazmayan ekranda kazancın kaç R olduğu da satırda yazılır. İki hesapta
 * açılan aynı işlem tek satırdır. Journal'da zaten olan işlem yeniden eklenmez; saati ve fiyatları eksikse tamamlanır (grafiği ve
 * analizleri bununla çıkar), saati elle yanlış yazılmışa benziyorsa işaretlenince düzeltilir.
 */
interface ShotImportProps {
  open: boolean;
  onClose: () => void;
  /** Paylaşılan, yapıştırılan ya da seçilen görüntüler; sırayla okunur */
  files: Blob[] | null;
  /** Kayıtlı işlemleri tamamlamak için açıldı: önce onlar gelir, yeni işlemler kendiliğinden seçilmez */
  complete?: boolean;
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

/** 'match': okunan işlemler gerçek fiyatla sınanıyor */
type Step = ReadStep | 'match';

const DAY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', weekday: 'short' });
const dayText = (ts: number) => {
  const parts = DAY.formatToParts(nyWallDate(ts));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')} ${get('month')} ${get('weekday')}`;
};

export default function ShotImport({ open, onClose, files, complete = false, onPick, trades, assets, trendTypes, defaultAccountKind = null, onSave, onEdit }: ShotImportProps) {
  const [result, setResult] = useState<ShotResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [progress, setProgress] = useState<{ p: number; step: Step }>({ p: 0, step: 'read' });
  const [round, setRound] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  /** Okunan görüntünün sırası */
  const [at, setAt] = useState(0);
  /** Varsayılan seçimi değiştirilen satırlar */
  const [flipped, setFlipped] = useState<Set<string>>(new Set());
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
    setFlipped(new Set());
    setOwn({});
    setTyped({});
    setTried(false);
    (async () => {
      wakeServer();
      const reads: ShotResult[] = [];
      for (const [i, file] of files.entries()) {
        if (src) URL.revokeObjectURL(src);
        src = URL.createObjectURL(file);
        if (!live) return;
        setUrl(src);
        setAt(i);
        const read = await readShot(file, (p, step) => live && setProgress((old) => {
          const whole = step === 'load' ? p : (i + p) / files.length;
          return { step, p: old.step === step ? Math.max(old.p, whole) : whole };
        }));
        if (!live) return;
        reads.push(read);
      }
      if (reads.some((r) => r.tables || r.positions.length)) setProgress((old) => ({ ...old, step: 'match' }));
      const checked = await checkShots(reads);
      if (live) setResult(checked);
    })().catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [open, files, round]);

  const drafts = useMemo(() => (result ? toDrafts(result.positions, trades, assets) : []), [result, trades, assets]);
  const unread = result ? result.lost.length + unknownPairs(result.positions) : 0;
  const due = drafts.filter((d) => fillPatch(d));
  const fresh = drafts.filter((d) => !d.existing && !fillPatch(d));
  const known = drafts.filter((d) => d.existing && !fillPatch(d));
  // Kontrol edilmesi gereken satır kendiliğinden kaydedilmez
  const preset = (d: ShotDraft) => !d.suspect && !d.similar && (!!d.existing || !(complete && due.length > 0));
  const isOn = (d: ShotDraft) => preset(d) !== flipped.has(d.key);
  const picked = fresh.filter(isOn);
  const patches = due.filter(isOn).flatMap((d) => fillPatch(d) ?? []);
  const typeOf = (d: ShotDraft) => own[d.key] ?? type;
  /** Satırdaki sonuç yazısı (işaretsiz): elle yazılan, yoksa öneri */
  const typedOf = (d: ShotDraft) => { const g = guessR(d); return typed[d.key] ?? (g === null ? '' : String(Math.abs(g))); };
  const rOf = (d: ShotDraft): number | null => {
    const saved = d.existing ?? (fillPatch(d) ? d.similar : null);
    if (saved) return saved.rr;
    if (d.r !== null) return d.r;
    const v = parseFloat(typedOf(d).replace(',', '.'));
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

  const toggle = (key: string) => setFlipped((s) => {
    const next = new Set(s);
    if (!next.delete(key)) next.add(key);
    return next;
  });
  const pickAll = (on: boolean) => setFlipped((s) => {
    const next = new Set(s);
    for (const d of fresh) if (preset(d) === on) next.delete(d.key); else next.add(d.key);
    return next;
  });
  const save = () => {
    if (picked.length && missing.length) return setTried(true);
    onSave(picked.map(record), patches);
  };

  const list = (rows: ShotDraft[]) => (
    <ul className="mt-3 -mx-(--card-x) border-y border-zinc-800 divide-y divide-zinc-800/80">
      {rows.map((d) => (
        <Row
          key={d.key}
          d={d}
          on={isOn(d)}
          type={typeOf(d)}
          r={rOf(d)}
          typed={typedOf(d)}
          wanted={tried && isOn(d) && rOf(d) === null}
          onR={(v) => setTyped((o) => ({ ...o, [d.key]: v }))}
          onToggle={() => toggle(d.key)}
          onType={() => setOwn((o) => ({ ...o, [d.key]: trendTypes[(trendTypes.indexOf(typeOf(d)) + 1) % trendTypes.length] }))}
          onOpen={() => onEdit(record({ ...d, similar: null }))}
        />
      ))}
    </ul>
  );
  const missed = unread > 0 && <p className="mt-1 text-sm text-amber-300">{unread} Satır Okunamadı, Elle Ekle</p>;
  const completing = due.length > 0 && (
    <section className="not-first:mt-7">
      <h3 className="text-lg font-semibold text-zinc-50">{due.length} Kayıtlı İşlem Tamamlanacak</h3>
      <p className="mt-0.5 text-sm text-zinc-400">Giriş saatleri ve fiyatları eklenir, grafikleri kendiliğinden çizilir.</p>
      {list(due)}
    </section>
  );
  const adding = fresh.length > 0 && (
    <section className="not-first:mt-7">
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="text-lg font-semibold text-zinc-50">{fresh.length} Yeni İşlem</h3>
        {fresh.length > 1 && <button type="button" onClick={() => pickAll(!picked.length)} className="relative text-sm font-medium text-blue-300 hover:text-blue-200 transition-ui cursor-pointer after:absolute after:-inset-3">{picked.length ? 'Seçimi Kaldır' : 'Hepsini Seç'}</button>}
      </div>
      {missed}
      <div inert={!picked.length} className={`mt-4 grid gap-4 transition-opacity duration-200 ${picked.length ? '' : 'opacity-40'}`}>
        <Pick label="Hesap" error={tried && !kind}>
          <Segmented<AccountCategory> label="Hesap" value={kind} onChange={setKind} className={tried && !kind ? 'border-rose-400/70!' : ''} options={[{ value: 'PROP', label: 'Prop' }, { value: 'DEMO', label: 'Demo' }]} />
        </Pick>
        <Pick label="İşlem Tipi" error={tried && missing.includes('İşlem Tipi')}>
          <Segmented lang="en" label="İşlem Tipi" value={type} onChange={(v) => { setType(v); setOwn({}); }} className={tried && missing.includes('İşlem Tipi') ? 'border-rose-400/70!' : ''} options={trendTypes.map((v) => ({ value: v, label: v }))} />
        </Pick>
      </div>
      {list(fresh)}
    </section>
  );

  const reading = !result && !failed;
  const empty = failed || (result !== null && drafts.length === 0);

  return (
    <Dialog open={open} onClose={onClose} label="İşlem Geçmişi" width="sm:max-w-md" panelClass="max-sm:h-full" layer={2600}>
      <DialogHead title="İşlem Geçmişi" onClose={onClose} />
      {reading ? (
        <Reading url={url} {...progress} count={files && files.length > 1 ? `${at + 1} / ${files.length}` : ''} />
      ) : empty ? (
        <div className="dlg-body grid place-items-center">
          <EmptyState
            icon={<ScanText size={22} />}
            title={failed ? 'Görüntü Okunamadı' : result?.unmatched ? 'Saat Dilimi Bulunamadı' : 'İşlem Bulunamadı'}
            action={failed
              ? <button type="button" onClick={() => setRound((n) => n + 1)} className="btn-primary"><RotateCw size={16} /> Yeniden Dene</button>
              : <button type="button" onClick={onPick} className="btn-primary"><ImageUp size={17} /> Başka Görüntü Seç</button>}
          >
            {failed ? 'Okuyucu inmedi, görüntü açılmadı ya da fiyat kaynağı yanıt vermedi. Bağlantını kontrol edip yeniden dene.' : result?.unmatched ? 'Satırlar okundu ama saatleri fiyatla eşleşmedi. Görüntüde birkaç işlem daha görünürse bulunur.' : 'İşlem geçmişin açıkken ekran görüntüsü al. Parite, yön, giriş ve çıkış fiyatı ile açılış ve kapanış saati görünmeli.'}
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="dlg-body pane-content-in custom-scrollbar">
            {!fresh.length && missed}
            {complete ? <>{completing}{adding}</> : <>{adding}{completing}</>}
            {known.length > 0 && (
              <section className="not-first:mt-7">
                <h3 className={fresh.length + due.length ? 'text-sm text-zinc-400' : 'text-lg font-semibold text-zinc-50'}>{fresh.length + due.length ? `${known.length} İşlem Zaten Kayıtlı` : 'Hepsi Zaten Kayıtlı'}</h3>
                {list(known)}
              </section>
            )}
          </div>
          <div className="dlg-foot flex-col items-stretch!">
            {tried && picked.length > 0 && missing.length > 0 && <p role="alert" className="text-sm text-rose-300">Eksik: {missing.join(', ')}</p>}
            {fresh.length || due.length ? (
              <button type="button" onClick={save} disabled={!picked.length && !patches.length} className="btn-primary h-12 text-base">
                <Check size={18} /> {saveText(picked.length, patches.length, !fresh.length)}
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

/** Kaydet düğmesinin yazısı: yeni işlemler, tamamlanacaklar ya da ikisi birden */
const saveText = (added: number, completed: number, onlyKnown: boolean): string =>
  added && completed ? `${added} İşlemi Kaydet, ${completed} İşlemi Tamamla` : completed ? `${completed} İşlemi Tamamla` : added > 1 ? `${added} İşlemi Kaydet` : onlyKnown ? 'İşlemi Tamamla' : 'İşlemi Kaydet';

const Pick = ({ label, error, children }: { label: string; error: boolean; children: React.ReactNode }) => (
  <div className="grid grid-cols-[5.25rem_minmax(0,1fr)] items-center gap-3">
    <span className={`text-sm ${error ? 'text-rose-300' : 'text-zinc-400'}`}>{label}</span>
    {children}
  </div>
);

/** Okunurken: görüntünün kendisi, üzerinden geçen yumuşak bir ışık ve ince ilerleme çizgisi */
function Reading({ url, p, step, count }: { url: string | null; p: number; step: Step; count: string }) {
  return (
    <div className="dlg-body flex flex-col items-center justify-center gap-6" aria-live="polite">
      <div className="shot-frame relative overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
        {url && <img src={url} alt="" className="block max-h-[52dvh] w-auto max-w-full opacity-60" />}
        <span className="shot-beam" aria-hidden />
      </div>
      <div className="w-44">
        <p className="text-center text-sm text-zinc-300 tabular-nums">{step === 'load' ? 'Okuyucu İniyor' : step === 'match' ? 'Fiyatla Eşleniyor' : `Okunuyor ${count}`}</p>
        <span className="mt-2.5 block h-1 rounded-full bg-zinc-800 overflow-hidden" aria-hidden>
          <span key={step === 'load' ? 'load' : 'read'} className="block h-full rounded-full bg-blue-400 origin-left transition-transform duration-300" style={{ transform: `scaleX(${p})` }} />
        </span>
        <p className={`mt-2.5 text-center text-label text-zinc-500 ${step === 'load' ? '' : 'invisible'}`}>Yalnızca İlk Seferde</p>
      </div>
    </div>
  );
}

/** Kaydetmeden önce bakılacaklar */
const warnings = (d: ShotDraft): string[] => [
  ...(d.similar ? [fillPatch(d) ? `Kayıttaki Saat ${d.similar.entryNy}, Seçersen Düzeltilir` : `Aynı Gün Benzeri Kayıtlı, Saati ${d.similar.entryNy}`] : []),
  ...(d.suspect ? [`${d.suspect === 'price' ? 'O Saatte Bu Fiyat Yok' : 'Kontrol Et'}: ${([['Giriş', d.fill.entry], ['Çıkış', d.fill.exit], ['Stop', d.suspect === 'read' ? d.fill.stop : null]] as const).flatMap(([name, v]) => (v ? [`${name} ${priceText(d.trade.asset, v)}`] : [])).join(', ')}`] : []),
  ...(!d.trade.entryNy ? ['Giriş Saati Yok, Ayrıntısını Açıp Yeniden Al'] : []),
];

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
  const patch = !!fillPatch(d);
  const known = !!d.existing && !patch;
  const name = `${t.asset} ${t.type === 'LONG' ? 'Long' : 'Short'}`;
  const lost = signOf(d) < 0;
  const flat = !Number(typed.replace(',', '.'));
  /** Kayıtlı sonuç ekrandakinden farklı: yanlış işlemle eşleşmiş olabilir */
  const differs = patch && d.r !== null && r !== null && Math.abs(d.r - r) > 0.3;
  return (
    <li className={`flex items-center pr-(--card-x) transition-opacity duration-200 ${known ? 'opacity-55 pl-(--card-x)' : 'pl-[calc(var(--card-x)-0.7rem)]'} ${known || on ? '' : d.suspect || d.similar ? 'opacity-75' : 'opacity-45'}`}>
      {!known && (
        <button type="button" role="checkbox" aria-checked={on} aria-label={`${name} ${patch ? 'Tamamlansın' : 'Kaydedilsin'}`} onClick={onToggle} className="grid place-items-center w-11 h-14 shrink-0 cursor-pointer">
          <span className={`grid place-items-center w-[1.35rem] h-[1.35rem] rounded-md border transition-ui ${on ? 'border-blue-400/70 bg-blue-500 text-white' : 'border-zinc-600 text-transparent'}`}><Check size={14} strokeWidth={3} /></span>
        </button>
      )}
      <div className="flex-1 min-w-0 grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-0.5 py-3">
        <button type="button" disabled={!!d.existing} onClick={onOpen} aria-label={`${name} Formda Aç`} className="flex items-baseline gap-2.5 min-w-0 text-left">
          <b className="text-base font-semibold text-zinc-100">{t.asset}</b>
          <span className="text-sm"><Direction type={t.type} /></span>
        </button>
        {d.r === null && !d.existing && !patch ? (
          <label className={`relative flex items-baseline justify-end gap-0.5 min-w-16 border-b text-lg font-semibold leading-none tabular-nums transition-ui after:absolute after:-inset-x-2 after:-inset-y-3 ${wanted ? 'border-rose-400/70' : 'border-zinc-700 focus-within:border-blue-400/70'} ${flat ? 'text-zinc-500' : lost ? 'text-rose-300' : 'text-emerald-300'}`}>
            {!(typed && flat) && <span aria-hidden>{lost ? '-' : '+'}</span>}
            <input type="text" inputMode="decimal" value={typed} placeholder="0.0" aria-label={`${name} Sonuç, R`} onChange={(e) => onR(e.target.value.replace(/[^0-9.,]/g, '').slice(0, 5))} style={{ width: `${typed.length || 3}ch` }} className="min-h-0! bg-transparent text-right outline-none py-0.5 placeholder:text-zinc-600" />
            <span aria-hidden>R</span>
          </label>
        ) : (
          <b className={`text-lg font-semibold leading-none text-right tabular-nums ${rTone(r)}`}>{rText(r)}</b>
        )}
        <span className="text-label text-zinc-400 tabular-nums">{dayText(t.createdAt)} {t.entryNy}{d.count > 1 ? `, ${d.count} Pozisyon` : ''}</span>
        {d.existing || patch ? (
          <span className="text-label text-zinc-400 tabular-nums">{differs ? `Platformda ${rText(d.r)}` : ''}</span>
        ) : type ? (
          <button type="button" onClick={onType} aria-label={`İşlem Tipi: ${type}, Değiştir`} className="relative inline-flex items-center gap-1.5 text-label text-zinc-300 cursor-pointer after:absolute after:-inset-2.5"><span lang="en">{type}</span> <ArrowLeftRight size={12} className="text-zinc-500" /></button>
        ) : <span />}
        {(known ? [] : warnings(d)).map((text) => <span key={text} className="col-span-2 text-label text-amber-300 tabular-nums">{text}</span>)}
      </div>
    </li>
  );
}
