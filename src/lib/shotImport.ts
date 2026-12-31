import type { AccountCategory, Trade, TradeFill } from '../types';
import { instrumentKey, instrumentName, pairName } from './market/names';
import { canonicalAsset, entryTimestamp, entryRank, nyDateKey, nyInputToTs, toNyInput, trInput } from './tradingTime';
import { sameFacts, sameMoment, sameNumber, samePosition, samePrice, type PositionFacts } from './samePosition';
import { sessionForEntry } from './sessions';
import { roundR, statusOfR } from './tradeModel';
import { assetByPrice, priceFits, SYMBOL } from './shotBasics';
import { plannedLevels } from './shotLegs';
import { paidR } from './stake';
import { FLAT, isConsistent, netOf, resultR } from './shotMoney';
import type { CutRow, ShotLeg } from './shotMt5';
import type { ShotPosition } from './shotText';
import { instantOf, momentsOf } from './shotTime';

/** Ekran görüntüsünden okunan pozisyonların journal kaydına çevrilmesi ve kayıtlı işlemlerle eşlenmesi. Saf fonksiyonlar. */

/** Aracın journal'daki adı ("US100.cash" → "NAS100"). Bir harfi yanlış okunan parite de tanımlı pariteye oturtulur ("XAUUS0" → "XAUUSD") */
function matchAsset(raw: string, names: readonly string[]): string {
  const name = pairName(raw, names);
  if (names.includes(name) || instrumentName(raw)) return name;
  const longer = names.find((n) => n.length >= 5 && name.startsWith(n));
  if (longer || name.length < 6 || SYMBOL.test(name)) return longer ?? name;
  const off = (n: string) => (n.length === name.length ? [...n].filter((c, i) => c !== name[i]).length : 9);
  return names.find((n) => off(n) === 1) ?? name;
}

export interface ShotDraft {
  /** Liste anahtarı; yeni kaydın kimliği de ondan çıkar (`shotId`) */
  key: string;
  trade: Partial<Trade> & { asset: string; type: Trade['type']; createdAt: number };
  fill: TradeFill;
  /** Hesaplanan sonuç; stop ekranda yoksa ya da taşınmışsa null (elle yazılır) */
  r: number | null;
  /** Kaydetmeden önce bakılmalı. `price`: o dakikada bu fiyat yoktu; `read`: rakamlar birbirini ya da kâr / zararı tutmuyor; `pair`: parite tanınmadı */
  suspect: 'price' | 'read' | 'pair' | null;
  /** Journal'da zaten olan aynı işlem */
  existing: Trade | null;
  /** Aynı günün benzer kaydı, saati başka: elle yanlış yazılmış aynı işlem olabilir. Kendiliğinden düzeltilmez de eklenmez de, sorulur */
  similar: Trade | null;
  /** Aynı anda açılmış ama başka bir pozisyon, aynı hesapta olduğu bilinmiyor: öteki hesaptaki kopyası olabilir. Seçili gelmez */
  twin: boolean;
}

type Read = Omit<ShotDraft, 'existing' | 'similar' | 'twin'> & { shots: readonly number[] };

/** Elle girilmiş işlemde saat birkaç dakika farklı yazılmış olabilir */
const SAME_ENTRY_MIN = 10;
/** Saati girilmemiş eski işlem komşu günde aranırken elle yazılan R en çok bu kadar farklı olabilir */
const SAME_RESULT_R = 0.3;
const MIN = 60_000;

const dayGap = (a: number, b: number) => Math.abs(Date.parse(nyDateKey(a)) - Date.parse(nyDateKey(b))) / 86_400_000;

/** Aynı anda açık duran ve on beş dakika içinde açılmış iki pozisyon: kopya ya da ek giriş */
const together = (a: TradeFill, b: TradeFill): boolean => !!a.openedAt && !!b.openedAt && a.openedAt < b.closedAt && b.openedAt < a.closedAt && Math.abs(a.openedAt - b.openedAt) <= 15 * MIN;

