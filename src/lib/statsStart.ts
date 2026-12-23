import type { Trade } from '../types';
import { MONTH_NAMES } from './calendarMonth';
import { nyDateKey, shiftDay, trToday } from './tradingTime';

/**
 * İstatistiklerin başlangıç günü (ayarlar > Filtrele). Biriken her sayı bu günden başlar: Ana Panel özeti, Performans, Challenge
 * simülatörü, plana uygunluk karşılaştırması, işlem detayındaki ortalama, raporun ve Excel'in özeti. Liste, takvim ve haftaların
 * kendisi bütün işlemleri göstermeye devam eder. Boş metin: başlangıç seçilmemiş, hepsi sayılır.
 * Cihazda ve bulut ayar belgesinde tutulur (useSettings).
 */
export const STATS_START_KEY = 'tj_stats_start';

/** Geçerli bir takvim günüyse kendisi ("2026-12-10"), değilse boş */
export const cleanStatsStart = (v: unknown): string => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && shiftDay(v, 0) === v ? v : '');

export const loadStatsStart = (): string => {
  try {
    return cleanStatsStart(localStorage.getItem(STATS_START_KEY));
  } catch {
    return '';
  }
};

/** İşlem istatistiklere giriyor mu */
export const isCounted = (t: Pick<Trade, 'createdAt'>, start: string): boolean => !start || nyDateKey(t.createdAt) >= start;

/** Başlangıçtan bu yana açılan işlemler; başlangıç yoksa listenin kendisi */
export const sinceStart = <T extends Pick<Trade, 'createdAt'>>(trades: T[], start: string): T[] => (start ? trades.filter((t) => isCounted(t, start)) : trades);

/**
 * İndirilen listenin özeti hangi işlemleri sayar. `since`: başlangıçtan önceki işlemler özetin dışında kaldıysa başlangıç günü.
 * Listenin tamamı eskiyse (kullanıcı bilerek eski bir aralığı seçti) özet hepsini sayar.
 */
export function countedIn<T extends Pick<Trade, 'createdAt'>>(trades: readonly T[], start: string): { list: readonly T[]; since: string } {
  const list = start ? trades.filter((t) => isCounted(t, start)) : trades;
  return list.length && list.length < trades.length ? { list, since: start } : { list: trades, since: '' };
}

/**
 * Listede "İstatistikler … Başlar" ayracının üstünde duracağı işlem: sayılan ile sayılmayan arasındaki ilk satır; en yeni üstteyken
 * hepsi eskiyse listenin başı. Tarih sırasında olmayan listede ayraç yoktur (null).
 */
export function startMark(trades: readonly Pick<Trade, 'id' | 'createdAt'>[], start: string): string | null {
  if (!start || !trades.length) return null;
  const falling = trades.every((t, i) => !i || t.createdAt <= trades[i - 1].createdAt);
  if (!falling && !trades.every((t, i) => !i || t.createdAt >= trades[i - 1].createdAt)) return null;
  const old = trades.map((t) => !isCounted(t, start));
  const at = old.findIndex((v, i) => (i ? v !== old[i - 1] : v && falling));
  return at < 0 ? null : trades[at].id;
}

// Bulunma eki, okunuşa göre: Ocak'ta … Aralık'ta; yılda son hane (2025 beş'te, 2026 altı'da), sıfırsa onluk (2030 otuz'da)
const MONTH_AT = ['ta', 'ta', 'ta', 'da', 'ta', 'da', 'da', 'ta', 'de', 'de', 'da', 'ta'];
const ONES_AT = ['', 'de', 'de', 'te', 'te', 'te', 'da', 'de', 'de', 'da'];
const TENS_AT = ['de', 'da', 'de', 'da', 'ta', 'de', 'ta', 'te', 'de', 'da'];

/** "10 Aralık'ta", başka bir yıldaysa "10 Aralık 2025'te" */
export const statsStartAt = (start: string, today: string = trToday()): string => {
  const [y, m, d] = start.split('-').map(Number);
  const day = `${d} ${MONTH_NAMES[m - 1]}`;
  if (start.slice(0, 4) === today.slice(0, 4)) return `${day}'${MONTH_AT[m - 1]}`;
  return `${day} ${y}'${y % 10 ? ONES_AT[y % 10] : TENS_AT[Math.floor(y / 10) % 10]}`;
};
/** "10 Aralık'tan" */
export const statsStartFrom = (start: string, today?: string): string => `${statsStartAt(start, today)}n`;
/** "İstatistikler 10 Aralık'ta Başlar" */
export const statsStartTitle = (start: string): string => `İstatistikler ${statsStartAt(start)} Başlar`;
