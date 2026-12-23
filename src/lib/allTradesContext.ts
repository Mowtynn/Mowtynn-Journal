import { createContext, useContext } from 'react';
import type { Trade } from '../types';

/**
 * App'in her yere verdiği iki bilgi; işlem detayı gibi her yerden açılan pencereler bunlara prop zinciri olmadan ulaşır.
 * İkisi ayrı tutulur: işlem kaydedilince yalnızca işlemlere bakanlar yeniden çizilir.
 */

/** Tüm işlemler (filtresiz) */
export const AllTradesContext = createContext<Trade[] | null>(null);
export const useAllTrades = () => useContext(AllTradesContext);

export interface StatsStart {
  /** İstatistiklerin başlangıç günü (YYYY-MM-DD); seçilmemişse boş (kuralları: lib/statsStart) */
  day: string;
  /** Tarihin seçildiği Filtrele penceresini açar */
  edit: () => void;
}
export const StatsStartContext = createContext<StatsStart>({ day: '', edit: () => {} });
export const useStatsStart = () => useContext(StatsStartContext);
