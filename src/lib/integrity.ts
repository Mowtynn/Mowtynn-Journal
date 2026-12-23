import { Trade } from '../types';
import { asksEntryClock } from './tradeModel';

/** Analizlerin dayandığı alanlar. Boş kalanlar örneklemi sessizce küçültür; formda olmayan alan eksik sayılmaz. */
export function missingFields(t: Trade): string[] {
  const out: string[] = [];
  // Hesap türü zorunlu: Prop ya da Demo; eski kayıtlarda Challenge / Funded ya da hesap bağı
  if (t.prop !== true && !t.accountId && !t.accountCategory) out.push('Hesap');
  if (!t.trend) out.push('İşlem Tipi');
  if (!t.entryNy && asksEntryClock(t)) out.push('Giriş Saati');
  return out;
}

/** Kaydı istatistiğin dışında bırakan ya da bozan hata; yoksa null */
export function logicProblem(t: Trade): string | null {
  if (!t.asset || !t.status) return 'Parite veya Durum Eksik';
  if (t.type !== 'LONG' && t.type !== 'SHORT') return 'Yön Eksik';
  if (!Number.isFinite(t.createdAt)) return 'Tarih Eksik';
  if (t.status === 'WIN' && t.rr < 0) return 'Kazançta R Negatif';
  if (t.status === 'LOSS' && t.rr > 0) return 'Kayıpta R Pozitif';
  if (t.status === 'BREAKEVEN' && t.rr !== 0) return 'Breakeven İşlemde R Sıfır Değil';
  return null;
}