/** Fiyatın işleme göre gittiği yer: 1 kâr, -1 zarar, 0 yerinde (`FLAT`) */
const outcome = ({ trade, fill }: Pick<ShotDraft, 'trade' | 'fill'>): number => {
  const move = ((fill.exit - fill.entry) / fill.entry) * (trade.type === 'LONG' ? 1 : -1);
  return Math.abs(move) < FLAT ? 0 : Math.sign(move);
};
/** Başlangıç riski bilinmeyen satırda öneri: yalnızca yerinde kapanan breakeven'dır. Kazancın da zararın da kaç R olduğu bilinmez, elle yazılır */
export const guessR = (d: Pick<ShotDraft, 'trade' | 'fill' | 'r'>): number | null => (d.r === null && !outcome(d) ? 0 : null);

/* ---------- kayıtlı işlemle eşleme: ekleme de tamamlama da aynı eşlemeyi kullanır ---------- */

const factsOf = (asset: string, type: Trade['type'], f: TradeFill): PositionFacts => ({ asset, type, entry: f.entry, exit: f.exit, openedAt: f.openedAt, closedAt: f.closedAt, ticket: f.ticket, lots: f.lots });
const sameSide = (d: Read, t: Trade): boolean => t.type === d.trade.type && instrumentKey(t.asset) === instrumentKey(d.trade.asset);

/** Satırların kayıtlarla eşleşmesi, en yakından başlayarak: her kayıt en çok bir satırındır. `cost` null ise ikisi aynı işlem olamaz */
function pairUp(rows: readonly Read[], trades: readonly Trade[], cost: (d: Read, t: Trade) => number | null): Map<Read, Trade> {
  const pairs = rows.flatMap((d) => trades.flatMap((t) => { const c = sameSide(d, t) ? cost(d, t) : null; return c === null ? [] : [{ d, t, c }]; })).sort((a, b) => a.c - b.c);
  const out = new Map<Read, Trade>();
  const used = new Set<string>();
  for (const { d, t } of pairs) {
    if (out.has(d) || used.has(t.id)) continue;
    out.set(d, t);
    used.add(t.id);
  }
  return out;
}

/** Ekrandaki sonucun kayıttakinden farkı (R); ekranda stop yoksa bilinmez */
const resultGap = (d: Read, t: Trade): number => (d.r === null ? SAME_RESULT_R / 2 : Math.abs(d.r - t.rr));
const wonBy = (d: Read): number => (d.r === null ? outcome(d) : Math.sign(d.r));

/** Fiyatı kayıtlı işlem: aynı pozisyon mu (samePosition) */
const sameFill = (d: Read, t: Trade): number | null => (t.fill && samePosition(factsOf(t.asset, t.type, t.fill), factsOf(d.trade.asset, d.trade.type, d.fill)) ? 0 : null);
/** Elle girilmiş işlem: aynı gün, giriş saati en çok birkaç dakika farklı */
const sameClock = (d: Read, t: Trade): number | null => {
  const [rank, other] = [entryRank(d.trade.entryNy), entryRank(t.entryNy)];
  if (t.fill || rank === null || other === null || dayGap(t.createdAt, d.trade.createdAt) || Math.abs(rank - other) > SAME_ENTRY_MIN) return null;
  return Math.abs(rank - other) + resultGap(d, t) / 100;
};
/**
 * Giriş saatinin sorulmadığı dönemin (23 Aralık 2026 öncesi) işlemi: aynı gün, ikisi de kazanç ya da ikisi de kayıp; birden çoksa R'si en
 * yakın olan. Gece açılan işlem bir gün farkla yazılmış olabilir, o zaman R de tutmalıdır.
 */
const clockless = (d: Read, t: Trade): number | null => {
  if (t.entryNy || t.fill) return null;
  const days = dayGap(t.createdAt, d.trade.createdAt);
  const [off, won] = [resultGap(d, t), wonBy(d)];
  const alike = won === Math.sign(t.rr) || (off <= SAME_RESULT_R && (!won || !t.rr));
  return days > 1 || !alike || (days && off > SAME_RESULT_R) ? null : days * 10 + off;
};
/** Elle girilmiş (fiyatı olmayan) aynı günün aynı sonuçlu işlemi, giriş saati tutmuyor. Sonucu aynıysa saati yakın olan önce gelir */
const looksLike = (d: Read, t: Trade): number | null => {
  const [rank, other] = [entryRank(d.trade.entryNy), entryRank(t.entryNy)];
  const off = resultGap(d, t);
  return t.fill || other === null || dayGap(t.createdAt, d.trade.createdAt) || wonBy(d) !== Math.sign(t.rr) || off > 2 * SAME_RESULT_R ? null : off + Math.abs((rank ?? other) - other) / 1e4;
};

