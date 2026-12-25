import { Trade, AccountCategory } from '../types';
import { inScope } from './accountScope';
import { normalizeSearchString } from '../constants/constants';
import { REASONS } from './market/reason';
import { reasonOf } from './market/stored';
import { canonicalAsset } from './tradeModel';
import { recentSince } from './tradingTime';

/** Varsayılan tarih aralığı: tüm zamanlar (sayılar üst menüdeki hesap sayılarıyla tutarlı kalsın) */
export const DEFAULT_DATE_LIMIT = "all";

const LIMIT_DAYS: Record<string, number> = { '1w': 7, '1m': 30, '3m': 90, '6m': 180, '1y': 365 };
/** Tarih filtresinin alt sınırı: bugün dahil son N gün, Türkiye takvimiyle ("all" → 0). Ana Panel'deki "Son 7 / 30 Gün" ile aynı ölçü */
export const getMinTimestamp = (limit: string, now: number = Date.now()): number => (LIMIT_DAYS[limit] ? recentSince(LIMIT_DAYS[limit], now) : 0);

/** Form alanlarının dışındaki ek süzgeçler. Kaldırılan analizlerin kayıtlı filtreleri (gün, saat, sıra, Asia Range) okunurken düşer: gizli filtre kalmaz */
export interface ExtraTradeFilters {
  /** Fiyattan bulunan (ya da elle düzeltilen) giriş sebepleri; boşsa süzülmez */
  reasons: string[];
  /** Yalnızca hızlı kayıtla girilip ayrıntısı tamamlanmamış işlemler */
  onlyIncomplete: boolean;
}

export const EMPTY_EXTRA_FILTERS: ExtraTradeFilters = { reasons: [], onlyIncomplete: false };

/** Kalıcı depodan gelen değeri güvenli hale getirir */
export function sanitizeExtraFilters(v: any): ExtraTradeFilters {
  return { reasons: Array.isArray(v?.reasons) ? REASONS.filter((r) => v.reasons.includes(r)) : [], onlyIncomplete: v?.onlyIncomplete === true };
}

/** Kaç ek filtre etkin (rozet sayısı için) */
export const countExtraFilters = (e: ExtraTradeFilters | undefined): number => (e?.reasons.length ?? 0) + (e?.onlyIncomplete ? 1 : 0);

const DATE_LIMIT_LABELS: Record<string, string> = { '1w': 'Son 1 Hafta', '1m': 'Son 1 Ay', '3m': 'Son 3 Ay', '6m': 'Son 6 Ay', '1y': 'Son 1 Yıl' };
const VALUE_LABELS: Record<string, string> = { LONG: 'Long', SHORT: 'Short', WIN: 'Kazanç', LOSS: 'Kayıp', BREAKEVEN: 'Breakeven' };

/** Açık filtrelerin kısa metinleri, pencere sırasıyla (hesap kapsamı hariç: o üst seçicide görünür). Filtre yoksa boş dizi. */
export function describeFilters(f: Omit<GlobalTradeFilters, 'activeAccountCategory'>): string[] {
  const extra = f.globalExtra || EMPTY_EXTRA_FILTERS;
  const groups: string[][] = [
    f.globalDateLimit === DEFAULT_DATE_LIMIT ? [] : [DATE_LIMIT_LABELS[f.globalDateLimit] || 'Seçili Aralık'],
    f.globalSelectedAssets,
    f.globalSelectedTypes,
    f.globalSelectedTrendTypes,
    extra.reasons,
    f.globalSelectedSessions,
    f.globalSelectedStatuses,
    extra.onlyIncomplete ? ['Tamamlanmamış Hızlı Kayıtlar'] : [],
  ];
  return groups.filter((g) => g.length).map((g) => g.map((v) => VALUE_LABELS[v] || v).join(' / '));
}

export interface GlobalTradeFilters {
  /** Üst seçici: Prop ya da Demo */
  activeAccountCategory: AccountCategory;
  globalDateLimit: string;
  globalSelectedAssets: string[];
  globalSelectedSessions: string[];
  globalSelectedStatuses: string[];
  globalSelectedTypes: string[];
  globalSelectedTrendTypes: string[];
  /** İsteğe bağlı: sonradan eklenen alanların filtreleri */
  globalExtra?: ExtraTradeFilters;
}

const isAnalyzable = (t: Trade): boolean =>
  Number.isFinite(t.createdAt) &&
  (t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BREAKEVEN') &&
  (t.type === 'LONG' || t.type === 'SHORT');

/**
 * Üst filtreler (hesap kapsamı, tarih, parite, session, …): App'teki listenin tek kaynağı.
 * Saf fonksiyon: aynı girdi her zaman aynı sonucu verir (testlerde `now` sabitlenir).
 */
export function applyGlobalFilters(trades: Trade[], filters: GlobalTradeFilters, now: number = Date.now()): Trade[] {
  const {
    activeAccountCategory,
    globalDateLimit,
    globalSelectedAssets,
    globalSelectedSessions,
    globalSelectedStatuses,
    globalSelectedTypes,
    globalSelectedTrendTypes,
    globalExtra,
  } = filters;
  const extra = globalExtra || EMPTY_EXTRA_FILTERS;
  const minTime = getMinTimestamp(globalDateLimit, now);

  // Giriş zamanı, durumu ya da yönü bozuk kayıt (Yedek Kurtarma'da onarılır) analizlere girmez: sıralamayı ve eğriyi
  // NaN ile bozmasın; net R'ye girip WR / Long-Short toplamlarına girmeyen "yarım" kayıt sayıları tutarsızlaştırmasın.
  const timed = trades.every(isAnalyzable) ? trades : trades.filter(isAnalyzable);
  const setOf = (list: string[], key: (v: string) => string) => (list.length ? new Set(list.map(key)) : null);
  const assetSet = setOf(globalSelectedAssets, canonicalAsset);
  const sessionSet = setOf(globalSelectedSessions, normalizeSearchString);
  const statusSet = setOf(globalSelectedStatuses, normalizeSearchString);
  const typeSet = setOf(globalSelectedTypes, normalizeSearchString);
  const trendSet = setOf(globalSelectedTrendTypes, normalizeSearchString);
  const reasonSet = extra.reasons.length ? new Set(extra.reasons) : null;

  return timed.filter((t: Trade) => {
    if (minTime > 0 && t.createdAt < minTime) return false;
    // Kapsam her zaman uygulanır: Prop ve Demo işlemler birbirine karışmaz
    if (!inScope(t, activeAccountCategory)) return false;
    if (statusSet && !statusSet.has(normalizeSearchString(t.status))) return false;
    if (typeSet && !typeSet.has(normalizeSearchString(t.type))) return false;
    if (assetSet && !assetSet.has(canonicalAsset(t.asset))) return false;
    if (sessionSet && (!t.session || !sessionSet.has(normalizeSearchString(t.session)))) return false;
    if (trendSet && (!t.trend || !trendSet.has(normalizeSearchString(t.trend)))) return false;
    if (reasonSet && !reasonSet.has(reasonOf(t) ?? '')) return false;
    if (extra.onlyIncomplete && t.quickEntry !== true) return false;
    return true;
  });
}
