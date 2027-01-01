import React, { useEffect, useMemo, useState } from 'react';
import { Check, ImageUp, RotateCw, ScanText } from 'lucide-react';
import type { AccountCategory, Trade } from '../../types';
import { ACCOUNT_KIND_LABELS } from '../../constants/constants';
import { fillPatch, guessR, isAdded, needsLook, recordedHalf, recordOf, scopedDrafts, signOf, toDrafts, unknownPairs, type Seen, type ShotDraft } from '../../lib/shotImport';
import { checkShots, wakeServer, type ShotsRead } from '../../lib/shotMatch';
import { priceText } from '../../lib/market/sources';
import { knownNet, unseenCost } from '../../lib/shotMoney';
import { sameLots, samePrice, slipped } from '../../lib/samePosition';
import type { ShotResult } from '../../lib/shotText';
import { riskKnown } from '../../lib/stake';
import { roundR } from '../../lib/tradeModel';
import { readShot, type ReadStep } from '../../lib/shotReader';
import { nyWallDate } from '../../lib/tradingTime';
import { resultTone, rText } from '../../lib/tone';
import { Direction } from '../tradeList/TradeTable';
import { Dialog, DialogHead } from '../ui/Dialog';
import { Segmented } from '../ui/Segmented';
import { EmptyState } from '../ui/EmptyState';

/**
 * Ekran görüntüsünden kayıt (MT5, Atlas, The5ers ve işlem geçmişini tablo olarak gösteren öteki platformlar): görüntülerdeki işlemler
 * okunur, listelenir ve birlikte kaydedilir. İşlem Tipi kayıttan sonra fiyattan bulunur; stop yazmayan ekranda kazancın kaç R olduğu da
 * satırda yazılır. Sağlam satırlar seçili gelir, kontrol edilmesi gerekenler ayrı durur ve dokunulmadıkça kaydedilmez. Journal'da zaten olan
 * işlem yeniden eklenmez; eksiği varsa (saat, fiyat, stop) tamamlanır, saati elle yanlış yazılmışa benziyorsa işaretlenince düzeltilir.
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
  /** Yeni işlemlerin hesap türü; pencerede değiştirilebilir */
  defaultAccountKind?: AccountCategory | null;
  /** Üst çubukta seçili hesap türü: yalnızca kayıtlı işlemler tamamlanırken geçerlidir */
  scope?: AccountCategory | null;
  /** Yeni işlemler, kayıtlı işlemlere eklenecekler ve dokunulmayanların sayısı */
  onSave: (trades: Partial<Trade>[], patches: Partial<Trade>[], left: { known: number; review: number }) => void;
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

