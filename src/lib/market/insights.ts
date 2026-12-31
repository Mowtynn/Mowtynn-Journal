import type { Trade } from '../../types';
import { rnum, roundTo } from '../format';
import { partsOf, recordsOf } from '../ideas';
import { cleanR, netROf, rOf, statusOfR } from '../tradeModel';
import { weekClose } from './history';
import { lackOf, leftOf, NO_LACK, referenceAim, type Lacks } from './left';
import type { Candle } from './levels';
import { AFTER_BARS, endOf, FAR, STOPPED_R, TARGETS, unsure, walk, type Path } from './model';
import { M5, unpackCandles } from './series';
import { barsOf, marketRecord, measuredR, stopSource, type StoredMarket } from './stored';

/**
 * Fiyattan çıkan analizler: yön okuması (giriş zamanından bağımsız), çıkış testi (aynı girişler, başka hedef ve stop kuralıyla), işlem
 * başı kazancın kaynağı, masada kalan R ve kazananların ters gidişi. Saf fonksiyonlar.
 *
 * Kıyasın bütün yanları aynı işlemlerdir ve aynı R'dir: platformda yazan giriş, çıkış ve stoptan (`measuredR`). Kayıtlı R burada
 * kullanılmaz; stopu platformda yazmayan (sonuçtan geriye hesaplanmış) ya da bir yanı bilinmeyen işlem kıyasın hepsinden düşer, payda küçülür.
 *
 * Birim işlemdir (lib/ideas). Riski bölünmüş işlemin R'si, girişlerinin R'lerinin risk paylarıyla toplamıdır; bir girişi bile ölçülemiyorsa işlem
 * ölçülmez. Yön ve stop bir kez sayılır. Yalnızca ters gidiş girişlerin kendisini sayar: her girişin stopa uzaklığı başkadır.
 */

const mean = (v: readonly number[]): number => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0);
const won = (r: number): boolean => statusOfR(r) === 'WIN';
/** Girişlerin değerlerinden işleminki, risk paylarıyla */
const weigh = <T extends { share: number }>(parts: readonly T[], read: (x: T) => number): number => parts.reduce((s, x) => s + x.share * read(x), 0);
/** İşlemin girişlerinin ölçüleri; biri bile ölçülemiyorsa null */
function every<T>(t: Trade, read: (x: Trade) => T | null): (T & { share: number })[] | null {
  const out: (T & { share: number })[] = [];
  for (const { trade, share } of partsOf(t)) { const x = read(trade); if (x === null) return null; out.push({ ...x, share }); }
  return out;
}
const took = (t: Trade): { r: number } | null => { const r = measuredR(t); return r === null ? null : { r }; };

/** Fiyat kaydı olan ve olmayan işlemler: dışarıdakiler farklı kazanmışsa kartlar bütünü anlatmaz */
export interface Coverage {
  known: number;
  all: number;
  /** Kayıtlı R toplamları */
  knownR: number;
  outR: number;
  outLong: number;
  outShort: number;
  /** Stopu platformda yazan işlemler: R ölçen kartlar yalnızca bunları sayar. Toplamı fiyattan ve kayıttan */
  sure: number;
  priceR: number;
  sureR: number;
}
export function priceCoverage(trades: readonly Trade[]): Coverage {
  const [known, out] = [true, false].map((v) => trades.filter((t) => recordsOf([t]).every((x) => marketRecord(x)) === v));
  const sure = known.flatMap((t) => { const list = every(t, took); return list ? [{ t, r: weigh(list, (x) => x.r) }] : []; });
  const outLong = out.filter((t) => t.type === 'LONG').length;
  return {
    known: known.length, all: trades.length, knownR: netROf(known), outR: netROf(out), outLong, outShort: out.length - outLong,
    sure: sure.length, priceR: cleanR(sure.reduce((s, x) => s + x.r, 0)), sureR: netROf(sure.map((x) => x.t)),
  };
}

export interface DirectionStat {
  right: number;
  total: number;
  /** O yöndeki bütün işlemler, fiyatı bilinmeyenlerle */
  all: number;
  /** Rastgele girişte fiyatın lehte olma oranı (0..1): önceki ve sonraki 10 günün her saatinde, aynı yönde (lib/market/read · randomShares) */
  random: number;
}
export interface DirectionReading {
  short: DirectionStat;
  long: DirectionStat;
  /**
   * Stop olanlar: girişten 12 saat sonra fiyat girişin hangi yanındaydı. Yalnızca stopu platformda yazan ve o andan önce değmiş işlemler.
   * `random`: aynı uzaklıkta stopla rastgele girip stop olanlarda lehte olma oranı; biliniyorsa sayılar da yalnızca onu bilinen işlemlerdir
   */
  stops: { ahead: number; behind: number; /** Stop olan bütün işlemler, fiyatı bilinmeyenlerle */ all: number; random: number | null };
}

