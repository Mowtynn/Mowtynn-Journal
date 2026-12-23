import React, { useState, useEffect, useRef } from "react";
import toast from "react-hot-toast";
import { Trade, DefinitionTitles, AccountCategory } from "../types";
import { formatR } from "../lib/format";
import {
  DEFAULT_TREND_TYPES,
  DEFAULT_DEFINITION_TITLES,
  getTradeAccountKind } from "../constants/constants";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { missingRequired, loadRequiredFields, REQUIRED_FIELDS_EVENT } from "../lib/requiredFields";
import { ArrowDownRight, ArrowUpRight, Check, Copy, X, Zap } from "lucide-react";
import { Num, Direction, buildInitial, useTitles, statusOfR, withSelected } from './tradeForm/shared';
import { asksEntryClock, roundR } from '../lib/tradeModel';
import { sessionForEntry } from '../lib/sessions';
import { nyInputToTs, newTradeDateInput, trClockToNy } from '../lib/tradingTime';
import { PairField } from './tradeForm/PairField';
import { ResultField } from './tradeForm/ResultField';
import { EntryTimePicker } from './tradeForm/EntryTimePicker';
import { ChartField } from './tradeForm/ChartField';
import { Segmented } from './ui/Segmented';
import { TurkishDatePicker } from './TurkishDatePicker';
import { normalizeChartLink, isHttpLink } from '../lib/chartUrls';

/** Alan: ad (zorunluysa nokta), altında giriş */
function Field({ label, required, error, hint, name, className = "", children }: { label: string; required?: boolean; error?: boolean; hint?: string; name?: string; className?: string; children: React.ReactNode }) {
  return (
    <div data-field={name} className={`min-w-0 ${className}`}>
      <span className={`flex items-center gap-1.5 mb-2 text-sm ${error ? "text-rose-300" : "text-zinc-400"}`}>
        {label}
        {required && <span className={`w-1 h-1 rounded-full ${error ? "bg-rose-300" : "bg-blue-400"}`} title="Zorunlu alan" aria-label="zorunlu" />}
        {hint && <span className="text-label text-zinc-500">{hint}</span>}
      </span>
      {children}
    </div>
  );
}

interface AddTradeFormProps {
  onSave: (
    trade: Omit<Trade, "id" | "createdAt"> & {
      id?: string;
      createdAt?: number;
    },
  ) => void;
  editingTrade: Trade | null;
  onCancelEdit: () => void;
  sessions: string[];
  assets: string[];
  trendTypes?: string[];
  definitionTitles?: DefinitionTitles;
  /** En son kaydedilen işlem: "Son kurulumu kopyala" için */
  lastTrade?: Trade | null;
  /** Pencere kapatma isteği (Esc / X / arka plan) önce forma sorulur; true dönerse form isteği karşıladı demektir */
  registerCloseGuard?: (guard: (() => boolean) | null) => void;
  /** Hızlı kayıt: yalnızca temel bilgiler + sonuç; ayrıntılar sonra düzenle ile tamamlanır */
  quickMode?: boolean;
  onQuickModeChange?: (v: boolean) => void;
  /**
   * Pencere şu an açık mı? App, yeni işlem formunu arka planda HAZIR (gizli) tutar; tıklanınca yalnızca görünür olur.
   * Kapalıyken: kaydırma kilidi, odak ve kapatma koruması devre dışı.
   */
  active?: boolean;
  /** Yeni işlemde önceden seçili hesap türü: üst çubukta Hesapsız seçiliyse o, değilse son işleminki */
  defaultAccountKind?: AccountCategory | null;
  /** Ana panelde yapıştırılan grafik linki: form açılınca grafik alanına yerleşir */
  pendingChart?: string | null;
  onPendingChartUsed?: () => void;
}

