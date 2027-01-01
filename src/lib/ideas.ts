import type { Trade } from '../types';
import { getTradeAccountKind } from '../constants/constants';
import { dayClusterKey } from './edgeStats';
import { tpOf } from './market/left';
import { instrumentKey } from './market/names';
import { riskStop } from './market/query';
import { trendOf } from './market/stored';
import { samePrice } from './samePosition';
import { stakeOf } from './stake';
import { isAnalyzable } from './tradeFilters';
import { roundR, statusOfR } from './tradeModel';

/**
 * Riski birden çok girişe bölünmüş işlem tek karardır: stratejiyi ölçen her sayı (Net R, kazanma oranı, eğri, kırılımlar, gün sırası …) onu bir
 * kez sayar. Sonucu, girişlerin net sonuçlarının toplamı bölü başlangıç risklerinin toplamıdır; eşit bölünmediyse riskler kendi ağırlığıyla girer.
 *
 * Paritenin, yönün ya da saatin benzemesi kanıt değildir. Üçü birden doğrulanmalıdır: girişler aynı hesaptadır, biri açıkken öteki açılmıştır,
 * planın bir ucu ortaktır (aynı başlangıç stopu ya da aynı gün aynı hedef). Biri bile bilinmiyorsa kayıtlar ayrı kalır ve neden ayrı kaldığı
 * sayılır (`doubtsIn`). Kayıtlar yalnızca okunur, birleşme saklanmaz: her açılışta kayıtlardan yeniden bulunur. Saf fonksiyonlar.
 */
export interface Part {
  trade: Trade;
  /** Başlangıç riskindeki payı (0..1) */
  share: number;
}
const parts = new WeakMap<Trade, readonly Part[]>();
/** İşlemin girişleri, açılış sırasıyla; bölünmemişse kendisi */
export const partsOf = (t: Trade): readonly Part[] => parts.get(t) ?? [{ trade: t, share: 1 }];
/** Listedeki işlemlerin kayıtları */
export const recordsOf = (list: readonly Trade[]): Trade[] => list.flatMap((t) => partsOf(t).map((p) => p.trade));

/** Aynı yönde başka bir giriş açıkken açılmış girişin neden ayrı işlem sayıldığı, kanıta uzaktan yakına */
const DOUBTS = ['account', 'stop', 'plan', 'lots'] as const;
export type SplitDoubt = (typeof DOUBTS)[number];

/** Hesabın bilinenleri: birlikte göründükleri ekranların anahtarları (shotImport), eski kayıtta seçilmiş hesap */
const keysOf = (t: Trade): string[] => [...(t.fill?.account?.split(' ') ?? []), ...(t.accountId ? [`#${t.accountId}`] : [])];
/** Bir kayıtta birlikte geçen anahtarlar aynı hesaptır: kaydın hesabı, bilinmiyorsa null */
export function accountsIn(all: readonly Trade[]): (t: Trade) => string | null {
  const up = new Map<string, string>();
  const root = (k: string): string => { const next = up.get(k); return next === undefined ? k : root(next); };
  for (const t of all) {
    const [first, ...rest] = keysOf(t);
    for (const k of rest) if (root(k) !== root(first)) up.set(root(k), root(first));
  }
  return (t) => { const [k] = keysOf(t); return k ? root(k) : null; };
}

/** İki fiyat, küçük riskin bu kadarı içindeyse aynı yerdir: telefonda sürüklenerek konur, birkaç puan oynar */
const SAME_PLACE = 0.1;
const signOf = (t: Trade): number => (t.type === 'LONG' ? 1 : -1);
/** Girişten başlangıç stopuna; stop bilinmiyorsa ya da zarar yönünde değilse null */
const riskOf = (t: Trade): number | null => {
  const stop = riskStop(t.fill);
  const far = stop ? (t.fill!.entry - stop) * signOf(t) : 0;
  return far > 0 ? far : null;
};
/** Bu giriş, açık duran işlemin parçası değilse neden; parçasıysa null */
function apart(first: Trade, t: Trade, account: (t: Trade) => string | null): SplitDoubt | null {
  const [f, g] = [first.fill!, t.fill!];
  // Aynı numara, aynı an, aynı giriş fiyatı: parça parça kapanmış tek pozisyon. Numara tek başına yetmez, iki hesapta aynısı çıkabilir
  const one = !!f.ticket && f.ticket === g.ticket && f.openedAt === g.openedAt && samePrice(f.entry, g.entry);
  if (!one && (account(first) === null || account(first) !== account(t))) return 'account';
  const [a, b] = [riskOf(first), riskOf(t)];
  if (a === null || b === null) return 'stop';
  const near = (x: number | undefined, y: number | undefined) => !!x && !!y && Math.abs(x - y) <= SAME_PLACE * Math.min(a, b);
  const ahead = (x: Trade) => ((tpOf(x) ?? 0) - x.fill!.entry) * signOf(x) > 0;
  const target = near(tpOf(first), tpOf(t)) && ahead(first) && ahead(t) && dayClusterKey(first) === dayClusterKey(t);
  if (!one && !near(riskStop(f), riskStop(g)) && !target) return 'plan';
  return f.lots && g.lots ? null : 'lots';
}

