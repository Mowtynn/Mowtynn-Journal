import type { AccountCategory, Trade, TradeFill } from '../types';
import { getTradeAccountKind } from '../constants/constants';
import { accountsIn } from './ideas';
import { instrumentKey, instrumentName, pairName } from './market/names';
import { riskStop } from './market/query';
import { canonicalAsset, entryTimestamp, entryRank, nyDateKey, nyInputToTs, toNyInput, trInput } from './tradingTime';
import { likeness, recordFacts, sameFacts, sameMoment, samePrice, type Likeness, type PositionFacts } from './samePosition';
import { sessionForEntry } from './sessions';
import { statusOfR } from './tradeModel';
import { assetByPrice, priceFits, SYMBOL } from './shotBasics';
import { agreed, recordedR, riskKnown } from './stake';
import { costDoubt, FLAT, grossOf, isConsistent, knownNet, netOf, paidOut, riskOf, unseenCost } from './shotMoney';
import type { CutRow, ShotLeg } from './shotMt5';
import { plannedLevels, withOpeners, type Opened, type Opener } from './shotOpeners';
import type { ShotPosition } from './shotText';
import { factsOf, instantOf, momentsOf, nightsBetween } from './shotTime';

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

/** Çelişen kaydın, satırın ya da emrin söyledikleri. `ticket`: numarası başka okunan emrinki */
export interface Seen { /** Kayıtlı işlemse */ id?: string; ticket?: string; createdAt: number; entryNy?: string; entry?: number; exit?: number; lots?: number; /** İlk stop */ stop?: number }

export interface ShotDraft {
  /** Listedeki anahtarı */
  key: string;
  /** Eklenirse kaydın kimliği (`shotId`) */
  id: string;
  trade: Partial<Trade> & { asset: string; type: Trade['type']; createdAt: number };
  fill: TradeFill;
  /** Hesaplanan sonuç; stop ekranda yoksa, taşınmışsa ya da net tutar fiyatla çelişiyorsa null (elle yazılır) */
  r: number | null;
  /** Ekranda yazan giderler (MT5); okunamayan yok. `disputed`: iki görüntü başka yazıyor, çok olanı (ShotPosition) */
  costs?: { swap?: number; fees?: number };
  disputed?: true;
  /**
   * Kaydetmeden önce bakılmalı. `price`: o dakikada bu fiyat yoktu; `read`: rakamlar birbirini ya da kâr / zararı tutmuyor; `pair`: parite
   * tanınmadı; `time`: kapanışından sonra açılmış görünüyor; `net`: net tutar fiyatın ters yönünde ve kaç R ettiği bilinmiyor, sonuç uydurulmaz;
   * `cost`: bir gider okunamadı ya da çelişiyor, sonuç yalnızca görünenle hesaplandı
   */
  suspect: 'price' | 'read' | 'pair' | 'time' | 'net' | 'cost' | null;
  /** Journal'da zaten olan aynı işlem */
  existing: Trade | null;
  /** Aynı günün benzer kaydı, saati başka: elle yanlış yazılmış aynı işlem olabilir. Kendiliğinden düzeltilmez de eklenmez de, sorulur */
  similar: Trade | null;
  /** Aynı anda açılmış ama başka bir pozisyon, aynı hesapta olduğu bilinmiyor: öteki hesaptaki kopyası olabilir. Seçili gelmez */
  twin: boolean;
  /**
   * Bir kayda benziyor ama o işlem sayılamıyor. Numarası aynı: `part` aynı pozisyonun başka bir kapanışı, `unsure` saati ya da fiyatı çelişiyor.
   * `pool`: öteki hesap türünde, numarası yazmayan aynı işlem var. Kayıtlı işlemi tamamlayan satırda `pool`: kayıt seçili hesap türünün dışında;
   * `order`: numarası aynı emrin anı, fiyatı ya da lotu çelişiyor ya da hangi kaydı açtığı belli değil; `first`: emirdeki ilk stop kayıttakinden
   * başka. Kayıtlı olan değişmez, satır seçili gelmez
   */
  clash: { why: 'part' | 'unsure' | 'pool' | 'order' | 'first'; with: Seen } | null;
  /** Pozisyonla birlikte görünen, numarası aynı ama gerisi çelişen emir: ilk stop ondan alınmadı. Satırın kendisi sağlamdır, yalnızca söylenir */
  odd: Seen | null;
  /** Kayıttaki ilk stop bekleyen emirdendi; o emir aynı numaralı başka bir işlemin çıktı ya da işlemin kendi emri okundu: eskisi kalkar */
  unlent?: true;
}
const seenIn = ({ id, createdAt, entryNy, fill: f }: Trade): Seen => ({ id, createdAt, entryNy, entry: f?.entry, exit: f?.exit, lots: f?.lots, stop: f?.first?.stop });
/** İşlemin takvimdeki yeri: Türkiye gününde, New York giriş saatiyle. Giriş anı bilinmiyorsa (`entered` değil) yalnızca günü */
function clockOf(at: number, entered = true): { createdAt: number; entryNy?: string } {
  const entryNy = entered ? toNyInput(at).slice(11) : undefined;
  return { entryNy, createdAt: (entryNy && entryTimestamp(trInput(at).slice(0, 10), entryNy)) || nyInputToTs(trInput(at)) || at };
}
const seenOrder = (o: ShotLeg, ticket?: string | null): Seen =>
  ({ ...(o.id && ticket && o.id !== ticket ? { ticket: o.id } : {}), ...clockOf(instantOf(o.at, 'mt5') ?? 0), entry: o.price ?? undefined, lots: o.lots ?? undefined, stop: o.stop ?? undefined });