const enteredAt = (bars: readonly Candle[], at: number): number => bars.findIndex((b) => b.t <= at && at < b.t + M5);
/** Stop olan işlem: fiyatından, stopu bilinmiyorsa kayıtlı sonucundan */
const isStop = (t: Trade): boolean => (measuredR(t) ?? rOf(t)) <= STOPPED_R;
/** Stop, yönün ölçüldüğü andan önce mi değdi */
function stoppedBefore(t: Trade, m: StoredMarket): boolean {
  if (m.out === null || measuredR(t) === null) return false;
  const bars = unpackCandles(m.bars);
  const i = enteredAt(bars, m.at);
  const mark = i < 0 ? undefined : bars[i + AFTER_BARS];
  return !!mark && m.out <= mark.t;
}

/** Girişten 12 saat sonra fiyat işlem yönünde miydi; stop olanlarda da. Bölünmüş işlemde ilk girişten, stop ise ilk stop olan girişten okunur */
export function directionReading(trades: readonly Trade[]): DirectionReading {
  const side = (type: Trade['type']): DirectionStat => {
    const own = trades.filter((t) => t.type === type);
    const list = own.flatMap((t) => marketRecord(partsOf(t)[0].trade)?.dir ?? []);
    return { right: list.filter((d) => d.ok).length, total: list.length, all: own.length, random: mean(list.map((d) => d.rand)) };
  };
  const stops = trades.flatMap((t) => partsOf(t).find((p) => isStop(p.trade))?.trade ?? []);
  const stopped = stops.flatMap((t) => { const m = marketRecord(t); return m?.dir && stoppedBefore(t, m) ? [m.dir] : []; });
  const matched = stopped.filter((d) => d.stopped !== undefined);
  const list = matched.length ? matched : stopped;
  return {
    short: side('SHORT'),
    long: side('LONG'),
    stops: { ahead: list.filter((d) => d.ok).length, behind: list.filter((d) => !d.ok).length, all: stops.length, random: matched.length ? mean(matched.map((d) => d.stopped!)) : null },
  };
}

/* ---------- çıkış testi ----------
   Kural, işlemle birlikte saklanan mumlarda baştan oynatılır: sunucuya sorulmaz, kaynağın sildiği eski fiyatlar gerekmez. Yeni bir kural
   yalnızca burada yazılır, bütün eski işlemlerde de çalışır. */
const paths = new WeakMap<StoredMarket, Path | null>();
/** Mumların sonuç belli olana ya da hafta kapanana kadar taşındığı ilk sürüm */
const WHOLE_PATH = 7;
/** Referans hedefin girişe uzaklığı (R); yalnızca adayı olan işlemde null (left · referenceAim) */
const goalR = (m: StoredMarket): number | null => referenceAim(m)?.r ?? null;

/** İşlemin saklanan mumlardaki yolu; stopu platformda yazmıyorsa, sonu henüz yaşanmadıysa ya da kayıt eskiyse null */
export function pathOf(t: Trade): Path | null {
  const m = marketRecord(t);
  if (!m || m.v < WHOLE_PATH || m.stop === null || stopSource(t) !== 'platform') return null;
  let path = paths.get(m);
  if (path === undefined) {
    const bars = barsOf(m);
    const until = weekClose(m.at);
    const entered = enteredAt(bars, m.at);
    path = entered < 0 ? null : walk({ bars, entered, entry: m.entry, stop: m.stop, short: t.type === 'SHORT', out: m.out, stopped: isStop(t), until }, Math.max(FAR, goalR(m) ?? 0));
    // Mumları kapanıştan önce kesilmiş eski kayıtta işlemin o anki yeri sunucunun ölçtüğüdür
    if (path?.end != null && m.run?.end != null && Math.abs(path.end - m.run.end) > 0.01) path = { ...path, end: m.run.end };
    paths.set(m, path);
  }
  return path;
}