const AddTradeForm = React.memo(function AddTradeForm({
  onSave,
  editingTrade,
  onCancelEdit,
  sessions,
  assets,
  trendTypes = DEFAULT_TREND_TYPES,
  definitionTitles = DEFAULT_DEFINITION_TITLES,
  lastTrade = null,
  registerCloseGuard,
  quickMode = false,
  onQuickModeChange,
  active = true,
  defaultAccountKind = null,
  pendingChart = null,
  onPendingChartUsed,
}: AddTradeFormProps) {
  useBodyScrollLock(active);
  // Hızlı mod yalnızca yeni işlemde; düzenlerken her zaman tam form açılır (eksikler orada tamamlanır)
  const isQuick = quickMode && !editingTrade;
  const titles = useTitles(definitionTitles);

  // İlk değerler bir kez, doğrudan işlemden. Form her açılışta yeniden bağlanır (App'te key).
  // Yeni işlem: son işlemin paritesi; hesap türü üst çubuktan ya da son işlemden
  const [init] = useState(() => {
    const base = buildInitial(editingTrade);
    if (editingTrade) return base;
    return { ...base, asset: lastTrade?.asset || base.asset, accountKind: defaultAccountKind ?? (lastTrade ? getTradeAccountKind(lastTrade) : null) };
  });
  const [asset, setAsset] = useState(init.asset);
  const [type, setType] = useState<Direction>(init.type);
  // Hesap türü: Prop ya da Hesapsız (demo / backtest). Seçilmeden kayıt yapılmaz.
  const [accountKind, setAccountKind] = useState<AccountCategory | null>(init.accountKind);

  const [tradeDate, setTradeDate] = useState(init.tradeDate);
  const [selectedTrend, setSelectedTrend] = useState(init.trend);
  // Giriş saati Türkiye saatiyle girilir ve boş başlar: işlem çoğunlukla kapandıktan sonra girildiği için "şimdi" yanlış saat
  // yazardı. Session ve saat analizleri New York karşılığını kullanır (işlemin tarihine göre 7 ya da 8 saat geri).
  const [entryClock, setEntryClock] = useState(init.entryClock);
  const nyClock = entryClock ? trClockToNy(tradeDate.slice(0, 10), entryClock) : null;
  const tradeDay = nyInputToTs(tradeDate) ?? undefined;
  // Session giriş saatinden otomatik gelir; kullanıcı tıklayıp başka bir session seçebilir.
  // Seçim o saate bağlıdır: saat değişince yeniden otomatiğe döner. Düzenlemede kayıttaki session, saat aynı kaldıkça korunur.
  const autoSession = sessionForEntry(nyClock, sessions);
  const [sessionPick, setSessionPick] = useState<{ t: string; v: string } | null>(() =>
    editingTrade?.session ? { t: editingTrade.entryClock || "", v: editingTrade.session } : null,
  );
  const session = sessionPick && sessionPick.t === entryClock ? sessionPick.v : autoSession;
  // Otomatik olan seçilirse otomatiğe döner; başka bir session ya da boş (seçimi kaldırma) o saate bağlı elle seçim olur
  const pickSession = (v: string) => setSessionPick(v === autoSession ? null : { t: entryClock, v });

  const [rrValue, setRrValue] = useState<Num>(init.rrValue);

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
      toast.success("Grafik linki eklendi.", { id: "chart-paste" });
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [active]);
  // Ana panelde yapıştırılan link (form o linkle açıldı)
  useEffect(() => {
    if (!active || !pendingChart) return;
    if (!editingId) {
      setScreenshot(pendingChart);
      toast.success("Grafik linki eklendi.", { id: "chart-paste" });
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
  // Giriş saati sorulmadan önceki tarihli işlemde (eski kayıt) saat zorunlu gösterilmez
  const shownRequired = asksEntryClock({ createdAt: tradeDay }) ? requiredFields : requiredFields.filter((x) => x !== "entryClock");

  const [isAssetDropdownOpen, setIsAssetDropdownOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const assetInputRef = useRef<HTMLInputElement>(null);

  // Kaydı engelleyen boş alanlar, formdaki sırayla. Kaydetme denenince hepsi birden gösterilir, doldukça kalkar.
  const rr = rrValue === "" || !Number.isFinite(Number(rrValue)) ? null : roundR(Number(rrValue));
  const setupBlanks = isQuick ? [] : missingRequired({ createdAt: tradeDay, trend: selectedTrend, entryClock }, requiredFields);
  const blanks = [
    { name: "asset", label: titles.H("assets", "Parite"), blank: !asset.trim() },
    { name: "direction", label: titles.T("direction"), blank: !type },
    { name: "account", label: titles.H("platforms", "Hesap"), blank: !accountKind },
    { name: "trend", label: titles.H("trendTypes", "İşlem tipi"), blank: setupBlanks.includes("trend") },
    { name: "entryClock", label: titles.T("entryClock"), blank: setupBlanks.includes("entryClock") },
    { name: "rr", label: titles.T("rr"), blank: rr === null },
  ].filter((x) => x.blank);
  const rrOutOfRange = rr !== null && (rr > 100 || rr < -20);
  const [tried, setTried] = useState(false);
  const failed = (name: string) => tried && (blanks.some((x) => x.name === name) || (name === "rr" && rrOutOfRange));
  const warning = !tried ? null : blanks.length ? `Eksik: ${blanks.map((x) => x.label).join(", ")}` : rrOutOfRange ? "Sonuç −20R ile +100R arasında olmalı" : null;
  const goTo = (name: string) => {
    const field = formRef.current?.querySelector<HTMLElement>(`[data-field="${name}"]`);
    field?.scrollIntoView({ behavior: "smooth", block: "center" });
    // Telefonda klavye kendiliğinden açılmaz
    if (window.matchMedia?.("(pointer: fine)").matches) field?.querySelector<HTMLElement>("input, button")?.focus({ preventScroll: true });
  };

  // Alt satır: kaydedilecek işlemin tek satırlık özeti (parite, yön, işlem tipi, giriş saati ve session, sonuç)
  const trail = [selectedTrend, [entryClock, session].filter(Boolean).join(" ")].filter(Boolean);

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
    const typed = asset.trim();
    const finalAsset = assets.find((a) => a.toLowerCase() === typed.toLowerCase()) || typed.toUpperCase();

    // Seçilen gün (Türkiye takvimi) işlemin günüdür ve kayıt aynı tarihli NY gününe düşer: her yerde seçilen tarihte görünür.
    // Saat kısmı aynı günün işlemlerini dizer: giriş saati, girilmediyse kaydın girildiği an (ikisi de Türkiye saati).
    const parsedTime = tradeDate ? nyInputToTs(entryClock ? `${tradeDate.slice(0, 10)}T${entryClock}` : tradeDate) : null;
    const safeCreatedAt = parsedTime !== null && parsedTime > 0 ? parsedTime : Date.now();

    // Yalnızca formdaki alanlar gönderilir: düzenlemede kaydın geri kalanı (formdan kalkmış Seviye, POI Sweep Time, Target,
    // Confirmations, Asia Range…; eski hesap adı, aşama, risk) olduğu gibi kalır (prepareTradeSave birleştirir).
    const record: Partial<Trade> = {
      ...(editingTrade?.id ? { id: editingTrade.id } : {}),
      createdAt: safeCreatedAt,
      asset: finalAsset,
      type,
      // Durum (kazanç / kayıp / başabaş) sonucun işaretinden gelir
      status: statusOfR(rr),
      rr,
      trend: selectedTrend || undefined,
      entryClock: entryClock || undefined,
      session: session || undefined,
      notes: notes.trim() || undefined,
      screenshot: screenshot || undefined,
      // Hesap türü: Prop ya da Hesapsız
      prop: accountKind === "PROP" ? true : undefined,
      accountCategory: accountKind === "DEMO" ? "DEMO" : undefined,
      // Hızlı kayıt işareti; tam formla kaydedilince kalkar. Hızlı kayıtta girilmeyen alanlar düzenlemede korunur.
      quickEntry: isQuick ? true : undefined,
    };
    submitLockRef.current = true;
    // Kayıt başarısız olup form açık kalırsa kilit kendiliğinden kalkar
    window.setTimeout(() => {
      submitLockRef.current = false;
    }, 1200);
    onSave(record as any);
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

  // Kapatma: açık parite listesi varsa önce o kapanır; aksi halde pencere doğrudan kapanır (onay sorulmaz)
  const guardStateRef = useRef({ isDirty, isAssetDropdownOpen });
  guardStateRef.current = { isDirty, isAssetDropdownOpen };
  useEffect(() => {
    if (!registerCloseGuard || !active) return;
    registerCloseGuard(() => {
      const st = guardStateRef.current;
      if (st.isAssetDropdownOpen) {
        setIsAssetDropdownOpen(false);
        return true;
      }
      return false;
    });
    return () => registerCloseGuard(null);
  }, [registerCloseGuard, active]);

  // Arka planda hazır tutulan yeni işlem formu açıldığında: dokunulmamışsa tarih/saat açılış anına güncellenir
  useEffect(() => {
    if (!active || editingTrade || guardStateRef.current.isDirty) return;
    const now = newTradeDateInput(Date.now());
    if (now !== tradeDate) {
      rebaseRef.current = true;
      setTradeDate(now);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Form işlemler yüklenmeden hazırlandıysa: dokunulmamış yeni formda parite son işlemden gelir
  useEffect(() => {
    if (editingTrade || !lastTrade?.asset || guardStateRef.current.isDirty || asset) return;
    rebaseRef.current = true;
    setAsset(lastTrade.asset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastTrade?.asset]);

  const requestClose = () => onCancelEdit();

  // Yeni işlemde imleç doğrudan pariteye (yalnızca fare/klavye cihazlarında; telefonda klavye kendiliğinden açılmasın)
  useEffect(() => {
    if (editingTrade || !active) return;
    if (typeof window === "undefined" || !window.matchMedia?.("(pointer: fine)").matches) return;
    const t = window.setTimeout(() => assetInputRef.current?.focus({ preventScroll: true }), 60);
    return () => window.clearTimeout(t);
  }, [editingTrade, active]);

  // Son işlemin kurulumunu kopyala (sonuç, not ve giriş saati kopyalanmaz: bunlar işleme özgü)
  const applyLastSetup = () => {
    const t = lastTrade;
    if (!t) return;
    if (t.asset) setAsset(t.asset);
    if (t.type) setType(t.type);
    setAccountKind(getTradeAccountKind(t));
    setSelectedTrend(t.trend || "");
  };

  const req = (id: "trend" | "entryClock") => shownRequired.includes(id);
  const trendOptions = withSelected(trendTypes.length ? trendTypes : DEFAULT_TREND_TYPES, selectedTrend ? [selectedTrend] : []);
  const sessionOptions = withSelected(sessions, session ? [session] : []);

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
      <div className="tf-head flex items-center justify-between gap-3 px-5 sm:px-7 pt-5 pb-4 shrink-0 select-none">
        <h2 className="text-lg font-semibold text-zinc-100">{editingTrade ? (editingTrade.quickEntry ? "İşlemi tamamla" : "İşlemi düzenle") : isQuick ? "Hızlı kayıt" : "Yeni işlem"}</h2>
        <div className="flex items-center gap-1 shrink-0 -mr-2">
          {!editingTrade && lastTrade && (
            <button type="button" onClick={applyLastSetup} title="Parite, yön, hesap ve işlem tipini son işlemden al" className="btn-icon w-auto px-3 gap-2 text-sm">
              <Copy size={15} /> <span className="max-sm:hidden">Son kurulumu kopyala</span>
            </button>
          )}
          {!editingTrade && onQuickModeChange && (
            <button type="button" onClick={() => onQuickModeChange(!quickMode)} aria-pressed={quickMode} title="Yalnızca parite, yön ve sonuç; ayrıntısını sonra tamamla" className={`btn-icon w-auto px-3 gap-2 text-sm ${quickMode ? "text-blue-300" : ""}`}>
              <Zap size={15} /> <span className="max-[359px]:hidden">Hızlı</span>
            </button>
          )}
          <button type="button" aria-label="Kapat" onClick={(e) => { e.stopPropagation(); requestClose(); }} className="btn-icon"><X size={19} /></button>
        </div>
      </div>

      <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
        <div className="tf-body px-5 sm:px-7 pb-6 flex flex-col gap-6 overflow-y-auto overscroll-contain custom-scrollbar flex-1 min-h-0">
          {/* Kim, hangi yön, hangi hesap, hangi gün */}
          <div className="grid grid-cols-2 lg:grid-cols-[1fr_1.25fr_1.1fr_1fr] gap-x-4 gap-y-5">
            <Field name="asset" label={titles.H("assets", "Parite")} error={failed("asset")}>
              <PairField
                assets={assets}
                value={asset}
                onChange={setAsset}
                error={failed("asset")}
                inputRef={assetInputRef}
                open={isAssetDropdownOpen}
                setOpen={setIsAssetDropdownOpen}
                label={titles.H("assets", "Parite")}
              />
            </Field>
            <Field name="direction" label={titles.T("direction")} required error={failed("direction")}>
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
                options={[{ value: "PROP", label: "Prop" }, { value: "DEMO", label: "Hesapsız" }]}
              />
            </Field>
            <Field label={titles.T("tradeDate")}>
              <TurkishDatePicker value={tradeDate.slice(0, 10)} onChange={(val) => { if (val) setTradeDate(val + (tradeDate.slice(10) || "T12:00")); }} className="w-full" />
            </Field>
          </div>

          {/* Kurulum: session giriş saatinden kendiliğinden gelir, tıklayınca değişir */}
          {!isQuick && (
            <div className="grid grid-cols-2 lg:grid-cols-[1.35fr_0.85fr_1.35fr] gap-x-4 gap-y-5">
              <Field name="trend" label={titles.H("trendTypes", "İşlem tipi")} required={req("trend")} error={failed("trend")} className="col-span-2 lg:col-span-1">
                <Segmented lang="en" label={titles.H("trendTypes", "İşlem tipi")} value={selectedTrend} onChange={(v) => setSelectedTrend(v === selectedTrend ? "" : v)} className={`h-11 ${failed("trend") ? "border-rose-400/70!" : ""}`} itemClassName="h-full" options={trendOptions.map((v) => ({ value: v, label: v }))} />
              </Field>
              <Field name="entryClock" label={titles.T("entryClock")} required={req("entryClock")} error={failed("entryClock")} hint="Türkiye" className="max-lg:col-span-2 max-lg:sm:col-span-1">
                <EntryTimePicker value={entryClock} onChange={setEntryClock} nyValue={nyClock} error={failed("entryClock")} />
              </Field>
              <Field label={titles.H("sessions", "Session")} className="max-lg:col-span-2 max-lg:sm:col-span-1">
                {sessionOptions.length ? (
                  <Segmented lang="en" label={titles.H("sessions", "Session")} value={session} onChange={(v) => pickSession(v === session ? "" : v)} className="h-11" itemClassName="h-full px-2" options={sessionOptions.map((v) => ({ value: v, label: v }))} />
                ) : (
                  <p className="h-11 flex items-center text-sm text-zinc-500">Tanımlamalar'dan session ekle</p>
                )}
              </Field>
            </div>
          )}

          <div className="tf-result py-6 border-y border-zinc-800">
            <Field name="rr" label={titles.T("rr")} required error={failed("rr")}>
              <ResultField value={rrValue} onChange={setRrValue} label={titles.T("rr")} error={failed("rr")} />
            </Field>
          </div>

          {!isQuick && (
            <div className="grid lg:grid-cols-2 gap-x-4 gap-y-5">
              <Field label={titles.T("chartLink")}>
                <ChartField value={screenshot} onChange={setScreenshot} label={titles.T("chartLink")} />
              </Field>
              <Field label={titles.T("notesCard")}>
                <textarea rows={1} aria-label={titles.T("notesCard")} placeholder="Neden girdin, plana uydun mu?" value={notes} onChange={(e) => setNotes(e.target.value)} className="tf-notes field h-auto min-h-11 py-2.5 resize-none leading-relaxed custom-scrollbar" />
              </Field>
            </div>
          )}
        </div>

        <div className="tf-foot flex max-md:flex-col items-center justify-between gap-x-4 gap-y-3 px-5 sm:px-7 py-4 border-t border-zinc-800 shrink-0">
          {warning ? (
            <p role="alert" className="min-w-0 max-md:self-start text-sm text-rose-300">{warning}</p>
          ) : (
            <p className="hidden md:flex items-baseline gap-2 min-w-0 text-sm text-zinc-400 truncate">
              {asset.trim() && (
                <>
                  <b className="font-semibold text-zinc-100">{asset.trim()}</b>
                  {type && <span className={type === "LONG" ? "text-emerald-300" : "text-rose-300"}>{type === "LONG" ? "Long" : "Short"}</span>}
                  {trail.map((t) => <span key={t} lang="en" className="tabular-nums">{t}</span>)}
                  {rr !== null && <b className={`font-semibold tabular-nums ${rr > 0 ? "text-emerald-300" : rr < 0 ? "text-rose-300" : "text-zinc-100"}`}>{rr === 0 ? "BE" : formatR(rr)}</b>}
                </>
              )}
            </p>
          )}
          <div className="flex items-center gap-3 max-md:w-full justify-end">
            <button type="button" onClick={requestClose} className="btn-secondary h-11 max-sm:hidden">Vazgeç</button>
            <button type="submit" title="Ctrl + Enter" className="btn-primary h-11 px-6 max-md:flex-1">
              <Check size={18} /> {editingTrade ? "Değişiklikleri kaydet" : "İşlemi kaydet"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
});

export default AddTradeForm;