/** Kaydetmeden önce bakılmalı: kendiliğinden seçilmez */
export const needsLook = (d: ShotDraft): boolean => !!d.suspect || !!d.similar || d.twin || !!d.clash || (!d.existing && !d.trade.entryNy);

type Read = Omit<ShotDraft, 'id' | 'existing' | 'similar' | 'twin' | 'clash'> & { shots: readonly number[]; /** Pozisyonun bütünü: MT5 tamamı kapanınca tek satırda yazar */ whole: boolean };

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
/** Elle yazılan sonucun işareti: bilinen tutarın, o bilinmiyorsa fiyatın yönü. Giderler kârı aştıysa işlem zarardır */
export const signOf = ({ trade, fill }: Pick<ShotDraft, 'trade' | 'fill'>): 1 | -1 => (Math.sign(knownNet(fill) ?? 0) || (trade.type === 'LONG' ? 1 : -1) * (fill.exit - fill.entry)) < 0 ? -1 : 1;
/** Başlangıç riski bilinmeyen satırda öneri: yalnızca yerinde kapanan breakeven'dır. Kazancın da zararın da kaç R olduğu bilinmez, elle yazılır */
export const guessR = (d: Pick<ShotDraft, 'trade' | 'fill' | 'r'>): number | null => (d.r === null && !outcome(d) && !riskKnown({ type: d.trade.type, fill: d.fill }) ? 0 : null);

/** Hesaplanan sonuç, gideri okunamadığı için belirsiz mi (shotMoney · costDoubt) */
const uncertain = ({ asset, type, fill }: { asset: string; type: Trade['type']; fill: TradeFill }, r: number): boolean =>
  !!unseenCost(fill) && costDoubt({ symbol: asset, type, ...fill }, statusOfR(r) === 'WIN', fill.openedAt ? nightsBetween(fill.openedAt, fill.closedAt) : 0);

/* ---------- kayıtlı işlemle eşleme: ekleme de tamamlama da aynı eşlemeyi kullanır ---------- */

const sameSide = (d: Read, t: Trade): boolean => t.type === d.trade.type && instrumentKey(t.asset) === instrumentKey(d.trade.asset);

