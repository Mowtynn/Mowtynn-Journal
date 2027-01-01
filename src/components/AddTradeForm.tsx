import React, { useCallback, useState, useEffect, useRef } from "react";
import toast from "react-hot-toast";
import { Trade, DefinitionTitles, AccountCategory } from "../types";
import {
  DEFAULT_TREND_TYPES,
  DEFAULT_DEFINITION_TITLES,
  getTradeAccountKind } from "../constants/constants";
import { missingRequired, loadRequiredFields, REQUIRED_FIELDS_EVENT } from "../lib/requiredFields";
import { ArrowDownRight, ArrowUpRight, Check, Copy, ImageUp, Zap } from "lucide-react";
import { Num, Direction, buildInitial, useTitles, statusOfR, withSelected, type SetState } from './tradeForm/shared';
import { handTyped, roundR } from '../lib/tradeModel';
import { resultTone, rText } from '../lib/tone';
import { SESSIONS, sessionForEntry } from '../lib/sessions';
import { entryTimestamp, nyInputToTs, trInput } from '../lib/tradingTime';
import { instrumentName } from '../lib/market/names';
import { PairField } from './tradeForm/PairField';
import { ResultField } from './tradeForm/ResultField';
import { EntryTimePicker } from './tradeForm/EntryTimePicker';
import { ChartField } from './tradeForm/ChartField';
import { Collapse } from './ui/Collapse';
import { DialogHead } from './ui/Dialog';
import { Segmented } from './ui/Segmented';
import { TurkishDatePicker } from './TurkishDatePicker';
import { normalizeChartLink, isHttpLink } from '../lib/chartUrls';

/** Alan: ad, altında giriş. Boş bırakılmış zorunlu alanın adı kırmızı olur */
function Field({ label, hint, error, name, className = "", children }: { label: string; /** Adın karşısında, soluk */ hint?: string; error?: boolean; name?: string; className?: string; children: React.ReactNode }) {
  return (
    <div data-field={name} className={`min-w-0 ${className}`}>
      <span className={`flex items-baseline justify-between gap-3 mb-2 text-sm ${error ? "text-rose-300" : "text-zinc-400"}`}>{label}{hint && <span className="text-label text-zinc-500">{hint}</span>}</span>
      {children}
    </div>
  );
}

interface AddTradeFormProps {
  /** Yalnızca formdaki alanlar gelir; düzenlemede kaydın kalanı olduğu gibi durur (lib/recordStore: prepareTradeSave) */
  onSave: (trade: Partial<Trade>) => void;
  editingTrade: Trade | null;
  onCancelEdit: () => void;
  assets: string[];
  trendTypes?: string[];
  definitionTitles?: DefinitionTitles;
  /** En son kaydedilen işlem: "Son kurulumu kopyala" için */
  lastTrade?: Trade | null;
  /** Hızlı kayıt: yalnızca temel bilgiler + sonuç; ayrıntılar sonra düzenle ile tamamlanır */
  quickMode?: boolean;
  onQuickModeChange?: (v: boolean) => void;
  /**
   * Pencere şu an açık mı? App, yeni işlem formunu arka planda HAZIR (gizli) tutar; tıklanınca yalnızca görünür olur.
   * Kapalıyken odak ve yapıştırma dinleyicisi devre dışı.
   */
  active?: boolean;
  /** Yeni işlemde önceden seçili hesap türü: üst çubukta Demo seçiliyse o, değilse son işleminki */
  defaultAccountKind?: AccountCategory | null;
  /** Ana panelde yapıştırılan grafik linki: form açılınca grafik alanına yerleşir */
  pendingChart?: string | null;
  onPendingChartUsed?: () => void;
  /** Ekran görüntüsünden okunan işlem: yeni işlem formu bu değerlerle dolu açılır */
  prefill?: Partial<Trade> | null;
  /** "İşlem Geçmişi": platformun ekran görüntüsünden kayıt penceresini açar */
  onPickShot?: () => void;
}

