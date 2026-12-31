import { AllTradesContext, StatsStartContext, type StatsStart } from "./lib/allTradesContext";
import { useState, useEffect, useDeferredValue, useMemo, useCallback, useRef, Suspense, startTransition, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { toast } from "react-hot-toast";
import { collection, query, where, onSnapshot, doc, deleteDoc, getDocs, waitForPendingWrites, type QuerySnapshot } from "firebase/firestore";
import { onAuthStateChanged, User, updateProfile } from "firebase/auth";
import { Trade, Note, JournalEntry, AccountCategory, TradeFix } from "./types";
import { PAYOUTS_KEY, LEGACY_PROP_ACCOUNTS_KEY } from "./lib/payouts";
import { edgeOfTrades } from "./lib/edgeStats";
import { rText } from "./lib/tone";
import { applyGlobalFilters, countExtraFilters, DEFAULT_DATE_LIMIT, describeFilters, EMPTY_EXTRA_FILTERS, isAnalyzable, picksResult } from "./lib/tradeFilters";
import { getTradeAccountKind, getTradeAccountName, titleCase } from "./constants/constants";
import { lazyWithPreload, named, preloadWhenIdle } from "./lib/lazyWithPreload";
import { canonicalAsset, normalizeTrade, normalizeTrades, isValidTrade, hasRenamedValues } from "./lib/tradeModel";
import { auth, db, logout, refreshSession } from "./lib/firebase";
import { saveImage, deleteAllUserImages } from "./lib/imageStore";
import { reportCloudError, reportWriteError, muteAuthErrors } from "./lib/cloudErrors";
import { batchWrite, createRecord, heldRecords, isBeingWritten, isOnlyOnDevice, patchRecord, removeRecord, saveRecord } from "./lib/cloudRecords";
import { loadSyncedIds, markSynced, saveSyncedIds, SYNCED_KEYS, type RecordCollection } from "./lib/syncedIds";
import { applyAway, awayRecords, AWAY_KEY, noteAway, noteOldRemovals, settleAway } from "./lib/awayChanges";
import { watchCloud } from "./lib/cloudWatch";
import { planQuestion } from "./lib/weeklyReview";
import { closeUndo, isUndoOpen, offerUndo } from "./lib/undo";
import { takeSharedShots, watchLaunch } from "./lib/launch";
import { useMarketRecords, type MarketUpdate } from "./hooks/useMarketRecords";
import { DropVeil, useShotInput } from "./components/shotImport/useShotInput";
import { prepareTradeSave, prepareNoteSave, upsertById, removeById, rollbackUpsert, restoreDeleted, mergeImported, mergeCloudSnapshot, missingInCloud, reconcileList, byCreatedDesc, byUpdatedDesc, byJournalDateDesc, normalizeNote, normalizeJournal, normalizeNotes, normalizeJournals } from "./lib/recordStore";
import { inScope, scopeKey, scopeLabel, scopeTrades } from "./lib/accountScope";
import { cleanForFirestore, readStoredArray, sanitizeImportedSettings, DATA_OWNER_KEY, TRADES_KEY, NOTES_KEY, JOURNALS_KEY, RECORD_KEYS } from "./lib/appStorage";
import { writeSettings } from "./lib/cloudSettings";
import { sinceStart, STATS_START_KEY } from "./lib/statsStart";
import { useSettings } from "./hooks/useSettings";
import { useExitMount } from "./hooks/useExitMount";
import { hasLayer } from "./lib/layers";
import { useLocalStorageState } from "./hooks/useLocalStorageState";
import { useDirection } from "./hooks/useDirection";
import { useBackLayer } from "./hooks/useEscapeLayer";
import { useAppStore } from "./store/useAppStore";
import StatsDashboard from "./components/StatsDashboard";
import TradeList from "./components/TradeList";
import { ChartPeekLayer } from "./components/tradeList/ChartPeek";
import { IncompleteTradesBar } from "./components/dashboard/IncompleteTradesBar";
import { PlanCheck } from "./components/weekly/PlanCheck";
import { Collapse } from "./components/ui/Collapse";
import { PaneLoader } from "./components/common/PaneLoader";
import { Dialog } from "./components/ui/Dialog";
import { SectionErrorBoundary } from "./components/SectionErrorBoundary";
import { STORAGE_KEY as SITE_TOKEN_KEY } from "./components/PasswordGate";
import { AppHeader } from "./components/app/AppHeader";
import { AppToaster } from "./components/app/AppToaster";
import { UndoBar } from "./components/common/UndoBar";
import { DataDialog, preloadDataDialog } from "./components/app/DataDialog";
import { ActiveFilterNote } from "./components/app/ActiveFilterNote";
import { MainTabs, MAIN_TAB_ORDER, type MainTab } from "./components/app/MainTabs";
import { AtaturkQuote } from "./components/app/AtaturkQuote";
import { normalizeChartLink, isHttpLink } from "./lib/chartUrls";
import { PanesSkeleton, TabPane } from "./components/app/TabPane";

// Sabit öğe: her render'da yeni nesne olmasın (MainTabs memo'su bozulmaz)
const ATATURK_QUOTE = <AtaturkQuote className="xl:ml-auto min-w-0" />;

// Sekmeler ve pencereler ayrı parçalarda: ilk açılışta yalnızca ana panel indirilir.
// Kalanlar tarayıcı boşta kaldıkça arka planda indirilir (preloadWhenIdle), açılınca beklemeden gelir.
const DeepAnalysis = lazyWithPreload(() => import("./components/DeepAnalysis"));
const NotesView = lazyWithPreload(() => import("./components/NotesView"));
const PropView = lazyWithPreload(() => named(import("./components/PropView"), "PropView"));
const AddTradeForm = lazyWithPreload(() => import("./components/AddTradeForm"));
const GlobalFilterModal = lazyWithPreload(() => named(import("./components/GlobalFilterModal"), "GlobalFilterModal"));
const AuthModal = lazyWithPreload(() => named(import("./components/AuthModal"), "AuthModal"));
const DefinitionsManagerModal = lazyWithPreload(() => import("./components/DefinitionsManagerModal"));
const TradeDetailModal = lazyWithPreload(() => import("./components/TradeDetailModal"));
const ShotImport = lazyWithPreload(() => import("./components/shotImport/ShotImport"));

/** Hesaba ait cihaz kayıtları: çıkışta ve başka hesapla girişte silinir */
const ACCOUNT_KEYS = [...RECORD_KEYS, ...Object.values(SYNCED_KEYS), AWAY_KEY, PAYOUTS_KEY, LEGACY_PROP_ACCOUNTS_KEY, STATS_START_KEY];

/** İşlemler ve istatistik başlangıcı (lib/allTradesContext) */
const SharedData = ({ trades, start, children }: { trades: Trade[]; start: StatsStart; children: ReactNode }) => (
  <AllTradesContext.Provider value={trades}>
    <StatsStartContext.Provider value={start}>{children}</StatsStartContext.Provider>
  </AllTradesContext.Provider>
);

/** Sunucunun onayladığı kayıtlar: yazımı hâlâ bekleyenler (bu cihazdan, henüz gitmemiş) sayılmaz */
const confirmedIds = (snap: QuerySnapshot): string[] => snap.docs.filter((d) => !d.metadata?.hasPendingWrites).map((d) => d.id);

/** Gömülü görsel (eski yedek) buluta ayrı belge olarak konur, kayda bağlantısı yazılır; yazım yeniden denenirse bir kez yüklenir */
const withStoredImage = (uid: string, trade: Trade): Trade | (() => Promise<Trade>) => {
  if (!trade.screenshot?.startsWith("data:image")) return trade;
  let ready: Promise<Trade> | undefined;
  return () =>
    (ready ??= saveImage(uid, trade.screenshot!, "trade").then(
      (screenshot) => ({ ...trade, screenshot }),
      (err) => {
        reportCloudError("işlem görseli yükleme", err, "Görsel yüklenemedi, işlem görselsiz kaydedildi.");
        return { ...trade, screenshot: null };
      },
    ));
};

/** Boşta önden indirme sırası: en sık açılanlar önce (işlem formu ve detay açılışta hemen indirilir) */
const IDLE_PRELOAD = [
  // Grafik motoru: ilk açılan işlemde grafik beklemeden çizilir
  () => import("lightweight-charts"),
  GlobalFilterModal.preload,
  DeepAnalysis.preload,
  PropView.preload,
  preloadDataDialog,
  NotesView.preload,
  DefinitionsManagerModal.preload,
];

export default function App() {
  const isClearingRef = useRef(false);
  // Kayıtlar: işlemler, notlar, haftalık değerlendirmeler (cihazda; oturum açıksa bulutla eşitlenir)
  const [trades, setTrades] = useLocalStorageState<Trade[]>(TRADES_KEY, [], normalizeTrades);
  const [notes, setNotes] = useLocalStorageState<Note[]>(NOTES_KEY, [], normalizeNotes);
  const [journals, setJournals] = useLocalStorageState<JournalEntry[]>(JOURNALS_KEY, [], normalizeJournals);

  // Callback'ler listeye bağımlı olmasın: her zaman güncel listeyi ref'ten okurlar. Böylece kaydet/sil
  // fonksiyonlarının kimliği veri değişince değişmez ve alt ekranlar gereksiz yere yeniden çizilmez.
  const tradesRef = useRef(trades);
  tradesRef.current = trades;
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const journalsRef = useRef(journals);
  journalsRef.current = journals;
  const [user, setUser] = useState<User | null>(null);

  // Ayarlar: tanım listeleri, form başlıkları, payout'lar, profil adı (cihaz + bulut ayar belgesi)
  const {
    assets,
    trendTypes,
    poiTimeframes,
    premiumDiscounts,
    levels,
    targets,
    definitionTitles,
    payouts,
    persistAssets,
    persistTrendTypes,
    persistPoiTimeframes,
    persistPremiumDiscounts,
    persistLevels,
    persistTargets,
    persistDefinitionTitles,
    persistPayouts,
    statsStart,
    persistStatsStart,
    forgetAccount,
    learnFromTrade,
    applyImported,
    resetAll: resetSettings,
    profileName,
    setProfileName,
  } = useSettings(user);
  const displayName = profileName ?? user?.displayName ?? null;

  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isGlobalFilterModalOpen, setIsGlobalFilterModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // Veri & Yedekleme: ayarlar menüsünden açılan pencere
  const [isDataOpen, setIsDataOpen] = useState(false);

  // Ana bölüm sekmesi
  const [currentTab, setCurrentTab] = useState<MainTab>("dashboard");

  const tabDir = useDirection(MAIN_TAB_ORDER.indexOf(currentTab));

  const handleTabChange = useCallback((tab: MainTab) => {
    setCurrentTab(tab);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  // Telefonun geri tuşu başka sekmedeyken uygulamadan çıkmaz, Ana Panel'e döner
  useBackLayer(currentTab !== "dashboard", () => handleTabChange("dashboard"));

  // Hesap kapsamı (üst çubuk): PROP ya da DEMO. Uygulama her açılışta PROP ile başlar; seçim oturum içinde tutulur.
  const [activeAccountCategory, setActiveAccountCategory] = useState<AccountCategory>("PROP");

  const handleAccountScopeChange = useCallback((category: AccountCategory) => {
    setActiveAccountCategory(category);
  }, []);

  // Prop ↔ Demo geçişinde açık sekmenin içeriği yeni veriyle yumuşakça gelir (sekme geçişiyle aynı hareket).
  // İçerik yeniden kurulmaz (kaydırma / açık durumlar korunur); yer değiştirmez, yalnızca belirir.
  const scopeAnimRef = useRef<HTMLDivElement>(null);
  const scopeAnimFirst = useRef(true);
  useEffect(() => {
    if (scopeAnimFirst.current) {
      scopeAnimFirst.current = false;
      return;
    }
    const el = scopeAnimRef.current;
    if (!el || typeof el.animate !== "function") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const anim = el.animate(
      [
        { opacity: 0.4 },
        { opacity: 1 },
      ],
      { duration: 160, easing: "ease-out" },
    );
    return () => anim.cancel();
  }, [activeAccountCategory]);

  const accountCategoryCounts = useMemo(() => {
    const counts: Record<AccountCategory, number> = { PROP: 0, DEMO: 0 };
    trades.forEach((t) => {
      counts[getTradeAccountKind(t)]++;
    });
    return counts;
  }, [trades]);

  const {
    globalSelectedAssets,
    setGlobalSelectedAssets,
    globalSelectedSessions,
    setGlobalSelectedSessions,
    globalSelectedStatuses,
    setGlobalSelectedStatuses,
    globalSelectedTypes,
    setGlobalSelectedTypes,
    globalSelectedTrendTypes,
    setGlobalSelectedTrendTypes,
    globalDateLimit,
    setGlobalDateLimit,
    globalExtra,
    setGlobalExtra,
  } = useAppStore();

  const [isPlatformMenuOpen, setIsPlatformMenuOpen] = useState(false);
  // Koşullu `{open && <Modal/>}` çıkış animasyonunu keser: kapanış animasyonu bitene kadar bağlı tut
  const platformMenuMounted = useExitMount(isPlatformMenuOpen);
  const authModalMounted = useExitMount(isAuthModalOpen);
  const globalFilterMounted = useExitMount(isGlobalFilterModalOpen);

  // Kalan sekme/pencere parçalarını boşta önden indir
  useEffect(() => {
    // İşlem formu ve detay: ilk çizimden hemen sonra indirilir, ilk tıklamada içerik bekletmeden gelir
    let warm = 0;
    const t = window.setTimeout(() => {
      AddTradeForm.preload().then(() => {
        // Parça indi: formu boşta, gizli olarak kur
        warm = window.setTimeout(() => startTransition(() => setFormWarm(true)), 300);
      });
      TradeDetailModal.preload();
    }, 0);
    // Parçalar inince sekmeler birer birer, tarayıcı boşta kaldıkça gizli olarak kurulur (tek seferde takılma yapmaz)
    let step = 0;
    let stepTimer = 0;
    const warmNext = () => {
      if (step >= 3) return;
      step += 1;
      const n = step;
      startTransition(() => setWarmLevel(n));
      stepTimer = window.setTimeout(() => {
        const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
        if (w.requestIdleCallback) w.requestIdleCallback(warmNext, { timeout: 1500 });
        else warmNext();
      }, 250);
    };
    const cancel = preloadWhenIdle(IDLE_PRELOAD, 300, warmNext);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(warm);
      window.clearTimeout(stepTimer);
      step = 3;
      cancel();
    };
  }, []);

  // Kaydedilen işlem seçili kapsamın dışında kalıyorsa kullanıcıya nerede göreceği söylenir
  const scopeRef = useRef(activeAccountCategory);
  scopeRef.current = activeAccountCategory;
  const activeScopeKey = scopeKey(activeAccountCategory);
  const activeScopeName = scopeLabel(activeAccountCategory);
  // Haftalık değerlendirme ve boş alan hatırlatması yalnızca hesap kapsamına uyar (tarih/parite filtreleri bunları daraltmaz)
  const scopedTrades = useMemo(
    () => scopeTrades(trades.filter(isAnalyzable), activeAccountCategory),
    [trades, activeAccountCategory],
  );
  // "Son kurulumu kopyala": dizi sırasına güvenmeden en son girilen işlem
  const latestTrade = useMemo(() => trades.reduce<Trade | null>((m, t) => (!m || byCreatedDesc(t, m) < 0 ? t : m), null), [trades]);
  // Düzenlenen / detayı açık işlem
  const [editingTrade, setEditingTrade] = useState<Trade | null>(null);
  const editingTradeRef = useRef(editingTrade);
  editingTradeRef.current = editingTrade;
  const [detailedTrade, setDetailedTrade] = useState<Trade | null>(null);
  const detailMounted = useExitMount(!!detailedTrade);

  // Form visibility state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const isFormOpenRef = useRef(isFormOpen);
  isFormOpenRef.current = isFormOpen;
  // Hızlı kayıt modu (yalnızca temel bilgiler); tercih hatırlanır
  const [formQuickMode, setFormQuickModeState] = useState<boolean>(() => {
    try {
      return localStorage.getItem("trading_form_quick_mode") === "1";
    } catch (e) {
      return false;
    }
  });
  const setFormQuickMode = useCallback((v: boolean) => {
    setFormQuickModeState(v);
    try {
      localStorage.setItem("trading_form_quick_mode", v ? "1" : "0");
    } catch (e) {}
  }, []);
  const formPanelRef = useRef<HTMLDivElement>(null);
  const [isLoading, setIsLoading] = useState(false);
  const loggingOut = useRef(false);
  /** Cihazda tamamlanıp buluta eklenmekte olan işlemler */
  const joining = useRef(new Set<string>());
  const offerAwayUndo = useRef<(list: Trade[]) => void>(() => {});

  // İşlem formu HAZIR bekler: yeni işlem formu açılıştan kısa süre sonra arka planda (gizli) kurulur,
  // "İşlem Ekle"ye basınca yalnızca görünür olur — eksiksiz ve beklemeden. Kapanınca bir sonraki için
  // temiz bir form yine arka planda hazırlanır. Düzenlemede form o işlemle kurulur.
  const [formWarm, setFormWarm] = useState(false);
  // Arka planda sırayla hazırlanan sekme sayısı (Detaylı Analiz → Notlar → Prop)
  const [warmLevel, setWarmLevel] = useState(0);
  const [, setFormRecycle] = useState(0);
  const formSlotRef = useRef<{ seq: number; editing: Trade | null; wasOpen: boolean; needsReset: boolean }>({
    seq: 0,
    editing: null,
    wasOpen: false,
    needsReset: false,
  });
  {
    const slot = formSlotRef.current;
    if (isFormOpen && !slot.wasOpen) {
      slot.wasOpen = true;
      if (slot.needsReset) {
        // Kapanıştan hemen sonra yeniden açıldı: önceki formun içeriği kalmasın
        slot.seq++;
        slot.needsReset = false;
        slot.editing = editingTrade;
      } else if (editingTrade) {
        slot.editing = editingTrade;
      }
    } else if (isFormOpen && editingTrade && slot.editing?.id !== editingTrade.id) {
      slot.editing = editingTrade;
    } else if (!isFormOpen && slot.wasOpen) {
      slot.wasOpen = false;
      slot.needsReset = true;
    }
  }
  const formSlot = formSlotRef.current;
  // Yeni işlem formunun hesap türü: üst çubukta Demo seçiliyse Demo; değilse son işlemin türü (ilk işlemde Prop)
  const defaultAccountKind: AccountCategory =
    activeAccountCategory === "DEMO" ? "DEMO" : latestTrade ? getTradeAccountKind(latestTrade) : "PROP";
  // Görüntüden okunan bir işlem formda açılacaksa form onun değerleriyle kurulur
  const [prefill, setPrefill] = useState<Partial<Trade> | null>(null);
  const formKey = formSlot.editing ? `edit-${formSlot.editing.id}-${formSlot.seq}` : `new-${formSlot.seq}-${defaultAccountKind}${prefill ? "-shot" : ""}`;
  useEffect(() => {
    if (isFormOpen) return;
    const slot = formSlotRef.current;
    if (!slot.needsReset) return;
    // Kapanış animasyonu bitince temiz yeni form arka planda hazırlanır
    const t = window.setTimeout(() => {
      startTransition(() => {
        slot.seq++;
        slot.editing = null;
        slot.needsReset = false;
        setPrefill(null);
        setFormRecycle((x) => x + 1);
      });
    }, 320);
    return () => window.clearTimeout(t);
  }, [isFormOpen]);

  // Oturum: cihazdaki kayıtlar ilk çizimde ekrandadır (Firebase beklenmez); oturum açılınca bulut dinleyicileri kurulur
  useEffect(() => {
    return onAuthStateChanged(auth, (currentUser) => {
      if (currentUser) {
        toast.dismiss("oturum");
        // Cihazda BAŞKA bir hesabın verisi kaldıysa (çıkış yapılmadan hesap değişti) yeni hesaba aktarılmaz.
        // Sahibi olmayan veri (misafir modu) ilk girişte bu hesaba aktarılır — bilinçli davranış.
        let owner: string | null = null;
        try {
          owner = localStorage.getItem(DATA_OWNER_KEY);
        } catch (e) {}
        if (owner && owner !== currentUser.uid) {
          try {
            ACCOUNT_KEYS.forEach((k) => localStorage.removeItem(k));
          } catch (e) {}
          tradesRef.current = [];
          notesRef.current = [];
          journalsRef.current = [];
          setTrades([]);
          setNotes([]);
          setJournals([]);
          forgetAccount();
        }
        try {
          localStorage.setItem(DATA_OWNER_KEY, currentUser.uid);
        } catch (e) {}
      } else if (!loggingOut.current && localStorage.getItem(DATA_OWNER_KEY)) {
        noteOldRemovals(tradesRef.current);
        // Oturum kendiliğinden kapanmış: yeni kayıtlar buluta gitmiyor, bunu bilmek gerekir
        toast((t) => (
          <span className="flex items-center gap-4">
            Oturumun kapanmış, kayıtlar bu cihazda kalıyor.
            <button type="button" onClick={() => { toast.dismiss(t.id); setIsAuthModalOpen(true); }} className="btn-secondary h-9 px-3.5 shrink-0">Giriş Yap</button>
          </span>
        ), { id: "oturum", duration: 12000 });
      }
      setUser(currentUser);
    });
  }, []);

  // Bulut kayıtları (işlemler, notlar, haftalık değerlendirmeler): kullanıcı alanına göre tek alanlı sorgu
  useEffect(() => {
    let unsubscribeTrades: (() => void) | undefined;
    let unsubscribeNotes: (() => void) | undefined;
    let unsubscribeJournals: (() => void) | undefined;

    if (user) {
      if (tradesRef.current.length === 0) {
        setIsLoading(true);
      }

      /** Oturum kapalıyken silinen ve değişen kayıtlar buluta da işlenir; başka cihazda silinmiş olanın işareti kalkar */
      const sendAway = <T extends { id: string }>(
        col: RecordCollection,
        cloud: readonly T[],
        { changed, gone }: { changed: T[]; gone: T[] },
        ready: (item: T) => T | (() => Promise<T>) = (x) => x,
      ) => {
        const failed = (e: unknown) => reportCloudError(`oturum kapalıyken değişen ${col} aktarımı`, e, "Oturum kapalıyken yapılan bazı değişiklikler buluta aktarılamadı.");
        changed.forEach((x) => saveRecord(user.uid, col, x.id, ready(x), { isNew: false }).then(() => settleAway(col, [x.id]), failed));
        gone.forEach((x) => removeRecord(col, x.id).then(() => settleAway(col, [x.id]), failed));
        const there = new Set(cloud.map((x) => x.id));
        settleAway(col, Object.keys(awayRecords(col)).filter((id) => !there.has(id)));
      };

      // --- TRADES ---
      const qTrades = query(
        collection(db, "trades"),
        where("userId", "==", user.uid)
      );
      // Buluta hiç gönderilmemiş kayıtlar (giriş yapmadan girilen, ulaşamamış) ilk sunucu görüntüsünde yüklenir. Sonrasında
      // bulut tek doğru kaynaktır; başka cihazda silinen kayıt geri yüklenmez (bkz. syncedIds).
      let tradesInitialSyncDone = false;
      unsubscribeTrades = watchCloud<QuerySnapshot>(
        // `includeMetadataChanges`: önbellek sunucuyla aynıysa bile onay haberi gelir (gelmezse gönderilmemiş kayıtlar ve grafikler bekler)
        (next, fail) => onSnapshot(qTrades, { includeMetadataChanges: true }, next, fail),
        (querySnapshot) => {
          const fromCache = querySnapshot.metadata.fromCache;
          const cloudTrades: Trade[] = [];
          // Eski biçimde değer taşıyan belgeler (Türkiye saatli giriş, London, CRT 01:00 …): ilk sunucu görüntüsünde bir kez yeni biçimiyle yazılır
          const renamed: Trade[] = [];
          querySnapshot.forEach((docSnap) => {
            const data = docSnap.data();
            const t = normalizeTrade({ ...data, id: docSnap.id });
            cloudTrades.push(t);
            if (!fromCache && !tradesInitialSyncDone && hasRenamedValues(data, t)) renamed.push(t);
          });
          if (renamed.length && !fromCache && !tradesInitialSyncDone) {
            batchWrite(renamed.filter((t) => isValidTrade(t)), (batch, t) => batch.set(doc(db, "trades", t.id), cleanForFirestore({ ...t, userId: user.uid })))
              .catch((e) => reportCloudError("işlem değerlerini yeni adlara güncelleme", e));
          }
          if (isClearingRef.current) {
            setTrades([]);
            return;
          }
          // Giriş yapılmadan tamamlanan işlemler: cihazdaki saat, fiyat ve grafik bulut kaydına eklenir
          const mine = new Map(tradesRef.current.map((t) => [t.id, t] as const));
          const marks = awayRecords("trades");
          const completed: { id: string; patch: Partial<Trade> }[] = [];
          cloudTrades.forEach((t, i) => {
            const local = mine.get(t.id);
            const patch = local && !marks[t.id] && !isBeingWritten(t.id) ? missingInCloud(t, local) : null;
            if (!patch) return;
            cloudTrades[i] = { ...t, ...patch };
            if (!joining.current.has(t.id)) completed.push({ id: t.id, patch });
          });
          completed.forEach(({ id, patch }) => {
            joining.current.add(id);
            patchRecord("trades", id, patch).then(
              () => joining.current.delete(id),
              // Reddedilen ekleme bu oturumda yeniden denenmez (her red yeni bir görüntü getirir, döngüye girerdi); cihazda durur
              (e) => reportCloudError("tamamlanan işlemi buluta ekleme", e),
            );
          });
          // Birleştirme saf fonksiyonla (lib/recordStore); yan etkiler (yükleme) güncelleyicinin dışında
          const away = applyAway(cloudTrades, tradesRef.current, marks);
          const opts = { fromServer: !fromCache, held: heldRecords, synced: loadSyncedIds("trades"), sort: byCreatedDesc<Trade> };
          if (!fromCache && !tradesInitialSyncDone) {
            tradesInitialSyncDone = true;
            sendAway("trades", cloudTrades, { ...away, changed: away.changed.filter((t) => isValidTrade(t)) }, (t) => withStoredImage(user.uid, t));
            if (away.gone.length) offerAwayUndo.current(away.gone);
            mergeCloudSnapshot(away.list, tradesRef.current, opts)
              .unsent.filter((t) => isValidTrade(t) && !isBeingWritten(t.id))
              .forEach((trade) => {
                saveRecord(user.uid, "trades", trade.id, trade, { isNew: true }).catch((e) =>
                  reportCloudError("yerel işlemi buluta aktarma", e, "Bazı yerel işlemler buluta aktarılamadı."),
                );
              });
          }
          if (!fromCache) saveSyncedIds("trades", confirmedIds(querySnapshot));
          // Liste güncel durumdan birleştirilir (aynı anda yapılan iyimser ekleme kaybolmasın)
          setTrades((prev) => mergeCloudSnapshot(away.list, prev, opts).list);
          setIsLoading(false);
        },
        (err) => {
          reportCloudError("işlemleri okuma", err, "İşlemler buluttan okunamadı; cihazdaki kopya gösteriliyor.");
          setIsLoading(false);
        },
        refreshSession,
      );

      // --- NOTLAR / HAFTALIK DEĞERLENDİRMELER ---
      // İkisi de işlemlerle aynı kuralla senkronlanır
      const watchCollection = <T extends { id: string }>(
        colName: "notes" | "journals",
        getLocal: () => T[],
        setLocal: Dispatch<SetStateAction<T[]>>,
        sortFn: (a: T, b: T) => number,
        revive: (raw: unknown) => T | null,
      ) => {
        let initialSyncDone = false;
        return watchCloud<QuerySnapshot>(
          (next, fail) => onSnapshot(query(collection(db, colName), where("userId", "==", user.uid)), { includeMetadataChanges: true }, next, fail),
          (snap) => {
            const cloud: T[] = [];
            // Buluttaki bozuk / eksik alanlı kayıt ekranı çökertmez: onarılır ya da atlanır
            snap.forEach((d) => {
              const item = revive({ ...d.data(), id: d.id });
              if (item) cloud.push(item);
            });
            if (isClearingRef.current) {
              setLocal([]);
              return;
            }
            const away = applyAway(cloud, getLocal(), awayRecords(colName));
            const opts = { fromServer: !snap.metadata.fromCache, held: heldRecords, synced: loadSyncedIds(colName), sort: sortFn };
            if (!initialSyncDone && !snap.metadata.fromCache) {
              initialSyncDone = true;
              sendAway(colName, cloud, away);
              mergeCloudSnapshot(away.list, getLocal(), opts).unsent.filter((x) => !isBeingWritten(x.id)).forEach((item) => {
                saveRecord(user.uid, colName, item.id, item, { isNew: true })
                  .catch((e) => reportCloudError(`yerel ${colName} aktarımı`, e, "Bazı yerel kayıtlar buluta aktarılamadı."));
              });
            }
            if (!snap.metadata.fromCache) saveSyncedIds(colName, confirmedIds(snap));
            // Güncel durumdan birleştirilir: aynı anda yapılan iyimser ekleme / silme kaybolmaz
            setLocal((prev) => mergeCloudSnapshot(away.list, prev, opts).list);
          },
          (err) => reportCloudError(`${colName} okuma`, err, "Notlar / haftalık değerlendirmeler buluttan okunamadı; cihazdaki kopya gösteriliyor."),
          refreshSession,
        );
      };
      unsubscribeNotes = watchCollection<Note>("notes", () => notesRef.current, setNotes, byUpdatedDesc, normalizeNote);
      unsubscribeJournals = watchCollection<JournalEntry>("journals", () => journalsRef.current, setJournals, byJournalDateDesc, normalizeJournal);
    } else {
      setIsLoading(false);
    }

    return () => {
      if (unsubscribeTrades) unsubscribeTrades();
      if (unsubscribeNotes) unsubscribeNotes();
      if (unsubscribeJournals) unsubscribeJournals();
    };
  }, [user]);

  // Diğer sekmede değişen kayıtlar alınır (tanım listeleri, başlıklar ve payout'lar useSettings'te eşitlenir)
  useEffect(() => {
    // Yalnızca kayıt anahtarları (ya da tümden temizleme: key null) dinlenir; aynı içerik gelirse referans
    // korunur (reconcileList), liste ve analizler gereksiz yere yeniden çizilmez.
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key !== null && !(RECORD_KEYS as readonly string[]).includes(e.key)) return;
      if (e.key === null || e.key === TRADES_KEY) {
        const tradesRaw = readStoredArray(TRADES_KEY);
        if (tradesRaw) setTrades((prev: Trade[]) => reconcileList(prev, normalizeTrades(tradesRaw)));
      }
      if (e.key === null || e.key === NOTES_KEY) {
        const notesRaw = readStoredArray(NOTES_KEY);
        if (notesRaw) setNotes((prev: Note[]) => reconcileList(prev, normalizeNotes(notesRaw)));
      }
      if (e.key === null || e.key === JOURNALS_KEY) {
        const journalsRaw = readStoredArray(JOURNALS_KEY);
        if (journalsRaw) setJournals((prev: JournalEntry[]) => reconcileList(prev, normalizeJournals(journalsRaw)));
      }
    };
    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, []);

  const handleLogout = useCallback(async () => {
    setIsSettingsOpen(false);
    try {
      // Buluta henüz ulaşmamış değişiklikler varsa kısa süre beklenir (çevrimdışıysa aynı hesapla girince gönderilir)
      const flushed = await Promise.race([
        waitForPendingWrites(db).then(() => true, () => false),
        new Promise<boolean>((r) => window.setTimeout(() => r(false), 4000)),
      ]);
      // Buluta hiç ulaşamamış kayıtlar çıkışta silinmez: cihazda kalır, aynı hesapla girince gönderilir
      const unsent = <T extends { id: string }>(list: T[]) => list.filter((x) => isOnlyOnDevice(x.id));
      const left = { trades: unsent(tradesRef.current), notes: unsent(notesRef.current), journals: unsent(journalsRef.current) };
      const leftCount = left.trades.length + left.notes.length + left.journals.length;
      muteAuthErrors();
      loggingOut.current = true;
      if (leftCount) toast(`${leftCount} kayıt buluta ulaşmadı, bu cihazda duruyor. Aynı hesapla girince gönderilecek.`, { duration: 7000 });
      else if (!flushed) toast("Bazı değişiklikler henüz buluta ulaşmadı. Aynı hesapla tekrar girince gönderilecek.");
      await logout();
      try {
        [...ACCOUNT_KEYS, ...(leftCount ? [] : [DATA_OWNER_KEY])].forEach((k) => localStorage.removeItem(k));
      } catch (e) {}
      setTrades(left.trades);
      setNotes(left.notes);
      setJournals(left.journals);
      forgetAccount();
    } catch (err) {
      console.error("Logout error:", err);
    } finally {
      loggingOut.current = false;
    }
  }, [setTrades, setNotes, setJournals, forgetAccount]);

  /** Profil adı: Firebase profili + ayar belgesi (diğer cihazlar da görür). Başarılıysa true. */
  const handleUpdateUsername = useCallback(async (newUsername: string): Promise<boolean> => {
    if (!user) return false;
    const trimmed = newUsername.trim();
    if (!trimmed) {
      toast.error("Kullanıcı Adı Boş Olamaz");
      return false;
    }
    try {
      await updateProfile(user, { displayName: trimmed });
      setProfileName(trimmed);
      await writeSettings(user.uid, { displayName: trimmed });
      toast.success("Kullanıcı Adı Güncellendi");
      return true;
    } catch (err) {
      console.error("Kullanıcı adı güncellenirken hata oluştu:", err);
      toast.error("Kullanıcı Adı Güncellenemedi, Tekrar Dene");
      return false;
    }
  }, [user, setProfileName]);

  // Az önce kaydedilen işlem: listede satırı bir kez parlar
  const [freshId, setFreshId] = useState<string | null>(null);
  useEffect(() => {
    if (!freshId) return;
    const t = window.setTimeout(() => setFreshId(null), 3500);
    return () => window.clearTimeout(t);
  }, [freshId]);

  // İşlem kaydet (yeni ya da düzenleme)
  const handleSaveTrade = useCallback(
    (tradeData: Partial<Trade>, opts?: { successMessage?: string }) => {
      const prepared = prepareTradeSave(tradesRef.current, tradeData, Date.now(), () => `trade-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
      const { isNew } = prepared;
      const finalTradeId = prepared.trade.id;
      const existingTrade = prepared.previous;
      // Eski alanlar (Liquidity Sweep, entry metni, bias, spread, çıkış nedeni) temizlenir
      const initialTrade = normalizeTrade(prepared.trade);

      // İyimser güncelleme (misafirde yerel kayıt useLocalStorageState ile yazılır)
      setTrades((prevTrades) => upsertById(prevTrades, initialTrade, byCreatedDesc));

      if (user) {
        // Bulut yazımı arka planda: yavaş / çevrimdışı bağlantı formu açık tutmaz
        saveRecord(user.uid, "trades", finalTradeId, withStoredImage(user.uid, initialTrade), { isNew }).catch((err) => {
          if (isOnlyOnDevice(finalTradeId)) {
            reportWriteError("işlem kaydı", err, "İşlem buluta kaydedilemedi; bu cihazda duruyor, site yeniden açılınca tekrar gönderilir.");
            return;
          }
          reportWriteError("işlem kaydı", err, "Değişiklik buluta kaydedilemedi, işlem eski haline döndü.");
          setTrades((current) => rollbackUpsert(current, finalTradeId, existingTrade));
        });
      } else noteAway("trades", [{ before: existingTrade, after: initialTrade }]);

      // Yeni girilen parite ve işlem tipi tanım listelerine eklenir
      learnFromTrade(tradeData);

      if (!inScope(initialTrade, scopeRef.current)) {
        toast.success(`İşlem ${isNew ? "kaydedildi" : "güncellendi"}. Görmek için üstten ${getTradeAccountName(initialTrade)} seç.`, { duration: 5000 });
      } else {
        toast.success(opts?.successMessage || `${initialTrade.asset} ${rText(initialTrade.rr)} ${isNew ? "Kaydedildi" : "Güncellendi"}`);
        if (isNew) {
          // Yeni satır kısa süre vurgulanır, toplam ve eğri büyüyerek yeni değere geçer: sayfanın başı görünsün
          setFreshId(finalTradeId);
          if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "smooth" });
        }
      }
      setEditingTrade(null);
      setIsFormOpen(false);
    },
    [user, setTrades, learnFromTrade],
  );

  // Fiyat kayıtları (grafikler, işlem tipi, girişten sonrası) arka planda hesaplanır; işlemin yalnızca o alanı yazılır. Girişi ve bulutu
  // beklemez: buluta yazılamayan kayıt cihazda durur, bulut görüntüsü gelince eklenir (missingInCloud)
  const saveMarketRecords = useCallback((list: MarketUpdate[]) => {
    const byId = new Map(list.map((x) => [x.id, x.market]));
    setTrades((prev) => prev.map((t) => (byId.has(t.id) ? { ...t, market: byId.get(t.id) } : t)));
    if (!user) return;
    // O sırada yazılan ya da buluta hiç ulaşmamış işlem atlanır: kaydı cihazda durur, bir sonraki bulut görüntüsünde eklenir
    list.filter((x) => !isOnlyOnDevice(x.id) && !isBeingWritten(x.id)).forEach((x) => {
      patchRecord("trades", x.id, { market: x.market }).catch((err) => console.warn("Fiyat kaydı buluta yazılamadı:", err));
    });
  }, [user, setTrades]);
  useMarketRecords(trades, saveMarketRecords);

  // Fiyattan bulunan İşlem Tipi'nin elle düzeltilmesi; bulunana dönülünce düzeltme kalkar
  const handleFix = useCallback((id: string, fix: TradeFix) => {
    const before = tradesRef.current.find((t) => t.id === id);
    if (!before) return;
    setTrades((prev) => prev.map((t) => (t.id === id ? { ...t, ...fix } : t)));
    if (!user) {
      noteAway("trades", [{ before, after: before }]);
      return;
    }
    saveRecord(user.uid, "trades", id, { ...before, ...fix }, { isNew: false }).catch((err) => {
      reportWriteError("işlem tipi", err, "Düzeltme buluta kaydedilemedi, geri alındı.");
      const undone = Object.fromEntries(Object.keys(fix).map((k) => [k, before[k as keyof TradeFix]]));
      setTrades((prev) => prev.map((t) => (t.id === id ? { ...t, ...undone } : t)));
    });
  }, [user, setTrades]);

  // İşlem Geçmişi: sayfaya yapıştırılan / bırakılan, Yeni İşlem'deki düğmeyle seçilen ya da telefonda paylaşılan ekran görüntüleri
  const [shots, setShots] = useState<Blob[] | null>(null);
  const shotsMounted = useExitMount(!!shots);
  const [shownShots, setShownShots] = useState<Blob[] | null>(null);
  const shotInputRef = useRef<HTMLInputElement>(null);
  /** Seçilen görüntüler kayıtlı işlemleri tamamlamak için mi (Detaylı Analiz'deki "Görüntü Seç") */
  const completing = useRef(false);
  const [shotsComplete, setShotsComplete] = useState(false);
  const openShots = useCallback((files: Blob[], complete = false) => {
    if (!files.length) return;
    // Yarım kalan form silinmez
    if (formPanelRef.current?.querySelector("[data-dirty]") && isFormOpenRef.current) {
      toast("Önce Açık Formu Kaydet ya da Kapat");
      return;
    }
    setDetailedTrade(null);
    setIsFormOpen(false);
    setShotsComplete(complete);
    setShownShots(files);
    setShots(files);
  }, []);
  const closeShots = useCallback(() => setShots(null), []);
  const pickShots = useCallback((complete: boolean) => {
    completing.current = complete;
    // Okuyucu, görüntü seçilirken iner
    void import("./lib/shotReader").then((m) => m.warmReader());
    ShotImport.preload();
    shotInputRef.current?.click();
  }, []);
  const pickNewShots = useCallback(() => pickShots(false), [pickShots]);
  const pickMissingShots = useCallback(() => pickShots(true), [pickShots]);
  const draggingShot = useShotInput(openShots);

  /** Kaydedilen son görüntüler: Kaydet'e arka arkaya basılırsa ikinci basış sayılmaz */
  const savedShots = useRef<Blob[] | null>(null);
  const handleImportShots = useCallback((read: Partial<Trade>[], patches: Partial<Trade>[], left: { known: number; review: number }) => {
    if (!shots || savedShots.current === shots) return;
    savedShots.current = shots;
    setShots(null);
    const now = Date.now();
    // Kimlik pozisyonun kendisinden çıkar (shotId): başka cihazdan da eklense işlem bir tanedir. Silinmişse yeni kimlikle eklenir
    const removed = loadSyncedIds("trades");
    const fresh = read.filter((t) => !tradesRef.current.some((x) => x.id === t.id)).map((t) => (t.id && removed.has(t.id) ? { ...t, id: undefined } : t));
    const list = [...fresh, ...patches]
      .map((data, i) => prepareTradeSave(tradesRef.current, data, now + i, () => `trade-${now + i}-${Math.random().toString(36).slice(2, 6)}`))
      .map((p) => ({ ...p, trade: normalizeTrade(p.trade) }));
    if (!list.length) return;
    tradesRef.current = list.reduce((acc, p) => upsertById(acc, p.trade, byCreatedDesc), tradesRef.current);
    setTrades((prev) => list.reduce((acc, p) => upsertById(acc, p.trade, byCreatedDesc), prev));
    if (user) {
      list.forEach(({ trade, isNew, previous }) => {
        const sent = isNew
          ? createRecord(user.uid, "trades", trade.id, trade).then((there) => { if (there) setTrades((cur) => cur.map((t) => (t.id === trade.id ? normalizeTrade({ ...there, id: trade.id } as Trade) : t))); })
          : saveRecord(user.uid, "trades", trade.id, trade);
        sent.catch((err) => {
          reportWriteError("işlem geçmişi", err, "Bazı işlemler buluta kaydedilemedi.");
          if (!isOnlyOnDevice(trade.id)) setTrades((cur) => rollbackUpsert(cur, trade.id, previous));
        });
      });
    } else noteAway("trades", list.map(({ previous, trade }) => ({ before: previous, after: trade })));
    fresh.forEach((t) => learnFromTrade(t));
    const shown = list.filter((p) => p.isNew).sort((a, b) => byCreatedDesc(a.trade, b.trade))[0]?.trade;
    if (shown) {
      setFreshId(shown.id);
      if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: "smooth" });
    }
    const counts = ([[fresh.length, "Kaydedildi"], [patches.length, "Tamamlandı"], [left.known, "Zaten Kayıtlı"], [left.review, "İncelenmedi"]] as const).filter(([n]) => n);
    const text = counts.map(([n, what], i) => `${n} ${i ? "" : "İşlem "}${what}`).join(", ");
    if (shown && !inScope(shown, scopeRef.current)) toast.success(`${text}. Görmek için üstten ${getTradeAccountName(shown)} seç.`, { duration: 5000 });
    else toast.success(text);
  }, [shots, user, setTrades, learnFromTrade]);

  // Listedeki satır formda açılır: yanlış okunan alan orada düzeltilir
  const editShot = useCallback((draft: Partial<Trade>) => {
    setShots(null);
    setEditingTrade(null);
    setPrefill(draft);
    setIsFormOpen(true);
  }, []);

  // Start Edit Mode action
  const handleStartEdit = useCallback((trade: Trade) => {
    setEditingTrade(trade);
    setIsFormOpen(true);
    setDetailedTrade(null);
  }, []);

  const handleCancelEdit = useCallback(() => {
    setEditingTrade(null);
    setIsFormOpen(false);
  }, []);

  const formIsClean = useCallback(() => !formPanelRef.current?.querySelector("[data-dirty]"), []);

  // Kararlı aç / kapat fonksiyonları: üst çubuk ve pencereler React.memo ile korunur, her App çiziminde yeniden çizilmez
  const closeGlobalFilter = useCallback(() => setIsGlobalFilterModalOpen(false), []);
  const closePlatformMenu = useCallback(() => setIsPlatformMenuOpen(false), []);
  const closeAuthModal = useCallback(() => setIsAuthModalOpen(false), []);
  const closeDataDialog = useCallback(() => setIsDataOpen(false), []);
  const openGlobalFilter = useCallback(() => setIsGlobalFilterModalOpen(true), []);
  const openPlatformMenu = useCallback(() => setIsPlatformMenuOpen(true), []);
  const openAuthModal = useCallback(() => setIsAuthModalOpen(true), []);
  const openDataDialog = useCallback(() => setIsDataOpen(true), []);
  const editFromDataDialog = useCallback((t: Trade) => {
    setIsDataOpen(false);
    handleStartEdit(t);
  }, [handleStartEdit]);
  // Marka: ana paneldeyse başa kayar, değilse ana panele döner
  const goHome = useCallback(() => {
    if (currentTab !== "dashboard") handleTabChange("dashboard");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [currentTab, handleTabChange]);

  const handleCloseTradeDetail = useCallback(() => {
    setDetailedTrade(null);
  }, []);

  // İşlem detayında ← / → gezinme: açıldığı listenin sırası (kimlikler) saklanır,
  // işlemler her zaman güncel kayıttan çözülür.
  const [detailNavIds, setDetailNavIds] = useState<string[] | null>(null);
  const openTradeDetail = useCallback((t: Trade, list?: Trade[]) => {
    setDetailedTrade(t);
    setDetailNavIds(list ? list.map((x) => x.id) : null);
  }, []);
  const detailNavList = useMemo(() => {
    if (!detailNavIds) return null;
    const byId = new Map(trades.map((t) => [t.id, t] as const));
    return detailNavIds.map((id) => byId.get(id)).filter((t): t is Trade => !!t);
  }, [detailNavIds, trades]);

  // Klavye kısayolları: N yeni işlem, / işlem araması, 1–4 ana sekmeler.
  // Yazı alanındayken, değiştirici tuşla birlikte ya da herhangi bir pencere / menü açıkken (hasLayer) çalışmaz.
  useEffect(() => {
    const handleShortcut = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (hasLayer()) return;
      const key = e.key;
      if (key === 'n' || key === 'N') {
        e.preventDefault();
        setEditingTrade(null);
        setIsFormOpen(true);
      } else if (key === '/') {
        e.preventDefault();
        const focusSearch = () => {
          const input = document.getElementById('trade-search') as HTMLInputElement | null;
          if (!input) return false;
          input.focus({ preventScroll: true });
          input.scrollIntoView({ block: 'center', behavior: 'smooth' });
          input.select();
          return true;
        };
        if (currentTab === 'dashboard' && focusSearch()) return;
        handleTabChange('dashboard');
        // Sekme içeriği yüklenince alana odaklanır
        let tries = 0;
        const tick = () => { if (!focusSearch() && ++tries < 30) window.setTimeout(tick, 50); };
        window.setTimeout(tick, 50);
      } else if (!e.shiftKey && key >= '1' && key <= String(MAIN_TAB_ORDER.length)) {
        e.preventDefault();
        handleTabChange(MAIN_TAB_ORDER[Number(key) - 1]);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [currentTab, handleTabChange]);

  // Grafik linki yapıştırma (Ctrl+V, bir yazı alanında değilken):
  // - işlem detayı açıksa link o işleme eklenir (varsa eskisinin yerine geçer)
  // - başka pencere açık değilse link eklenmiş yeni işlem formu açılır
  // - form açıkken form kendisi yakalar (AddTradeForm)
  const [pendingChart, setPendingChart] = useState<string | null>(null);
  const clearPendingChart = useCallback(() => setPendingChart(null), []);
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || isFormOpen) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      const link = normalizeChartLink((e.clipboardData?.getData("text") || "").trim());
      if (!link || !isHttpLink(link)) return;
      if (detailedTrade) {
        e.preventDefault();
        // Kaydın güncel hali: detay açıkken başka cihazda değişmiş olabilir
        const t = tradesRef.current.find((x) => x.id === detailedTrade.id) ?? detailedTrade;
        const had = !!t.screenshot;
        handleSaveTrade({ ...t, screenshot: link }, { successMessage: had ? "Grafik Linki Değiştirildi" : "Grafik Linki İşleme Eklendi" });
        setDetailedTrade((cur: Trade | null) => (cur && cur.id === t.id ? { ...cur, screenshot: link } : cur));
        return;
      }
      if (hasLayer()) return;
      e.preventDefault();
      setPendingChart(link);
      setEditingTrade(null);
      setIsFormOpen(true);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [isFormOpen, detailedTrade, handleSaveTrade]);

  // Telefondaki kısayollar ve TradingView'dan paylaşılan grafik linki
  useEffect(() => {
    watchLaunch((l) => {
      if ("tab" in l) {
        handleTabChange(l.tab);
        return;
      }
      // Telefonda galeriden ya da MT5'ten "Paylaş" ile gelen ekran görüntüsü
      if ("shots" in l) {
        void takeSharedShots().then((files) => openShots(files));
        return;
      }
      setDetailedTrade(null);
      setEditingTrade(null);
      if (l.chart) setPendingChart(l.chart);
      setIsFormOpen(true);
    });
  }, [handleTabChange, openShots]);

  // Geri al: silinen işlemler aynı kimlik ve aynı verilerle geri yazılır (görselleri silinmediği için aynen geçerli)
  const restoreTrades = useCallback((list: Trade[]) => {
    setTrades((current) => list.reduce((acc, t) => restoreDeleted(acc, t, byCreatedDesc), current));
    if (!user) {
      noteAway("trades", list.map((after) => ({ after })));
      return;
    }
    const uid = user.uid;
    list.forEach((t) => {
      saveRecord(uid, "trades", t.id, withStoredImage(uid, t), { isNew: true }).catch((err) =>
        reportWriteError("işlemi geri alma", err, "İşlem buluta geri yazılamadı; bu cihazda duruyor, site yeniden açılınca tekrar gönderilir."),
      );
    });
  }, [user, setTrades]);

  // Art arda silinen işlemler çubuk açıkken birlikte geri gelir
  const deletedRef = useRef<{ token: number; list: Trade[] }>({ token: 0, list: [] });
  const offerTradeUndo = useCallback((list: Trade[], away = false) => {
    const t = list[0];
    const text = away ? (
      <><span className="font-semibold text-zinc-100">{list.length} İşlem</span> Buluttan da Silindi</>
    ) : list.length > 1 ? (
      <><span className="font-semibold text-zinc-100">{list.length} İşlem</span> Silindi</>
    ) : (
      <><span className="font-semibold text-zinc-100">{t.asset || "İşlem"}</span> {t.type === "LONG" ? "Long " : t.type === "SHORT" ? "Short " : ""}Silindi</>
    );
    deletedRef.current = { token: offerUndo(text, () => restoreTrades(list)), list };
  }, [restoreTrades]);
  // Oturum kapalıyken silinenler girişte buluttan da silinir: o da geri alınabilir
  offerAwayUndo.current = (list) => offerTradeUndo(list, true);

  // İşlem sil: onay sorulmaz, hemen silinir; geri alma çubuğu açılır
  const handleDeleteTrade = useCallback(
    (id: string) => {
      // Silinecek kayıt, setState güncelleyicisinin içinden DEĞİL, mevcut listeden okunur:
      // güncelleyici gecikmeli çalışabildiğinden önceki sürümde bulut silme çağrısı hiç yapılmıyordu
      // ve silinen işlem bir sonraki senkronizasyonda geri geliyordu.
      const deletedTrade = tradesRef.current.find((t) => t.id === id);

      setTrades((prevTrades) => removeById(prevTrades, id));

      if (user) {
        removeRecord("trades", id).catch((err) => {
          reportWriteError("işlem silme", err, "İşlem buluttan silinemedi, geri yüklendi.");
          setTrades((current) => restoreDeleted(current, deletedTrade, byCreatedDesc));
          const { token, list } = deletedRef.current;
          if (!isUndoOpen(token)) return;
          const rest = list.filter((t) => t.id !== id);
          if (rest.length) offerTradeUndo(rest);
          else closeUndo(token);
        });
      } else if (deletedTrade) noteAway("trades", [{ before: deletedTrade }]);

      if (deletedTrade) {
        const { token, list } = deletedRef.current;
        offerTradeUndo([...(isUndoOpen(token) ? list.filter((t) => t.id !== id) : []), deletedTrade]);
      }
      setDetailedTrade((prev) => (prev?.id === id ? null : prev));
      // Düzenlenmekte olan işlem silindiyse form da kapanır
      if (editingTradeRef.current?.id === id) {
        setEditingTrade(null);
        setIsFormOpen(false);
      }
    },
    [user, setTrades, offerTradeUndo]
  );

  // Haftanın plana uygunluğu: işaretler işlemlerin kendisine yazılır (undefined: işaret kalkar)
  const applyPlanMarks = useCallback((marks: Map<string, boolean | undefined>) => {
    const changed = tradesRef.current.filter((t) => marks.has(t.id) && t.onPlan !== marks.get(t.id));
    if (!changed.length) return;
    setTrades((prev) => prev.map((t) => (marks.has(t.id) ? { ...t, onPlan: marks.get(t.id) } : t)));
    if (!user) {
      noteAway("trades", changed.map((before) => ({ before, after: before })));
      return;
    }
    changed.forEach((before) => {
      saveRecord(user.uid, "trades", before.id, { ...before, onPlan: marks.get(before.id) }, { isNew: false }).catch((err) => {
        reportWriteError("plana uygunluk işareti", err, "İşaret buluta kaydedilemedi, geri alındı. Tekrar dene.");
        setTrades((current) => current.map((t) => (t.id === before.id ? { ...t, onPlan: before.onPlan } : t)));
      });
    });
  }, [user, setTrades]);
  const handleMarkPlan = useCallback((marks: Map<string, boolean>) => {
    const before = new Map(tradesRef.current.filter((t) => marks.has(t.id)).map((t) => [t.id, t.onPlan] as const));
    applyPlanMarks(marks);
    const off = [...marks.values()].filter((v) => !v).length;
    const on = marks.size - off;
    const text = !off ? (on > 1 ? "Hepsi Uydu" : "Uydu") : !on ? (off > 1 ? "Hiçbiri Uymadı" : "Uymadı") : `${on} Uydu, ${off} Uymadı`;
    offerUndo(<><span className="font-semibold text-zinc-100">{text}</span> Olarak Kaydedildi</>, () => applyPlanMarks(before));
  }, [applyPlanMarks]);

  // Tanımlamalar'da bir öğe yeniden adlandırılınca, ona bağlı tüm işlemlerdeki değer de güncellenir
  // (aksi halde eski kayıtlar eski adla kalır ve istatistik gruplaması ikiye bölünür).
  const handleRenameDefinition = useCallback(
    (category: string, from: string, typed: string): number => {
      // Listede kaydedilen biçimle aynı (EURUSD, Order Block): işlem ve tanım aynı adı taşısın
      const to = category === "assets" ? canonicalAsset(typed) : titleCase(typed);
      const fromKey = from.trim().toLowerCase();
      const same = (v?: string | null) => typeof v === "string" && v.trim().toLowerCase() === fromKey;

      const patchFor = (t: Trade): Partial<Trade> | null => {
        switch (category) {
          case "assets": return same(t.asset) ? { asset: to } : null;
          case "trendTypes": return same(t.trend) ? { trend: to } : null;
          default: return null;
        }
      };

      // Açık filtrede eski ad seçiliyse yeni adla sürer (liste boş kalmasın)
      const renamed = (list: string[]) => (list.some(same) ? [...new Set(list.map((v) => (same(v) ? to : v)))] : list);
      const store = useAppStore.getState();
      if (category === "assets") store.setGlobalSelectedAssets(renamed(store.globalSelectedAssets));
      if (category === "trendTypes") store.setGlobalSelectedTrendTypes(renamed(store.globalSelectedTrendTypes));

      const before = tradesRef.current.filter((t) => patchFor(t));
      const changed = before.map((t): Trade => ({ ...t, ...patchFor(t) }));
      if (changed.length === 0) return 0;

      const byId = new Map(changed.map((t) => [t.id, t]));
      setTrades((prev) => prev.map((t) => byId.get(t.id) || t));

      if (user) {
        batchWrite(changed.filter((t) => isValidTrade(t)), (batch, t) => batch.set(doc(db, "trades", t.id), cleanForFirestore({ ...t, userId: user.uid })))
          .catch((err) => reportWriteError("tanım adını değiştirme", err, "Yeni ad işlemlere buluttan yazılamadı. Adı yeniden değiştirerek tekrar dene."));
      } else noteAway("trades", before.map((t) => ({ before: t, after: t })));
      return changed.length;
    },
    [user, setTrades]
  );

  const handleSaveNote = useCallback(
    (noteData: Note, options?: { silent?: boolean }) => {
      const prepared = prepareNoteSave(notesRef.current, noteData, () => `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
      const { isNew, note: finalNote, previous: existingNote } = prepared;
      const finalNoteId = finalNote.id;

      setNotes((prevNotes) => upsertById(prevNotes, finalNote, byUpdatedDesc));

      if (user) {
        saveRecord(user.uid, "notes", finalNoteId, finalNote, { isNew }).catch((err) => {
          if (isOnlyOnDevice(finalNoteId)) {
            reportWriteError("not kaydı", err, "Not buluta kaydedilemedi; bu cihazda duruyor, site yeniden açılınca tekrar gönderilir.");
            return;
          }
          reportWriteError("not kaydı", err, "Not buluta kaydedilemedi, son değişiklik geri alındı.");
          setNotes((current) => rollbackUpsert(current, finalNoteId, existingNote));
        });
      } else noteAway("notes", [{ before: existingNote, after: finalNote }]);
      if (!options?.silent) {
        toast.success(isNew ? "Not Kaydedildi" : "Not Güncellendi");
      }
    },
    [user, setNotes],
  );
  const handleDeleteNote = useCallback(
    (id: string) => {
      const deletedNote = notesRef.current.find((n) => n.id === id);

      setNotes((prev) => removeById(prev, id));
      if (user && deletedNote) {
        removeRecord("notes", id).catch((err) => {
          reportWriteError("not silme", err, "Not buluttan silinemedi, geri yüklendi.");
          setNotes((current) => restoreDeleted(current, deletedNote, byUpdatedDesc));
        });
      } else if (deletedNote) noteAway("notes", [{ before: deletedNote }]);
    },
    [user, setNotes],
  );

  // Import all app data from JSON Backup
  const handleImportTrades = useCallback(
    async (
      importedTrades: Trade[],
      importedNotes: Note[] = [],
      importedJournals: JournalEntry[] = [],
      rawImportedSettings: unknown = null
    ): Promise<boolean> => {
      try {
        importedTrades = normalizeTrades(importedTrades);
        // Kurallara uymayan kayıtlar (eksik parite, bilinmeyen sonuç, tarihsiz…) atlanır: tek bozuk kayıt
        // 400'lük toplu yazımın tamamını reddettirmesin
        const skippedTrades = importedTrades.filter((t) => !isValidTrade(t)).length;
        if (skippedTrades > 0) {
          importedTrades = importedTrades.filter((t) => isValidTrade(t));
          toast.error(`${skippedTrades} İşlem Atlandı: Parite, Yön, Sonuç ya da Tarih Eksik`);
        }
        const importedSettings = sanitizeImportedSettings(rawImportedSettings);
        // Not / haftalık değerlendirme: kimliği olmayan bozuk öğeler atlanır (bulut yazımı ve liste çökmesin)
        importedNotes = normalizeNotes(importedNotes);
        importedJournals = normalizeJournals(importedJournals);
        if (user) {
          // Yazım bağlantı gelene kadar bekler; pencere sessizce asılı kalmasın
          if (navigator.onLine === false) {
            toast.error("İnternet bağlantısı yok. Yedek buluta da yazılacağı için bağlanınca tekrar dene.");
            return false;
          }
          // Eski yedeklerdeki gömülü görseller (data URL) görsel koleksiyonuna kaydedilir: Firestore belge sınırı 1 MiB'dir ve
          // tek büyük belge 400'lük toplu yazımın tamamını düşürür. Yüklenemeyen görsel düşer, işlem yine aktarılır.
          let droppedImages = 0;
          importedTrades = await Promise.all(
            importedTrades.map(async (t) => {
              if (typeof t.screenshot !== "string" || !t.screenshot.startsWith("data:image")) return t;
              try {
                return { ...t, screenshot: await saveImage(user.uid, t.screenshot, "trade") };
              } catch {
                droppedImages += 1;
                return { ...t, screenshot: null };
              }
            }),
          );
          if (droppedImages > 0) toast.error(`${droppedImages} işlemin grafiği yüklenemedi, işlemler grafiksiz aktarıldı.`);
          const uid = user.uid;
          const ops = [
            ...importedTrades.map((r) => ({ col: "trades" as const, r })),
            ...importedNotes.map((r) => ({ col: "notes" as const, r })),
            ...importedJournals.map((r) => ({ col: "journals" as const, r })),
          ];
          await batchWrite(ops, (batch, { col, r }) => batch.set(doc(db, col, r.id), cleanForFirestore({ ...r, userId: uid })));
          (["trades", "notes", "journals"] as const).forEach((col) => markSynced(col, ...ops.filter((o) => o.col === col).map((o) => o.r.id)));

          if (importedSettings) {
            // Payout'lar mevcut listeyle birleştirilerek aşağıda persistPayouts ile yazılır
            const { payouts: _po, ...cloudSettings } = importedSettings;
            await writeSettings(user.uid, cloudSettings);
          }
        } else {
          const replaced = <T extends { id: string }>(col: RecordCollection, here: readonly T[], incoming: readonly T[]) => {
            const mine = new Map(here.map((x) => [x.id, x] as const));
            noteAway(col, incoming.map((after) => ({ before: mine.get(after.id), after })));
          };
          replaced("trades", tradesRef.current, importedTrades);
          replaced("notes", notesRef.current, importedNotes);
          replaced("journals", journalsRef.current, importedJournals);
        }

        // Local State and Storage Update (kayıtlar id'ye göre birleştirilir, aynı id'li kayıt yedekten gelenle değişir)
        setTrades((prev) => mergeImported(prev, importedTrades, byCreatedDesc));
        setNotes((prev) => mergeImported(prev, importedNotes, byUpdatedDesc));
        setJournals((prev) => mergeImported(prev, importedJournals, byJournalDateDesc));

        // Tanımlar, başlıklar ve payout'lar (payout'lar id'ye göre birleşir: yedekteki kayıt aynı id'li yerel kaydın yerine geçer)
        if (importedSettings) applyImported(importedSettings, true);

        toast.success(
          `Yedek Yüklendi: ${importedTrades.length} İşlem, ${importedNotes.length} Not, ${importedJournals.length} Haftalık Değerlendirme${importedSettings ? " ve Tanımlamalar" : ""}`
        );
        return true;
      } catch (err) {
        console.error("Import error in App.tsx:", err);
        toast.error("Yedek yüklenemedi. Hiçbir veri kaybolmadı, tekrar dene.");
        return false;
      }
    },
    [user, applyImported, setTrades, setNotes, setJournals],
  );

  // Verileri sıfırla: bulut + cihaz kayıtları ve ayarlar (giriş ve site şifresi oturumu korunur)
  const handleClearAll = useCallback(async (): Promise<boolean> => {
    isClearingRef.current = true;
    try {
      if (user) {
        // 1. Kullanıcının bulut kayıtları silinir. "certificates" kaldırılan özelliğin eski kayıtları için listede kalır.
        //    Giriş (Firebase hesabı) ve profil adı korunur.
        const collectionsToClear = [
          "trades",
          "notes",
          "journals",
          "certificates",
        ];
        let cloudFailed = false;

        for (const colName of collectionsToClear) {
          try {
            const q = query(collection(db, colName), where("userId", "==", user.uid));
            const snapshot = await getDocs(q);
            if (!snapshot.empty) {
              await batchWrite(snapshot.docs, (batch, d) => batch.delete(d.ref));
            }
          } catch (colErr) {
            cloudFailed = true;
            console.error(`Error clearing cloud collection ${colName}:`, colErr);
          }
        }

        // Bulut temizliği tamamlanamadıysa yerel veriyi silme: aksi halde kayıtlar bir sonraki senkronda geri gelir
        if (cloudFailed) {
          toast.error("Buluttaki veriler tamamen silinemedi. Bağlantını kontrol edip tekrar dene, bu cihazdaki veriler duruyor.");
          return false;
        }

        // Ayar belgesi (tanımlamalar, payout'lar vb.)
        try {
          await deleteDoc(doc(db, "settings", user.uid));
        } catch (e) {
          cloudFailed = true;
          console.error("Failed to delete settings doc:", e);
        }

        // Kullanıcının tüm görselleri (Firestore "images" koleksiyonu)
        try {
          await deleteAllUserImages(user.uid);
        } catch (e) {
          cloudFailed = true;
          console.error("Failed to delete storage images:", e);
        }

        if (cloudFailed) {
          toast.error("Buluttaki veriler tamamen silinemedi. Bağlantını kontrol edip tekrar dene, bu cihazdaki veriler duruyor.");
          return false;
        }
      }

      // 2. Tarayıcıdaki tüm uygulama kayıtları silinir. Korunanlar: site şifresi oturumu ve Firebase girişi.
      const preserveKey = (k: string) => k === SITE_TOKEN_KEY || k === DATA_OWNER_KEY || k.startsWith("firebase:");
      try {
        Object.keys(localStorage).forEach((k) => {
          if (!preserveKey(k)) localStorage.removeItem(k);
        });
        Object.keys(sessionStorage).forEach((k) => {
          if (!preserveKey(k)) sessionStorage.removeItem(k);
        });
      } catch (e) {
        console.error("Failed to clear browser storage", e);
      }

      // 3. Uygulama durumu varsayılana döner (tanım listeleri, başlıklar; payout yok)
      setTrades([]);
      setNotes([]);
      setJournals([]);
      resetSettings(!!user);
      handleAccountScopeChange('PROP');

      setGlobalSelectedAssets([]);
      setGlobalSelectedSessions([]);
      setGlobalSelectedStatuses([]);
      setGlobalSelectedTypes([]);
      setGlobalSelectedTrendTypes([]);
      setGlobalDateLimit(DEFAULT_DATE_LIMIT);
      setGlobalExtra(EMPTY_EXTRA_FILTERS);

      setEditingTrade(null);
      setDetailedTrade(null);
      setIsFormOpen(false);
      setIsSettingsOpen(false);
      setIsGlobalFilterModalOpen(false);

      // 4. Dispatch global wipe event
      window.dispatchEvent(new CustomEvent("trading-journal-wipe-all"));

      toast.success("Bütün Veriler ve Ayarlar Silindi");
      return true;
    } catch (err) {
      console.error("Sıfırlama hatası:", err);
      toast.error("Veriler Silinemedi, Tekrar Dene");
      return false;
    } finally {
      isClearingRef.current = false;
    }
  }, [
    user,
    setGlobalSelectedAssets,
    setGlobalSelectedSessions,
    setGlobalSelectedStatuses,
    setGlobalSelectedTypes,
    setGlobalSelectedTrendTypes,
    setGlobalDateLimit,
    setGlobalExtra,
    setTrades,
    setNotes,
    setJournals,
    resetSettings,
    handleAccountScopeChange,
  ]);

  // Kayan zaman pencereleri ("Son 7 / 30 gün", tarih filtresi "Son 1 hafta" …) uygulama günlerce açık kalsa da
  // ilerlesin: saat başı yenilenir (aynı saat içinde değer değişmez, gereksiz yeniden hesap olmaz).
  const [hourTick, setHourTick] = useState(() => Math.floor(Date.now() / 3_600_000));
  useEffect(() => {
    const id = window.setInterval(() => setHourTick(Math.floor(Date.now() / 3_600_000)), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const dateWindowTick = globalDateLimit === "all" ? 0 : hourTick;
  const filteredGlobalTrades = useMemo(
    () =>
      applyGlobalFilters(trades, {
        activeAccountCategory,
        globalDateLimit,
        globalSelectedAssets,
        globalSelectedSessions,
        globalSelectedStatuses,
        globalSelectedTypes,
        globalSelectedTrendTypes,
        globalExtra,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trades, dateWindowTick, globalExtra, activeAccountCategory, globalDateLimit, globalSelectedAssets, globalSelectedSessions, globalSelectedStatuses, globalSelectedTypes, globalSelectedTrendTypes],
  );

  // Aynı hesap türü ve tarih aralığı, öteki filtreler olmadan: günün sırası ve ikinci hakkın kullanım oranı filtreden önceki günlerden çıkar
  const rangeTrades = useMemo(
    () => applyGlobalFilters(trades, { activeAccountCategory, globalDateLimit, globalSelectedAssets: [], globalSelectedSessions: [], globalSelectedStatuses: [], globalSelectedTypes: [], globalSelectedTrendTypes: [] }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trades, dateWindowTick, activeAccountCategory, globalDateLimit],
  );
  const byResult = picksResult(globalSelectedStatuses);

  // İstatistiğe giren işlemler: başlangıç günü seçiliyse o günden bu yana olanlar. Liste, takvim ve haftalar hepsini gösterir
  const statsStartValue = useMemo(() => ({ day: statsStart, edit: openGlobalFilter }), [statsStart, openGlobalFilter]);
  const statTrades = useMemo(() => sinceStart(filteredGlobalTrades, statsStart), [filteredGlobalTrades, statsStart]);
  const scopedStatTrades = useMemo(() => sinceStart(scopedTrades, statsStart), [scopedTrades, statsStart]);
  // İşlem başı R ve güven aralığı
  const overallEdge = useMemo(() => edgeOfTrades(statTrades), [statTrades]);

  const activeFilterCount = useMemo(
    () =>
      globalSelectedAssets.length +
      globalSelectedSessions.length +
      globalSelectedStatuses.length +
      globalSelectedTypes.length +
      globalSelectedTrendTypes.length +
      (globalDateLimit !== DEFAULT_DATE_LIMIT ? 1 : 0) +
      countExtraFilters(globalExtra),
    [
      globalExtra,
      globalSelectedAssets,
      globalSelectedSessions,
      globalSelectedStatuses,
      globalSelectedTypes,
      globalSelectedTrendTypes,
      globalDateLimit,
    ],
  );

  // Açık filtrelerin özeti (Ana Panel ve Detaylı Analiz'in üstündeki satır) ve tek dokunuşla kaldırma
  const filterParts = useMemo(
    () => describeFilters({ globalDateLimit, globalSelectedAssets, globalSelectedSessions, globalSelectedStatuses, globalSelectedTypes, globalSelectedTrendTypes, globalExtra }),
    [globalDateLimit, globalSelectedAssets, globalSelectedSessions, globalSelectedStatuses, globalSelectedTypes, globalSelectedTrendTypes, globalExtra],
  );
  const clearFilters = useCallback(() => {
    setGlobalSelectedAssets([]);
    setGlobalSelectedSessions([]);
    setGlobalSelectedStatuses([]);
    setGlobalSelectedTypes([]);
    setGlobalSelectedTrendTypes([]);
    setGlobalDateLimit(DEFAULT_DATE_LIMIT);
    setGlobalExtra(EMPTY_EXTRA_FILTERS);
  }, [setGlobalSelectedAssets, setGlobalSelectedSessions, setGlobalSelectedStatuses, setGlobalSelectedTypes, setGlobalSelectedTrendTypes, setGlobalDateLimit, setGlobalExtra]);

  const backupSettings = useMemo(() => ({
    assets,
    trendTypes,
    premiumDiscounts,
    poiTimeframes,
    levels,
    targets,
    definitionTitles,
    payouts,
    ...(statsStart ? { statsStart } : {}),
  }), [
    assets,
    trendTypes,
    premiumDiscounts,
    poiTimeframes,
    levels,
    targets,
    definitionTitles,
    payouts,
    statsStart,
  ]);

  // Ana sayfa panelleri: modal aç/kapa (isFormOpen, filtre penceresi vb.) bu bloğu yeniden çizmez.
  // Haftanın sorusu: hafta sonu biten hafta, hafta içi (cevaplanmadıysa) geçen hafta. Uygulama açık kalsa da Cumartesi gelince
  // görünsün diye 5 dakikada bir yeniden bakılır.
  const [weeklyTick, setWeeklyTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setWeeklyTick((n) => n + 1), 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const planAsk = useMemo(() => planQuestion(scopedTrades), [scopedTrades, weeklyTick]);

  const openNewTrade = useCallback(() => {
    setEditingTrade(null);
    setIsFormOpen(true);
  }, [setEditingTrade, setIsFormOpen]);

  // Yalnızca aşağıdaki veriler değişince yeniden hesaplanır; pencereler bu yüzden takılmadan açılır.
  const mainPanes = useMemo(() => (
          <SharedData trades={trades} start={statsStartValue}>
            <div className="relative" data-dir={tabDir || undefined}>
                  <TabPane active={currentTab === "dashboard"}
                    className="stack">
                    {/* Haftanın tek sorusu: cevaplanınca kapanır */}
                    <Collapse open={!!planAsk} gap="var(--page-gap)">
                      {planAsk && (
                        <section className="card card-body" aria-label="Haftanın Sorusu">
                          <PlanCheck
                            key={`${planAsk.weekStart}-${planAsk.open.length}`}
                            when={planAsk.current ? "Bu Hafta" : "Geçen Hafta"}
                            trades={planAsk.open}
                            rest={planAsk.open.length < planAsk.total}
                            onMark={handleMarkPlan}
                          />
                        </section>
                      )}
                    </Collapse>
                    <ActiveFilterNote parts={filterParts} shown={filteredGlobalTrades.length} total={scopedTrades.length} onEdit={openGlobalFilter} onReset={clearFilters} />
                    <SectionErrorBoundary sectionName="Özet">
                      <StatsDashboard edge={overallEdge} trades={statTrades} byResult={byResult} hour={hourTick} hidden={filteredGlobalTrades.length - statTrades.length} />
                    </SectionErrorBoundary>

                    {/* Kurulum alanı boş işlemler (gizlenebilir; yeni eksik işlem olursa yeniden görünür) */}
                    <IncompleteTradesBar trades={scopedStatTrades} onEdit={handleStartEdit} onDelete={handleDeleteTrade} definitionTitles={definitionTitles} />

                    {/* İşlem listesi */}
                    <SectionErrorBoundary sectionName="İşlem Listesi">
                        <TradeList
                          trades={filteredGlobalTrades}
                          onEdit={handleStartEdit}
                          onDelete={handleDeleteTrade}
                          onViewDetails={openTradeDetail}
                          onAdd={openNewTrade}
                          onOpenFilters={openGlobalFilter}
                          filterCount={activeFilterCount}
                          freshId={freshId}
                          filteredOut={scopedTrades.length > 0 && filteredGlobalTrades.length === 0}
                          filterText={filterParts.join(', ')}
                          definitionTitles={definitionTitles}
                        />
                    </SectionErrorBoundary>
                  </TabPane>
                  <TabPane active={currentTab === "deep-analysis"} warm={warmLevel >= 1} className="stack">
                    <ActiveFilterNote parts={filterParts} shown={filteredGlobalTrades.length} total={scopedTrades.length} onEdit={openGlobalFilter} onReset={clearFilters} />
                    <SectionErrorBoundary sectionName="Detaylı Analiz">
                      <DeepAnalysis
                        trades={filteredGlobalTrades}
                        pool={rangeTrades}
                        byResult={byResult}
                        onViewDetails={openTradeDetail}
                        filteredOut={scopedTrades.length > 0 && filteredGlobalTrades.length === 0}
                        onEdit={handleStartEdit}
                        onDelete={handleDeleteTrade}
                        definitionTitles={definitionTitles}
                        onPickShot={pickMissingShots}
                      />
                    </SectionErrorBoundary>
                  </TabPane>
                  <TabPane active={currentTab === "notes"} warm={warmLevel >= 2}>
                    <SectionErrorBoundary sectionName="Notlar">
                      <NotesView
                        notes={notes}
                        onSaveNote={handleSaveNote}
                        onDeleteNote={handleDeleteNote}
                        trades={scopedTrades}
                        weeklyEntries={journals}
                        weeklyScope={activeScopeKey}
                        weeklyScopeName={activeScopeName}
                        weeklyDue={!!planAsk}
                        onMarkPlan={handleMarkPlan}
                        onEditTrade={handleStartEdit}
                        onDeleteTrade={handleDeleteTrade}
                        definitionTitles={definitionTitles}
                      />
                    </SectionErrorBoundary>
                  </TabPane>
                  <TabPane active={currentTab === "prop"} warm={warmLevel >= 3}>
                    <SectionErrorBoundary sectionName="Prop">
                      <PropView payouts={payouts} onChange={persistPayouts} trades={scopedStatTrades} scopeName={activeScopeName} />
                    </SectionErrorBoundary>
                  </TabPane>
            </div>
          </SharedData>
  ), [
    trades, statsStartValue, warmLevel, tabDir, currentTab,
    scopedTrades, filteredGlobalTrades, statTrades, scopedStatTrades, overallEdge, hourTick, freshId,
    filterParts, activeFilterCount, clearFilters, openGlobalFilter,
    planAsk, handleMarkPlan, activeScopeKey, activeScopeName, definitionTitles,
    notes, journals, payouts, persistPayouts,
    handleSaveNote, handleDeleteNote, handleStartEdit, handleDeleteTrade, openTradeDetail, openNewTrade,
  ]);
  // Bir pencere açıkken ya da kapanırken arkadaki sayfa ikinci, araya girilebilen bir çizimle güncellenir: kaydedince pencere
  // hemen kapanmaya başlar, filtrede dokunulan seçenek hemen işaretlenir; liste, eğri ve kırılımlar ardından gelir.
  const windowOpen = isFormOpen || isGlobalFilterModalOpen || isDataOpen || isPlatformMenuOpen || !!detailedTrade;
  const page = useMemo(() => ({ windowOpen, tab: currentTab, scope: activeAccountCategory, content: mainPanes }), [windowOpen, currentTab, activeAccountCategory, mainPanes]);
  const calmPage = useDeferredValue(page);
  const canWait = (windowOpen || calmPage.windowOpen) && calmPage.tab === currentTab && calmPage.scope === activeAccountCategory;
  const panes = canWait ? calmPage.content : mainPanes;

  return (
    <SharedData trades={trades} start={statsStartValue}>
    <div className="min-h-screen bg-zinc-950 text-zinc-100 font-sans antialiased">
      <AppToaster />
      <UndoBar />
      {/* İşlem listelerinde satırın üzerine gelince grafik önizlemesi (masaüstü) */}
      <ChartPeekLayer />
      <AppHeader
        onHome={goHome}
        activeAccountCategory={activeAccountCategory}
        onAccountScopeChange={handleAccountScopeChange}
        accountCategoryCounts={accountCategoryCounts}
        activeFilterCount={activeFilterCount}
        settingsOpen={isSettingsOpen}
        onSettingsOpenChange={setIsSettingsOpen}
        onOpenFilters={openGlobalFilter}
        onOpenData={openDataDialog}
        onOpenDefinitions={openPlatformMenu}
        user={user}
        displayName={displayName}
        onUpdateUsername={handleUpdateUsername}
        onLogin={openAuthModal}
        onLogout={handleLogout}
      />

      {/* Sekme yandan gelirken sayfa genişlemesin: telefonda ekran o an küçülür, üst ve alt çubuk oynardı */}
      <main className="w-full overflow-x-clip">
        <MainTabs current={currentTab} onChange={handleTabChange} onAdd={openNewTrade} aside={ATATURK_QUOTE} />

        <div className="shell pt-4 sm:pt-5 pb-10 flex flex-col">
          {isLoading ? (
            <PanesSkeleton />
          ) : (
            <div ref={scopeAnimRef}>{panes}</div>
          )}
          
            {globalFilterMounted && (
              <SectionErrorBoundary sectionName="Filtre Penceresi" fallback={null} notify>
              <Suspense fallback={null}>
            <GlobalFilterModal
              isOpen={isGlobalFilterModalOpen}
              onClose={closeGlobalFilter}
              assets={assets}
              trendTypes={trendTypes}
              definitionTitles={definitionTitles}
              globalSelectedAssets={globalSelectedAssets}
              setGlobalSelectedAssets={setGlobalSelectedAssets}
              globalSelectedSessions={globalSelectedSessions}
              setGlobalSelectedSessions={setGlobalSelectedSessions}
              globalSelectedStatuses={globalSelectedStatuses}
              setGlobalSelectedStatuses={setGlobalSelectedStatuses}
              globalSelectedTypes={globalSelectedTypes}
              setGlobalSelectedTypes={setGlobalSelectedTypes}
              globalSelectedTrendTypes={globalSelectedTrendTypes}
              setGlobalSelectedTrendTypes={setGlobalSelectedTrendTypes}
              globalDateLimit={globalDateLimit}
              setGlobalDateLimit={setGlobalDateLimit}
              statsStart={statsStart}
              onStatsStart={persistStatsStart}
              trades={scopedTrades}
              matchCount={filteredGlobalTrades.length}
              globalExtra={globalExtra}
              setGlobalExtra={setGlobalExtra}
            />
              </Suspense>
              </SectionErrorBoundary>
            )}

        </div>
      </main>

      {/* Veri & Yedekleme penceresi (ayarlar menüsünden) */}
      <DataDialog
        open={isDataOpen}
        onClose={closeDataDialog}
        trades={trades}
        notes={notes}
        journals={journals}
        settings={backupSettings}
        onImportTrades={handleImportTrades}
        onClearAll={handleClearAll}
        onEditTrade={editFromDataDialog}
        signedIn={!!user}
      />

      {platformMenuMounted && (
        <SectionErrorBoundary sectionName="Tanımlamalar" fallback={null} notify>
        <Suspense fallback={null}>
        <DefinitionsManagerModal
          isOpen={isPlatformMenuOpen}
          onClose={closePlatformMenu}
          trades={trades}
          assets={assets}
          trendTypes={trendTypes}
          premiumDiscounts={premiumDiscounts}
          poiTimeframes={poiTimeframes}
          levels={levels}
          targets={targets}
          definitionTitles={definitionTitles}
          persistAssets={persistAssets}
          persistTrendTypes={persistTrendTypes}
          persistPremiumDiscounts={persistPremiumDiscounts}
          persistPoiTimeframes={persistPoiTimeframes}
          persistLevels={persistLevels}
          persistTargets={persistTargets}
          onRenameDefinition={handleRenameDefinition}
          persistDefinitionTitles={persistDefinitionTitles}
        />
        </Suspense>
        </SectionErrorBoundary>
      )}

      {/* İşlem formu: hep bağlı ve hazır bekler, açılış yalnızca pencerenin geçişidir */}
      {(formWarm || isFormOpen || formSlot.needsReset) && (
        <Dialog
          keep
          open={isFormOpen}
          onClose={handleCancelEdit}
          label={editingTrade ? "İşlemi Düzenle" : "Yeni İşlem"}
          width="sm:max-w-4xl"
          layer={1600}
          panelRef={formPanelRef}
          // Yarım kalan form dışarıya kazara dokunmayla ya da aşağı çekmeyle silinmez; X, Vazgeç, Esc ve geri tuşu kapatır
          canDismiss={formIsClean}
        >
          <SectionErrorBoundary sectionName="İşlem Formu">
            <Suspense fallback={<PaneLoader minHeight={360} label="Form Hazırlanıyor" />}>
              <AddTradeForm
                key={formKey}
                onSave={handleSaveTrade}
                editingTrade={formSlot.editing}
                onCancelEdit={handleCancelEdit}
                assets={assets}
                trendTypes={trendTypes}
                definitionTitles={definitionTitles}
                lastTrade={latestTrade}
                defaultAccountKind={defaultAccountKind}
                quickMode={formQuickMode}
                onQuickModeChange={setFormQuickMode}
                active={isFormOpen}
                pendingChart={pendingChart}
                onPendingChartUsed={clearPendingChart}
                prefill={prefill}
                onPickShot={pickNewShots}
              />
            </Suspense>
          </SectionErrorBoundary>
        </Dialog>
      )}

        {/* İşlem Geçmişi: ekran görüntüsünden kayıt */}
        <input
          ref={shotInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            openShots(Array.from(e.target.files ?? []), completing.current);
            e.target.value = "";
          }}
        />
        {shotsMounted && (
          <SectionErrorBoundary sectionName="İşlem Geçmişi" fallback={null} notify>
          <Suspense fallback={null}>
            <ShotImport
              open={!!shots}
              onClose={closeShots}
              files={shownShots}
              complete={shotsComplete}
              onPick={shotsComplete ? pickMissingShots : pickNewShots}
              trades={trades}
              assets={assets}
              defaultAccountKind={defaultAccountKind}
              onSave={handleImportShots}
              onEdit={editShot}
            />
          </Suspense>
          </SectionErrorBoundary>
        )}
        <DropVeil show={draggingShot} />

        {/* İşlem detayı */}
        {detailMounted && (
          <SectionErrorBoundary sectionName="İşlem Detayı" fallback={null} notify>
          <Suspense fallback={null}>
            <TradeDetailModal
              key="trade-detail-modal"
              trade={detailedTrade}
              onClose={handleCloseTradeDetail}
              onEdit={handleStartEdit}
              onDelete={handleDeleteTrade}
              definitionTitles={definitionTitles}
              navList={detailNavList}
              onNavigate={setDetailedTrade}
              onFix={handleFix}
            />
          </Suspense>
          </SectionErrorBoundary>
        )}


        {/* Giriş penceresi */}
        {authModalMounted && (
          <SectionErrorBoundary sectionName="Giriş Penceresi" fallback={null} notify>
          <Suspense fallback={null}>
            <AuthModal
              isOpen={isAuthModalOpen}
              onClose={closeAuthModal}
            />
          </Suspense>
          </SectionErrorBoundary>
        )}

    </div>
    </SharedData>
  );
}