/** İşlemin paritesi; ekranda görünmüyor ve fiyattan da anlaşılmıyorsa boş. Fiyatı o paritenin olamayacak ad yanlış okunmuştur ("CADUSD", 3647) */
const pairOf = (p: ShotPosition, names: readonly string[]) => matchAsset(p.symbol && priceFits(p.symbol, p.entry) ? p.symbol : assetByPrice(p.entry) || p.symbol, names);
/** Paritesi anlaşılmayan satır listeye giremez: "okunamadı" sayılır */
export const unknownPairs = (positions: readonly ShotPosition[]): number => positions.filter((p) => !pairOf(p, [])).length;

/** Kenarda kesik kalan satır kayıtlı bir işleminse eksik sayılmaz: yazan fiyatların hepsi o işlemin girişi ve çıkışıdır */
export const recordedHalf = (c: CutRow, trades: readonly Trade[]): boolean =>
  c.prices.length > 0 && trades.some(({ asset, fill: f }) => !!f && (!c.symbol || instrumentKey(asset) === instrumentKey(c.symbol)) && c.prices.every((v) => samePrice(v, f.entry) || samePrice(v, f.exit)));

/** Aynı pozisyonun iki kapanışı: işlem numarası aynı ya da aynı saniyede aynı fiyattan açılmış. Aynı dakika yetmez */
const samePart = (a: ShotPosition, b: ShotPosition): boolean =>
  a.type === b.type && a.symbol === b.symbol && a.entry === b.entry
  && (a.ticket && b.ticket ? a.ticket === b.ticket : !!a.openedAt && a.openedAt === b.openedAt && !a.openedAt.endsWith(':00'));

/**
 * Her parçasını ayrı satırda yazan tabloda parça parça kapanan pozisyon tek satırdır: çıkışı parçaların lotla ağırlıklı ortalaması, kapanışı
 * son parçanınki. Lotu görünmeyen ya da sayıları tutmayan satır birleşmez; iki kez gelen satır bir kez sayılır.
 */
export function joinParts(positions: readonly ShotPosition[]): ShotPosition[] {
  const groups: ShotPosition[][] = [];
  for (const p of positions) {
    const whole = !!p.lots && isConsistent(p);
    const g = whole ? groups.find(([q]) => !!q.lots && isConsistent(q) && samePart(q, p)) : undefined;
    if (!g) groups.push([p]);
    else if (!g.some((q) => q.closedAt === p.closedAt && q.exit === p.exit)) g.push(p);
  }
  return groups.map((g) => {
    if (g.length === 1) return g[0];
    const lots = g.reduce((s, p) => s + p.lots!, 0);
    const last = g.reduce((a, b) => (b.closedAt > a.closedAt ? b : a));
    // Her parça kendi kapanışındaki stopu yazar; yolda taşınmış olabilir, başlangıçtakine en yakını ilk kapananınki
    const early = [...g].sort((a, b) => a.closedAt.localeCompare(b.closedAt)).find((p) => p.stop !== null);
    const sum = (pick: (p: ShotPosition) => number | null | undefined) => (g.some((p) => pick(p) == null) ? null : g.reduce((s, p) => s + pick(p)!, 0));
    return { ...last, lots, exit: g.reduce((s, p) => s + p.exit * p.lots!, 0) / lots, profit: sum((p) => p.profit), swap: sum((p) => p.swap), fees: sum((p) => p.fees), stop: early?.stop ?? null };
  });
}

/** Aynı hesabın görüntüleri: ortak bir pozisyon gösteriyorlarsa hesap birdir. Her görüntünün ait olduğu kümenin numarası */
function accountsOf(rows: readonly Read[]): (shot: number) => number {
  const root = new Map<number, number>();
  const find = (x: number): number => { const up = root.get(x) ?? x; return up === x ? x : find(up); };
  for (const { shots } of rows) for (const s of shots) root.set(find(s), find(shots[0]));
  return find;
}