export interface ExitRow {
  /** Sabit hedef (R); null: işlemin kendi referans hedefi, her işlemde başka uzaklıkta */
  target: number | null;
  wins: number;
  netR: number;
  /** Aynı yöne rastgele girilip (girişler EdgeSources · drift'tekiler) aynı hedefle çıkılsaydı işlem başına kalacak R; bilinmiyorsa null */
  random: number | null;
}
/** Aynı işlemlerden çıkan satırlar ve onların gerçek çıkışı */
export interface ExitGroup {
  n: number;
  /** Hedefi ve stopu aynı mumda görüldüğü için sayılmayan işlemler */
  unsure: number;
  rows: ExitRow[];
  /** Aynı işlemlerin gerçek çıkışı, fiyattan */
  own: { wins: number; netR: number };
}
export interface ExitTest {
  /** Sabit hedefler: hedefi bilinmeyen ve yalnızca adayı olan işlem de girer */
  fixed: ExitGroup | null;
  /** Referans hedef, yalnızca geçerli referansı olan işlemlerden; öyle ölçülebilen işlem yoksa null */
  ref: ExitGroup | null;
  /** İki örneklem aynı işlemlerdir: gerçek çıkışları da aynıdır */
  same: boolean;
  /** Ölçülebilen ama geçerli referansı olmayan işlemler ve nedenleri */
  lacks: Lacks;
}

/**
 * Çıkış testi: aynı girişler, aynı stop; her işlem, hedefi geçmiş ya da stop olmuş olsa da aynı hedefle yeniden kapatılsaydı. Sabit hedefler
 * ile referans hedef ayrı örneklemlerdir, her birinin gerçek çıkışı ve rastgele girişi kendi işlemlerindendir: rastgele kıyası bilinmeyen ya da
 * sırası belirsiz olan o örneklemin hiçbir yanına girmez. Mumları kısa saklanmış eski kayıtta sunucunun ölçtüğü yol kullanılır.
 */
export function exitTest(trades: readonly Trade[]): ExitTest | null {
  const lacks = { ...NO_LACK };
  const known = trades.flatMap((t) => {
    const parts = every(t, (x) => {
      const [m, r] = [marketRecord(x), measuredR(x)];
      return !m?.run || r === null ? null : { m, path: pathOf(x) ?? m.run, goal: goalR(m), took: r, rand: m.run.rand ?? [] };
    });
    if (!parts) return [];
    const lack = parts.find((x) => x.goal === null);
    if (lack) lacks[lackOf(lack.m)]++;
    return [parts];
  });
  const play = (pool: typeof known, targets: readonly (number | null)[]) => {
    const place = (target: number | null, k: number) => (target === null ? TARGETS.length : k);
    const compared = pool.filter((parts) => parts.every((x) => targets.every((target, k) => x.rand[place(target, k)] !== undefined)));
    const base = compared.length ? compared : pool;
    const list = base.filter((parts) => !parts.some((x) => targets.some((target) => unsure(x.path, target ?? x.goal!))));
    const rows = targets.map((target, k): ExitRow => {
      const results = list.map((parts) => weigh(parts, (x) => endOf(x.path, target ?? x.goal!)));
      return { target, wins: results.filter(won).length, netR: results.reduce((s, r) => s + r, 0), random: compared.length ? mean(list.map((parts) => weigh(parts, (x) => x.rand[place(target, k)]))) : null };
    });
    const real = list.map((parts) => weigh(parts, (x) => x.took));
    const own = { wins: real.filter(won).length, netR: real.reduce((s, r) => s + r, 0) };
    return { list, group: list.length ? { n: list.length, unsure: base.length - list.length, rows, own } : null };
  };
  const [fixed, ref] = [play(known, TARGETS), play(known.filter((parts) => parts.every((x) => x.goal !== null)), [null])];
  if (!fixed.group && !ref.group) return null;
  return { fixed: fixed.group, ref: ref.group, same: ref.list.length === fixed.list.length && ref.list.every((x) => fixed.list.includes(x)), lacks };
}

/** Kaynak ayrımının dayandığı hedef (R): stratejinin en küçük hedefi */
const BASE = TARGETS.indexOf(2);
export interface EdgeSources {
  n: number;
  /**
   * Yön ve piyasa: aynı yöndeki rastgele girişlerin ortalaması; yön seçiminin payı da buradadır. İşlemin 10 gün öncesinden 10 gün
   * sonrasına, yarım saatte bir, günün her saatinden (session'a bakılmaz; cuma öğleden sonrası ve kaydın yapıldığı anda haftası
   * kapanmamış girişler hariç); işleminki kadar uzak stopla, hedefe, stopa ya da hafta kapanışına kadar (lib/market/read · randomRuns).
   * Yönün rastgele oranı aynı pencerede başka bir ölçüdür: saatte bir giriş, 12 saat sonrası (randomShares)
   */
  drift: number;
  /** Girişlerin rastgeleden farkı, 2R hedefle. Saat, bölge, giriş modeli ve şans birlikte: hangisinin payı olduğu buradan bilinmez */
  pick: number;
  /** Çıkışlar: 2R'de kapatmak yerine gerçek çıkış */
  exits: number;
  /** Üçünün toplamı, işlem başı R (fiyattan) */
  total: number;
}

