/**
 * Ayarlar: tanım listeleri (Parite, İşlem Tipi; Seviye, Target, Confirmations ve POI Timeframe yedek uyumu için), form başlıkları,
 * zorunlu alanlar, payout'lar, istatistiklerin başlangıç günü ve profil adı. Her biri cihazda (localStorage) ve oturum açıksa bulut ayar
 * belgesinde (settings/{uid}) tutulur; belge canlı dinlenir, diğer sekmedeki değişiklikler de eşitlenir.
 *
 * Kaydetme fonksiyonları kararlıdır (kimlikleri değişmez): oturumdaki kullanıcı ve güncel listeler
 * ref'ten okunur. Aynı değer yeniden gelince (kendi yazımımızın bulut yankısı) durum değişmez, ekran yeniden çizilmez.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onSnapshot, type DocumentSnapshot } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import type { DefinitionTitles, Payout } from '../types';
import {
  DEFAULT_ASSETS,
  DEFAULT_DEFINITION_TITLES,
  DEFAULT_LEVELS,
  DEFAULT_POI_TIMEFRAMES,
  DEFAULT_PREMIUM_DISCOUNTS,
  DEFAULT_TARGETS,
  DEFAULT_TREND_TYPES,
  sanitizeDefinitionTitles,
  titleCaseList,
} from '../constants/constants';
import { canonicalAsset, canonicalAssetList } from '../lib/tradeModel';
import { loadPayouts, mergePayouts, payoutsFromLegacyAccounts, sanitizePayouts, PAYOUTS_KEY } from '../lib/payouts';
import { applyRequiredFieldsFromCloud, loadRequiredFields, REQUIRED_FIELDS_EVENT, saveRequiredFields } from '../lib/requiredFields';
import {
  DEFINITION_LIST_KEYS,
  DEFINITION_LIST_NAMES,
  DEFINITION_TITLES_KEY,
  SETTINGS_LIST_KEYS,
  onlyStrings,
  readStoredArray,
  type DefinitionListName,
  type ImportedSettings,
} from '../lib/appStorage';
import { saveSettings, settingsDoc, writeSettings } from '../lib/cloudSettings';
import { awaySettings, mergeAwaySetting, noteAwaySetting, settleAwaySettings } from '../lib/awayChanges';
import { cleanStatsStart, loadStatsStart, STATS_START_KEY } from '../lib/statsStart';
import { migrateStrategyList, pendingListMigration, splitSharedLevels, STRATEGY_LIST_NAMES } from '../lib/strategyLists';
import { reportCloudError } from '../lib/cloudErrors';
import { watchCloud } from '../lib/cloudWatch';
import { refreshSession } from '../lib/firebase';

type Lists = Record<DefinitionListName, string[]>;

const LIST_DEFAULTS: Lists = {
  assets: DEFAULT_ASSETS,
  trendTypes: DEFAULT_TREND_TYPES,
  poiTimeframes: DEFAULT_POI_TIMEFRAMES,
  premiumDiscounts: DEFAULT_PREMIUM_DISCOUNTS,
  levels: DEFAULT_LEVELS,
  targets: DEFAULT_TARGETS,
};

// Pariteler tek biçimde (EUR/USD → EURUSD); diğer listelerde her kelimenin ilk harfi büyük (Asia Range, Entry Model).
// İkisinde de harf farkıyla tekrar edenler tek kalır.
const normalizeList = (name: DefinitionListName, list: unknown): string[] =>
  name === 'assets' ? canonicalAssetList(list) : titleCaseList(list);

/** Diğer sekmeden izlenen ayar kayıtları */
const SETTING_KEYS = new Set<string>([...Object.values(DEFINITION_LIST_KEYS), DEFINITION_TITLES_KEY, PAYOUTS_KEY, STATS_START_KEY]);

const sameJson = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

const loadList = (name: DefinitionListName): string[] => {
  try {
    const raw = localStorage.getItem(DEFINITION_LIST_KEYS[name]);
    if (raw) {
      const v = JSON.parse(raw);
      if (Array.isArray(v)) return normalizeList(name, v);
    }
  } catch (e) {
    console.error(e);
  }
  return LIST_DEFAULTS[name];
};

const loadTitles = (): DefinitionTitles => {
  try {
    const stored = localStorage.getItem(DEFINITION_TITLES_KEY);
    if (stored) return sanitizeDefinitionTitles(JSON.parse(stored));
  } catch (e) {
    console.error(e);
  }
  return DEFAULT_DEFINITION_TITLES;
};