/** Kısa ve değişmeyen özet (FNV-1a) */
function digest(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}
/** Boşlukla ayrılmış hesap anahtarları (types · TradeFill.account); en çok altısı, alana sığar */
const accountKeys = (list: readonly (string | undefined)[]): string => [...new Set(list.flatMap((k) => k?.split(' ') ?? []))].slice(0, 6).join(' ');

/** Pozisyonlar → kaydedilmeye hazır işlemler, yeniden eskiye. Parite, tanımlı listedeki adıyla yazılır ("EURUSD.r" → "EURUSD") */
export function toDrafts(positions: readonly ShotPosition[], trades: readonly Trade[], assets: readonly string[], orders: readonly ShotLeg[] = []): ShotDraft[] {
  const names = assets.map((a) => canonicalAsset(a)).filter(Boolean);
  const times = new Map<string, number>();
  const rows = joinParts(positions).flatMap((p): Read[] => {
    const { openedAt, closedAt } = momentsOf(p);
    if (closedAt === null) return [];
    const at = openedAt ?? closedAt;
    const asset = pairOf(p, names);
    if (!asset) return [];
    const entryNy = openedAt === null ? undefined : toNyInput(openedAt).slice(11);
    const day = trInput(at).slice(0, 10);
    const createdAt = (entryNy && entryTimestamp(day, entryNy)) || nyInputToTs(trInput(at)) || at;
    const exact = resultR(p);
    const r = exact === null ? null : roundR(exact);
    // Numarası yazmayan, her şeyi aynı iki satır da iki işlemdir
    const base = p.ticket ?? `${p.type}-${closedAt}-${p.entry}-${p.exit}`;
    const n = (times.get(`${asset}-${base}`) ?? 0) + 1;
    times.set(`${asset}-${base}`, n);
    const net = netOf(p);
    // Girişin ötesine çekilmiş stop, işlemin stopu değildir: saklanmaz, yeri sonuçtan bulunur (lib/market/read)
    const stop = p.stop !== null && (p.entry - p.stop) * (p.type === 'LONG' ? 1 : -1) > 0 && (r !== null || p.first?.stop) ? p.stop : null;
    const first = p.first && { ...(p.first.stop ? { stop: p.first.stop } : {}), ...(p.first.target ? { target: p.first.target } : {}) };
    return [{
      key: `${asset}-${base}${n > 1 ? `-${n}` : ''}`,
      trade: { asset, type: p.type, createdAt, entryNy, session: sessionForEntry(entryNy) || undefined, ...(r === null ? {} : { rr: r, status: statusOfR(r) }) },
      fill: {
        entry: p.entry, exit: p.exit, stop: stop ?? undefined, target: p.target ?? undefined, ...(first ? { first } : {}), ...(p.by ? { by: p.by } : {}),
        openedAt: openedAt ?? undefined, closedAt, ticket: p.ticket ?? undefined, ...(p.raw && p.raw !== asset ? { symbol: p.raw } : {}), ...(p.lots ? { lots: Math.round(p.lots * 1000) / 1000 } : {}), ...(net === null ? {} : { net }),
      },
      r,
      suspect: p.priced === false ? 'price' : !isConsistent(p) ? 'read' : names.includes(asset) || instrumentName(asset) || SYMBOL.test(asset) ? null : 'pair',
      shots: p.shots?.length ? p.shots : [0],
    }];
  }).sort((a, b) => (b.fill.openedAt ?? b.fill.closedAt) - (a.fill.openedAt ?? a.fill.closedAt));

  const found = new Map<Read, Trade>();
  const free = () => trades.filter((t) => ![...found.values()].some((x) => x.id === t.id));
  for (const cost of [sameFill, sameClock, clockless]) for (const [d, t] of pairUp(rows.filter((d) => !found.has(d)), free(), cost)) found.set(d, t);
  const near = pairUp(rows.filter((d) => !found.has(d)), free(), looksLike);

  const account = accountsOf(rows);
  /** Kümenin hesap anahtarı: içindeki kayıtlı işlemlerinki, yoksa en eski pozisyonundan çıkan. Aynı görüntü her cihazda aynı anahtarı verir */
  const accounts = new Map([...new Set(rows.map((d) => account(d.shots[0])))].map((home) => {
    const own = rows.filter((d) => account(d.shots[0]) === home);
    return [home, accountKeys(own.map((d) => found.get(d)?.fill?.account)) || digest(own[own.length - 1].key)];
  }));
  const homeOf = new Map([...found].map(([d, t]) => [t.id, account(d.shots[0])]));
  /** Kayıtlı işlem bu kümenin hesabında mı: ya bu görüntülerde görünüyor ya da anahtarı kümeninki */
  const sameHome = (t: Trade, home: number): boolean => homeOf.get(t.id) === home || !!t.fill?.account?.split(' ').some((k) => accounts.get(home)!.split(' ').includes(k));
  /** Kopyalardan kayıtlı olan, yoksa sonucu bilinen, yoksa önce gelen seçili kalır */
  const rank = (d: Read) => (found.has(d) ? 0 : d.r !== null ? 1 : 2) * rows.length + rows.indexOf(d);
  /** Numarası dışında her şeyi aynı, başka görüntüdeki satır: aynı satırın numarası yanlış okunmuş hali olabilir */
  const alike = (a: Read, b: Read) => !a.shots.some((s) => b.shots.includes(s)) && sameFacts(factsOf(a.trade.asset, a.trade.type, a.fill), factsOf(b.trade.asset, b.trade.type, b.fill));
  /**
   * Kendisi değil ama onunla aynı anda açılmış: öteki aynı hesabın görüntüsündeyse iki ayrı pozisyondur, değilse başka hesaptaki kopyası
   * olabilir. Birleştirilmez, sorulur
   */
  const isTwin = (d: Read): boolean => {
    const home = account(d.shots[0]);
    return trades.some((t) => t.fill && sameSide(d, t) && together(t.fill, d.fill) && !sameHome(t, home))
      || rows.some((x) => x.trade.asset === d.trade.asset && x.trade.type === d.trade.type && together(x.fill, d.fill) && rank(x) < rank(d) && (account(x.shots[0]) !== home || alike(x, d)));
  };
  const drafts = rows.map(({ shots, ...d }, i): ShotDraft => ({
    ...d, fill: { ...d.fill, account: accounts.get(account(shots[0])) }, existing: found.get(rows[i]) ?? null, similar: near.get(rows[i]) ?? null, twin: !found.has(rows[i]) && isTwin(rows[i]),
  }));
  return [...drafts, ...fromOrders(orders, trades.filter((t) => !drafts.some((d) => d.existing?.id === t.id)))];
}