const AddTradeForm = React.memo(function AddTradeForm({
  onSave,
  editingTrade,
  onCancelEdit,
  assets,
  trendTypes = DEFAULT_TREND_TYPES,
  definitionTitles = DEFAULT_DEFINITION_TITLES,
  lastTrade = null,
  quickMode = false,
  onQuickModeChange,
  active = true,
  defaultAccountKind = null,
  pendingChart = null,
  onPendingChartUsed,
  prefill = null,
  onPickShot,
}: AddTradeFormProps) {
  // Hızlı mod yalnızca yeni işlemde; düzenlerken her zaman tam form açılır (eksikler orada tamamlanır)
  const isQuick = quickMode && !editingTrade;
  const titles = useTitles(definitionTitles);

  // İlk değerler bir kez, doğrudan işlemden. Form her açılışta yeniden bağlanır (App'te key).
  // Yeni işlem: son işlemin paritesi; hesap türü üst çubuktan ya da son işlemden
  const [init] = useState(() => {
    const base = buildInitial(editingTrade);
    if (editingTrade) return base;
    if (prefill) return buildInitial(prefill as Trade);
    return { ...base, asset: lastTrade?.asset || base.asset, accountKind: defaultAccountKind ?? (lastTrade ? getTradeAccountKind(lastTrade) : null) };
  });
  const [asset, setAsset] = useState(init.asset);
  const [type, setType] = useState<Direction>(init.type);
  // Hesap türü: Prop ya da Demo. Seçilmeden kayıt yapılmaz.
  const [accountKind, setAccountKind] = useState<AccountCategory | null>(init.accountKind);

  const [tradeDate, setTradeDate] = useState(init.tradeDate);
  const [selectedTrend, setSelectedTrend] = useState(init.trend);
  // Giriş saati New York saatidir ve boş başlar: işlem çoğunlukla kapandıktan sonra girildiği için "şimdi" yanlış saat yazardı
  const [entryClock, setEntryClock] = useState(init.entryClock);
  const tradeDay = nyInputToTs(tradeDate) ?? undefined;
  // Session giriş saatinden otomatik gelir. Kullanıcı başka birine dokunursa (ya da düzenlemede kayıttaki session) o geçerli olur;
  // saat değişince yeniden otomatiğe döner.
  const autoSession = sessionForEntry(entryClock);
  const [sessionPick, setSessionPick] = useState<string | null>(editingTrade?.session || null);
  const session = sessionPick ?? autoSession;
  // Seçili olana yeniden dokununca otomatik olana dönülür (saat yoksa seçim kalkar)
  const pickSession = (v: string) => setSessionPick(v === session ? null : v);
  const changeClock = (v: string) => {
    if (v !== entryClock) setSessionPick(null);
    setEntryClock(v);
  };

  const [rrValue, setRrValue] = useState<Num>(init.rrValue);
  /** Sonuca dokunuldu: aynı sayı bırakılsa da artık elle yazılmıştır, sonradan okunan stop onu değiştirmez */
  const typedR = useRef(false);
  const changeR = useCallback<SetState<Num>>((v) => { typedR.current = true; setRrValue(v); }, []);

  const [notes, setNotes] = useState(init.notes);
  const [screenshot, setScreenshot] = useState<string | null>(init.screenshot);

  // Grafik linki: formun herhangi bir yerinde (yazı alanı dışında) Ctrl+V ile grafik alanına yerleşir
  const editingId = editingTrade?.id;
  useEffect(() => {
    if (!active) return;
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const link = normalizeChartLink((e.clipboardData?.getData("text") || "").trim());
      if (!link || !isHttpLink(link)) return;
      e.preventDefault();
      setScreenshot(link);
      toast.success("Grafik Linki Eklendi", { id: "chart-paste" });
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [active]);
  // Ana panelde yapıştırılan link (form o linkle açıldı)
  useEffect(() => {
    if (!active || !pendingChart) return;
    if (!editingId) {
      setScreenshot(pendingChart);
      toast.success("Grafik Linki Eklendi", { id: "chart-paste" });
    }
    onPendingChartUsed?.();
  }, [active, pendingChart, editingId, onPendingChartUsed]);

  // Zorunlu alanlar (Tanımlamalar'dan; değişince güncellenir)
  const [requiredFields, setRequiredFields] = useState(loadRequiredFields);
  useEffect(() => {
    const sync = () => setRequiredFields(loadRequiredFields());
    window.addEventListener(REQUIRED_FIELDS_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(REQUIRED_FIELDS_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const formRef = useRef<HTMLFormElement>(null);
  const assetInputRef = useRef<HTMLInputElement>(null);

  // Kaydı engelleyen boş alanlar, formdaki sırayla. Kaydetme denenince hepsi birden gösterilir, doldukça kalkar.
  const rr = rrValue === "" || !Number.isFinite(Number(rrValue)) ? null : roundR(Number(rrValue));
  const setupMissing = missingRequired({ createdAt: tradeDay, entryNy: entryClock }, requiredFields);
  const setupBlanks = isQuick ? [] : setupMissing;
  const blanks = [
    { name: "asset", label: titles.H("assets", "Parite"), blank: !asset.trim() },
    { name: "direction", label: titles.T("direction"), blank: !type },
    { name: "account", label: titles.H("platforms", "Hesap"), blank: !accountKind },
    { name: "entryClock", label: titles.T("entryClock"), blank: setupBlanks.includes("entryClock") },
    { name: "rr", label: titles.T("rr"), blank: rr === null },
  ].filter((x) => x.blank);
  const rrOutOfRange = rr !== null && (rr > 100 || rr < -20);
  const [tried, setTried] = useState(false);
  const failed = (name: string) => tried && (blanks.some((x) => x.name === name) || (name === "rr" && rrOutOfRange));
  const warning = !tried ? null : blanks.length ? `Eksik: ${blanks.map((x) => x.label).join(", ")}` : rrOutOfRange ? "Sonuç -20R ile +100R Arasında Olmalı" : null;
  const goTo = (name: string) => {
    const field = formRef.current?.querySelector<HTMLElement>(`[data-field="${name}"]`);
    field?.scrollIntoView({ behavior: "smooth", block: "center" });
    // Telefonda klavye kendiliğinden açılmaz
    if (window.matchMedia?.("(pointer: fine)").matches) field?.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
  };

  // Alt satır: kaydedilecek işlemin tek satırlık özeti (parite, yön, session, işlem tipi, giriş saati, sonuç)
  const trail = [session, selectedTrend, entryClock].filter(Boolean);

  // Çift tıklama / Enter tekrarı aynı işlemi iki kez kaydetmesin
  const submitLockRef = useRef(false);
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;

    if (blanks.length || rrOutOfRange || rr === null || !type) {
      setTried(true);
      goTo(blanks[0]?.name ?? "rr");
      return;
    }
    // Aynı aracın öteki adı da yazılmış olabilir ("US100"): tanımlı pariteler arasındaki adıyla kaydedilir
    const typed = asset.trim();
    const listed = assets.find((a) => a.toLowerCase() === typed.toLowerCase()) ?? assets.find((a) => instrumentName(a) && instrumentName(a) === instrumentName(typed));
    const finalAsset = listed ?? typed.toUpperCase();
    // Ekran görüntüsünden gelen fiyatlar, parite ve yön değiştirilmediyse kayda geçer. Düzenlemede kayıttakiler durur (prepareTradeSave), yalnızca
    // sonuç elle yazıldıysa kaynağı silinir
    const read = prefill?.asset === finalAsset && prefill.type === type ? prefill.fill : undefined;
    const fill = typedR.current ? handTyped(read ?? editingTrade?.fill) : read;

    // İşlem her yerde seçilen günde görünür. Damganın saat kısmı yalnızca aynı günün işlemlerini dizer: giriş saati,
    // girilmediyse kaydın girildiği an.
    const parsedTime = entryClock ? entryTimestamp(tradeDate.slice(0, 10), entryClock) : nyInputToTs(tradeDate);
    const safeCreatedAt = parsedTime !== null && parsedTime > 0 ? parsedTime : Date.now();

    // Yalnızca formdaki alanlar gönderilir: düzenlemede kaydın geri kalanı (formdan kalkmış Seviye, POI Sweep Time, Target,
    // Confirmations, Asia Range…; eski hesap adı, aşama, risk) olduğu gibi kalır (prepareTradeSave birleştirir).
    const record: Partial<Trade> = {
      ...(editingTrade?.id ? { id: editingTrade.id } : {}),
      createdAt: safeCreatedAt,
      asset: finalAsset,
      type,
      // Durum (kazanç / kayıp / breakeven) sonuçtan gelir
      status: statusOfR(rr),
      rr,
      // Dokunulmadıysa kayıttaki hali kalır: fiyattan bulunan tip elle seçilmiş sayılmaz
      trend: selectedTrend === init.trend ? editingTrade?.trend : selectedTrend || undefined,
      entryNy: entryClock || undefined,
      session: session || undefined,
      notes: notes.trim() || undefined,
      screenshot: screenshot || undefined,
      // Hesap türü: Prop ya da Demo
      prop: accountKind === "PROP" ? true : undefined,
      accountCategory: accountKind === "DEMO" ? "DEMO" : undefined,
      // Hızlı kayıt işareti ("sonra tamamla"): yalnızca kurulumda boş alan kaldıysa; tam formla kaydedilince kalkar
      quickEntry: isQuick && setupMissing.length > 0 ? true : undefined,
      ...(fill ? { fill } : {}),
    };
    submitLockRef.current = true;
    // Kayıt başarısız olup form açık kalırsa kilit kendiliğinden kalkar
    window.setTimeout(() => {
      submitLockRef.current = false;
    }, 1200);
    onSave(record);
  };

  // Kaydedilmemiş değişiklik takibi: ilk çizimdeki durum temel alınır (ek çizim yok)
  const snapshot = JSON.stringify([
    asset, type, accountKind, tradeDate,
    rrValue, notes, screenshot, selectedTrend, entryClock, session,
  ]);
  const baselineRef = useRef(snapshot);
  // Hazır bekleyen form açılınca tarih "şimdi"ye çekilir; bu değişiklik kirli sayılmasın diye taban yenilenir
  const rebaseRef = useRef(false);
  if (rebaseRef.current) {
    baselineRef.current = snapshot;
    rebaseRef.current = false;
  }
  const isDirty = baselineRef.current !== snapshot;

  // Arka planda hazır tutulan yeni işlem formu açıldığında: dokunulmamışsa tarih/saat açılış anına güncellenir
  useEffect(() => {
    if (!active || editingTrade || prefill || isDirty) return;
    const now = trInput();
    if (now !== tradeDate) {
      rebaseRef.current = true;
      setTradeDate(now);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Form işlemler yüklenmeden hazırlandıysa: dokunulmamış yeni formda parite son işlemden gelir
  useEffect(() => {
    if (editingTrade || !lastTrade?.asset || isDirty || asset) return;
    rebaseRef.current = true;
    setAsset(lastTrade.asset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastTrade?.asset]);

  // Yeni işlemde imleç doğrudan pariteye (yalnızca fare/klavye cihazlarında; telefonda klavye kendiliğinden açılmasın)
  useEffect(() => {
    if (editingTrade || !active) return;
    if (typeof window === "undefined" || !window.matchMedia?.("(pointer: fine)").matches) return;
    const t = window.setTimeout(() => assetInputRef.current?.focus({ preventScroll: true }), 60);
    return () => window.clearTimeout(t);
  }, [editingTrade, active]);

  // Son işlemin kurulumunu kopyala (işlem tipi, sonuç, not ve giriş saati kopyalanmaz: bunlar işleme özgü)
  const applyLastSetup = () => {
    const t = lastTrade;
    if (!t) return;
    if (t.asset) setAsset(t.asset);
    if (t.type) setType(t.type);
    setAccountKind(getTradeAccountKind(t));
  };

  const trendOptions = withSelected(trendTypes.length ? trendTypes : DEFAULT_TREND_TYPES, selectedTrend ? [selectedTrend] : []);
  const sessionOptions = withSelected([...SESSIONS], session ? [session] : []);

  return (
    <div
      className="trade-form-root flex flex-col flex-1 min-h-0"
      data-dirty={isDirty || undefined}
      onKeyDown={(e) => {
        // Ctrl/Cmd + Enter: her alandan kaydet
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          formRef.current?.requestSubmit();
        }
      }}
    >
      <DialogHead title={editingTrade ? (editingTrade.quickEntry ? "İşlemi Tamamla" : "İşlemi Düzenle") : isQuick ? "Hızlı Kayıt" : "Yeni İşlem"} onClose={onCancelEdit}>
        {/* Telefonda altta, Kaydet'in yanındadır */}
        {!editingTrade && onPickShot && (
          <button type="button" onClick={onPickShot} className="btn-icon w-auto px-3 gap-2 text-sm max-sm:hidden">
            <ImageUp size={16} /> İşlem Geçmişi
          </button>
        )}
        {!editingTrade && lastTrade && (
          <button type="button" aria-label="Son Kurulumu Kopyala" onClick={applyLastSetup} className="btn-icon w-auto px-3 gap-2 text-sm">
            <Copy size={15} /> <span className="max-sm:hidden">Son Kurulumu Kopyala</span>
          </button>
        )}
        {!editingTrade && onQuickModeChange && (
          <button type="button" onClick={() => onQuickModeChange(!quickMode)} aria-pressed={quickMode} className={`btn-icon w-auto px-3 gap-2 text-sm ${quickMode ? "text-blue-300" : ""}`}>
            <Zap size={15} /> <span className="max-[359px]:hidden">Hızlı</span>
          </button>
        )}
      </DialogHead>

      <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
        <div className="dlg-body tf-body custom-scrollbar">
          {/* Bütün satırlar aynı sütunlarda: masaüstünde dört, telefonda iki eşit sütun; alanların kenarları alt alta gelir.
              Hızlı kayıtta kurulum ve grafik / not satırları yerinde kapanır, kalan alanlar durduğu yerde kalır */}
          <div className="tf-row">
            <Field name="asset" label={titles.H("assets", "Parite")} error={failed("asset")}>
              <PairField
                assets={assets}
                value={asset}
                onChange={setAsset}
                error={failed("asset")}
                inputRef={assetInputRef}
                label={titles.H("assets", "Parite")}
              />
            </Field>
            <Field name="direction" label={titles.T("direction")} error={failed("direction")}>
              <Segmented<"LONG" | "SHORT">
                label={titles.T("direction")}
                value={type}
                onChange={setType}
                className={`h-11 ${failed("direction") ? "border-rose-400/70!" : ""}`}
                itemClassName="h-full"
                options={[
                  { value: "LONG", label: "Long", tone: "win", icon: <ArrowUpRight size={16} className="max-sm:hidden" /> },
                  { value: "SHORT", label: "Short", tone: "loss", icon: <ArrowDownRight size={16} className="max-sm:hidden" /> },
                ]}
              />
            </Field>
            <Field name="account" label={titles.H("platforms", "Hesap")} error={failed("account")}>
              <Segmented<AccountCategory>
                label={titles.H("platforms", "Hesap")}
                value={accountKind ?? ""}
                onChange={setAccountKind}
                className={`h-11 ${failed("account") ? "border-rose-400/70!" : ""}`}
                itemClassName="h-full max-sm:px-1.5"
                options={[{ value: "PROP", label: "Prop" }, { value: "DEMO", label: "Demo" }]}
              />
            </Field>
            <Field label={titles.T("tradeDate")}>
              <TurkishDatePicker value={tradeDate.slice(0, 10)} onChange={(val) => { if (val) setTradeDate(val + (tradeDate.slice(10) || "T12:00")); }} className="w-full" />
            </Field>
          </div>

          {/* Kurulum: session giriş saatinden kendiliğinden gelir, tıklayınca değişir */}
          <Collapse open={!isQuick} gap="var(--tf-gap)">
            <div className="tf-row">
              <Field name="trend" label={titles.H("trendTypes", "İşlem Tipi")} hint={selectedTrend ? undefined : "Boşsa Fiyattan Bulunur"} className="col-span-2">
                <Segmented lang="en" label={titles.H("trendTypes", "İşlem Tipi")} value={selectedTrend} onChange={(v) => setSelectedTrend(v === selectedTrend ? "" : v)} className="h-11" itemClassName="h-full" options={trendOptions.map((v) => ({ value: v, label: v }))} />
              </Field>
              <Field name="entryClock" label={titles.T("entryClock")} error={failed("entryClock")}>
                <EntryTimePicker value={entryClock} onChange={changeClock} label={titles.T("entryClock")} error={failed("entryClock")} />
              </Field>
              <Field label={titles.H("sessions", "Session")}>
                <Segmented lang="en" label={titles.H("sessions", "Session")} value={session} onChange={pickSession} className="h-11" itemClassName="h-full px-1.5" options={sessionOptions.map((v) => ({ value: v, label: v }))} />
              </Field>
            </div>
          </Collapse>

          <div className="tf-part">
            <Field name="rr" label={titles.T("rr")} error={failed("rr")}>
              <ResultField value={rrValue} onChange={changeR} label={titles.T("rr")} error={failed("rr")} />
            </Field>
          </div>

          <Collapse open={!isQuick} gap="var(--tf-gap)">
            <div className="tf-part grid lg:grid-cols-2 gap-x-4 gap-y-(--tf-gap)">
              <Field label={titles.T("chartLink")}>
                <ChartField value={screenshot} onChange={setScreenshot} label={titles.T("chartLink")} />
              </Field>
              <Field label={titles.T("notesCard")}>
                <textarea rows={1} aria-label={titles.T("notesCard")} placeholder="Neden Girdin, Ne Fark Ettin?" value={notes} onChange={(e) => setNotes(e.target.value)} className="tf-notes field h-auto min-h-11 py-2.5 resize-none leading-relaxed custom-scrollbar" />
              </Field>
            </div>
          </Collapse>
        </div>

        <div className="dlg-foot tf-foot max-md:flex-col">
          {warning ? (
            <p role="alert" className="min-w-0 max-md:self-start text-sm text-rose-300">{warning}</p>
          ) : (
            <p className="hidden md:flex items-baseline gap-2 min-w-0 text-sm text-zinc-400 truncate">
              {asset.trim() && (
                <>
                  <b className="font-semibold text-zinc-100">{asset.trim()}</b>
                  {type && <span className={type === "LONG" ? "text-emerald-300" : "text-rose-300"}>{type === "LONG" ? "Long" : "Short"}</span>}
                  {trail.map((t) => <span key={t} lang="en">{t}</span>)}
                  {rr !== null && <b className={`font-semibold ${resultTone(rr, "text-zinc-100")}`}>{rText(rr)}</b>}
                </>
              )}
            </p>
          )}
          <div className="flex items-center gap-3 max-md:w-full justify-end">
            <button type="button" onClick={onCancelEdit} className="btn-secondary h-11 max-sm:hidden">Vazgeç</button>
            {!editingTrade && onPickShot && (
              <button type="button" onClick={onPickShot} className="btn-secondary h-11 sm:hidden max-sm:flex-1 max-sm:px-2">
                <ImageUp size={16} className="max-[359px]:hidden" /> İşlem Geçmişi
              </button>
            )}
            <button type="submit" className="btn-primary h-11 px-6 max-md:flex-1 max-sm:px-2">
              <Check size={18} /> {editingTrade ? "Değişiklikleri Kaydet" : "İşlemi Kaydet"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
});

export default AddTradeForm;