/** Değişen ayar buluta yazılır; oturum kapalıysa girişte yazılmak üzere işaretlenir */
function syncSetting(user: User | null, field: string, before: unknown, value: unknown, context?: string, message?: string): void {
  if (user) saveSettings(user.uid, { [field]: value }, context, message);
  else if (!sameJson(before, value)) noteAwaySetting(field, before);
}

const DEFINITIONS_REVISION_KEY = 'trading_definitions_revision';
const DEFINITIONS_REVISION = '2026_10_inputs_v3';

/** Kaldırılan özelliklerin eski anahtarları ve başlık adı göçleri (açılışta bir kez) */
function migrateLegacyKeys() {
  try {
    [
      // Liquidity Sweep, Konsept, AI Co-Pilot, sertifikalar
      'trading_concepts_list', 'trading_liquidity_sweeps_list',
      'ai_copilot_persona', 'ai_copilot_messages', 'ai_copilot_last_cleared', 'ai_copilot_last_trades_count',
      'ai_copilot_last_journals_count', 'ai_copilot_saved_notes',
      'trading_journal_certificates',
      // R tabanlı model: platform listesi / kategorileri kalktı (hesap seçimi Prop / Demo)
      'trading_platforms_list', 'tj_platform_categories', 'last_used_trade_platform', 'tj_ui_theme',
      // Entry Time tanım listesi kaldırıldı; session'lar sabit (ASIA, LON, NY)
      'trading_entry_hours_list', 'trading_sessions_list',
      // Eski sürümlerin kalıcı hesap kapsamı kaydı (uygulama her açılışta PROP ile başlar)
      'tj_active_account_category', 'tj_active_account_id',
    ].forEach((k) => localStorage.removeItem(k));
  } catch {
    /* depolama kapalı */
  }
  try {
    // Tanım sürümü işareti: eski sürümler bu işaret farklıysa kullanıcının listelerini varsayılana çeviriyordu.
    // Artık yalnızca işaretlenir; önbellekte kalmış eski bir sürüm açılırsa listelere dokunmasın diye yazılmaya devam eder.
    if (localStorage.getItem(DEFINITIONS_REVISION_KEY) !== DEFINITIONS_REVISION) localStorage.setItem(DEFINITIONS_REVISION_KEY, DEFINITIONS_REVISION);
  } catch {
    /* depolama kapalı */
  }
  try {
    // Başlık göçleri (TP Target → Target, Premium / Discount → Confirmations…) kayda da yazılır:
    // ekran ile kayıt aynı kalır, eski adlar başka cihaza / yedeğe taşınmaz
    const stored = localStorage.getItem(DEFINITION_TITLES_KEY);
    if (stored) {
      const clean = JSON.stringify(sanitizeDefinitionTitles(JSON.parse(stored)));
      if (clean !== stored) localStorage.setItem(DEFINITION_TITLES_KEY, clean);
    }
  } catch {
    /* bozuk kayıt: varsayılan başlıklar kullanılır */
  }
}