/** Pozisyonu görüntüde olmayan giriş emri, fiyatları kayıtlı bir işlemi açtıysa onun ilk stopunu ve hedefini tamamlar */
function fromOrders(orders: readonly ShotLeg[], trades: readonly Trade[]): ShotDraft[] {
  return orders.flatMap((o): ShotDraft[] => {
    const type = o.side === 'buy' ? 'LONG' : 'SHORT';
    const at = instantOf(o.at, 'mt5');
    const t = trades.find(({ fill: f, ...x }) => {
      if (!f || x.type !== type || instrumentKey(x.asset) !== instrumentKey(o.symbol)) return false;
      const together = !!f.openedAt && at !== null && sameMoment(f.openedAt, at);
      return sameNumber(o.id, f.ticket, together) ?? (together && samePrice(f.entry, o.price));
    });
    const plan = t && plannedLevels(type, t.fill!.entry, o);
    if (!t || !plan) return [];
    const first = { ...(plan.stop ? { stop: plan.stop } : {}), ...(plan.target ? { target: plan.target } : {}) };
    return [{ key: `emir-${o.id ?? o.at}`, trade: { asset: t.asset, type, createdAt: t.createdAt, entryNy: t.entryNy, session: t.session }, fill: { ...t.fill!, first }, r: null, suspect: o.unsure ? 'read' : null, existing: t, similar: null, twin: false }];
  });
}