/** İşlem başı kazanç nereden geliyor; rastgele kıyası olan, sırası belirsiz olmayan işlemlerden */
export function edgeSources(trades: readonly Trade[]): EdgeSources | null {
  const list = trades.flatMap((t) => {
    const parts = every(t, (x) => {
      const [m, r] = [marketRecord(x), measuredR(x)];
      const random = m?.run?.rand?.[BASE];
      if (!m?.run || r === null || random === undefined) return null;
      const path = pathOf(x) ?? m.run;
      return unsure(path, TARGETS[BASE]) ? null : { took: r, random, fixed: endOf(path, TARGETS[BASE]) };
    });
    return parts ? [parts] : [];
  });
  if (!list.length) return null;
  const [drift, fixed, total] = (['random', 'fixed', 'took'] as const).map((k) => mean(list.map((parts) => weigh(parts, (x) => x[k]))));
  return { n: list.length, drift, pick: fixed - drift, exits: total - fixed, total };
}

export interface EarlyGroup { r: number; trades: Trade[] }
/** Erken çıkışların iki yanı: hedefe gidenlerde masada kalan, stopa dönenlerde korunan */
export type LeftSide = 'lost' | 'won';
export const LEFT_SIDES: Record<LeftSide, string> = { lost: 'Masada Kaldı', won: 'Korudun' };
export interface LeftSummary {
  /** Ölçülenler: stopu platformda yazan, hedefi (TP'si ya da geçerli referansı) ve sonu bilinen işlemler */
  n: number;
  /** Bunlardan hedeften önce kapananlar; `broker` kadarı varmadığı TP'siyle, kalanı (kendi TP'sinde kapanmış olabilir) referans hedefle kıyaslanır */
  early: number;
  broker: number;
  /**
   * Erken kapanmayanlar kıyasta gerçek çıkışında kalır: stopla kapananlar, çıkış fiyatı hedefte ya da ötesinde olanlar (fiyat oraya stoptan önce
   * vardı) ve hedefin hemen önünde (NEAR_R) kapananlar. Sonuncusunda hedefe varıldığı söylenmez
   */
  stopped: number;
  reached: number;
  near: number;
  /** Fiyatı bilindiği halde ölçülemeyenler: stopu yazmayan, TP'si ve geçerli referansı olmayan, sonu yaşanmamış, hedefi ve stopu aynı mumda görülen */
  skipped: { stop: number; goal: Lacks; wait: number; unsure: number };
  /** Erken kapamanın masada bıraktığı ve koruduğu (ikisi de artı sayı) */
  lost: EarlyGroup;
  won: EarlyGroup;
  /** Ölçülen işlemlerin gerçek toplamı ve yalnızca erken çıkışlar hedefe kadar tutulsaydı kalacak toplam; ikisi de fiyattan */
  own: number;
  held: number;
  /** `held` − `own`, yuvarlanmadan: masada kalan eksi korunan */
  diff: number;
}

/** Çıkışla hedef arasında yuvarlamadan doğabilecek fark (R) */
const TOUCH = 0.005;

/** Girişin kıyası nasıl bitti; bölünmüş işlemde öndeki sayılır: bir girişi bile erken kapandıysa işlem erken çıkıştır */
const ENDS = ['early', 'near', 'reached', 'stopped'] as const;
/** Masada kalan R. İki yan birlikte sayılır; rastgele bir piyasada fark sıfıra yakındır. Fiyatı bilinen işlem yoksa null, hiçbiri ölçülemiyorsa `n` 0 */
export function leftSummary(trades: readonly Trade[]): LeftSummary | null {
  const priced = trades.filter((t) => recordsOf([t]).every((x) => marketRecord(x)));
  if (!priced.length) return null;
  const skipped = { stop: 0, goal: { ...NO_LACK }, wait: 0, unsure: 0 };
  const list = priced.flatMap((t) => {
    // Ölçülemeyen giriş nedeniyle birlikte sayılır, işlem bir kez
    const parts = every(t, (x) => {
      if (measuredR(x) === null) { skipped.stop++; return null; }
      const v = leftOf(x);
      if (v?.wait) { skipped.wait++; return null; }
      if (!v?.aim) { skipped.goal[lackOf(marketRecord(x)!)]++; return null; }
      if (v.kept && v.kept.r === null) { skipped.unsure++; return null; }
      const end: (typeof ENDS)[number] = v.kept ? 'early' : v.took <= STOPPED_R ? 'stopped' : v.took >= v.aim.r - TOUCH ? 'reached' : 'near';
      return { took: v.took, held: v.kept ? v.kept.r! : v.took, end, tp: v.aim.source === 'tp' };
    });
    if (!parts) return [];
    const end = ENDS.find((e) => parts.some((x) => x.end === e))!;
    return [{ t, took: weigh(parts, (x) => x.took), held: weigh(parts, (x) => x.held), end, tp: parts.every((x) => x.end !== end || x.tp) }];
  });
  const group = (sign: 1 | -1): EarlyGroup => {
    const g = list.map((x) => ({ t: x.t, r: cleanR((x.held - x.took) * sign) })).filter((x) => x.r > 0).sort((a, b) => b.r - a.r);
    return { r: g.reduce((x, y) => x + y.r, 0), trades: g.map((x) => x.t) };
  };
  const ended = (end: (typeof list)[number]['end']) => list.filter((x) => x.end === end);
  const [own, held] = [list.reduce((x, y) => x + y.took, 0), list.reduce((x, y) => x + y.held, 0)];
  return {
    n: list.length, early: ended('early').length, broker: ended('early').filter((x) => x.tp).length,
    stopped: ended('stopped').length, reached: ended('reached').length, near: ended('near').length,
    skipped, lost: group(1), won: group(-1), own: cleanR(own), held: cleanR(held), diff: held - own,
  };
}