/** Bölünmüş işlem, tek kayıt gibi: günü, saati, session'ı ve tipi ilk girişin; sonucu bütünün, kapanışı son girişin. Hiçbir yere yazılmaz */
function ideaOf(list: readonly Trade[]): Trade {
  const [first] = list;
  const stakes = list.map((t) => stakeOf(t)!);
  const risk = stakes.reduce((s, x) => s + x.risk, 0);
  const rr = roundR(stakes.reduce((s, x) => s + x.gain, 0) / risk);
  const idea: Trade = {
    ...first, rr, status: statusOfR(rr), trend: trendOf(first) ?? undefined, market: undefined, quickEntry: list.some((t) => t.quickEntry === true) || undefined,
    fill: { ...first.fill!, closedAt: Math.max(...list.map((t) => t.fill!.closedAt)) },
  };
  parts.set(idea, list.map((trade, i) => ({ trade, share: stakes[i].risk / risk })));
  return idea;
}
/** Girişleri değişmeyen işlem aynı nesne kalır: ona bağlı hesaplar yeniden yapılmaz */
const known = new WeakMap<Trade, Trade>();
function reused(list: readonly Trade[]): Trade {
  const old = known.get(list[0]);
  if (old && partsOf(old).length === list.length && partsOf(old).every((p, i) => p.trade === list[i])) return old;
  const idea = ideaOf(list);
  known.set(list[0], idea);
  return idea;
}

interface Ideas { list: Trade[]; of: ReadonlyMap<string, Trade>; doubts: ReadonlyMap<string, SplitDoubt> }
const cache = new WeakMap<readonly Trade[], Ideas>();
function ideasIn(all: readonly Trade[]): Ideas {
  const hit = cache.get(all);
  if (hit) return hit;
  const account = accountsIn(all);
  const sides = new Map<string, Trade[]>();
  for (const t of all) {
    if (!t.fill?.openedAt || !isAnalyzable(t)) continue;
    const k = `${getTradeAccountKind(t)}|${instrumentKey(t.asset)}|${t.type}`;
    sides.set(k, [...(sides.get(k) ?? []), t]);
  }
  const [groupOf, doubts] = [new Map<Trade, Trade[]>(), new Map<string, SplitDoubt>()];
  for (const side of sides.values()) {
    const groups: { list: Trade[]; until: number }[] = [];
    for (const t of side.sort((a, b) => a.fill!.openedAt! - b.fill!.openedAt! || a.fill!.closedAt - b.fill!.closedAt || (a.id < b.id ? -1 : 1))) {
      const { openedAt, closedAt } = t.fill!;
      // Eski kayıtta iki ayrı hesap seçildiyse aynı işlem olamazlar
      const open = groups.filter(({ list: [x], until }) => until > openedAt! && !(x.accountId && t.accountId && x.accountId !== t.accountId)).map((g) => ({ g, why: apart(g.list[0], t, account) }));
      const mine = open.find((x) => !x.why)?.g;
      if (mine) { mine.list.push(t); mine.until = Math.max(mine.until, closedAt); continue; }
      groups.push({ list: [t], until: closedAt });
      if (open.length) doubts.set(t.id, DOUBTS[Math.max(...open.map((x) => DOUBTS.indexOf(x.why!)))]);
    }
    for (const { list } of groups) if (list.length > 1) for (const t of list) groupOf.set(t, list);
  }
  const of = new Map<string, Trade>();
  const list = all.flatMap((t): Trade[] => {
    const group = groupOf.get(t);
    const idea = group ? reused(group) : t;
    of.set(t.id, idea);
    return group && group[0] !== t ? [] : [idea];
  });
  const out = { list, of, doubts };
  cache.set(all, out);
  return out;
}

/** Bütün kayıtlardan işlemler, kayıtların sırasıyla: bölünmüş girişler tek işlem. Süzgeçlerden önce çağrılır, süzgeçler işleme uygulanır */
export const ideasOf = (all: readonly Trade[]): Trade[] => ideasIn(all).list;
/** Kaydın parçası olduğu işlem; bölünmemişse kendisi */
export const ideaWith = (t: Trade, all: readonly Trade[]): Trade => ideasIn(all).of.get(t.id) ?? t;
/** Listedeki girişlerden, açık duran bir başkasıyla tek işlem olduğu doğrulanamadığı için ayrı sayılanlar */
export function doubtsIn(list: readonly Trade[], all: readonly Trade[]): Record<SplitDoubt, number> {
  const out: Record<SplitDoubt, number> = { account: 0, stop: 0, plan: 0, lots: 0 };
  const { doubts } = ideasIn(all);
  for (const t of recordsOf(list)) { const why = doubts.get(t.id); if (why) out[why]++; }
  return out;
}