/** Kayıttaki fiyatlar, ekranın bildikleriyle: yalnızca boş alanlar dolar (ilk emrin stopu ve hedefi ayrı ayrı), yalnızca dakikası bilinen an saniyesini alır */
function completed(old: TradeFill, read: TradeFill): TradeFill {
  const finer = (a: number | undefined, b: number | undefined) => (a && b && a % MIN === 0 && b % MIN && sameMoment(a, b) ? b : a ?? b);
  const first = { ...read.first, ...old.first };
  const account = accountKeys([old.account, read.account]);
  return {
    ...read, ...Object.fromEntries(Object.entries(old).filter(([, v]) => v !== undefined)), ...(first.stop || first.target ? { first } : {}), ...(account ? { account } : {}),
    openedAt: finer(old.openedAt, read.openedAt), closedAt: finer(old.closedAt, read.closedAt)!,
  } as TradeFill;
}
/** Lot, tutar ve hesap anahtarı tek başına tamamlama nedeni değildir: işlemin kendisi hakkında yeni bir şey söylemezler */
const written = ({ lots: _l, net: _n, symbol: _s, account: _a, ...f }: TradeFill): string => JSON.stringify(Object.entries(f).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)));

/**
 * İlk stop sonradan öğrenildi: sonucu kapanıştaki stoptan hesaplanmış kayıt, gerçek başlangıç riskiyle yeniden hesaplanır. Kayıttaki sonuç o
 * hesabın kendisi değilse elle yazılmış ya da düzeltilmiştir, dokunulmaz
 */
function remeasured(t: Trade, fill: TradeFill, d: ShotDraft): Pick<Partial<Trade>, 'rr' | 'status'> {
  if (t.fill!.first?.stop || !fill.first?.stop || paidR({ ...t, fill }, t.fill!.stop) !== t.rr) return {};
  // Bu ekranda tutar yazmıyorsa (Emirler) kayıttaki tutar geçerlidir
  const rr = (d.fill.net === undefined ? null : d.r) ?? paidR({ ...t, fill }, fill.first.stop);
  return rr === null || rr === t.rr ? {} : { rr, status: statusOfR(rr) };
}

/**
 * Kayıtlı işleme (benzeriyse saati düzeltilerek) ekranın bildikleri. Fiyatı hiç olmayana giriş saati ve fiyatlar; olana yalnızca eksikleri
 * (saniye, numara, stop, hedef, ilk stop). Not, etiketler ve elle yazılan ya da düzeltilen her şey olduğu gibi durur. Eklenecek bir şey yoksa null
 */
export function fillPatch(d: ShotDraft): Partial<Trade> | null {
  const t = d.existing ?? d.similar;
  if (!t) return null;
  if (!t.fill) return d.fill.openedAt ? { id: t.id, createdAt: d.trade.createdAt, entryNy: d.trade.entryNy, session: d.trade.session ?? t.session, fill: d.fill } : null;
  const fill = completed(t.fill, d.fill);
  if (written(fill) === written(t.fill)) return null;
  const clock = !t.entryNy && fill.openedAt ? { createdAt: d.trade.createdAt, entryNy: d.trade.entryNy, session: d.trade.session ?? t.session } : {};
  return { id: t.id, ...clock, ...remeasured(t, fill, d), fill };
}

/**
 * Görüntüden eklenen işlemin kimliği pozisyonun kendisinden çıkar: aynı görüntü iki kez kaydedilse, bağlantı koptuğu için yeniden denense ya
 * da ikinci cihazdan da eklense kayıt bir tanedir
 */
export const shotId = (d: Pick<ShotDraft, 'key' | 'fill'>): string => `trade-${d.fill.closedAt}-${digest(d.key)}`;

/** Listede onaylanan satır → kayıt. `r`: hesaplanan ya da elle yazılan sonuç */
export const recordOf = (d: ShotDraft, r: number | null, kind: AccountCategory | ''): Partial<Trade> => ({
  id: shotId(d),
  ...d.trade,
  ...(r === null ? {} : { rr: r, status: statusOfR(r) }),
  prop: kind === 'PROP' ? true : undefined,
  accountCategory: kind === 'DEMO' ? 'DEMO' : undefined,
  fill: d.fill,
});