/** O yandan açılan listenin başlığı: karttaki sayının kendisi. Satırlarda yazan kayıtlı sonuç başka bir büyüklüktür, toplamı adıyla ayrı durur */
export const leftTotal = (trades: readonly Trade[], side: LeftSide): string => `${rnum(leftSummary(trades)?.[side].r ?? 0, 1)}R ${LEFT_SIDES[side]}`;

/**
 * Masada kalan R'nin sonucu, bir cümleyle. İşaret de tutar da aynı yuvarlamadan gelir (yazıdaki tek ondalık). Üç durum ayrıdır: ölçülebilen
 * işlem yok, erken çıkış yok, erken çıkışların farkı sıfır. Kendi TP'sinde kapanan işlem de referans hedeften önce kapanmıştır: "erken
 * kapattığın" denmez
 */
export function leftVerdict(s: LeftSummary): string {
  if (!s.n) return 'Bu grupta ölçülebilen işlem yok.';
  if (!s.early) return 'Bu grupta ölçülebilen erken çıkış yok.';
  const [before, aim] = !s.broker ? ['Referans hedeften önce kapanan', 'hedefe'] : s.broker < s.early ? ['Hedefinden önce kapanan', 'hedeflerine'] : ["TP'ye varmadan kapattığın", "TP'ye"];
  const lead = `${before} ${s.early > 1 ? 'işlemleri' : 'işlemi'} ${aim} kadar açık tutsaydın toplam sonuç`;
  const diff = roundTo(s.diff, 1);
  if (diff) return `${lead} ${rnum(Math.abs(diff), 1)}R daha ${diff > 0 ? 'yüksek' : 'düşük'} olurdu.`;
  return `${lead} değişmezdi${roundTo(s.lost.r, 1) || roundTo(s.won.r, 1) ? ': masada kalan ile korunan birbirini götürüyor' : ''}.`;
}

export interface Adverse {
  /** Kazanan girişlerin çıkıştan önceki en büyük ters gidişi (R, 0..1), küçükten büyüğe */
  worst: number[];
  /** Bütün kazananlar, ölçülemeyenlerle */
  all: number;
  /** Riski bölünmüş işlem var: sayılar işlem değil giriştir */
  split: boolean;
  median: number;
  /** Kazananların %80'i bundan az ters gitti */
  most: number;
}

/** Ters gidiş: kazanan işlemler stopa ne kadar yaklaştı. Stopun payı boşa mı gidiyor, dar mı kalıyor buradan görünür */
export function adverseMoves(trades: readonly Trade[]): Adverse | null {
  const entries = recordsOf(trades);
  const winners = entries.filter((t) => won(rOf(t)));
  const worst = winners.flatMap((t) => { const w = measuredR(t) === null ? undefined : marketRecord(t)?.run?.worst; return w === undefined ? [] : [Math.min(1, w)]; }).sort((a, b) => a - b);
  if (!worst.length) return null;
  const at = (q: number) => worst[Math.min(worst.length - 1, Math.ceil(q * worst.length) - 1)];
  const half = worst.length / 2;
  return { worst, all: winners.length, split: entries.length > trades.length, median: worst.length % 2 ? worst[Math.floor(half)] : (worst[half - 1] + worst[half]) / 2, most: at(0.8) };
}
