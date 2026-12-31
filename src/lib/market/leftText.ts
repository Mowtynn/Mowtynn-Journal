import type { Trade } from '../../types';
import { formatR, rnum } from '../format';
import { leftOf, type LeftView } from './left';
import type { Later } from './model';
import { marketRecord } from './stored';

/** Masada kalan R'nin yazısı (hesabı lib/market/left): işlem penceresinde, işlem listesinde ve dışa aktarımda aynı satır. Saf fonksiyonlar */

const HOUR = 3_600_000;
const lasted = (ms: number): string => (ms < 90 * 60_000 ? `${Math.max(1, Math.round(ms / 60_000))} dakika` : ms <= 36 * HOUR ? `${Math.round(ms / HOUR)} saat` : `${Math.round(ms / (24 * HOUR))} gün`);

/** Masada kalan R'nin satırı: erken kapandıysa hedefe kadar tutulsaydı, hedefte kapandıysa sonrası */
export interface LeftRow { key: 'exit' | 'later'; label: string; /** Gerçek çıkıştan farkı: artıysa masada kaldı, eksiyse korudu. Sonrasında ve belirsizde null */ r: number | null; amount: string; text: string }

/** Bundan küçük fark yazıya dökülmez (R) */
const EVEN = 0.05;
/** En uzak yer çıkıştan bu kadar ileride değilse fiyat daha ileri gitmemiştir (R) */
const FURTHER = 0.3;

const exitRow = ({ took, aim, kept }: LeftView, out: number): LeftRow => {
  const row = { key: 'exit' as const, label: aim?.source === 'tp' ? "TP'ye Göre" : 'Referans Hedefe Göre' };
  if (kept!.r === null) return { ...row, r: null, amount: 'Belirsiz', text: 'Hedef ve stop aynı mumda görüldü, hangisinin önce geldiği bilinmiyor.' };
  const { r, by, at } = kept!;
  const diff = r - took;
  const after = at ? `Kapattıktan ${lasted(at - out)} sonra` : 'Kapattıktan sonra';
  const what = by === 'target' ? `${after} hedefe gitti` : by === 'stop' ? `${after} stopa döndü` : `${after} hafta kapanana kadar ne hedefe ne stopa gitti`;
  return {
    ...row,
    r: diff,
    amount: Math.abs(diff) < EVEN ? 'Fark Yok' : `${rnum(Math.abs(diff), 1)}R ${diff > 0 ? 'Masada' : 'Korudun'}`,
    text: `${what}. Fiyattan ${formatR(took, 1)} yerine ${formatR(r, 1)} olurdu.`,
  };
};

/** Yalnızca en uzak yer yazılsa her işlemde masada para kalmış görünürdü: sonu da yazar */
const laterRow = (x: Later, took: number, out: number): LeftRow => {
  const further = x.best - took >= FURTHER;
  const end = x.open ? 'haftası henüz kapanmadı' : x.end === null ? `${further ? 'sonra ' : ''}stopa döndü` : `haftayı ${rnum(x.end, 1)}R'de bitirdi`;
  return {
    key: 'later',
    label: 'Sonrası',
    r: null,
    amount: further ? `En Çok ${rnum(x.best, 1)}R` : 'İleri Gitmedi',
    text: further ? `Kapattıktan ${lasted(x.at - out)} sonra ${rnum(x.best, 1)}R'ye kadar gitti, ${end}.` : `Kapattıktan sonra daha ileri gitmedi, ${end}.`,
  };
};

/** Masada kalan R, fiyattan çıkan gerçek sonuca göre. Stop olan işlemde ve sonu yaşanmamışta boş liste; ölçülemeyende null */
export function leftRows(t: Trade): LeftRow[] | null {
  const v = leftOf(t);
  const out = marketRecord(t)?.out;
  return !v || !out ? null : v.kept ? [exitRow(v, out)] : v.later ? [laterRow(v.later, v.took, out)] : [];
}

/** Miktarın rengi: masada kaldıysa sarı, koruduysa yeşil */
export const leftTone = (x: Pick<LeftRow, 'r'>): string => (x.r === null ? 'text-zinc-100' : Math.abs(x.r) < EVEN ? 'text-zinc-400' : x.r > 0 ? 'text-amber-300' : 'text-emerald-300');