export default function ShotImport({ open, onClose, files, complete = false, onPick, trades, assets, defaultAccountKind = null, scope = null, onSave, onEdit }: ShotImportProps) {
  const [result, setResult] = useState<ShotsRead | null>(null);
  const [failed, setFailed] = useState(false);
  const [progress, setProgress] = useState<{ p: number; step: Step }>({ p: 0, step: 'read' });
  const [round, setRound] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  /** Okunan görüntünün sırası */
  const [at, setAt] = useState(0);
  /** Kullanıcının seçtiği ya da seçimini kaldırdığı satırlar; hesap türü değişip satır yeniden eşlense de durur */
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const [kind, setKind] = useState<AccountCategory | ''>(defaultAccountKind ?? '');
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
    setChosen({});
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
      if (reads.some((r) => r.tables || r.positions.length || r.legs)) setProgress((old) => ({ ...old, step: 'match' }));
      const checked = await checkShots(reads);
      if (live) setResult(checked);
    })().catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (src) URL.revokeObjectURL(src);
    };
  }, [open, files, round]);

  const { drafts, within } = useMemo(() => scopedDrafts((k) => (result ? toDrafts(result.positions, trades, assets, result.orders, k) : []), kind, scope), [result, trades, assets, kind, scope]);
  const due = drafts.filter((d) => fillPatch(d));
  // İki kez sayılan ama kendiliğinden düzeltilemeyen kayıt da incelenir
  const [ready, asked] = [due.filter((d) => !needsLook(d)), drafts.filter((d) => needsLook(d) && (fillPatch(d) || d.clash?.why === 'twice'))];
  const known = drafts.filter((d) => d.existing && !fillPatch(d) && !asked.includes(d));
  const added = drafts.filter(isAdded);
  // Kontrol edilmesi gereken satır kendiliğinden kaydedilmez
  const [fresh, review] = [added.filter((d) => !needsLook(d)), added.filter(needsLook)];
  // Kayıtlı işlemleri tamamlarken eşleşmeyen satır yeni işlem olarak eklenmez, istenirse seçilir
  const preset = (d: ShotDraft) => !needsLook(d) && (!!d.existing || !complete);
  const isOn = (d: ShotDraft) => chosen[d.key] ?? preset(d);
  const picked = added.filter(isOn);
  const patches = due.filter(isOn).flatMap((d) => fillPatch(d) ?? []);
  /** Satırdaki sonuç yazısı (işaretsiz): elle yazılan, yoksa öneri */
  const typedOf = (d: ShotDraft) => { const g = guessR(d); return typed[d.key] ?? (g === null ? '' : String(Math.abs(g))); };
  const rOf = (d: ShotDraft): number | null => {
    const patch = fillPatch(d);
    const saved = d.existing ?? (patch ? d.similar : null);
    if (saved) return patch?.rr ?? (d.inParts ? d.r : null) ?? saved.rr;
    if (d.r !== null) return d.r;
    const v = parseFloat(typedOf(d).replace(',', '.'));
    return Number.isFinite(v) ? roundR(signOf(d) * v) : null;
  };
  const missing = [
    !kind && 'Hesap',
    picked.some((d) => rOf(d) === null) && 'Sonuç',
  ].filter(Boolean) as string[];

  const record = (d: ShotDraft): Partial<Trade> => recordOf(d, rOf(d), kind, d.r === null && typed[d.key] !== undefined);

  const choose = (rows: readonly ShotDraft[], on: boolean) => setChosen((old) => ({ ...old, ...Object.fromEntries(rows.map((d) => [d.key, on])) }));
  const save = () => {
    if (picked.length && missing.length) return setTried(true);
    onSave(picked.map(record), patches, { known: known.length, review: [...review, ...asked].filter((d) => !isOn(d)).length });
  };

  const list = (rows: ShotDraft[]) => (
    <ul className="mt-3 -mx-(--card-x) border-y border-zinc-800 divide-y divide-zinc-800/80">
      {rows.map((d) => (
        <Row
          key={d.key}
          d={d}
          kind={within}
          on={isOn(d)}
          r={rOf(d)}
          typed={typedOf(d)}
          guessed={!d.existing && !fillPatch(d) && typed[d.key] === undefined && guessR(d) !== null}
          wanted={tried && isOn(d) && rOf(d) === null}
          onR={(v) => setTyped((o) => ({ ...o, [d.key]: v }))}
          onToggle={() => choose([d], !isOn(d))}
          onOpen={() => { const { id: _id, ...draft } = record({ ...d, similar: null }); onEdit(draft); }}
        />
      ))}
    </ul>
  );
  const missed = result && gaps(result, unknownPairs(result.positions), trades).map((text) => <p key={text} className="mt-1 text-sm text-amber-300">{text}</p>);
  const completing = ([[ready, 'Tamamlanacak', 'Eksik bilgileri eklenir, elle yazdıkların değişmez.'], [asked, 'İncelenecek', 'Seçmezsen değişmez.']] as const).map(([rows, what, text]) => rows.length > 0 && (
    <section key={what} className="not-first:mt-7">
      <h3 className="text-lg font-semibold text-zinc-50">{rows.length} Kayıtlı İşlem {what}</h3>
      <p className="mt-0.5 text-sm text-zinc-400">{text}</p>
      {list(rows)}
    </section>
  ));
  const adding = added.length > 0 && (
    <section className="not-first:mt-7">
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="text-lg font-semibold text-zinc-50">{fresh.length ? `${fresh.length} Yeni İşlem` : `${review.length} İşlem İncelenecek`}</h3>
        {fresh.length > 1 && <button type="button" onClick={() => choose(fresh, !picked.length)} className="relative text-sm font-medium text-blue-300 hover:text-blue-200 transition-ui cursor-pointer after:absolute after:-inset-3">{picked.length ? 'Seçimi Kaldır' : 'Hepsini Seç'}</button>}
      </div>
      {(complete || !fresh.length) && <p className="mt-0.5 text-sm text-zinc-400">{fresh.length ? 'Kayıtlı işlemlerinle eşleşmedi. Eklemek istediklerini seç.' : CHECK_FIRST}</p>}
      {missed}
      <div inert={!picked.length} className={`mt-4 grid gap-4 transition-opacity duration-200 ${picked.length ? '' : 'opacity-40'}`}>
        <Pick label="Hesap" error={tried && !kind}>
          <Segmented<AccountCategory> label="Hesap" value={kind} onChange={setKind} className={tried && !kind ? 'border-rose-400/70!' : ''} options={[{ value: 'PROP', label: 'Prop' }, { value: 'DEMO', label: 'Demo' }]} />
        </Pick>
      </div>
      {list(fresh.length ? fresh : review)}
    </section>
  );
  const checking = fresh.length > 0 && review.length > 0 && (
    <section className="mt-7">
      <h3 className="text-lg font-semibold text-zinc-50">{review.length} İşlem İncelenecek</h3>
      <p className="mt-0.5 text-sm text-zinc-400">{CHECK_FIRST}</p>
      {list(review)}
    </section>
  );

  const reading = !result && !failed;
  const nothing = emptyText(result);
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
            title={failed ? 'Görüntü Okunamadı' : nothing.title}
            action={failed
              ? <button type="button" onClick={() => setRound((n) => n + 1)} className="btn-primary"><RotateCw size={16} /> Yeniden Dene</button>
              : <button type="button" onClick={onPick} className="btn-primary"><ImageUp size={17} /> Başka Görüntü Seç</button>}
          >
            {failed ? 'Okuyucu inmedi, görüntü açılmadı ya da fiyat kaynağı yanıt vermedi. Bağlantını kontrol edip yeniden dene.' : nothing.text}
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="dlg-body pane-content-in custom-scrollbar">
            {!added.length && missed}
            {complete ? <>{completing}{adding}{checking}</> : <>{adding}{checking}{completing}</>}
            {known.length > 0 && (
              <section className="not-first:mt-7">
                <h3 className={added.length + due.length ? 'text-sm text-zinc-400' : 'text-lg font-semibold text-zinc-50'}>{added.length + due.length ? `${known.length} İşlem Zaten Kayıtlı` : 'Hepsi Zaten Kayıtlı'}</h3>
                {list(known)}
              </section>
            )}
          </div>
          <div className="dlg-foot flex-col items-stretch!">
            {tried && picked.length > 0 && missing.length > 0 && <p role="alert" className="text-sm text-rose-300">Eksik: {missing.join(', ')}</p>}
            {added.length || due.length ? (
              <button type="button" onClick={save} disabled={!picked.length && !patches.length} className="btn-primary h-12 text-base">
                <Check size={18} /> {saveText(picked.length, patches.length, !added.length)}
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

const CHECK_FIRST = 'Seçmezsen kaydedilmez. Adına dokununca formda düzeltilir.';

/** Görüntülerden çıkmayanlar: okunamayan ya da kesik satır (hangi görüntüde), girişi ya da kapanışı görünmeyen pozisyon */
function gaps({ lost, cut, open, orphans }: ShotsRead, unnamed: number, trades: readonly Trade[]): string[] {
  const half = cut.map((rows) => rows.filter((c) => !recordedHalf(c, trades)).length);
  const sum = (list: readonly number[]) => list.reduce((s, n) => s + n, 0);
  const place = (list: readonly number[]) => (list.length > 1 && list.filter(Boolean).length === 1 ? `${list.findIndex(Boolean) + 1}. Görüntüde ` : '');
  const total = sum(lost) + unnamed;
  return [
    ...(total ? [`${unnamed ? '' : place(lost)}${total} Satır Okunamadı, Elle Ekle`] : []),
    ...(sum(half) ? [`${place(half)}${sum(half)} Satır Kenarda Kesik, Tamamını Gösteren Görüntüyü de Seç`] : []),
    ...(orphans ? [`${orphans} Kapanışın Girişi Görünmüyor, Daha Eski Satırları da Seç`] : []),
    ...(open ? [`${open} Pozisyonun Kapanışı Görünmüyor, Kaydedilmez`] : []),
  ];
}
/** Hiçbir işlem çıkmadıysa neden */
function emptyText(r: ShotsRead | null): { title: string; text: string } {
  if (r?.unmatched) return { title: 'Saat Dilimi Bulunamadı', text: 'Satırlar okundu ama saatleri fiyatla eşleşmedi. Görüntüde birkaç işlem daha görünürse bulunur.' };
  if (r?.ordersOnly) return { title: 'Emirler İşlem Değildir', text: "Emirler sekmesinde kapanış ve sonuç yazmaz. MT5'te Geçmiş ekranının Pozisyonlar sekmesini al; ikisini birlikte seçersen ilk stop ve hedef de eklenir." };
  if (r?.orphans) return { title: 'Girişler Görünmüyor', text: "İşlemler sekmesinde giriş ve çıkış ayrı satırdadır. Daha eski satırların görüntüsünü de seç ya da Pozisyonlar sekmesini al." };
  if (r?.open) return { title: 'Pozisyon Kapanmamış', text: "Yalnızca tamamı kapanan pozisyon kaydedilir. Kapanınca MT5'te Geçmiş ekranının Pozisyonlar sekmesinde görünür." };
  if (r?.cut.some((rows) => rows.length)) return { title: 'Satır Kenarda Kesik', text: 'Satırın tamamı görünmüyor. Listeyi biraz kaydırıp görüntüyü yeniden al.' };
  return { title: 'İşlem Bulunamadı', text: 'İşlem geçmişin açıkken ekran görüntüsü al. Parite, yön, giriş ve çıkış fiyatı ile açılış ve kapanış saati görünmeli.' };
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

/** Aynı numaralı kaydın, satırın ya da emrin bu satırdan ayrılan bilgileri. Emrin fiyatı biraz kayabilir */
const differing = (x: Seen, { trade, fill }: ShotDraft, near = samePrice): string => [
  ...(x.entryNy !== trade.entryNy || dayText(x.createdAt) !== dayText(trade.createdAt) ? [`${dayText(x.createdAt)} ${x.entryNy ?? ''}`.trim()] : []),
  ...(!x.entry || near(x.entry, fill.entry) ? [] : [`Giriş ${priceText(trade.asset, x.entry)}`]),
  ...(!x.exit || near(x.exit, fill.exit) ? [] : [`Çıkış ${priceText(trade.asset, x.exit)}`]),
  ...(sameLots(x.lots, fill.lots) ? [] : [`${x.lots} Lot`]),
].join(', ');
/** Aynı numaralı emrin nesi çelişiyor, seçilirse ne olacağı ya da ne olduğu. Yalnızca stopu çelişiyorsa iki görüntü başka söylüyordur */
function orderText(x: Seen, d: ShotDraft): string {
  const [off, stop] = [differing(x, d, slipped), x.stop ? priceText(d.trade.asset, x.stop) : ''];
  if (x.ticket) return `Aynı Saniyede #${x.ticket} Numaralı Emir Var${d.odd ? ', İlk Stop Alınmadı' : stop && `, Seçersen Stop ${stop} Yazılır`}`;
  if (d.odd) return `${off ? `Aynı Numaralı Emirde ${off}` : 'Aynı Numaralı Emrin Stopu Kesin Değil'}, İlk Stop Alınmadı`;
  return off ? `Aynı Numaralı Emirde ${off}${stop && `, Stop ${stop}`}` : `Aynı Numaralı Emrin Stopu Kesin Değil, Seçersen ${stop} Yazılır`;
}
/** Kaydın kapanışları başka kayıtta da duruyor: seçilince yalnızca kalanı yazar; sonucu elle yazılmışsa ya da kalanı yoksa silinecek kayıt söylenir */
const twiceText = (d: ShotDraft, other: Seen): string => `İki Kez Sayılıyor: ${
  fillPatch(d) ? `${Number((d.existing!.fill!.lots! - d.fill.lots!).toFixed(2))} Lotu Ayrı Kayıtta, Seçersen Düzelir` : d.clash!.whole ? 'Kapanışları Ayrı Ayrı Kayıtlı, Bu Kaydı Sil' : `${other.lots} Lotluk Öteki Kaydı Sil`}`;
/** Hangi kayıtla, satırla ya da emirle, nesi çelişiyor; ne zaman seçilir */
function clashText(d: ShotDraft, kind: AccountCategory | ''): string {
  const { why, with: x } = d.clash!;
  const other = ACCOUNT_KIND_LABELS[kind === 'DEMO' ? 'PROP' : 'DEMO'];
  if (why === 'part') return `Bu Pozisyonun ${x.lots ? `${x.lots} Lotu` : 'Başka Kapanışı'} ${x.id ? 'Kayıtlı' : 'Listede'}, Ayrı Kapanışsa Seç`;
  if (why === 'pool') return d.existing ? `${other} Kaydı, Seçersen Tamamlanır` : `${other} Kayıtlarında Aynı Saatte İşlem Var, Hesap Doğruysa Seç`;
  if (why === 'first') return `Kayıttaki İlk Stop ${priceText(d.trade.asset, x.stop!)}, Emirde ${priceText(d.trade.asset, d.fill.first!.stop!)}`;
  if (why === 'order') return orderText(x, d);
  if (why === 'twice') return twiceText(d, x);
  return `Aynı Numaralı ${x.id ? 'Kayıtta' : 'Satırda'} ${differing(x, d) || 'Kapanış Saati Başka'}`;
}
/**
 * Net tutarın kaç R ettiği bilinmiyor: yeni satırda sonucu elle yazılır. Kayıtlı işlemin brüt tutarı eksikse onu Pozisyonlar ekranı söyler;
 * eksik değilse seçilen satır yalnızca ilk stopu ekler
 */
const netText = ({ trade, fill, existing }: ShotDraft): string => {
  if (unseenCost(fill)) return unseenText(fill);
  const net = `Net ${knownNet(fill)!.toFixed(2)} Dolar`;
  if (existing && fill.gross === undefined) return `${net} Fiyatla Tutmuyor, Pozisyonlar Görüntüsünü de Seç`;
  const move = (trade.type === 'LONG' ? 1 : -1) * (fill.exit - fill.entry);
  return `${net}, Fiyat ${move > 0 ? 'Kârda' : move < 0 ? 'Zararda' : 'Girişte'}: ${existing ? 'Sonucu Değişmez, İlk Stopu Eklenir' : 'Sonucunu Yaz'}`;
};
/** Hangi gider görünmüyor, ne yapmalı: biri yazıyorsa satır kesiktir, ikisi de yoksa ayrıntısı kapalıdır */
const UNSEEN = { swap: "Swap'ı Görünmüyor, Tamamını Gösteren Görüntüyü de Seç", fees: 'Komisyonu Görünmüyor, Tamamını Gösteren Görüntüyü de Seç', both: 'Giderleri Görünmüyor, Ayrıntısını Açıp Yeniden Al' };
const unseenText = (f: ShotDraft['fill']): string => UNSEEN[unseenCost(f) ?? 'both'];
/** Sonuç neden kesin değil: gider okunamadı, görüntülerde ya da kayıttakinden başka */
function costText({ fill, costs, existing, disputed }: ShotDraft): string {
  const off = (['swap', 'fees'] as const).filter((k) => existing?.fill?.[k] !== undefined && costs?.[k] !== undefined && existing.fill[k] !== costs[k]);
  if (off.length) return off.map((k) => `${k === 'swap' ? 'Swap' : 'Komisyon'} Kayıtta ${existing!.fill![k]!.toFixed(2)}, Görüntüde ${costs![k]!.toFixed(2)}`).join(', ');
  return disputed ? 'Giderini İki Görüntü Başka Yazıyor, Kontrol Et' : unseenText(fill);
}
/** Kaydetmeden önce bakılacaklar */
const warnings = (d: ShotDraft, kind: AccountCategory | ''): string[] => [
  ...(d.clash ? [clashText(d, kind)] : []),
  ...(d.odd ? [orderText(d.odd, d)] : []),
  ...(d.unlent && d.fill.first?.stop !== d.existing?.fill?.first?.stop ? [d.fill.first?.stop ? 'İlk Stopu Kendi Emrinden Yazılır' : 'İlk Stopu Aynı Numaralı Öteki İşlemin Emrindendi, Kaldırılır'] : []),
  ...(d.suspect === 'net' ? [netText(d)] : d.suspect === 'cost' ? [costText(d)] : d.suspect === 'time' ? ['Kapanışından Sonra Açılmış Görünüyor, Görüntüyü Yeniden Al'] : []),
  ...(d.similar ? [fillPatch(d) ? `Kayıttaki Saat ${d.similar.entryNy}, Seçersen Düzeltilir` : `Aynı Gün Benzeri Kayıtlı, Saati ${d.similar.entryNy}`] : []),
  ...(d.twin ? ['Aynı Anda Açılmış Başka Pozisyon Var, Öteki Hesaptaki Kopyasıysa Ekleme'] : []),
  ...(d.suspect === 'pair' ? ['Parite Tanınmadı, Formda Düzelt'] : d.suspect === 'price' || d.suspect === 'read' ? [`${d.suspect === 'price' ? 'O Saatte Bu Fiyat Yok' : 'Kontrol Et'}: ${([['Giriş', d.fill.entry], ['Çıkış', d.fill.exit], ['Stop', d.suspect === 'read' ? d.fill.stop : null]] as const).flatMap(([name, v]) => (v ? [`${name} ${priceText(d.trade.asset, v)}`] : [])).join(', ')}`] : []),
  ...(!d.trade.entryNy && d.suspect !== 'time' ? ['Giriş Saati Yok, Ayrıntısını Açıp Yeniden Al'] : []),
];

interface RowProps {
  d: ShotDraft;
  kind: AccountCategory | '';
  on: boolean;
  r: number | null;
  typed: string;
  /** Sonuç yazılmadı, öneri duruyor: ekranda stop yok */
  guessed: boolean;
  /** Kaydet'e basıldı ama sonuç yazılmadı */
  wanted: boolean;
  onR: (v: string) => void;
  onToggle: () => void;
  onOpen: () => void;
}

function Row({ d, kind, on, r, typed, guessed, wanted, onR, onToggle, onOpen }: RowProps) {
  const t = d.trade;
  const patch = fillPatch(d);
  const known = !!d.existing && !patch;
  const told = !known || d.clash?.why === 'twice';
  const name = `${t.asset} ${t.type === 'LONG' ? 'Long' : 'Short'}`;
  const lost = signOf(d) < 0;
  const flat = !Number(typed.replace(',', '.'));
  /** Kayıtlı sonuç ekrandakinden farklı: yanlış işlemle eşleşmiş olabilir */
  const differs = patch && d.r !== null && r !== null && Math.abs(d.r - r) > 0.3;
  const note = patch?.rr !== undefined ? `Kayıtta ${rText(d.existing?.rr ?? null)}` : differs ? `Platformda ${rText(d.r)}` : guessed ? 'Tahmini' : d.r === null && !d.existing && !patch && !riskKnown({ type: t.type, fill: d.fill }) ? 'Stop Bilinmiyor' : '';
  return (
    <li className={`flex items-center pr-(--card-x) transition-opacity duration-200 ${told ? '' : 'opacity-55'} ${known ? 'pl-(--card-x)' : 'pl-[calc(var(--card-x)-0.7rem)]'} ${known || on ? '' : needsLook(d) ? 'opacity-75' : 'opacity-45'}`}>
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
          <b className={`text-lg font-semibold leading-none text-right tabular-nums ${resultTone(r)}`}>{rText(r)}</b>
        )}
        <span className="text-label text-zinc-400 tabular-nums">{dayText(t.createdAt)} {t.entryNy}</span>
        <span className="text-label text-zinc-400 text-right tabular-nums">{note}</span>
        {(told ? warnings(d, kind) : []).map((text) => <span key={text} className="col-span-2 text-label text-amber-300 tabular-nums">{text}</span>)}
      </div>
    </li>
  );
}
