import { AllTradesContext } from "./lib/allTradesContext";
import { useState, useEffect, useMemo, useCallback, useRef, Suspense, startTransition, type Dispatch, type SetStateAction } from "react";
import { createPortal, flushSync } from "react-dom";
import { Plus, CalendarRange } from "lucide-react";
import { toast } from "react-hot-toast";
import { collection, query, where, onSnapshot, doc, setDoc, deleteDoc, writeBatch, getDocs, waitForPendingWrites } from "firebase/firestore";
import { onAuthStateChanged, User, updateProfile } from "firebase/auth";
import { Trade, Note, JournalEntry, AccountCategory } from "./types";
import { PAYOUTS_KEY, LEGACY_PROP_ACCOUNTS_KEY } from "./lib/payouts";
import { calculateComprehensiveStats } from "./lib/stats";
import { edgeOfTrades, setGlobalTradeOrder } from "./lib/asiaAnalytics";
import { applyGlobalFilters, countExtraFilters, DEFAULT_DATE_LIMIT, EMPTY_EXTRA_FILTERS } from "./lib/tradeFilters";
import { getTradeAccountKind } from "./constants/constants";
import { computeEdgeDrift } from "./lib/edgeDrift";
import { lazyWithPreload, named, preloadWhenIdle } from "./lib/lazyWithPreload";
import { normalizeTrade, normalizeTrades, isValidTrade, tradeConfirmations, hasRenamedValues } from "./lib/tradeModel";
import { auth, db, logout } from "./lib/firebase";
import { saveImage, deleteAllUserImages } from "./lib/imageStore";
import { reportCloudError, muteAuthErrors } from "./lib/cloudErrors";
import { weeklyReviewDue, currentWeekStart, focusForWeek } from "./lib/weeklyReview";
import { prepareTradeSave, prepareJournalSave, prepareNoteSave, upsertById, removeById, rollbackUpsert, restoreDeleted, mergeCloudSnapshot, reconcileList, byCreatedDesc, byUpdatedDesc, byJournalDateDesc, normalizeNote, normalizeJournal, normalizeNotes, normalizeJournals } from "./lib/recordStore";
import { inScope, scopeKey, scopeLabel, scopeTrades } from "./lib/accountScope";
import { cleanForFirestore, readStoredArray, sanitizeImportedSettings, DATA_OWNER_KEY, TRADES_KEY, NOTES_KEY, JOURNALS_KEY, RECORD_KEYS } from "./lib/appStorage";
import { writeSettings } from "./lib/cloudSettings";
import { useSettings } from "./hooks/useSettings";
import { useExitMount } from "./hooks/useExitMount";
import { useLocalStorageState } from "./hooks/useLocalStorageState";
import { useAppStore } from "./store/useAppStore";
import StatsDashboard from "./components/StatsDashboard";
import TradeList from "./components/TradeList";
import { ChartPeekLayer } from "./components/tradeList/ChartPeek";
import { IncompleteTradesBar } from "./components/dashboard/IncompleteTradesBar";
import { WeeklyFocusBar } from "./components/dashboard/WeeklyFocusBar";
import { PaneLoader } from "./components/common/Deferred";
import { SectionErrorBoundary } from "./components/SectionErrorBoundary";
import { STORAGE_KEY as SITE_TOKEN_KEY } from "./components/PasswordGate";
import { AppHeader } from "./components/app/AppHeader";
import { AppToaster } from "./components/app/AppToaster";
import { UndoBar } from "./components/common/UndoBar";
import { DataDialog, preloadDataDialog } from "./components/app/DataDialog";
import { DateLimitNote } from "./components/app/DateLimitNote";
import { MainTabs, MAIN_TAB_ORDER, type MainTab } from "./components/app/MainTabs";
import { AtaturkQuote } from "./components/app/AtaturkQuote";

// Sabit öğe: her render'da yeni nesne olmasın (MainTabs memo'su bozulmaz)
const ATATURK_QUOTE = <AtaturkQuote className="xl:ml-auto min-w-0" />;
import { normalizeChartLink, isHttpLink } from "./lib/chartUrls";
import { PanesSkeleton, TabPane } from "./components/app/TabPane";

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

/** Boşta önden indirme sırası: en sık açılanlar önce (işlem formu ve detay açılışta hemen indirilir) */
const IDLE_PRELOAD = [
  GlobalFilterModal.preload,
  DeepAnalysis.preload,
  // Detaylı Analiz'in iç parçaları (metrikler + strateji laboratuvarı)
  () => DeepAnalysis.preload().then((m) => (m as { preloadDeepAnalysisParts?: () => Promise<unknown> }).preloadDeepAnalysisParts?.()),
  PropView.preload,
  preloadDataDialog,
  NotesView.preload,
  DefinitionsManagerModal.preload,
];