export function useSettings(user: User | null) {
  const userRef = useRef(user);
  userRef.current = user;

  /* ---------------- Tanım listeleri ---------------- */
  const [lists, setLists] = useState<Lists>(
    () => Object.fromEntries(DEFINITION_LIST_NAMES.map((n) => [n, loadList(n)])) as Lists,
  );
  // Art arda iki kayıt (çizim araya girmeden) birbirinin eklediğini ezmesin: ref yazım anında güncellenir
  const listsRef = useRef(lists);
  listsRef.current = lists;

  /** Listeyi biçimler, cihaza ve (istenirse) buluta yazar; kaydedilen listeyi döndürür */
  const persistList = useCallback((name: DefinitionListName, incoming: unknown, syncCloud = true): string[] => {
    const updated = normalizeList(name, incoming);
    const before = listsRef.current[name];
    listsRef.current = { ...listsRef.current, [name]: updated };
    setLists((prev) => (sameJson(prev[name], updated) ? prev : { ...prev, [name]: updated }));
    try {
      localStorage.setItem(DEFINITION_LIST_KEYS[name], JSON.stringify(updated));
    } catch (e) {
      console.error(e);
    }
    if (syncCloud) syncSetting(userRef.current, name, before, updated);
    return updated;
  }, []);

  // Tanımlamalar penceresinin beklediği liste başına kaydetme fonksiyonları
  const listPersisters = useMemo(() => {
    const make = (name: DefinitionListName) => (incoming: string[], syncCloud = true) => {
      persistList(name, incoming, syncCloud);
    };
    return {
      persistAssets: make('assets'),
      persistTrendTypes: make('trendTypes'),
      persistPoiTimeframes: make('poiTimeframes'),
      persistPremiumDiscounts: make('premiumDiscounts'),
      persistLevels: make('levels'),
      persistTargets: make('targets'),
    };
  }, [persistList]);

  // Model güncellemeleri: Confirmations / Seviye (ve eski POI Timeframe) listeleri cihazda bir kez yenilenir (kullanıcının ekledikleri kalır).
  // Bulut ayar belgesi kendi göçünü aşağıdaki dinleyicide yapar.
  useEffect(() => {
    const pending = pendingListMigration(false);
    if (!pending) return;
    STRATEGY_LIST_NAMES.forEach((name) => {
      const n = name as DefinitionListName;
      const next = migrateStrategyList(n, listsRef.current[n], pending.withDefaults, pending.withRenames, pending.withTagUpdates, pending.withLevelCleanup);
      if (next) persistList(n, next, false);
    });
  }, [persistList]);

  // Seviye / Target ayrımı (cihaz): kayıtlı ortak Seviye listesi var, Target listesi yoksa bir kez ikiye ayrılır.
  // Hiç kayıt yoksa (yeni cihaz) varsayılanlar zaten ayrı. Bulut belgesi aşağıdaki dinleyicide aynı kuralla ayrılır.
  useEffect(() => {
    if (readStoredArray(DEFINITION_LIST_KEYS.targets) || !readStoredArray(DEFINITION_LIST_KEYS.levels)) return;
    const split = splitSharedLevels(listsRef.current.levels);
    persistList('targets', split.targets, false);
    persistList('levels', split.levels, false);
  }, [persistList]);

  // Eski yazımlı (EUR/USD) parite listesi bir kez tek biçimle kayda (ve oturum açıksa buluta) yazılır
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DEFINITION_LIST_KEYS.assets);
      if (!raw) return;
      const v = JSON.parse(raw);
      if (!Array.isArray(v)) return;
      const clean = canonicalAssetList(v);
      if (JSON.stringify(clean) !== raw) persistList('assets', clean, !!user);
    } catch {
      /* bozuk kayıt: varsayılan liste kullanılır */
    }
  }, [persistList, user]);

  /**
   * İşlemde kullanılan yeni parite / işlem tipi tanım listelerine eklenir (formdan kalkan alanların listeleri değişmez).
   * Değişen listeler tek bulut yazımıyla gider.
   */
  const learnFromTrade = useCallback(
    (t: { asset?: string; trend?: string }) => {
      const patch: Partial<Lists> = {};
      const before = listsRef.current;
      const asset = canonicalAsset(t.asset);
      if (asset && !listsRef.current.assets.some((a) => canonicalAsset(a) === asset)) {
        patch.assets = persistList('assets', [...listsRef.current.assets, asset], false);
      }
      const types = listsRef.current.trendTypes;
      if (t.trend && !types.includes(t.trend)) patch.trendTypes = persistList('trendTypes', [...types, t.trend], false);
      const u = userRef.current;
      const fields = Object.keys(patch) as DefinitionListName[];
      if (!fields.length) return;
      if (u) saveSettings(u.uid, patch, 'tanım listesi güncelleme', 'Yeni tanımlar buluta kaydedilemedi; cihazda tutuluyor.');
      else fields.forEach((name) => noteAwaySetting(name, before[name]));
    },
    [persistList],
  );

  /* ---------------- Form başlıkları ---------------- */
  const [definitionTitles, setDefinitionTitles] = useState<DefinitionTitles>(loadTitles);
  const titlesRef = useRef(definitionTitles);
  titlesRef.current = definitionTitles;
  const persistDefinitionTitles = useCallback((updated: DefinitionTitles, syncCloud = true) => {
    const sanitized = sanitizeDefinitionTitles(updated);
    const before = titlesRef.current;
    titlesRef.current = sanitized;
    setDefinitionTitles((prev) => (sameJson(prev, sanitized) ? prev : sanitized));
    try {
      localStorage.setItem(DEFINITION_TITLES_KEY, JSON.stringify(sanitized));
    } catch (e) {
      console.error(e);
    }
    if (syncCloud) syncSetting(userRef.current, 'definitionTitles', before, sanitized);
  }, []);

  useEffect(migrateLegacyKeys, []);

  /* ---------------- Payout'lar (Prop sekmesi) ---------------- */
  // İlk açılışta eski prop hesaplarındaki payout'lar taşınır
  const [payoutInit] = useState(loadPayouts);
  const [payouts, setPayouts] = useState<Payout[]>(payoutInit.list);
  const payoutsRef = useRef(payouts);
  payoutsRef.current = payouts;
  const persistPayouts = useCallback((updated: Payout[], syncCloud = true) => {
    const clean = sanitizePayouts(updated);
    const before = payoutsRef.current;
    payoutsRef.current = clean;
    setPayouts((prev) => (sameJson(prev, clean) ? prev : clean));
    try {
      localStorage.setItem(PAYOUTS_KEY, JSON.stringify(clean));
    } catch (e) {
      console.error(e);
    }
    if (syncCloud) syncSetting(userRef.current, 'payouts', before, clean, 'payout kaydı', "Payout'lar buluta kaydedilemedi; cihazda tutuluyor.");
  }, []);
  useEffect(() => {
    // Eski hesaplardan taşınan liste cihaza yazılır (bulut, ilk ayar senkronunda tamamlanır)
    if (!payoutInit.migrated) return;
    try {
      localStorage.setItem(PAYOUTS_KEY, JSON.stringify(payoutInit.list));
    } catch {
      /* depolama kapalı */
    }
  }, [payoutInit]);

  /* ---------------- İstatistiklerin başlangıç günü (Filtrele penceresi) ---------------- */
  const [statsStart, setStatsStart] = useState(loadStatsStart);
  const statsStartRef = useRef(statsStart);
  statsStartRef.current = statsStart;
  /** Boş metin başlangıcı kaldırır (bulutta null: diğer cihazlarda da kalkar) */
  const persistStatsStart = useCallback((day: unknown, syncCloud = true) => {
    const clean = cleanStatsStart(day);
    const before = statsStartRef.current;
    statsStartRef.current = clean;
    setStatsStart(clean);
    try {
      if (clean) localStorage.setItem(STATS_START_KEY, clean);
      else localStorage.removeItem(STATS_START_KEY);
    } catch (e) {
      console.error(e);
    }
    if (syncCloud) syncSetting(userRef.current, 'statsStart', before || null, clean || null, 'başlangıç tarihi kaydı', 'Başlangıç tarihi buluta kaydedilemedi; cihazda tutuluyor.');
  }, []);

  /* ---------------- Toplu işlemler ---------------- */
  /** Yedekten gelen (doğrulanmış) ayarlar; payout'lar mevcut listeyle kimliğe göre birleşir */
  const applyImported = useCallback(
    (s: ImportedSettings, syncCloud: boolean) => {
      DEFINITION_LIST_NAMES.forEach((name) => {
        const v = s[name];
        if (v) persistList(name, v, syncCloud);
      });
      if (s.definitionTitles) persistDefinitionTitles(s.definitionTitles, syncCloud);
      if (s.requiredFields) saveRequiredFields(s.requiredFields);
      if (s.payouts) persistPayouts(mergePayouts(payoutsRef.current, s.payouts), syncCloud);
      if (s.statsStart) persistStatsStart(s.statsStart, syncCloud);
    },
    [persistList, persistDefinitionTitles, persistPayouts, persistStatsStart],
  );

  /** "Verileri sıfırla": varsayılan listeler ve başlıklar, payout ve başlangıç günü yok */
  const resetAll = useCallback(
    (syncCloud: boolean) => {
      DEFINITION_LIST_NAMES.forEach((name) => persistList(name, LIST_DEFAULTS[name], syncCloud));
      persistDefinitionTitles(DEFAULT_DEFINITION_TITLES, syncCloud);
      persistPayouts([], syncCloud);
      persistStatsStart('', syncCloud);
    },
    [persistList, persistDefinitionTitles, persistPayouts, persistStatsStart],
  );

  /** Çıkışta / hesap değişiminde bu hesaba ait ayarlar ekrandan da kalkar (cihaz kaydını çağıran siler: ACCOUNT_KEYS) */
  const forgetAccount = useCallback(() => {
    payoutsRef.current = [];
    setPayouts([]);
    statsStartRef.current = '';
    setStatsStart('');
  }, []);

  /* ---------------- Diğer sekmeyle eşitleme ---------------- */
  // Diğer sekmede değişen listeler, başlıklar, payout'lar ve başlangıç günü alınır (aksi halde bu sekme eski listeyle üzerine yazabilir).
  // Her anahtar ayrı korunur: biri bozuksa diğerleri yine eşitlenir.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && !SETTING_KEYS.has(e.key)) return;
      const next = { ...listsRef.current };
      let changed = false;
      DEFINITION_LIST_NAMES.forEach((name) => {
        const v = readStoredArray(DEFINITION_LIST_KEYS[name]);
        if (!v) return;
        const list = normalizeList(name, onlyStrings(v));
        if (!sameJson(next[name], list)) {
          next[name] = list;
          changed = true;
        }
      });
      if (changed) {
        listsRef.current = next;
        setLists(next);
      }
      try {
        const raw = localStorage.getItem(DEFINITION_TITLES_KEY);
        if (raw) {
          const titles = sanitizeDefinitionTitles(JSON.parse(raw));
          setDefinitionTitles((prev) => (sameJson(prev, titles) ? prev : titles));
        }
      } catch {
        /* bozuk kayıt: mevcut başlıklar korunur */
      }
      const list = loadPayouts().list;
      payoutsRef.current = list;
      setPayouts((prev) => (sameJson(prev, list) ? prev : list));
      const start = loadStatsStart();
      statsStartRef.current = start;
      setStatsStart(start);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  /* ---------------- Bulut ayar belgesi ---------------- */
  // Zorunlu alan ayarı değişince buluta yazılır (Tanımlamalar > Zorunlu Alanlar)
  useEffect(() => {
    let before = loadRequiredFields();
    const onChange = () => {
      const now = loadRequiredFields();
      syncSetting(user, 'requiredFields', before, now, 'ayar kaydı', 'Zorunlu alan ayarı buluta kaydedilemedi; cihazda tutuluyor.');
      before = now;
    };
    window.addEventListener(REQUIRED_FIELDS_EVENT, onChange);
    return () => window.removeEventListener(REQUIRED_FIELDS_EVENT, onChange);
  }, [user]);

  // Profil adı ayar belgesinden gelir (Firebase kullanıcı nesnesi kopyalanmaz); hangi hesaba ait olduğu tutulur
  const [cloudName, setCloudName] = useState<{ uid: string; name: string } | null>(null);
  const profileName = user && cloudName?.uid === user.uid ? cloudName.name : null;
  const setProfileName = useCallback((name: string) => {
    const u = userRef.current;
    if (u) setCloudName({ uid: u.uid, name });
  }, []);

  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    let initialSyncDone = false;
    return watchCloud<DocumentSnapshot>(
      (next, fail) => onSnapshot(settingsDoc(uid), next, fail),
      (snap) => {
        const raw: Record<string, any> | undefined = snap.exists() ? snap.data() : undefined;
        // Seviye / Target ayrımı (bulut): belgede ortak Seviye listesi var, Target listesi yoksa ikiye ayrılır ve
        // (sunucu görüntüsünde) geri yazılır. Önbellekten gelen görüntüde yalnızca ekrana ayrılmış hali uygulanır.
        let cloudDoc = raw;
        if (raw && Array.isArray(raw.levels) && !Array.isArray(raw.targets)) {
          const split = splitSharedLevels(raw.levels);
          cloudDoc = { ...raw, ...split };
          if (!snap.metadata.fromCache) saveSettings(uid, split, 'Seviye / Target listelerini ayırma');
        }
        // Oturum kapalıyken değişen ayarlar buluttakiyle birleşir; ilk sunucu görüntüsünde buluta da yazılır
        const away = awaySettings();
        const awayFields = Object.keys(away);
        if (awayFields.length) {
          const here: Record<string, unknown> = {
            ...listsRef.current, definitionTitles: titlesRef.current, payouts: payoutsRef.current,
            statsStart: statsStartRef.current || null, requiredFields: loadRequiredFields(),
          };
          const merged = Object.fromEntries(awayFields.map((f) => [f, mergeAwaySetting(away[f], here[f], cloudDoc?.[f])]));
          cloudDoc = { ...cloudDoc, ...merged };
          if (!initialSyncDone && !snap.metadata.fromCache) {
            writeSettings(uid, merged).then(
              () => settleAwaySettings(awayFields),
              (err) => reportCloudError('oturum kapalıyken değişen ayarları aktarma', err, 'Oturum kapalıyken değişen ayarlar buluta aktarılamadı; cihazda tutuluyor.'),
            );
          }
        }
        // İlk SUNUCU okumasında bulutta hiç olmayan ayarlar (misafirken ya da çevrimdışıyken yapılmış tanım listeleri,
        // payout'lar) buluta tamamlanır; böylece diğer cihazlar da görür.
        if (!initialSyncDone && !snap.metadata.fromCache) {
          initialSyncDone = true;
          const cloud: Record<string, unknown> = cloudDoc ?? {};
          const missing: Record<string, unknown> = {};
          SETTINGS_LIST_KEYS.forEach(([field, key]) => {
            if (Array.isArray(cloud[field])) return;
            const local = readStoredArray(key);
            if (local && local.length) missing[field] = onlyStrings(local).slice(0, 500); // bulut kuralı sınırı
          });
          if (!Array.isArray(cloud.payouts)) {
            // Bulutta payout listesi yoksa: cihazdakiler + buluttaki eski prop hesaplarının payout'ları birleşip yazılır
            const local = loadPayouts().list;
            const legacy = payoutsFromLegacyAccounts(cloud.propAccounts);
            const merged = legacy.length ? mergePayouts(local, legacy) : local;
            if (merged.length) {
              missing.payouts = merged;
              if (merged.length !== local.length) persistPayouts(merged, false);
            }
          }
          if (cloud.statsStart === undefined && statsStartRef.current) missing.statsStart = statsStartRef.current;
          if (Object.keys(missing).length) {
            saveSettings(uid, missing, 'yerel ayarları buluta aktarma', 'Bazı yerel ayarlar buluta aktarılamadı; cihazda tutuluyor.');
          }
        }
        if (!cloudDoc) return;
        const data = cloudDoc;
        // Model güncellemesi: buluttaki Confirmations / Seviye listeleri bu cihazda bir kez yenilenir ve geri yazılır
        const migrateCloud = pendingListMigration(true);
        // Kendi yazdığımız değişikliklerin yankısı aynı değeri getirir; aynıysa yeniden yazılmaz
        DEFINITION_LIST_NAMES.forEach((name) => {
          let value = data[name];
          if (!Array.isArray(value)) return;
          if (migrateCloud) {
            const next = migrateStrategyList(
              name,
              onlyStrings(value),
              migrateCloud.withDefaults,
              migrateCloud.withRenames,
              migrateCloud.withTagUpdates,
              migrateCloud.withLevelCleanup,
            );
            if (next) {
              value = next;
              saveSettings(uid, { [name]: next }, 'tanım listesi güncelleme');
            }
          }
          try {
            if (localStorage.getItem(DEFINITION_LIST_KEYS[name]) === JSON.stringify(value)) return;
          } catch {
            /* depolama kapalı: yine uygulanır */
          }
          const applied = persistList(name, value, false);
          // Buluttaki eski parite yazımları (EUR/USD) tek biçime çevrilip buluta da geri yazılır
          if (name === 'assets' && !sameJson(applied, value)) saveSettings(uid, { assets: applied });
        });
        // Zorunlu alanlar: buluttaki ayar cihaza yazılır (olay tetiklenmez; döngü olmasın)
        if (Array.isArray(data.requiredFields)) applyRequiredFieldsFromCloud(data.requiredFields);
        if (data.definitionTitles) persistDefinitionTitles(data.definitionTitles, false);
        if (Array.isArray(data.payouts)) {
          try {
            if (localStorage.getItem(PAYOUTS_KEY) !== JSON.stringify(data.payouts)) persistPayouts(data.payouts, false);
          } catch {
            /* depolama kapalı */
          }
        }
        // Alan hiç yoksa cihazdaki kalır; null başka cihazda kaldırıldığını söyler
        if (data.statsStart !== undefined && cleanStatsStart(data.statsStart) !== statsStartRef.current) persistStatsStart(data.statsStart, false);
        if (typeof data.displayName === 'string' && data.displayName.trim()) setCloudName({ uid, name: data.displayName });
      },
      (err) => reportCloudError('ayarları okuma', err, 'Ayarlar buluttan okunamadı; cihazdaki kopya kullanılıyor.'),
      refreshSession,
    );
  }, [user, persistList, persistDefinitionTitles, persistPayouts, persistStatsStart]);

  return {
    ...lists,
    definitionTitles,
    payouts,
    ...listPersisters,
    persistDefinitionTitles,
    persistPayouts,
    statsStart,
    persistStatsStart,
    forgetAccount,
    learnFromTrade,
    applyImported,
    resetAll,
    profileName,
    setProfileName,
  };
}