/** Satırla kaydın uzaklığı; null ise ikisi aynı işlem olamaz */
type Cost = (d: Read, t: Trade) => number | null;
/** Satırların kayıtlarla eşleşmesi, en yakından başlayarak: her kayıt en çok bir satırındır */
function pairUp(rows: readonly Read[], trades: readonly Trade[], cost: Cost): Map<Read, Trade> {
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

const rowOf = ({ trade, fill }: Pick<ShotDraft, 'trade' | 'fill'>): PositionFacts => recordFacts({ ...trade, fill })!;
/** Fiyatı kayıtlı işleme yakınlığı (samePosition) */
const likeFill = (d: Pick<ShotDraft, 'trade' | 'fill'>, t: Trade): Likeness => (t.fill ? likeness(recordFacts(t)!, rowOf(d)) : 'other');
const sameFill: Cost = (d, t) => {
  const like = likeFill(d, t);
  if (like === 'same') return 0;
  // Sağlaması tutmayan MT5 satırı, numarası ve açılış anı kayıttakiyle aynıysa onun yanlış okunmuş ya da çıkışı karışmış halidir
  const [a, b] = [t.fill?.openedAt, d.fill.openedAt];
  return (like === 'part' || like === 'unsure') && d.whole && d.suspect && d.suspect !== 'net' && d.suspect !== 'cost' && a && b && sameMoment(a, b) ? 1 : null;
};
/** Elle girilmiş işlem: aynı gün, giriş saati en çok birkaç dakika farklı */
const sameClock: Cost = (d, t) => {
  const [rank, other] = [entryRank(d.trade.entryNy), entryRank(t.entryNy)];
  if (t.fill || rank === null || other === null || dayGap(t.createdAt, d.trade.createdAt) || Math.abs(rank - other) > SAME_ENTRY_MIN) return null;
  return Math.abs(rank - other) + resultGap(d, t) / 100;
};
/**
 * Giriş saatinin sorulmadığı dönemin (23 Aralık 2026 öncesi) işlemi: aynı gün, ikisi de kazanç ya da ikisi de kayıp; birden çoksa R'si en
 * yakın olan. Gece açılan işlem bir gün farkla yazılmış olabilir, o zaman R de tutmalıdır.
 */
const clockless: Cost = (d, t) => {
  if (t.entryNy || t.fill) return null;
  const days = dayGap(t.createdAt, d.trade.createdAt);
  const [off, won] = [resultGap(d, t), wonBy(d)];
  const alike = won === Math.sign(t.rr) || (off <= SAME_RESULT_R && (!won || !t.rr));
  return days > 1 || !alike || (days && off > SAME_RESULT_R) ? null : days * 10 + off;
};
/** Elle girilmiş (fiyatı olmayan) aynı günün aynı sonuçlu işlemi, giriş saati tutmuyor. Sonucu aynıysa saati yakın olan önce gelir */
const looksLike: Cost = (d, t) => {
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

/** Aynı pozisyonun iki kapanışı: işlem numarası aynı ya da aynı saniyede aynı fiyattan açılmış. Aynı dakika yetmez; açılış saatleri başkaysa numara başka hesabındır */
const samePart = (a: ShotPosition, b: ShotPosition): boolean =>
  a.type === b.type && a.symbol === b.symbol && a.entry === b.entry
  && (a.ticket && b.ticket ? a.ticket === b.ticket && (!a.openedAt || !b.openedAt || a.openedAt === b.openedAt) : !!a.openedAt && a.openedAt === b.openedAt && !a.openedAt.endsWith(':00'));

/**
 * MT5'in ayrı görüntülerinde, lotu öncekinden büyük sonraki kapanış: pozisyonun bütünü de olabilir, başka bir parçası da. Yan yana görünüyorlarsa
 * iki parçadır
 */
function mayContain(a: Closing, b: Closing): boolean {
  const [early, late] = a.closedAt <= b.closedAt ? [a, b] : [b, a];
  return (late.lots ?? 0) > (early.lots ?? 0) + 0.005 && !(a.shots ?? [0]).some((s) => (b.shots ?? [0]).includes(s));
}
interface Closing { closedAt: string | number; lots?: number | null; shots?: readonly number[] }
/**
 * Her parçasını ayrı satırda yazan tabloda parça parça kapanan pozisyon tek satırdır: çıkışı parçaların lotla ağırlıklı ortalaması, kapanışı
 * son parçanınki. Lotu görünmeyen ya da sayıları tutmayan satır birleşmez; iki kez gelen satır bir kez sayılır. `recorded`: tek başına kayıtlı
 * parça; ötekilere katılsa iki kez sayılırdı
 */
export function joinParts(positions: readonly ShotPosition[], recorded: (p: ShotPosition) => boolean = () => false): ShotPosition[] {
  const groups: ShotPosition[][] = [];
  const joins = new Set(positions.filter((p) => !!p.lots && isConsistent(p) && !recorded(p)));
  for (const p of positions) {
    const g = joins.has(p) ? groups.find((list) => joins.has(list[0]) && samePart(list[0], p) && (p.zone !== 'mt5' || !list.some((q) => mayContain(q, p)))) : undefined;
    if (!g) groups.push([p]);
    else if (!g.some((q) => q.closedAt === p.closedAt && q.exit === p.exit && q.lots === p.lots)) g.push(p);
  }
  return groups.map((g) => {
    if (g.length === 1) return g[0];
    const lots = g.reduce((s, p) => s + p.lots!, 0);
    const last = g.reduce((a, b) => (b.closedAt > a.closedAt ? b : a));
    // Her parça kendi kapanışındaki stopu yazar; yolda taşınmış olabilir, başlangıçtakine en yakını ilk kapananınki
    const early = [...g].sort((a, b) => a.closedAt.localeCompare(b.closedAt)).find((p) => p.stop !== null);
    const sum = (pick: (p: ShotPosition) => number | null | undefined) => (g.some((p) => pick(p) == null) ? null : g.reduce((s, p) => s + pick(p)!, 0));
    return { ...last, lots, exit: Number((g.reduce((s, p) => s + p.exit * p.lots!, 0) / lots).toFixed(6)), profit: sum((p) => p.profit), swap: sum((p) => p.swap), fees: sum((p) => p.fees), stop: early?.stop ?? null };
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
/** Listedeki anahtarın kimliğe giren kısmı */
const plainKey = (key: string): string => key.replace(/@\d+$/, '');
/** Boşlukla ayrılmış hesap anahtarları (types · TradeFill.account); en çok altısı, alana sığar */
const accountKeys = (list: readonly (string | undefined)[]): string => [...new Set(list.flatMap((k) => k?.split(' ') ?? []))].slice(0, 6).join(' ');

/**
 * Pozisyonlar → kaydedilmeye hazır işlemler, yeniden eskiye. Parite, tanımlı listedeki adıyla yazılır ("EURUSD.r" → "EURUSD"). `kind`:
 * görüntülerin hesap türü; öteki türdeki kayıt yalnızca numarası da aynıysa aynı işlemdir
 */
export function toDrafts(positions: readonly ShotPosition[], trades: readonly Trade[], assets: readonly string[], orders: readonly ShotLeg[] = [], kind: AccountCategory | '' = ''): ShotDraft[] {
  const names = assets.map((a) => canonicalAsset(a)).filter(Boolean);
  const recorded = (p: ShotPosition): boolean => {
    const f = factsOf(p);
    const key = instrumentKey(pairOf(p, names));
    return !!f && trades.some((t) => !!t.fill && t.type === p.type && instrumentKey(t.asset) === key && t.fill.ticket === f.ticket && sameFacts(recordFacts(t)!, f));
  };
  // Emir kayıtlı işlemlerden birini de açmış olabilir: satırlara ve kayıtlara birlikte bakılır
  const kept = new Map(trades.flatMap((t): [string, Opened][] => (t.fill ? [[t.id, { ...recordFacts(t)!, first: t.fill.first, kept: true }]] : [])));
  const { positions: read, openers, lent } = withOpeners(positions, orders, [...kept.values()]);
  const [times, keys] = [new Map<string, number>(), new Set<string>()];
  const rows = joinParts(read, recorded).flatMap((p): Read[] => {
    const { openedAt, closedAt, reversed } = momentsOf(p);
    if (closedAt === null) return [];
    const asset = pairOf(p, names);
    if (!asset) return [];
    const { createdAt, entryNy } = clockOf(openedAt ?? closedAt, openedAt !== null);
    // Numarası yazmayan, her şeyi aynı iki satır da iki işlemdir
    const base = `${asset}-${p.ticket ?? `${p.type}-${closedAt}-${p.entry}-${p.exit}`}`;
    const n = (times.get(`${base}|${closedAt}`) ?? 0) + 1;
    times.set(`${base}|${closedAt}`, n);
    const id = n > 1 ? `${base}-${n}` : base;
    // Aynı numaralı başka işlem: listede ayrı durur, kimliği tek başına aktarıldığındakiyle aynıdır (shotId)
    const key = keys.has(id) ? `${id}@${closedAt}` : id;
    keys.add(key);
    const [net, gross] = [netOf(p), grossOf(p)];
    const costs = p.zone === 'mt5' ? { ...(p.swap == null ? {} : { swap: p.swap }), ...(p.fees == null ? {} : { fees: p.fees }) } : {};
    // Girişin ötesine çekilmiş stop, işlemin stopu değildir: saklanmaz, yeri sonuçtan bulunur (lib/market/read)
    const stop = p.stop !== null && (p.entry - p.stop) * (p.type === 'LONG' ? 1 : -1) > 0 && (riskOf(p) || p.first?.stop) ? p.stop : null;
    const first = p.first && planned(p.first);
    const fill: TradeFill = {
      entry: p.entry, exit: p.exit, stop: stop ?? undefined, target: p.target ?? undefined, ...(first ? { first } : {}), ...(p.by ? { by: p.by } : {}),
      openedAt: openedAt ?? undefined, closedAt, ticket: p.ticket ?? undefined, ...(p.raw && p.raw !== asset ? { symbol: p.raw } : {}), ...(p.lots ? { lots: Math.round(p.lots * 1000) / 1000 } : {}), ...(net === null ? {} : { net }), ...(gross === null ? {} : { gross }), ...(net === null && gross !== null ? costs : {}),
    };
    // Sonuç, kaydın kendisinden: sonradan tamamlanınca da aynı hesap aynı bilgilerle yapılır
    const r = recordedR({ asset, type: p.type, fill });
    const known = names.includes(asset) || instrumentName(asset) || SYMBOL.test(asset);
    return [{
      key,
      trade: { asset, type: p.type, createdAt, entryNy, session: sessionForEntry(entryNy) || undefined, ...(r === null ? {} : { rr: r, status: statusOfR(r) }) },
      fill,
      costs,
      ...(p.disputed ? { disputed: p.disputed } : {}),
      r,
      suspect: p.priced === false ? 'price' : !isConsistent(p) ? 'read' : reversed ? 'time' : !known ? 'pair' : r === null ? (riskKnown({ type: p.type, fill }) ? 'net' : null) : p.disputed || uncertain({ asset, type: p.type, fill }, r) ? 'cost' : null,
      odd: p.odd ? seenOrder(p.odd, p.ticket) : null,
      shots: p.shots?.length ? p.shots : [0],
      whole: p.zone === 'mt5',
    }];
  }).sort((a, b) => (b.fill.openedAt ?? b.fill.closedAt) - (a.fill.openedAt ?? a.fill.closedAt));

  const own = (t: Trade) => !kind || getTradeAccountKind(t) === kind;
  // Aynı işlem iki türde de kayıtlıysa seçili türdeki öncedir
  const within = (cost: Cost): Cost => (d, t) => { const c = own(t) || (!!t.fill?.ticket && t.fill.ticket === d.fill.ticket) ? cost(d, t) : null; return c === null || own(t) ? c : c + 0.5; };
  // Bu görüntüden eklenmiş, sonra günü ya da saati elle değiştirilmiş işlem fiyatlarını yitirir (recordStore); yine de odur
  const found = new Map<Read, Trade>(rows.flatMap((d) => { const t = trades.find((x) => !x.fill && x.id === shotId(d)); return t ? [[d, t] as const] : []; }));
  const free = () => trades.filter((t) => ![...found.values()].some((x) => x.id === t.id));
  for (const cost of [sameFill, sameClock, clockless]) for (const [d, t] of pairUp(rows.filter((d) => !found.has(d)), free(), within(cost))) found.set(d, t);
  const near = pairUp(rows.filter((d) => !found.has(d)), free(), within(looksLike));

  const account = accountsOf(rows);
  const recordedHome = accountsIn(trades);
  /**
   * Kümenin hesap anahtarı: içindeki kayıtlı işlemlerinki, yoksa en eski pozisyonundan çıkan (numarası iki hesapta aynı olabilir, kapanış
   * anıyla). Aynı görüntü her cihazda aynı anahtarı verir. `links`: kayıtları şimdiye dek ayrı hesaplarda görünüyordu, bu görüntü bağlar
   */
  const accounts = new Map([...new Set(rows.map((d) => account(d.shots[0])))].map((home) => {
    const own = rows.filter((d) => account(d.shots[0]) === home);
    const seen = own.flatMap((d) => { const t = found.get(d); return t?.fill?.account ? [t] : []; });
    const oldest = own[own.length - 1];
    return [home, { keys: accountKeys(seen.map((t) => t.fill!.account)) || digest(`${oldest.fill.closedAt}|${plainKey(oldest.key)}`), links: new Set(seen.map(recordedHome)).size > 1 }] as const;
  }));
  const homeOf = new Map([...found].map(([d, t]) => [t.id, account(d.shots[0])]));
  /** Kayıtlı işlem bu kümenin hesabında mı: ya bu görüntülerde görünüyor ya da anahtarı kümeninki */
  const sameHome = (t: Trade, home: number): boolean => homeOf.get(t.id) === home || !!t.fill?.account?.split(' ').some((k) => accounts.get(home)!.keys.split(' ').includes(k));
  /** Kopyalardan kayıtlı olan, yoksa sonucu bilinen, yoksa önce gelen seçili kalır */
  const rank = (d: Read) => (found.has(d) ? 0 : d.r !== null ? 1 : 2) * rows.length + rows.indexOf(d);
  /** Numarası dışında her şeyi aynı, başka görüntüdeki satır: aynı satırın numarası yanlış okunmuş hali olabilir */
  const alike = (a: Read, b: Read) => !a.shots.some((s) => b.shots.includes(s)) && sameFacts(rowOf(a), rowOf(b));
  const likeRow = (d: Read, x: Read): Likeness => likeness(rowOf(x), rowOf(d));
  /**
   * Kendisi değil ama onunla aynı anda açılmış: öteki aynı hesabın görüntüsündeyse iki ayrı pozisyondur, değilse başka hesaptaki kopyası
   * olabilir. Birleştirilmez, sorulur. Aynı pozisyonun öteki kapanışı kopya değildir
   */
  const isTwin = (d: Read): boolean => {
    const home = account(d.shots[0]);
    return trades.some((t) => t.fill && own(t) && sameSide(d, t) && together(t.fill, d.fill) && !sameHome(t, home) && likeFill(d, t) !== 'part')
      || rows.some((x) => x.trade.asset === d.trade.asset && x.trade.type === d.trade.type && together(x.fill, d.fill) && rank(x) < rank(d) && (account(x.shots[0]) !== home || alike(x, d)) && likeRow(d, x) !== 'part');
  };
  /** İki MT5 satırından biri ötekini de içeren bütün olabilir mi */
  const contains = (a: Read, b: Read) => a.whole && b.whole && mayContain({ ...a.fill, shots: a.shots }, { ...b.fill, shots: b.shots });
  /** Kayıtla ya da bu görüntülerdeki öteki satırla çelişki. Kayıtlı parça bu görüntülerde kendi satırında duruyorsa bu satır ayrı bir kapanıştır, sorulmaz */
  const clashOf = (d: Read): ShotDraft['clash'] => {
    const part = trades.find((t) => { const row = homeOf.has(t.id) && rows.find((x) => found.get(x)?.id === t.id); return likeFill(d, t) === 'part' && (!row || contains(row, d) || (d.whole && !!row.suspect)); });
    if (part) return { why: d.whole ? 'unsure' : 'part', with: seenIn(part) };
    const unsure = trades.find((t) => likeFill(d, t) === 'unsure');
    if (unsure) return { why: 'unsure', with: seenIn(unsure) };
    const seenRow = ({ trade, fill }: Read): Seen => ({ createdAt: trade.createdAt, entryNy: trade.entryNy, entry: fill.entry, exit: fill.exit, lots: fill.lots });
    const whole = rows.find((x) => x.fill.closedAt > d.fill.closedAt && contains(x, d) && likeRow(d, x) === 'part');
    if (whole) return { why: 'part', with: seenRow(whole) };
    const row = rows.find((x) => x !== d && rank(x) < rank(d) && likeRow(d, x) === 'unsure');
    if (row) return { why: 'unsure', with: seenRow(row) };
    const far = trades.find((t) => !own(t) && sameSide(d, t) && (sameFill(d, t) ?? sameClock(d, t)) !== null);
    return far ? { why: 'pool', with: seenIn(far) } : null;
  };
  const drafts = rows.map((row): ShotDraft => {
    const { shots, whole: _w, ...d } = row;
    const [existing, clash] = [found.get(row) ?? null, found.has(row) ? null : clashOf(row)];
    const { keys, links } = accounts.get(account(shots[0]))!;
    // Aynı numarayla aynı anda kapanmış başka bir işlem kayıtlıysa onun yerine geçmez: açılışı da kimliğindedir
    const id = !existing && trades.some((t) => t.id === shotId(d)) ? shotId({ fill: d.fill, key: [plainKey(d.key), d.trade.type, d.fill.openedAt, d.fill.entry, d.fill.lots].join('|') }) : shotId(d);
    // Hesabı bilinen kayda yalnızca yeni bir bağ kuruluyorsa anahtar eklenir
    const unlent = !!existing && lent.has(kept.get(existing.id)!);
    return checked({ ...d, ...(unlent ? { unlent } : {}), id, fill: { ...d.fill, account: (!links && existing?.fill?.account) || keys }, suspect: existing && d.suspect === 'cost' ? null : d.suspect, existing, similar: near.get(row) ?? null, twin: !existing && !clash && isTwin(row), clash, odd: existing?.fill?.first?.stop ? null : d.odd }, !!existing && !own(existing));
  });
  const shown = new Set(drafts.flatMap((d) => d.existing?.id ?? []));
  return [...drafts, ...trades.flatMap((t) => { const k = kept.get(t.id); return k && !shown.has(t.id) ? fromOrder(t, openers.get(k), lent.has(k), own(t)) : []; })];
}
const planned = ({ stop, target, at }: NonNullable<ShotPosition['first']>): TradeFill['first'] => ({ ...(stop ? { stop } : {}), ...(target ? { target } : {}), ...(at ? { at } : {}) });

/**
 * Pozisyonu görüntüde olmayan kayıtlı işlem, açılış emriyle: ilk stopu ve hedefi tamamlanır. Çelişen emir sorulur; ilk stopu bilinen kayda
 * diyeceği yoktur. Öteki hesap türünde (`own` değil) numarası da gerisi de tutmalıdır. `lent`: kayıttaki ilk stop başka bir işlemin emrindendi,
 * kalkar
 */
function fromOrder(t: Trade, x: Opener | undefined, lent: boolean, own: boolean): ShotDraft[] {
  const f = t.fill!;
  const plan = x && plannedLevels(t.type, f.entry, x.order);
  const said = plan && !(x.fit === 'unsure' && f.first?.stop && !lent) && (own || (x.fit === 'same' && x.numbered)) ? { ...x, plan } : null;
  if (!said && !lent) return [];
  const { first: _f, ...rest } = f;
  const fill: TradeFill = said ? { ...rest, first: planned({ ...said.plan, ...(said.early && said.at ? { at: said.at } : {}) }) } : rest;
  return [checked({
    key: `emir-${t.id}`, id: t.id, trade: { asset: t.asset, type: t.type, createdAt: t.createdAt, entryNy: t.entryNy, session: t.session }, fill, r: recordedR({ ...t, fill }),
    suspect: said?.order.unsure ? 'read' : null, existing: t, similar: null, twin: false, clash: said?.fit === 'unsure' ? { why: 'order', with: seenOrder(said.order, f.ticket) } : null, odd: null, ...(lent ? { unlent: lent } : {}),
  }, !own)];
}

/** Kayıttaki fiyatlar, ekranın bildikleriyle: yalnızca boş alanlar dolar (ilk emrin stopu ve hedefi ayrı ayrı), yalnızca dakikası bilinen an saniyesini alır */
function completed(old: TradeFill, read: TradeFill): TradeFill {
  const finer = (a: number | undefined, b: number | undefined) => (a && b && a % MIN === 0 && b % MIN && sameMoment(a, b) ? b : a ?? b);
  const { at: _at, ...plan } = read.first ?? {};
  const first = old.first ? { ...plan, ...old.first } : { ...read.first };
  const account = accountKeys([old.account, read.account]);
  return summed({
    ...read, ...Object.fromEntries(Object.entries(old).filter(([, v]) => v !== undefined)), ...(first.stop || first.target ? { first } : {}), ...(account ? { account } : {}),
    openedAt: finer(old.openedAt, read.openedAt), closedAt: finer(old.closedAt, read.closedAt)!,
  } as TradeFill);
}
/** Giderlerin ikisi de bilinince net tutar yazılır, bir kez düşülmüş; net bilinirken tek tek giderler saklanmaz */
function summed({ swap, fees, ...fill }: TradeFill): TradeFill {
  const net = fill.net ?? (fill.gross !== undefined && swap !== undefined && fees !== undefined ? paidOut(fill.gross, swap, fees) : undefined);
  return net === undefined ? { ...fill, ...(swap === undefined ? {} : { swap }), ...(fees === undefined ? {} : { fees }) } : { ...fill, net };
}
/** Kayıttaki görünen gider ekrandakinden başka */
const costsClash = ({ costs }: Pick<ShotDraft, 'costs'>, { fill }: Trade): boolean => (['swap', 'fees'] as const).some((k) => fill?.[k] !== undefined && costs?.[k] !== undefined && fill[k] !== costs[k]);
/**
 * Platformdaki parite adı tek başına tamamlama nedeni değildir. Hesap anahtarı, lot ve tutar öyledir: riski bölünmüş işlemi onlar bir araya
 * getirir (lib/ideas). Brüt tutar yalnızca sonucunu uygulamanın yazdığı kayıtta: ileride yeniden hesaplanırsa gerekir
 */
const written = ({ symbol: _s, gross, ...f }: TradeFill): string => JSON.stringify(Object.entries({ ...f, gross: f.auto === undefined ? undefined : gross }).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)));

/** Kayıttaki fiyatlar, satırla tamamlanmış. Kapanışı kayıttakinden başka okunmuş satır yalnızca açılışı tamamlar: tutarı başka bir kapanışın olabilir */
function filledBy(d: ShotDraft, t: Trade): TradeFill {
  const [old, like] = [{ ...t.fill! }, likeFill(d, t)];
  // Çelişen gider yalnızca istenirse yazılır (checked): o zaman ekrandakidir
  if (costsClash(d, t)) { delete old.swap; delete old.fees; }
  if (d.unlent) delete old.first;
  const { first, openedAt, account } = d.fill;
  const fill = like === 'same' ? completed(old, d.fill) : like === 'part' ? completed(old, { ...old, first, openedAt, account }) : old;
  return d.clash?.why === 'first' ? { ...fill, first: { ...old.first, ...first } } : fill;
}
/**
 * Riski ya da tutarı sonradan öğrenilen kaydın sonucu: uygulama yazdıysa (`fill.auto`) tamamlanmış bilgilerle yeniden hesaplanır. Elle yazılmış,
 * değiştirilmiş ya da kaynağı bilinmeyen sonuç olduğu gibi kalır. Yeni bilgiyle sonuç söylenemiyorsa null
 */
function settled(t: Trade, fill: TradeFill): number | null {
  const old = t.fill!;
  const news = riskStop(fill) !== riskStop(old) || (['lots', 'net', 'gross', 'swap', 'fees'] as const).some((k) => fill[k] !== old[k]);
  if (!news || old.auto !== t.rr || !riskKnown({ type: t.type, fill })) return t.rr;
  return agreed({ ...t, fill }) ? recordedR({ ...t, fill }) : null;
}
/** Tamamlanan kaydın sonucu neden kendiliğinden yazılmaz: söylenemiyor ya da bir gider okunamadı, görüntülerde ya da kayıttakinden başka */
function doubtIn(d: ShotDraft, t: Trade): 'net' | 'cost' | null {
  const fill = filledBy(d, t);
  const rr = settled(t, fill);
  const paid = (['net', 'swap', 'fees'] as const).some((k) => fill[k] !== t.fill![k]);
  return rr === null ? 'net' : costsClash(d, t) || (d.disputed && paid) || (rr !== t.rr && uncertain({ ...t, fill }, rr)) ? 'cost' : null;
}
/**
 * Kayıtlı işlemi tamamlayan satır kendiliğinden seçilmeden önce: ilk stop kayıttakinden başkaysa ya da yeni bilgiyle sonuç kesin değilse
 * sorulur. Kayıt seçili hesap türünün dışındaysa (`away`) her değişiklik sorulur
 */
function checked(d: ShotDraft, away: boolean): ShotDraft {
  const t = d.existing;
  if (!t) return d;
  const [old, first] = [t.fill?.first?.stop, d.fill.first?.stop];
  const x: ShotDraft = !d.clash && !d.unlent && old && first && !samePrice(old, first) ? { ...d, clash: { why: 'first', with: seenIn(t) } } : d;
  const out: ShotDraft = !t.fill || x.suspect ? x : { ...x, suspect: doubtIn(x, t) };
  return away && !out.clash && fillPatch(out) ? { ...out, clash: { why: 'pool', with: seenIn(t) } } : out;
}

/**
 * Kayıtlı işleme (benzeriyse saati düzeltilerek) ekranın bildikleri. Fiyatı hiç olmayana giriş saati ve fiyatlar; olana yalnızca eksikleri
 * (saniye, numara, stop, hedef, ilk stop, lot, tutar, hesap anahtarı). Not, etiketler ve elle yazılan ya da düzeltilen her şey olduğu gibi durur.
 * Eklenecek bir şey yoksa null
 */
export function fillPatch(d: ShotDraft): Partial<Trade> | null {
  const t = d.existing ?? d.similar;
  if (!t) return null;
  // Günü ya da saati elle değiştirilmiş: görüntüdeki haline döndürülmez
  if (!t.fill && t.id === d.id) return null;
  if (!t.fill) return d.fill.openedAt ? { id: t.id, createdAt: d.trade.createdAt, entryNy: d.trade.entryNy, session: d.trade.session ?? t.session, fill: d.fill } : null;
  const fill = filledBy(d, t);
  const rr = settled(t, fill) ?? t.rr;
  if (rr === t.rr && written(fill) === written(t.fill)) return null;
  const clock = !t.entryNy && fill.openedAt ? { createdAt: d.trade.createdAt, entryNy: d.trade.entryNy, session: d.trade.session ?? t.session } : {};
  return { id: t.id, ...clock, ...(rr === t.rr ? { fill } : { rr, status: statusOfR(rr), fill: { ...fill, auto: rr } }) };
}

/** Yeni eklenecek satır: kayıtlı işlem değildir, birini tamamlamaz da */
export const isAdded = (d: ShotDraft): boolean => !d.existing && !fillPatch(d);
/**
 * Pencerenin satırları ve hangi hesap türüne göre oldukları. Yeni işlem varsa pencerede seçili tür (`kind`); yoksa orada seçim görünmez, üst
 * çubukta seçili olandır (`scope`). Satır o türde yeni görünüyorsa kaydı ötekindedir: bulunur ama yalnızca istenirse değişir
 */
export function scopedDrafts(read: (kind: AccountCategory | '') => ShotDraft[], kind: AccountCategory | '', scope: AccountCategory | null): { drafts: ShotDraft[]; within: AccountCategory | '' } {
  const drafts = read(kind);
  if (!scope || scope === kind || drafts.some(isAdded)) return { drafts, within: kind };
  const own = read(scope);
  return { drafts: own.some(isAdded) ? drafts.map((d) => checked(d, !!d.existing && getTradeAccountKind(d.existing) !== scope)) : own, within: scope };
}

/**
 * Görüntüden eklenen işlemin kimliği pozisyonun kendisinden çıkar: aynı görüntü iki kez kaydedilse, bağlantı koptuğu için yeniden denense ya
 * da ikinci cihazdan da eklense kayıt bir tanedir
 */
export const shotId = ({ key, fill }: Pick<ShotDraft, 'key' | 'fill'>): string => `trade-${fill.closedAt}-${digest(plainKey(key))}`;

/** Listede onaylanan satır → kayıt. `r`: hesaplanan, önerilen ya da elle yazılan (`typed`) sonuç. Uygulamanın yazdığı, öyle olduğuyla kaydedilir */
export const recordOf = (d: ShotDraft, r: number | null, kind: AccountCategory | '', typed = false): Partial<Trade> => ({
  id: d.id,
  ...d.trade,
  ...(r === null ? {} : { rr: r, status: statusOfR(r) }),
  prop: kind === 'PROP' ? true : undefined,
  accountCategory: kind === 'DEMO' ? 'DEMO' : undefined,
  fill: typed || r === null || r !== (d.r ?? guessR(d)) ? d.fill : { ...d.fill, auto: r },
});
