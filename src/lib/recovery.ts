import type { Closing } from './closeOrder';
import { cleanR } from './tradeModel';

/**
 * En derin düşüş ve zirveye dönüş, aynı birikimli kayıtlı R'den. Başlangıç zirvesi 0R; zirvenin altına inen ilk işlemle düşüş başlar, eski
 * zirveye varan ilk kapanışla biter, iki uç da sayılır. Zirvede geçen süre sayılmaz, işlemsiz günler de. Aynı gün kapanan işlemlerin sırası
 * sonucu değiştiriyorsa hepsi gün sonu değerleriyle hesaplanır (`daily`), iki sıralama karışmaz. Saf fonksiyonlar.
 */
export interface Spell {
  /** İşlem yapılan günler */
  days: number;
  trades: number;
}
export interface Recovery {
  /** En derin düşüş (artı sayı) */
  deepest: number;
  /** En uzun tamamlanmış toparlanma: gün sayısına, eşitlikte işlem sayısına göre */
  longest: Spell | null;
  /** Şu an zirvenin ne kadar altında ve ne zamandır; zirvedeyse null */
  now: (Spell & { r: number }) | null;
  daily: boolean;
}

interface Step { r: number; day: string; trades: number }
/** Bir işlemden sonraki durum: zirveden uzaklık (`drop`), süren düşüşün günü ve işlemi, o ana kadarki rekorlar */
interface State { drop: number; days: number; last: string; trades: number; deepest: number; longest: Spell | null }
const START: State = { drop: 0, days: 0, last: '', trades: 0, deepest: 0, longest: null };

/** Tam sayılarla: toplamın kayan nokta artığı zirveye varışı geciktirmesin */
const micro = (r: number): number => Math.round(r * 1e6);

function next({ drop, days, last, trades, deepest, longest }: State, s: Step): State {
  const now = drop - micro(s.r);
  if (now <= 0 && !trades) return { ...START, deepest, longest };
  const spell = { days: days + (s.day === last ? 0 : 1), trades: trades + s.trades };
  if (now > 0) return { ...spell, drop: now, last: s.day, deepest: Math.max(deepest, now), longest };
  const longer = !longest || spell.days > longest.days || (spell.days === longest.days && spell.trades > longest.trades);
  return { ...START, deepest, longest: longer ? spell : longest };
}

/** Günlerin gün sonu değerleri */
function byDay(list: readonly Closing[]): Step[] {
  const days = new Map<string, Step>();
  for (const c of list) {
    const d = days.get(c.day);
    if (d) { d.r += c.r; d.trades++; } else days.set(c.day, { r: c.r, day: c.day, trades: 1 });
  }
  return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

const result = ({ drop, days, trades, deepest, longest }: State, daily: boolean): Recovery => ({ deepest: cleanR(deepest / 1e6), longest, now: trades ? { r: cleanR(drop / 1e6), days, trades } : null, daily });

/**
 * Kapanış sırasındaki işlemlerden. Sırası bilinmeyen her grup önce kayıplarla, sonra kazançlarla dizilir: ikisi aynı durumda bitiyorsa sıra
 * önemsizdir. Tek bir grup bile farklı bitirebiliyorsa sonraki günler de ondan etkilenir, o zaman gün sonu değerleri kullanılır
 */
export function recoveryOf(list: readonly Closing[]): Recovery {
  let state = START;
  for (let i = 0; i < list.length;) {
    let [end, to] = [i + 1, list[i].to];
    while (end < list.length && list[end].from < to) to = Math.max(to, list[end++].to);
    const group = list.slice(i, end).map((c): Step => ({ r: c.r, day: c.day, trades: 1 }));
    const [worst, best] = [1, -1].map((sign) => (group.length > 1 ? group.sort((a, b) => sign * (a.r - b.r)) : group).reduce(next, state));
    if (JSON.stringify(worst) !== JSON.stringify(best)) return result(byDay(list).reduce(next, START), true);
    state = worst;
    i = end;
  }
  return result(state, false);
}
