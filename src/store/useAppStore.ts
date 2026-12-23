import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { onlyStrings } from '../lib/appStorage';
import { canonicalSession } from '../lib/sessions';
import { DEFAULT_DATE_LIMIT, EMPTY_EXTRA_FILTERS, sanitizeExtraFilters, type ExtraTradeFilters } from '../lib/tradeFilters';

/** Filtre penceresindeki seçim listeleri (tarayıcıda saklanır) */
const LISTS = ['globalSelectedAssets', 'globalSelectedSessions', 'globalSelectedStatuses', 'globalSelectedTypes', 'globalSelectedTrendTypes'] as const;
type Lists = Record<(typeof LISTS)[number], string[]>;

interface AppState extends Lists {
  globalDateLimit: string;
  /** Hızlı kayıt süzgeci */
  globalExtra: ExtraTradeFilters;
  setGlobalSelectedAssets: (val: string[]) => void;
  setGlobalSelectedSessions: (val: string[]) => void;
  setGlobalSelectedStatuses: (val: string[]) => void;
  setGlobalSelectedTypes: (val: string[]) => void;
  setGlobalSelectedTrendTypes: (val: string[]) => void;
  setGlobalDateLimit: (val: string) => void;
  setGlobalExtra: (val: ExtraTradeFilters) => void;
}

/** Kayıttan yalnızca bilinen listeler alınır: kaldırılmış filtreler gizlice açık kalmaz, bozuk kayıt ekranı çökertmez */
const storedLists = (raw: unknown): Lists => {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const lists = Object.fromEntries(LISTS.map((k) => [k, Array.isArray(v[k]) ? onlyStrings(v[k]) : []])) as Lists;
  // Eski session adları (London, NY AM …) işlemlerdeki gibi bugünkü adına çevrilir
  lists.globalSelectedSessions = [...new Set(lists.globalSelectedSessions.map((s) => canonicalSession(s)).filter(Boolean))];
  return lists;
};

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      ...storedLists(null),
      globalDateLimit: DEFAULT_DATE_LIMIT,
      globalExtra: EMPTY_EXTRA_FILTERS,

      setGlobalSelectedAssets: (val) => set({ globalSelectedAssets: val }),
      setGlobalSelectedSessions: (val) => set({ globalSelectedSessions: val }),
      setGlobalSelectedStatuses: (val) => set({ globalSelectedStatuses: val }),
      setGlobalSelectedTypes: (val) => set({ globalSelectedTypes: val }),
      setGlobalSelectedTrendTypes: (val) => set({ globalSelectedTrendTypes: val }),
      setGlobalDateLimit: (val) => set({ globalDateLimit: val }),
      setGlobalExtra: (val) => set({ globalExtra: val }),
    }),
    {
      name: 'trading_journal_filters',
      version: 10,
      // Zaman aralığı kalıcı değildir: uygulama her açılışta "Tüm zamanlar" ile başlar (üst çubuktaki hesap sayılarıyla tutarlı)
      partialize: ({ globalDateLimit: _omit, ...rest }) => rest,
      migrate: (persisted) => persisted as AppState,
      merge: (persisted, current) => ({
        ...current,
        ...storedLists(persisted),
        globalExtra: sanitizeExtraFilters((persisted as { globalExtra?: unknown } | null)?.globalExtra),
      }),
    }
  )
);