export default function App() {
  const isClearingRef = useRef(false);
  // Kayıtlar: işlemler, notlar, haftalık değerlendirmeler (cihazda; oturum açıksa bulutla eşitlenir)
  const [trades, setTrades] = useLocalStorageState<Trade[]>(TRADES_KEY, [], 300, false, null, normalizeTrades);
  const [notes, setNotes] = useLocalStorageState<Note[]>(NOTES_KEY, [], 300, false, null, normalizeNotes);
  const [journals, setJournals] = useLocalStorageState<JournalEntry[]>(JOURNALS_KEY, [], 300, false, null, normalizeJournals);

  // Callback'ler listeye bağımlı olmasın: her zaman güncel listeyi ref'ten okurlar. Böylece kaydet/sil
  // fonksiyonlarının kimliği veri değişince değişmez ve alt ekranlar gereksiz yere yeniden çizilmez.
  const tradesRef = useRef(trades);
  tradesRef.current = trades;
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const journalsRef = useRef(journals);
  journalsRef.current = journals;
  // Buluta yazımı süren kayıtlar: bu sürede gelen bir snapshot, henüz buluta ulaşmamış yeni kaydı listeden silmesin
  const pendingWriteIdsRef = useRef<Set<string>>(new Set());
  const [user, setUser] = useState<User | null>(null);

  // Ayarlar: tanım listeleri, form başlıkları, payout'lar, profil adı (cihaz + bulut ayar belgesi)
  const {
    sessions,
    assets,
    trendTypes,
    poiTimeframes,
    premiumDiscounts,
    levels,
    targets,
    definitionTitles,
    payouts,
    persistSessions,
    persistAssets,
    persistTrendTypes,
    persistPoiTimeframes,
    persistPremiumDiscounts,
    persistLevels,
    persistTargets,
    persistDefinitionTitles,
    persistPayouts,
    setPayouts,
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

  const handleTabChange = useCallback((tab: MainTab) => {
    setCurrentTab(tab);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  // Hesap kapsamı (üst çubuk): PROP ya da HESAPSIZ. Uygulama her açılışta PROP ile başlar; seçim oturum içinde tutulur.
  const [activeAccountCategory, setActiveAccountCategory] = useState<AccountCategory>("PROP");

  const handleAccountScopeChange = useCallback((category: AccountCategory) => {
    setActiveAccountCategory(category);
  }, []);

  // Prop ↔ Hesapsız geçişinde açık sekmenin içeriği yeni veriyle yumuşakça gelir (sekme geçişiyle aynı hareket).
  // İçerik yeniden kurulmaz (kaydırma / açık durumlar korunur); yalnızca opacity + transform canlandırılır.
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
        { opacity: 0.25, transform: "translateY(6px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 260, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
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
    () => scopeTrades(trades, activeAccountCategory),
    [trades, activeAccountCategory],
  );
  // "Son kurulumu kopyala": dizi sırasına güvenmeden en son girilen işlem
  const latestTrade = useMemo(() => trades.reduce<Trade | null>((m, t) => (!m || t.createdAt > m.createdAt ? t : m), null), [trades]);
  // Düzenlenen / detayı açık işlem
  const [editingTrade, setEditingTrade] = useState<Trade | null>(null);
  const editingTradeRef = useRef(editingTrade);
  editingTradeRef.current = editingTrade;
  const [detailedTrade, setDetailedTrade] = useState<Trade | null>(null);
  const detailMounted = useExitMount(!!detailedTrade);

  // Form visibility state
  const [isFormOpen, setIsFormOpen] = useState(false);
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
  // Hızlı Kayıt aç / kapa geçişi: içerik çok kısa solar, düzen görünmezken tek seferde değişir, pencere eski boyutundan
  // yenisine (FLIP: yalnızca transform) yumuşakça oturur ve içerik yeniden belirir. Eskiden genişlik 300 ms boyunca
  // animasyonla değişiyor, form her karede yeniden diziliyordu (takılma + yavaşlık).
  const formPanelRef = useRef<HTMLDivElement>(null);
  const quickSwapBusy = useRef(false);
  const swapFormQuickMode = useCallback((next: boolean) => {
    const panel = formPanelRef.current;
    const content = panel?.firstElementChild as HTMLElement | null;
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!panel || !content || reduce || typeof panel.animate !== "function") {
      setFormQuickMode(next);
      return;
    }
    if (quickSwapBusy.current) return;
    quickSwapBusy.current = true;
    const first = panel.getBoundingClientRect();
    const fadeOut = content.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" });
    let done = false;
    const run = () => {
      if (done) return;
      done = true;
      flushSync(() => setFormQuickMode(next));
      const last = panel.getBoundingClientRect();
      fadeOut.cancel();
      if (last.width > 0 && last.height > 0) {
        panel.animate(
          [{ transform: `scale(${first.width / last.width}, ${first.height / last.height})` }, { transform: "none" }],
          { duration: 260, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
        );
      }
      const fadeIn = content.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 70, easing: "cubic-bezier(0, 0, 0.2, 1)", fill: "backwards" });
      fadeIn.finished.catch(() => {}).finally(() => { quickSwapBusy.current = false; });
      // Sekme arka plandaysa animasyon ilerlemeyebilir: kilit her durumda kısa süre sonra açılır
      window.setTimeout(() => { quickSwapBusy.current = false; }, 400);
    };
    fadeOut.finished.then(run, run);
    // Güvence: animasyon zamanlayıcısı durmuşsa (gizli sekme) mod yine de değişir
    window.setTimeout(run, 140);
  }, [setFormQuickMode]);
  const [isLoading, setIsLoading] = useState(false);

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
  // Yeni işlem formunun hesap türü: üst çubukta HESAPSIZ seçiliyse Hesapsız; değilse son işlemin türü (ilk işlemde Prop)
  const defaultAccountKind: AccountCategory =
    activeAccountCategory === "DEMO" ? "DEMO" : latestTrade ? getTradeAccountKind(latestTrade) : "PROP";
  const formKey = formSlot.editing ? `edit-${formSlot.editing.id}-${formSlot.seq}` : `new-${formSlot.seq}-${defaultAccountKind}`;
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
        setFormRecycle((x) => x + 1);
      });
    }, 320);
    return () => window.clearTimeout(t);
  }, [isFormOpen]);

  // Oturum: cihazdaki kayıtlar hemen yüklenir (Firebase beklenmez); oturum açılınca bulut dinleyicileri kurulur
  useEffect(() => {
    // Okunan her yolda aynı model onarımı (parite tek biçim, eski alanlar, bozuk R) uygulanır.
    // Anahtarlar ayrı okunur: bozuk bir not kaydı işlemlerin yüklenmesini engellemez.
    const storedTrades = readStoredArray(TRADES_KEY);
    setTrades(storedTrades ? normalizeTrades(storedTrades) : []);
    const storedNotes = readStoredArray(NOTES_KEY);
    setNotes(storedNotes ? normalizeNotes(storedNotes) : []);
    const storedJournals = readStoredArray(JOURNALS_KEY);
    setJournals(storedJournals ? normalizeJournals(storedJournals) : []);
    setIsLoading(false);

    return onAuthStateChanged(auth, (currentUser) => {
      if (currentUser) {
        // Cihazda BAŞKA bir hesabın verisi kaldıysa (çıkış yapılmadan hesap değişti) yeni hesaba aktarılmaz.
        // Sahibi olmayan veri (misafir modu) ilk girişte bu hesaba aktarılır — bilinçli davranış.
        let owner: string | null = null;
        try {
          owner = localStorage.getItem(DATA_OWNER_KEY);
        } catch (e) {}
        if (owner && owner !== currentUser.uid) {
          try {
            [...RECORD_KEYS, PAYOUTS_KEY, LEGACY_PROP_ACCOUNTS_KEY].forEach((k) => localStorage.removeItem(k));
          } catch (e) {}
          tradesRef.current = [];
          notesRef.current = [];
          journalsRef.current = [];
          setTrades([]);
          setNotes([]);
          setJournals([]);
          setPayouts([]);
        }
        try {
          localStorage.setItem(DATA_OWNER_KEY, currentUser.uid);
        } catch (e) {}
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

      // --- TRADES ---
      const qTrades = query(
        collection(db, "trades"),
        where("userId", "==", user.uid)
      );
      // Local-only trades (created before login) are uploaded exactly once, on the first snapshot that comes from the
      // server. After that the cloud is the source of truth; otherwise a stale device re-uploads trades that were
      // deleted elsewhere and they "come back from the dead".
      let tradesInitialSyncDone = false;
      unsubscribeTrades = onSnapshot(
        qTrades,
        (querySnapshot) => {
          const fromCache = querySnapshot.metadata.fromCache;
          const cloudTrades: Trade[] = [];
          // Eski adlı değer taşıyan belgeler (CRT 01:00, Gap Yok, 2. Giriş …): ilk sunucu görüntüsünde bir kez yeni adla yazılır
          const renamed: Trade[] = [];
          querySnapshot.forEach((docSnap) => {
            const data = docSnap.data();
            const t = normalizeTrade({ ...data, id: docSnap.id });
            cloudTrades.push(t);
            if (!fromCache && !tradesInitialSyncDone && hasRenamedValues(data, t)) renamed.push(t);
          });
          if (renamed.length && !fromCache && !tradesInitialSyncDone) {
            for (let i = 0; i < renamed.length; i += 400) {
              const batch = writeBatch(db);
              renamed.slice(i, i + 400).forEach((t) => {
                if (isValidTrade(t)) batch.set(doc(db, "trades", t.id), cleanForFirestore({ ...t, userId: user.uid }));
              });
              batch.commit().catch((e) => reportCloudError("işlem değerlerini yeni adlara güncelleme", e));
            }
          }
          cloudTrades.sort((a, b) => b.createdAt - a.createdAt);

          if (isClearingRef.current) {
            setTrades([]);
            return;
          }
          // Birleştirme saf fonksiyonla (lib/recordStore); yan etkiler (yükleme) güncelleyicinin dışında
          const opts = { initial: !tradesInitialSyncDone, pendingIds: pendingWriteIdsRef.current as ReadonlySet<string>, sort: byCreatedDesc<Trade> };
          if (!fromCache && !tradesInitialSyncDone) {
            tradesInitialSyncDone = true;
            mergeCloudSnapshot(cloudTrades, tradesRef.current, opts)
              .toUpload.filter((t) => isValidTrade(t))
              .forEach((trade) => {
                setDoc(doc(db, "trades", trade.id), cleanForFirestore({ ...trade, userId: user.uid })).catch((e) =>
                  reportCloudError("yerel işlemi buluta aktarma", e, "Bazı yerel işlemler buluta aktarılamadı."),
                );
              });
          }
          // Liste güncel durumdan birleştirilir (aynı anda yapılan iyimser ekleme kaybolmasın)
          setTrades((prev) => mergeCloudSnapshot(cloudTrades, prev, opts).list);
          setIsLoading(false);
        },
        (err) => {
          reportCloudError("işlemleri okuma", err, "İşlemler buluttan okunamadı; cihazdaki kopya gösteriliyor.");
          setIsLoading(false);
        }
      );

      // --- NOTLAR / HAFTALIK DEĞERLENDİRMELER ---
      // İkisi de aynı kuralla senkronlanır: yerelde olup bulutta olmayan kayıtlar yalnızca ilk sunucu
      // snapshot'ında yüklenir; sonrasında bulut tek doğru kaynaktır (başka cihazda silinen kayıt geri gelmez).
      const watchCollection = <T extends { id: string }>(
        colName: string,
        getLocal: () => T[],
        setLocal: Dispatch<SetStateAction<T[]>>,
        sortFn: (a: T, b: T) => number,
        revive: (raw: unknown) => T | null,
        onError?: () => void,
      ) => {
        let initialSyncDone = false;
        return onSnapshot(
          query(collection(db, colName), where("userId", "==", user.uid)),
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
            const opts = { initial: !initialSyncDone, pendingIds: pendingWriteIdsRef.current, sort: sortFn };
            if (!initialSyncDone && !snap.metadata.fromCache) {
              initialSyncDone = true;
              mergeCloudSnapshot(cloud, getLocal(), opts).toUpload.forEach((item) => {
                setDoc(doc(db, colName, item.id), cleanForFirestore({ ...(item as any), userId: user.uid }))
                  .catch((e) => reportCloudError(`yerel ${colName} aktarımı`, e, "Bazı yerel kayıtlar buluta aktarılamadı."));
              });
            }
            // Güncel durumdan birleştirilir: aynı anda yapılan iyimser ekleme / silme kaybolmaz
            setLocal((prev) => mergeCloudSnapshot(cloud, prev, opts).list);
          },
          (err) => {
            reportCloudError(`${colName} okuma`, err, "Notlar / haftalık değerlendirmeler buluttan okunamadı; cihazdaki kopya gösteriliyor.");
            onError?.();
          },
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
      muteAuthErrors();
      if (!flushed) toast("Bazı değişiklikler henüz buluta ulaşmadı; aynı hesapla tekrar girince gönderilecek.", { icon: "⚠️" });
      await logout();
      setTrades([]);
      setNotes([]);
      setJournals([]);
      setPayouts([]);
      try {
        [...RECORD_KEYS, PAYOUTS_KEY, LEGACY_PROP_ACCOUNTS_KEY, DATA_OWNER_KEY].forEach((k) => localStorage.removeItem(k));
      } catch (e) {}
    } catch (err) {
      console.error("Logout error:", err);
    }
  }, [setTrades, setNotes, setJournals, setPayouts]);

  /** Profil adı: Firebase profili + ayar belgesi (diğer cihazlar da görür). Başarılıysa true. */
  const handleUpdateUsername = useCallback(async (newUsername: string): Promise<boolean> => {
    if (!user) return false;
    const trimmed = newUsername.trim();
    if (!trimmed) {
      toast.error("Kullanıcı adı boş olamaz.");
      return false;
    }
    try {
      await updateProfile(user, { displayName: trimmed });
      setProfileName(trimmed);
      await writeSettings(user.uid, { displayName: trimmed });
      toast.success("Kullanıcı adı başarıyla güncellendi!");
      return true;
    } catch (err) {
      console.error("Kullanıcı adı güncellenirken hata oluştu:", err);
      toast.error("Kullanıcı adı güncellenemedi.");
      return false;
    }
  }, [user, setProfileName]);

  // İşlem kaydet (yeni ya da düzenleme)
  const handleSaveTrade = useCallback(
    async (
      tradeData: Omit<Trade, "id" | "createdAt"> & {
        id?: string;
        createdAt?: number;
      },
      opts?: { successMessage?: string },
    ) => {
      const prepared = prepareTradeSave(tradesRef.current, tradeData, Date.now(), () => `trade-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
      const { isNew } = prepared;
      const finalTradeId = prepared.trade.id;
      const existingTrade = prepared.previous;
      // Eski alanlar (Liquidity Sweep, entry metni, bias, spread, çıkış nedeni) temizlenir
      const initialTrade = normalizeTrade(prepared.trade);

      if (user) pendingWriteIdsRef.current.add(finalTradeId);

      // İyimser güncelleme (misafirde yerel kayıt useLocalStorageState ile yazılır)
      setTrades((prevTrades) => upsertById(prevTrades, initialTrade, byCreatedDesc));

      if (user) {
        const uid = user.uid;
        // Bulut yazımı arka planda: görsel yüklemesi (yavaş/çevrimdışı bağlantı) formu açık tutmaz.
        // Liste iyimser olarak zaten güncellendi; hata olursa değişiklik geri alınır.
        void (async () => {
          const processedTradeData = { ...initialTrade };
          if (processedTradeData.screenshot && processedTradeData.screenshot.startsWith("data:image")) {
            try {
              processedTradeData.screenshot = await saveImage(uid, processedTradeData.screenshot, "trade");
            } catch (error) {
              reportCloudError("işlem görseli yükleme", error, "Görsel yüklenemedi, işlem görselsiz kaydedildi.");
              processedTradeData.screenshot = null;
            }
          }
          // processedTradeData mevcut kayıt + yeni değerlerin birleşimidir (kaldırılan alan buluta geri dönmez)
          const finalTradeToCloud = {
            ...processedTradeData,
            id: finalTradeId,
            createdAt: processedTradeData.createdAt || Date.now(),
            userId: uid,
          };
          await setDoc(doc(db, "trades", finalTradeId), cleanForFirestore(finalTradeToCloud));
        })()
          .catch((err) => {
            reportCloudError("işlem kaydı", err);
            toast.error("İşlem buluta kaydedilemedi, değişiklik geri alındı.");
            setTrades((current) => rollbackUpsert(current, finalTradeId, isNew ? undefined : existingTrade));
          })
          .finally(() => pendingWriteIdsRef.current.delete(finalTradeId));
      }

      // Yeni girilen parite, session, işlem tipi ve POI zaman dilimi tanım listelerine eklenir
      learnFromTrade(tradeData);

      if (!inScope(initialTrade, scopeRef.current)) {
        const where = getTradeAccountKind(initialTrade) === "DEMO" ? "HESAPSIZ" : "PROP";
        toast.success(`${isNew ? "İşlem kaydedildi" : "İşlem güncellendi"}. Seçili hesap görünümünde değil; görmek için üstten ${where} seç.`, { duration: 5000 });
      } else {
        toast.success(opts?.successMessage || (isNew ? "İşlem başarıyla kaydedildi." : "İşlem başarıyla güncellendi."));
      }
      setEditingTrade(null);
      setIsFormOpen(false);
    },
    [user, learnFromTrade],
  );

  // Start Edit Mode action
  const handleStartEdit = useCallback((trade: Trade) => {
    setEditingTrade(trade);
    setIsFormOpen(true);
    setDetailedTrade(null);
  }, []);

  const handleSaveTradeAndClose = useCallback(async (tradeData: any) => {
    await handleSaveTrade(tradeData);
    setIsFormOpen(false);
  }, [handleSaveTrade]);

  const handleCancelEdit = useCallback(() => {
    setEditingTrade(null);
    setIsFormOpen(false);
  }, []);

  // İşlem formu kapatma koruması: form kaydedilmemiş değişiklik varsa ya da açık menü varsa isteği kendisi karşılar
  const formCloseGuardRef = useRef<(() => boolean) | null>(null);
  const registerFormCloseGuard = useCallback((guard: (() => boolean) | null) => {
    formCloseGuardRef.current = guard;
  }, []);
  const requestCloseForm = useCallback(() => {
    if (formCloseGuardRef.current?.()) return;
    handleCancelEdit();
  }, [handleCancelEdit]);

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

  // Escape: açık menü / pencere öncelik sırasıyla kapanır (her basışta biri)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isSettingsOpen) {
          setIsSettingsOpen(false);
        } else if (isDataOpen) {
          setIsDataOpen(false);
        } else if (isFormOpen) {
          requestCloseForm();
        } else if (isPlatformMenuOpen) {
          setIsPlatformMenuOpen(false);
        } else if (detailedTrade) {
          // İşlem detayı kendi Escape'ini yönetir (önce silme onayı kapanır); burada çift kapatma yapılmaz
          return;
        } else if (isGlobalFilterModalOpen) {
          setIsGlobalFilterModalOpen(false);
        } else if (isAuthModalOpen) {
          setIsAuthModalOpen(false);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSettingsOpen, isDataOpen, isFormOpen, isPlatformMenuOpen, detailedTrade, isGlobalFilterModalOpen, isAuthModalOpen, requestCloseForm]);

  // Klavye kısayolları: N yeni işlem, / işlem araması, 1–4 ana sekmeler.
  // Yazı alanındayken, değiştirici tuşla birlikte ya da herhangi bir pencere / menü açıkken çalışmaz.
  const anyOverlayOpen = isSettingsOpen || isDataOpen || isFormOpen || isPlatformMenuOpen || !!detailedTrade || isGlobalFilterModalOpen || isAuthModalOpen;
  useEffect(() => {
    const handleShortcut = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey || anyOverlayOpen) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (document.querySelector('[aria-modal="true"], [role="dialog"]')) return;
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
  }, [anyOverlayOpen, currentTab, handleTabChange]);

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
        const t = detailedTrade;
        const had = !!t.screenshot;
        void handleSaveTrade({ ...t, screenshot: link }, { successMessage: had ? "Grafik linki değiştirildi." : "Grafik linki işleme eklendi." });
        setDetailedTrade((cur: Trade | null) => (cur && cur.id === t.id ? { ...cur, screenshot: link } : cur));
        return;
      }
      if (anyOverlayOpen || document.querySelector('[aria-modal="true"], [role="dialog"]')) return;
      e.preventDefault();
      setPendingChart(link);
      setEditingTrade(null);
      setIsFormOpen(true);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [isFormOpen, detailedTrade, anyOverlayOpen, handleSaveTrade]);

  // Silinen işlemler: alttaki çubukta birkaç saniye "Geri al" (art arda silinenler birlikte geri gelir)
  const [undoTrades, setUndoTrades] = useState<Trade[]>([]);
  const [undoToken, setUndoToken] = useState(0);
  const undoTradesRef = useRef(undoTrades);
  undoTradesRef.current = undoTrades;

  // İşlem sil: onay sorulmaz, hemen silinir; geri alma çubuğu açılır
  const handleDeleteTrade = useCallback(
    async (id: string) => {
      // Silinecek kayıt, setState güncelleyicisinin içinden DEĞİL, mevcut listeden okunur:
      // güncelleyici gecikmeli çalışabildiğinden önceki sürümde bulut silme çağrısı hiç yapılmıyordu
      // ve silinen işlem bir sonraki senkronizasyonda geri geliyordu.
      const deletedTrade = tradesRef.current.find((t) => t.id === id);

      setTrades((prevTrades) => removeById(prevTrades, id));

      if (user) {
        deleteDoc(doc(db, "trades", id)).catch((err) => {
          console.error("Failed to delete from cloud", err);
          toast.error("İşlem buluttan silinemedi, geri yüklendi.");
          setTrades((current) => restoreDeleted(current, deletedTrade, byCreatedDesc));
          setUndoTrades((prev) => prev.filter((t) => t.id !== id));
        });
      }

      if (deletedTrade) {
        setUndoTrades((prev) => [...prev.filter((t) => t.id !== id), deletedTrade]);
        setUndoToken((n) => n + 1);
      }
      setDetailedTrade((prev) => (prev?.id === id ? null : prev));
      // Düzenlenmekte olan işlem silindiyse form da kapanır
      if (editingTradeRef.current?.id === id) {
        setEditingTrade(null);
        setIsFormOpen(false);
      }
    },
    [user, setTrades]
  );

  // Geri al: silinen işlemler aynı kimlik ve aynı verilerle geri yazılır (görselleri silinmediği için aynen geçerli)
  const handleUndoDelete = useCallback(() => {
    const list = undoTradesRef.current;
    setUndoTrades([]);
    if (!list.length) return;
    setTrades((current) => list.reduce((acc, t) => restoreDeleted(acc, t, byCreatedDesc), current));
    if (!user) return;
    const uid = user.uid;
    list.forEach((t) => {
      pendingWriteIdsRef.current.add(t.id);
      void (async () => {
        // Kaydı yeni yapılmış bir işlemde görsel henüz yerel (data URL) olabilir: kayıttaki gibi önce yüklenir
        let screenshot = t.screenshot;
        if (screenshot && screenshot.startsWith("data:image")) {
          try {
            screenshot = await saveImage(uid, screenshot, "trade");
          } catch {
            screenshot = null;
          }
        }
        await setDoc(doc(db, "trades", t.id), cleanForFirestore({ ...t, screenshot, userId: uid }));
      })()
        .catch((err) => {
          reportCloudError("işlemi geri alma", err);
          toast.error("İşlem buluta geri yazılamadı.");
          setTrades((current) => removeById(current, t.id));
        })
        .finally(() => pendingWriteIdsRef.current.delete(t.id));
    });
  }, [user, setTrades]);
  const closeUndoDelete = useCallback(() => setUndoTrades([]), []);

  // Tanımlamalar'da bir öğe yeniden adlandırılınca, ona bağlı tüm işlemlerdeki değer de güncellenir
  // (aksi halde eski kayıtlar eski adla kalır ve istatistik gruplaması ikiye bölünür).
  const handleRenameDefinition = useCallback(
    (category: string, from: string, to: string): number => {
      const fromKey = from.trim().toLowerCase();
      const same = (v?: string | null) => typeof v === "string" && v.trim().toLowerCase() === fromKey;
      const dedupe = (arr: string[]) => arr.filter((x, i) => arr.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
      const mapArr = (v?: string[]) => (Array.isArray(v) ? dedupe(v.map((x) => (same(x) ? to : x))) : v);
      const hasInArr = (v?: string[]) => Array.isArray(v) && v.some(same);

      const patchFor = (t: Trade): Partial<Trade> | null => {
        switch (category) {
          case "assets": return same(t.asset) ? { asset: to } : null;
          case "sessions": return same(t.session) ? { session: to } : null;
          case "trendTypes": return same(t.trend) ? { trend: to } : null;
          case "poiTimeframes": return same(t.poiTimeframe) ? { poiTimeframe: to } : null;
          // Seviye ve Target ayrı listeler: her biri yalnızca kendi alanını yeniden adlandırır
          case "levels": return same(t.level) ? { level: to } : null;
          case "targets": return same(t.target) ? { target: to } : null;
          case "premiumDiscounts": return hasInArr(tradeConfirmations(t)) ? { confirmationTags: mapArr(tradeConfirmations(t)), premiumDiscount: undefined } : null;
          default: return null;
        }
      };

      const changed: Trade[] = [];
      tradesRef.current.forEach((t) => {
        const patch = patchFor(t);
        if (patch) changed.push({ ...t, ...patch });
      });
      if (changed.length === 0) return 0;

      const byId = new Map(changed.map((t) => [t.id, t]));
      setTrades((prev) => prev.map((t) => byId.get(t.id) || t));

      if (user) {
        changed.forEach((t) => pendingWriteIdsRef.current.add(t.id));
        (async () => {
          try {
            for (let i = 0; i < changed.length; i += 400) {
              const batch = writeBatch(db);
              changed.slice(i, i + 400).filter((t) => isValidTrade(t)).forEach((t) => {
                batch.set(doc(db, "trades", t.id), cleanForFirestore({ ...t, userId: user.uid }));
              });
              await batch.commit();
            }
          } catch (err) {
            console.error("Failed to sync renamed definition to cloud:", err);
            toast.error("Yeniden adlandırma buluta tam yazılamadı; bağlantı gelince bir işlemi düzenleyip tekrar dene.");
          } finally {
            changed.forEach((t) => pendingWriteIdsRef.current.delete(t.id));
          }
        })();
      }
      return changed.length;
    },
    [user, setTrades]
  );

  // Set Notes

  const handleSaveNote = useCallback(
    async (
      noteData: Note,
      options?: { silent?: boolean }
    ) => {
      const prepared = prepareNoteSave(notesRef.current, noteData, () => `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
      const { isNew, note: finalNote, previous: existingNote } = prepared;
      const finalNoteId = finalNote.id;

      if (user) pendingWriteIdsRef.current.add(finalNoteId);

      setNotes((prevNotes) => upsertById(prevNotes, finalNote, byUpdatedDesc));

      if (user) {
        setDoc(doc(db, "notes", finalNoteId), cleanForFirestore({
          ...finalNote,
          userId: user.uid,
        })).catch((err) => {
          reportCloudError("not kaydı", err, "Not buluta kaydedilemedi, değişiklik geri alındı.");
          // Rollback optimistic update properly
          setNotes((current) => rollbackUpsert(current, finalNoteId, existingNote));
        }).finally(() => pendingWriteIdsRef.current.delete(finalNoteId));

      }
      if (!options?.silent) {
        toast.success(isNew ? "Not başarıyla kaydedildi." : "Not başarıyla güncellendi.");
      }
    },
    [user]
  );
  const handleDeleteNote = useCallback(
    async (id: string, options?: { silent?: boolean }) => {
      const deletedNote = notesRef.current.find((n) => n.id === id);

      setNotes((prev) => removeById(prev, id));
      if (user && deletedNote) {
        deleteDoc(doc(db, "notes", id)).catch((err) => {
          reportCloudError("not silme", err, "Not buluttan silinemedi, geri yüklendi.");
          setNotes((current) => restoreDeleted(current, deletedNote, byUpdatedDesc));
        });
      }
      if (!options?.silent) toast.success("Not başarıyla silindi.");
    },
    [user],
  );

  // Haftalık değerlendirme kaydı (journals koleksiyonu; Günlük sekmesi kaldırıldı, eski kayıtlar silinmez)
  const handleSaveJournal = useCallback(
    async (
      entryData: (Omit<JournalEntry, "id" | "createdAt" | "updatedAt"> & {
        id?: string;
      }) | JournalEntry,
      options?: { silent?: boolean }
    ) => {
      const newJournalId = () =>
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `journal-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const { entry: finalEntry, isNew, previous: existingEntry } = prepareJournalSave(journalsRef.current, entryData, Date.now(), newJournalId);
      if (user) pendingWriteIdsRef.current.add(finalEntry.id);

      setJournals((prev) => upsertById(prev, finalEntry, byJournalDateDesc));
      if (user) {
        setDoc(doc(db, "journals", finalEntry.id), cleanForFirestore({
          ...finalEntry,
          userId: user.uid,
        })).catch((err) => {
          reportCloudError("haftalık değerlendirme kaydı", err, "Haftalık değerlendirme buluta kaydedilemedi, değişiklik geri alındı.");
          setJournals((current) => rollbackUpsert(current, finalEntry.id, existingEntry));
        }).finally(() => pendingWriteIdsRef.current.delete(finalEntry.id));
      }
      if (!options?.silent) {
        toast.success(isNew ? "Haftalık değerlendirme kaydedildi." : "Haftalık değerlendirme güncellendi.");
      }
    },
    [user],
  );

  // Import all app data from JSON Backup
  const handleImportTrades = useCallback(
    async (
      importedTrades: Trade[],
      importedNotes: Note[] = [],
      importedJournals: any[] = [],
      rawImportedSettings: any = null
    ): Promise<boolean> => {
      try {
        importedTrades = normalizeTrades(importedTrades);
        // Kurallara uymayan kayıtlar (eksik parite, bilinmeyen sonuç, tarihsiz…) atlanır: tek bozuk kayıt
        // 400'lük toplu yazımın tamamını reddettirmesin
        const skippedTrades = importedTrades.filter((t) => !isValidTrade(t)).length;
        if (skippedTrades > 0) {
          importedTrades = importedTrades.filter((t) => isValidTrade(t));
          toast.error(`${skippedTrades} işlem eksik/bozuk olduğu için atlandı (parite, yön, sonuç veya tarih).`);
        }
        const importedSettings = sanitizeImportedSettings(rawImportedSettings);
        // Not / haftalık değerlendirme: kimliği olmayan bozuk öğeler atlanır (bulut yazımı ve liste çökmesin)
        importedNotes = normalizeNotes(importedNotes);
        importedJournals = normalizeJournals(importedJournals);
        if (user) {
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
          if (droppedImages > 0) toast.error(`${droppedImages} işlemin gömülü görseli yüklenemedi; işlemler görselsiz aktarıldı.`);
          // Prepare Firestore batch write operations in safe chunks of 400
          type WriteOp = { ref: any; data: any };
          const writeOps: WriteOp[] = [];

          importedTrades.forEach((trade) => {
            writeOps.push({
              ref: doc(db, "trades", trade.id),
              data: cleanForFirestore({ ...trade, userId: user.uid }),
            });
          });

          importedNotes.forEach((note) => {
            writeOps.push({
              ref: doc(db, "notes", note.id),
              data: cleanForFirestore({ ...note, userId: user.uid }),
            });
          });

          importedJournals.forEach((journal) => {
            writeOps.push({
              ref: doc(db, "journals", journal.id),
              data: cleanForFirestore({ ...journal, userId: user.uid }),
            });
          });

          // Yazımı süren kayıtlar: bu sürede gelen snapshot, henüz buluta ulaşmamış kaydı silmesin
          writeOps.forEach((op) => pendingWriteIdsRef.current.add(op.ref.id));
          try {
            const chunkSize = 400;
            for (let i = 0; i < writeOps.length; i += chunkSize) {
              const chunk = writeOps.slice(i, i + chunkSize);
              const batch = writeBatch(db);
              chunk.forEach((op) => {
                batch.set(op.ref, op.data);
              });
              await batch.commit();
            }
          } finally {
            writeOps.forEach((op) => pendingWriteIdsRef.current.delete(op.ref.id));
          }

          if (importedSettings) {
            // Payout'lar mevcut listeyle birleştirilerek aşağıda persistPayouts ile yazılır
            const { payouts: _po, ...cloudSettings } = importedSettings;
            await writeSettings(user.uid, cloudSettings);
          }
        }

        // Local State and Storage Update (kayıtlar id'ye göre birleştirilir, aynı id'li kayıt yedekten gelenle değişir)
        if (importedTrades.length > 0) {
          setTrades((prev) => {
            const existingIds = new Set(importedTrades.map((t) => t.id));
            return [...importedTrades, ...prev.filter((t) => !existingIds.has(t.id))].sort((a, b) => b.createdAt - a.createdAt);
          });
        }

        if (importedNotes.length > 0) {
          setNotes((prev) => {
            const existingIds = new Set(importedNotes.map((n) => n.id));
            return [...importedNotes, ...prev.filter((n) => !existingIds.has(n.id))];
          });
        }

        if (importedJournals.length > 0) {
          setJournals((prev) => {
            const existingIds = new Set(importedJournals.map((j) => j.id));
            return [...importedJournals, ...prev.filter((j) => !existingIds.has(j.id))];
          });
        }

        // Tanımlar, başlıklar ve payout'lar (payout'lar id'ye göre birleşir: yedekteki kayıt aynı id'li yerel kaydın yerine geçer)
        if (importedSettings) applyImported(importedSettings, !!user);

        toast.success(
          `Yedek başarıyla yüklendi: ${importedTrades.length} işlem, ${importedNotes.length} not, ${importedJournals.length} haftalık değerlendirme${importedSettings ? " ve tanımlamalar" : ""}.`
        );
        return true;
      } catch (err: any) {
        console.error("Import error in App.tsx:", err);
        toast.error("Yedek verileri içe aktarılırken bir hata oluştu. Hiçbir veri kaybolmadı; tekrar dene.");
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
              const chunks: any[][] = [];
              let currentChunk: any[] = [];
              snapshot.docs.forEach((d) => {
                currentChunk.push(d.ref);
                if (currentChunk.length >= 400) {
                  chunks.push(currentChunk);
                  currentChunk = [];
                }
              });
              if (currentChunk.length > 0) chunks.push(currentChunk);

              for (const chunk of chunks) {
                const batch = writeBatch(db);
                chunk.forEach((ref) => batch.delete(ref));
                await batch.commit();
              }
            }
          } catch (colErr) {
            cloudFailed = true;
            console.error(`Error clearing cloud collection ${colName}:`, colErr);
          }
        }

        // Bulut temizliği tamamlanamadıysa yerel veriyi silme: aksi halde kayıtlar bir sonraki senkronda geri gelir
        if (cloudFailed) {
          toast.error("Bulut verileri tamamen silinemedi. Bağlantını kontrol edip tekrar dene; yerel veriler korundu.");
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
          toast.error("Bulut verileri tamamen silinemedi. Bağlantını kontrol edip tekrar dene; yerel veriler korundu.");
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

      toast.success("Bütün veriler ve ayarlar başarıyla sıfırlandı.");
      return true;
    } catch (err) {
      console.error("Sıfırlama hatası:", err);
      toast.error("Veriler sıfırlanırken bir hata oluştu.");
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

  // "Günün kaçıncı işlemi" ve Asia Range büyüklüğü hesaplardan bağımsız, tüm işlemler üzerinden bir kez indekslenir.
  // Filtreden ÖNCE kurulur: Günün İşlemi / Gün İçi Önceki İşlem filtreleri yeni eklenen işlemi de doğru görsün.
  useMemo(() => setGlobalTradeOrder(trades), [trades]);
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

  // Calculate comprehensive statistics (moved outside)

  const calculatedStats = useMemo(
    () => calculateComprehensiveStats(filteredGlobalTrades),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filteredGlobalTrades, hourTick],
  );
  // Ana panel: beklentinin güven aralığı ve Edge Durumu
  const edgeDrift = useMemo(() => computeEdgeDrift(filteredGlobalTrades), [filteredGlobalTrades]);
  const overallEdge = useMemo(
    () => edgeOfTrades(filteredGlobalTrades),
    [filteredGlobalTrades],
  );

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

  const backupSettings = useMemo(() => ({
    sessions,
    assets,
    trendTypes,
    premiumDiscounts,
    poiTimeframes,
    levels,
    targets,
    definitionTitles,
    payouts,
  }), [
    sessions,
    assets,
    trendTypes,
    premiumDiscounts,
    poiTimeframes,
    levels,
    targets,
    definitionTitles,
    payouts,
  ]);

  // Ana sayfa panelleri: modal aç/kapa (isFormOpen, filtre penceresi vb.) bu bloğu yeniden çizmez.
  // Haftalık değerlendirme: Cuma NY kapanışından sonra ve hafta sonu, bu hafta işlem varsa ve yazılmadıysa hatırlatılır.
  // Saat ilerledikçe (ör. Cuma 17:00 NY) panel kendiliğinden güncellensin diye 5 dakikada bir yeniden değerlendirilir.
  const [weeklyTick, setWeeklyTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setWeeklyTick((n) => n + 1), 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, []);
  const weeklyDue = useMemo(() => weeklyReviewDue(scopedTrades, journals, Date.now(), activeScopeKey), [scopedTrades, journals, activeScopeKey, weeklyTick]);
  // Bu haftanın odağı: geçen haftanın değerlendirmesinde yazılan (Ana Panel'in üstünde, kapatılabilir)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const thisWeekStart = useMemo(() => currentWeekStart(), [weeklyTick]);
  const weeklyFocus = useMemo(() => focusForWeek(journals, thisWeekStart, activeScopeKey), [journals, thisWeekStart, activeScopeKey]);
  const [weeklyRequest, setWeeklyRequest] = useState<{ week: string; nonce: number } | null>(null);
  const openWeeklyReview = useCallback((week: string) => {
    setWeeklyRequest({ week, nonce: Date.now() });
    handleTabChange("notes");
  }, [handleTabChange]);

  // Yalnızca aşağıdaki veriler değişince yeniden hesaplanır; pencereler bu yüzden takılmadan açılır.
  const mainPanes = useMemo(() => (
            <div className="relative">
                  <TabPane active={currentTab === "dashboard"}
                    className="flex flex-col gap-3.5">
                    {/* Bu haftanın odağı (kendi cümlen; tıklayınca haftalık değerlendirme açılır) */}
                    <WeeklyFocusBar focus={weeklyFocus} weekStart={thisWeekStart} onOpen={() => openWeeklyReview(thisWeekStart)} />
                    {/* Haftalık değerlendirme hatırlatması (yazılınca kaybolur) */}
                    {weeklyDue && (
                      <button
                        type="button"
                        onClick={() => openWeeklyReview(weeklyDue)}
                        className="w-full flex items-center gap-3 rounded-2xl border border-blue-500/30 bg-blue-500/10 hover:bg-blue-500/15 px-4 py-2.5 text-left transition-ui cursor-pointer"
                      >
                        <span className="p-1.5 rounded-lg bg-blue-500/15 border border-blue-500/30 text-blue-300 shrink-0">
                          <CalendarRange size={14} />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-xs font-bold text-blue-100 sm:truncate">Bu haftanın değerlendirmesi bekliyor{activeScopeKey ? ` · ${activeScopeName}` : ""}</span>
                          <span className="block text-label text-blue-200/70 sm:truncate leading-snug">Haftanın istatistikleri hazır; üç kısa soruyu yanıtla, gelecek haftanın odağını belirle.</span>
                        </span>
                        <span className="text-label font-bold text-blue-200 shrink-0">Değerlendir →</span>
                      </button>
                    )}
                    <DateLimitNote limit={globalDateLimit} shown={filteredGlobalTrades.length} onReset={() => setGlobalDateLimit(DEFAULT_DATE_LIMIT)} />
                    {/* STATS BENTO ROW */}
                    <SectionErrorBoundary sectionName="İstatistik Panosu">
                      <StatsDashboard stats={calculatedStats} edge={overallEdge} drift={edgeDrift} />
                    </SectionErrorBoundary>


                    {/* İşlem ekleme: tek tıklanabilir alan (iç içe buton yok), klavyeyle de çalışır */}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTrade(null);
                        setIsFormOpen(true);
                      }}
                      title="Kısayol: N"
                      aria-keyshortcuts="N"
                      className="w-full text-left relative overflow-hidden bg-zinc-900/50 hover:bg-zinc-900/80 border border-zinc-800/80 hover:border-blue-500/40 rounded-2xl p-3.5 flex items-center justify-between gap-3 cursor-pointer transition-ui duration-200 ease-out select-none group shadow-sm"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="h-9 w-9 rounded-xl bg-blue-500/10 border border-blue-500/20 group-hover:bg-blue-500/20 group-hover:border-blue-500/40 flex items-center justify-center text-blue-400 transition-colors duration-200 ease-out shrink-0">
                          <Plus size={18} />
                        </span>
                        <span className="text-sm font-bold text-zinc-100 tracking-tight group-hover:text-blue-300 transition-colors font-sans truncate max-[359px]:whitespace-normal max-[359px]:leading-tight">
                          Yeni Pozisyon Girişi Yap
                        </span>
                      </span>
                      <span className="h-9 shrink-0 bg-blue-500/15 group-hover:bg-blue-500/25 text-blue-400 font-bold text-xs px-4 rounded-xl transition-ui duration-200 ease-out flex items-center justify-center gap-1.5 border border-blue-500/30 font-sans">
                        <Plus size={14} />
                        <span className="hidden sm:inline">İşlem Ekle</span>
                        <span className="sm:hidden">Ekle</span>
                        <kbd className="hidden md:inline-flex items-center justify-center min-w-4 h-4 px-1 ml-0.5 rounded-[4px] border border-blue-500/30 text-label font-bold font-sans text-blue-400/80 leading-none">N</kbd>
                      </span>
                    </button>

                    {/* Kurulum alanı boş işlemler (gizlenebilir; yeni eksik işlem olursa yeniden görünür) */}
                    <IncompleteTradesBar trades={scopedTrades} onEdit={handleStartEdit} onDelete={handleDeleteTrade} definitionTitles={definitionTitles} />

                    {/* İşlem listesi */}
                    <div className="w-full space-y-3">
                      <SectionErrorBoundary sectionName="İşlem Listesi">
                        <TradeList
                          trades={filteredGlobalTrades}
                          onEdit={handleStartEdit}
                          onDelete={handleDeleteTrade}
                          onViewDetails={openTradeDetail}
                          definitionTitles={definitionTitles}
                        />
                      </SectionErrorBoundary>
                    </div>
                  </TabPane>
                  <TabPane active={currentTab === "deep-analysis"} warm={warmLevel >= 1}>
                    <div className="mb-3 empty:hidden">
                      <DateLimitNote limit={globalDateLimit} shown={filteredGlobalTrades.length} onReset={() => setGlobalDateLimit(DEFAULT_DATE_LIMIT)} />
                    </div>
                    <SectionErrorBoundary sectionName="Derin Analiz">
                      <DeepAnalysis
                        trades={filteredGlobalTrades}
                        onViewDetails={openTradeDetail}
                        onEdit={handleStartEdit}
                        onDelete={handleDeleteTrade}
                        definitionTitles={definitionTitles}
                        poiTimeframes={poiTimeframes}
                        trendTypes={trendTypes}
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
                        onSaveWeekly={handleSaveJournal}
                        weeklyRequest={weeklyRequest}
                        weeklyDue={!!weeklyDue}
                        onEditTrade={handleStartEdit}
                        onDeleteTrade={handleDeleteTrade}
                        definitionTitles={definitionTitles}
                      />
                    </SectionErrorBoundary>
                  </TabPane>
                  <TabPane active={currentTab === "prop"} warm={warmLevel >= 3}>
                    <SectionErrorBoundary sectionName="Prop">
                      <PropView payouts={payouts} onChange={persistPayouts} trades={scopedTrades} scopeName={activeScopeName} />
                    </SectionErrorBoundary>
                  </TabPane>
            </div>
  ), [ warmLevel, globalDateLimit, setGlobalDateLimit, weeklyDue, weeklyFocus, thisWeekStart, weeklyRequest, openWeeklyReview, scopedTrades, activeScopeKey, activeScopeName, calculatedStats, overallEdge, edgeDrift, currentTab, definitionTitles, filteredGlobalTrades, handleDeleteNote, handleDeleteTrade, handleSaveJournal, handleSaveNote, handleStartEdit, journals, notes, payouts, persistPayouts, poiTimeframes, sessions, setDetailedTrade, setEditingTrade, setIsFormOpen, trades, trendTypes ]);

  return (
    <AllTradesContext.Provider value={trades}>
    <div className="min-h-screen bg-zinc-950 text-zinc-100 font-sans antialiased selection:bg-blue-400/30 selection:text-white">
      <AppToaster />
      <UndoBar open={undoTrades.length > 0} token={undoToken} onUndo={handleUndoDelete} onClose={closeUndoDelete} layer="z-[5000]">
        {undoTrades.length === 1 ? (
          <>
            <span className="font-semibold text-zinc-100">{undoTrades[0].asset || "İşlem"}</span> {undoTrades[0].type === "LONG" ? "long" : undoTrades[0].type === "SHORT" ? "short" : ""} silindi
          </>
        ) : (
          <>
            <span className="font-semibold text-zinc-100">{undoTrades.length} işlem</span> silindi
          </>
        )}
      </UndoBar>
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

      <main className="w-full">
        <MainTabs current={currentTab} onChange={handleTabChange} aside={ATATURK_QUOTE} />

        <div className="max-w-6xl mx-auto px-4 py-3 space-y-3.5 flex flex-col w-full">
          {isLoading ? (
            <PanesSkeleton />
          ) : (
            <div ref={scopeAnimRef}>{mainPanes}</div>
          )}
          
            {globalFilterMounted && (
              <SectionErrorBoundary sectionName="Filtre Penceresi" fallback={null} notify>
              <Suspense fallback={null}>
            <GlobalFilterModal
              isOpen={isGlobalFilterModalOpen}
              onClose={closeGlobalFilter}
              sessions={sessions}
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
              trades={scopedTrades}
              premiumDiscounts={premiumDiscounts}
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
      />

      {platformMenuMounted && (
        <SectionErrorBoundary sectionName="Tanımlamalar" fallback={null} notify>
        <Suspense fallback={null}>
        <DefinitionsManagerModal
          isOpen={isPlatformMenuOpen}
          onClose={closePlatformMenu}
          trades={trades}
          sessions={sessions}
          assets={assets}
          trendTypes={trendTypes}
          premiumDiscounts={premiumDiscounts}
          poiTimeframes={poiTimeframes}
          levels={levels}
          targets={targets}
          definitionTitles={definitionTitles}
          persistSessions={persistSessions}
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

      {/* OVERLAY MODALS WRAPPER */}
        {/* OVERLAY MODAL: TRANSACTION FORM (ADD OR EDIT) — hep bağlı, CSS ile açılır/kapanır (index.css: .form-modal) */}
        {(formWarm || isFormOpen || formSlot.needsReset) &&
          createPortal(
            <div
              className="form-modal fixed inset-0 modal-layer modal-dim z-[1500] overflow-hidden flex items-center justify-center p-2 sm:p-4 cursor-pointer"
              data-open={isFormOpen ? "" : undefined}
              aria-hidden={!isFormOpen}
              inert={!isFormOpen}
              onClick={requestCloseForm}
            >
              <div
                ref={formPanelRef}
                onClick={(e) => e.stopPropagation()}
                className={`form-modal-panel w-full ${formQuickMode && !formSlot.editing ? "max-w-4xl" : "max-w-5xl"} h-auto max-h-[96vh] overflow-hidden bg-[#0a0a0c] border border-zinc-800/80 rounded-2xl relative shadow-2xl flex flex-col cursor-default my-auto`}
              >
                <SectionErrorBoundary sectionName="İşlem Formu">
                <Suspense fallback={<div className="p-4"><PaneLoader minHeight={360} label="Form hazırlanıyor" /></div>}>
                  <AddTradeForm
                    key={formKey}
                    onSave={handleSaveTradeAndClose}
                    editingTrade={formSlot.editing}
                    onCancelEdit={handleCancelEdit}
                    sessions={sessions}
                    assets={assets}
                    trendTypes={trendTypes}
                    premiumDiscounts={premiumDiscounts}
                    levels={levels}
                    targets={targets}
                    definitionTitles={definitionTitles}
                    lastTrade={latestTrade}
                    registerCloseGuard={registerFormCloseGuard}
                    defaultAccountKind={defaultAccountKind}
                    quickMode={formQuickMode}
                    onQuickModeChange={swapFormQuickMode}
                    active={isFormOpen}
                    pendingChart={pendingChart}
                    onPendingChartUsed={clearPendingChart}
                  />
                </Suspense>
                </SectionErrorBoundary>
              </div>
            </div>,
            document.body,
          )}

        {/* LIGHTBOX DETAILS MODAL */}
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
            />
          </Suspense>
          </SectionErrorBoundary>
        )}


        {/* AUTH MODAL */}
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
    </AllTradesContext.Provider>
  );
}
