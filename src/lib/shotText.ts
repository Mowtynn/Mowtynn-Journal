import type { Trade } from '../types';
import { instrumentName } from './market/names';
import { assetByPrice, linesOf, near, placeOf, priceFits, stampAt, symbolIn, tokens, type Place, type ShotText, type Token } from './shotBasics';
import { parseTable, type TableRow } from './shotTable';

/**
 * Ekran görüntüsünden okunan yazı → pozisyonlar. Üç ekran tanınır: MT5 telefon uygulamasının Geçmiş ekranı (stop, hedef ve işlem
 * numarasıyla), Atlas Funded'ın Trade History tablosu (stopla) ve The5ers Hub'ın Trades tablosu (stop yazmaz). Öteki platformların
 * tablosu satır satır alınır, fiyatla eşlenir (shotTable).
 *
 * MT5'te ayrıntısı açık her pozisyon beş satırdır:
 *
 *   EURUSD, sell 1.00            2027.03.02 16:20:00     parite, yön, lot · kapanış
 *   1.20500 → 1.20560                         -60.00     giriş → çıkış · kâr / zarar
 *   #10000001         Açılış:    2027.03.02 15:10:00     işlem numarası · açılış
 *   S/L:      1.20560 Swap:                     0.00
 *   T/P:      1.20320 Komisyon:                -5.00
 *
 * Ekranın kenarında yarım kalan pozisyon da okunur; eksik alan null kalır. Saf fonksiyonlar.
 */
/** Ekrandaki saatin dilimi: MT5 sunucusu, UTC (Atlas) ya da Türkiye (The5ers, tarayıcının saati); 'table': fiyattan bulundu (`at`) */
export type ShotZone = 'mt5' | 'utc' | 'tr' | 'table';

export interface ShotPosition {
  zone: ShotZone;
  /** Ekranda yazmıyorsa boş: fiyattan bulunur (shotImport) */
  symbol: string;
  type: 'LONG' | 'SHORT';
  lots: number | null;
  entry: number;
  exit: number;
  stop: number | null;
  target: number | null;
  profit: number | null;
  /** Ekrandaki saat, "YYYY-MM-DDTHH:mm:ss" */
  openedAt: string | null;
  closedAt: string;
  ticket: string | null;
  /** Görüntüdeki yeri: okumalar buna göre eşlenir, kontrol edilecek satır buradan gösterilir */
  place: Place;
  /** Gerçek anlar, fiyattan: saat dilimi bilinmeyen tabloda ya da platformun saati beklenenden farklıysa */
  at?: { open: number; close: number };
  /** Okunamayan bir yer tahminle dolduruldu ya da okumalar ayrı söyledi. `price`: doğrusunu fiyat söyleyebilir, `look`: yalnızca göz (yön, stop) */
  unsure?: 'price' | 'look';
  /** Okumaların ayrı söylediği alanların öteki değerleri: hangisinin doğru olduğunu fiyat söyler */
  rivals?: { openedAt: string[]; closedAt: string[]; entry: number[]; exit: number[] };
  /** Yönü yazısından okundu ("Buy", "Sell"); değilse kâr / zararın işaretinden bulundu */
  named?: boolean;
  /** Yön, giriş ve çıkış okumaların neredeyse hepsinde aynı */
  agreed?: boolean;
  /** Gerçek fiyatla sınandı: giriş ve çıkış o dakikaların mumunda (`true`) ya da değil (`false`). Fiyatı bilinmiyorsa boş */
  priced?: boolean;
}

export interface ShotResult {
  positions: ShotPosition[];
  /** İşleme benzeyen ama okunamayan satırlar */
  lost: Place[];
  /** Tanınmayan platformun tablosu: her okumanın satırları, fiyatla eşlenmeyi bekler */
  tables?: TableRow[][];
  /** Tablonun satırları okundu ama hiçbiri fiyatla tutmadı: saat dilimi bulunamadı */
  unmatched?: boolean;
}

/** Binlik boşluklu ondalık sayı: "4 120.50", "1.20500". Virgül de ondalık sayılır */
const NUM = String.raw`\d+(?: \d{3})*[.,]\d+`;
const STAMP = /(20\d\d)[.,\s-]{0,2}(\d\d)[.,\s-]{0,2}(\d\d)\s*(\d\d)\s?[:.;]?\s?(\d\d)\s?[:.;]?\s?(\d\d)(?!\d)/;
const HEAD = new RegExp(String.raw`([A-Za-z][A-Za-z0-9#._]{2,14})[,.;:]?\s+(buy|sell)\b\s*(${NUM})?`, 'i');

const num = (s: string): number => Number(s.replace(/ /g, '').replace(',', '.'));
const positive = (s: string | undefined): number | null => {
  const v = s ? num(s) : NaN;
  return v > 0 ? v : null;
};

function stampOf(line: string): string | null {
  const m = STAMP.exec(line);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31 || +h > 23 || +mi > 59 || +s > 59) return null;
  return `${y}-${mo}-${d}T${h}:${mi}:${s}`;
}

/** "S/L: 1.20560 Swap: 0.00": etiketin hemen ardındaki sayı. Stop yoksa ("S/L: Swap: 0.00") yandaki sayı alınmaz */
const labelled = (line: string, label: RegExp): number | null => positive(new RegExp(`${label.source}\\s*[:;.]?\\s*(${NUM})`, 'i').exec(line)?.[1]);


/** Görüntüdeki işlemler; hangi ekran olduğu yazının biçiminden anlaşılır. `now`: yılı yazmayan tarihler (Atlas) için */
export function parseShot(text: ShotText, now: number = Date.now()): ShotResult {
  const mt5 = parseMt5(text);
  if (mt5.positions.length) return mt5;
  const atlas = parseAtlas(text, now);
  if (atlas.positions.length) return atlas;
  const hub = parseHub(text, now);
  if (hub.positions.length) return hub;
  const { rows, lost } = parseTable(text, now);
  return rows.length ? { positions: [], lost, tables: [rows] } : { positions: [], lost: [mt5.lost, hub.lost, lost].sort((a, b) => b.length - a.length)[0] };
}

/** Fiyat satırındaki sayılar: ok yazı olarak farklı okunabilir (→, —, =), yalnızca sayılara bakılır. İlk ikisi fiyat, sonuncusu kâr / zarar */
const amounts = (line: string) => [...line.matchAll(new RegExp(String.raw`(-\s?)?(${NUM})`, 'g'))];

export function parseMt5(text: ShotText): ShotResult {
  const lines = linesOf(text);
  const words = lines.map((l) => l.text);
  // Telefon ekranında satır başına tek tarih vardır; iki tarihli satır masaüstü tablosudur
  const heads = words.flatMap((l, i) => { const at = HEAD.test(l) ? stampOf(l) : null; return at && !stampOf(l.slice(l.indexOf(at.slice(0, 4)) + 19)) ? [i] : []; });
  const whole = (i: number) => placeOf(lines[i], lines.slice(i, Math.min(heads.find((h) => h > i) ?? lines.length, i + 5)));
  // Fiyatları okunan ama başlığı çözülemeyen pozisyon sessizce kaybolmaz, sayılır. Ekranın üstünde başlığı görünmeyen sayılmaz
  const lost: Place[] = words.flatMap((l, i) => {
    const [a, b, money] = amounts(l).map((m) => positive(m[2]) ?? 0);
    const above = words[i - 1] ?? '';
    const orphan = money !== undefined && a > 0 && b > 0 && near(a, b) && !heads.includes(i - 1) && !above.includes('#') && (/\b(buy|sell)\b/i.test(above) || !!stampOf(above));
    return orphan ? [whole(i - 1)] : [];
  });
  const positions = heads.flatMap((at, k) => {
    const head = HEAD.exec(words[at])!;
    const block = words.slice(at + 1, Math.min(heads[k + 1] ?? lines.length, at + 6));
    const [priceLine = '', ...rest] = block;
    const values = amounts(priceLine);
    const entry = positive(values[0]?.[2]);
    const exit = positive(values[1]?.[2]);
    if (!entry || !exit || !near(entry, exit)) {
      // Ekranın altında yarım kalan sayılmaz
      if (k + 1 < heads.length || rest.some((l) => /#\s?\d{5}/.test(l))) lost.push(whole(at));
      return [];
    }
    const money = values[2];
    const opened = rest.find((l) => stampOf(l));
    return [{
      zone: 'mt5',
      symbol: head[1].replace(/[._]+$/, '').toUpperCase(),
      type: head[2].toLowerCase() === 'buy' ? 'LONG' : 'SHORT',
      lots: positive(head[3]),
      entry,
      exit,
      stop: rest.map((l) => labelled(l, /S\s?[/|\\lI1]?\s?L/)).find((v) => v !== null) ?? null,
      target: rest.map((l) => labelled(l, /T\s?[/|\\lI1]?\s?P/)).find((v) => v !== null) ?? null,
      profit: money ? (money[1] ? -1 : 1) * num(money[2]) : null,
      openedAt: opened ? stampOf(opened) : null,
      closedAt: stampOf(words[at])!,
      ticket: rest.map((l) => /#\s?(\d{5,12})/.exec(l)?.[1]).find(Boolean) ?? null,
      place: whole(at),
    } satisfies ShotPosition];
  });
  return { positions, lost };
}

/* ---------- web tabloları (bilgisayardan alınan görüntü) ----------
   Yazı küçük ve renkli etiketli: tek tük harf ve nokta yanlış okunur. Satır, birbirini doğrulayan bilgilerle toparlanır: fiyatlar kâr /
   zararla, günler tablonun yeniden eskiye sırasıyla. Toparlanamayan satır atılmaz, sayılır. */
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
/**
 * Satırın sonundaki kâr / zararın olası değerleri: "+$99.90", "-$20.10". İşaret esastır; dolar işareti S, § ya da rakam gibi
 * okunabilir ("+8152.84"), o zaman ilk rakamı atılmış hali de adaydır. Son tutarın işareti okunamadıysa boş: önceki sütunun (komisyon)
 * eksisi onun sanılırsa işlemin yönü ters çıkar.
 */
function moneyAtEnd(text: string, cents: boolean): number[] {
  // Binliğin virgülü nokta ya da boşluk okunabilir: "+$1.234.56", "+$1 234.56"
  const tail = text.replace(/(\d)[., ](\d{3})(?=[.,]\d{2}(?!\d))/g, '$1$2').replace(/(\d{4,}),(\d{2})(?!\d)/g, '$1.$2');
  const all = [...tail.matchAll(/(?:([+\-−–—])\s?)?([^\d\s+\-−–—]{0,2})\s?(\d[\d,]*(?:\.\d{1,2})?)(?![\d.])/g)].filter((x) => x[1] || /[$§S]/.test(x[2]));
  const m = all[all.length - 1];
  if (!m?.[1]) return [];
  const sign = m[1] === '+' ? 1 : -1;
  // Atlas her tutarı kuruşuyla yazar: "3040", noktası okunmamış 30.40'tır. The5ers küsuratsız da yazar: iki okunuş da denenir
  const values = (t: string) => { const v = sign * Number(t.replace(/,/g, '')); return t.includes('.') ? [v] : cents ? [v / 100] : t.length > 2 ? [v, v / 100] : [v]; };
  return [...values(m[3]), ...(/^[3568]\d/.test(m[3]) ? values(m[3].slice(1)) : [])];
}

interface Deal { lots: number | null; entry: number; exit: number; profit: number | null }

/** Fiyat en az bu kadar basamakla yazılır; lot ve komisyon fiyat sanılmaz */
const PRICE_DIGITS = 4;

/** `b`'nin küsuratı, `a`'nın tam kısmıyla */
const withWhole = (a: number, b: number): number => Number((Math.floor(a) + (b % 1)).toFixed(5));

/** Art arda lot, giriş, çıkış (ya da giriş, çıkış … lot): kâr / zararla en iyi tutan okuma seçilir. Parite yazıyorsa fiyat onun olabilmelidir */
function dealOf(list: Token[], money: number[], lotFirst: boolean, symbol = ''): Deal | null {
  let best: Deal | null = null;
  let low = 0.6;
  const offer = (lots: number | null, entry: number, exit: number, cost: number) => {
    if (!(entry > 0.3 && exit > 0.3) || !near(entry, exit) || (symbol && !priceFits(symbol, entry))) return;
    const gross = grossPerLot(symbol, entry, exit);
    // Bilinen hiçbir paritenin fiyatı değilse noktası yanlış yerden bölünmüş olabilir
    const odd = symbol || assetByPrice(entry) ? 0 : 0.1;
    for (const [i, profit] of (money.length ? money : [null]).entries()) {
      const miss = gross !== null && lots && profit !== null ? Math.max(0, Math.abs(gross * lots - Math.abs(profit)) - lots * 6) / Math.max(5, Math.abs(profit)) : 0.02;
      const total = miss + cost + odd + i * 0.01;
      if (total < low) { low = total; best = { lots, entry, exit, profit }; }
    }
  };
  // Lotun noktası kaybolabilir: "03" 0.3, "05" 0.5
  const lotsOf = (vs: number[]) => vs.flatMap((v) => (Number.isInteger(v) ? [v, v / 10, v / 100] : [v])).filter((v) => v >= 0.01 && v <= 50);
  // Lot fiyatlardan sonraysa kâr / zararın kendisi lot sanılmaz
  const after = () => lotsOf(list.slice(2, 5).flatMap((t) => t.values)).filter((v) => v !== Math.abs(money[0] ?? 0));
  // Parite yazıyorsa dört rakamlı noktasız sayı da bölünür: XAGUSD'de "4376" 43.76'dır
  const valued = ({ whole, digits, values }: Token) => (symbol && whole && digits === PRICE_DIGITS ? [1, 1000, 100, 10].map((k) => values[0] / k) : values);
  const pairs = (first: Token, second: Token, lots: (number | null)[]) => {
    if (Math.max(first.digits, second.digits) < PRICE_DIGITS) return;
    for (const a of valued(first)) for (const b of valued(second)) for (const l of lots) {
      offer(l, a, b, 0);
      // Tam kısmı yanlış okunmuş fiyat ("2.20560" ↔ "1.20500"): yalnızca bilinen bir fiyat oluyor ve kâr / zararla tutuyorsa
      if (!near(a, b) && Math.abs(a - b) < 3 && assetByPrice(b)) offer(l, withWhole(b, a), b, 0.03);
      if (!near(a, b) && Math.abs(a - b) < 3 && assetByPrice(a)) offer(l, a, withWhole(a, b), 0.03);
    }
  };
  if (lotFirst) for (let i = 0; i + 2 < list.length; i++) pairs(list[i + 1], list[i + 2], lotsOf(list[i].values));
  // Lot ayrı sütunda; hiçbiri tutmazsa bilinmez
  else if (list.length > 1) pairs(list[0], list[1], [...after(), null]);
  // Hiçbir okunuş yazan pariteye uymuyorsa yanlış okunan paritenin adıdır
  return best ?? (symbol ? dealOf(list, money, lotFirst) : null);
}

/** Bu kadar küçük kâr / zararı komisyon tersine çevirebilir ($) */
const SMALL_MONEY = 5;
/**
 * Yön: Side sütunundaki etiketten; okunmadıysa sonuçtan (`won`: işaret ya da Win / Loss etiketi). Etiketle çelişen tutar kâr / zarar değil,
 * yandaki sütunun sayısıdır: atılır.
 */
function sideOf(line: string, d: Deal, won: number = Math.sign(d.profit ?? 0)): { type: Trade['type']; profit: number | null; named?: boolean } | null {
  const move = Math.sign(d.exit - d.entry);
  const written = /\bbuy\b/i.test(line) ? 'LONG' : /\bsell\b/i.test(line) ? 'SHORT' : null;
  const type = written ?? (!won || !move ? null : move === won ? 'LONG' : 'SHORT');
  if (!type) return null;
  const against = d.profit !== null && Math.abs(d.profit) >= SMALL_MONEY && Math.sign(d.profit) !== (type === 'LONG' ? move : -move);
  return { type, profit: against || (won && Math.sign(d.profit ?? 0) === -won) ? null : d.profit, ...(written ? { named: true } : {}) };
}

/** "Dec 3 ·", "Nov6-", "ct 30", "Dect" → ay ve gün; gün okunamadıysa null */
function monthDay(chunk: string): { month: number; day: number | null } | null {
  const whole = [...chunk.matchAll(new RegExp(MONTHS.join('|'), 'g'))].pop();
  const ends = whole ? null : [...chunk.matchAll(new RegExp(MONTHS.map((m) => m.slice(1)).join('|'), 'g'))].pop();
  const m = whole ?? ends;
  if (!m) return null;
  const month = MONTHS.findIndex((x) => (whole ? x === m[0] : x.slice(1) === m[0])) + 1;
  const d = /^\W?([\dgOlIt]{1,2})(?![\dA-Za-z])/.exec(chunk.slice(m.index! + m[0].length))?.[1];
  const day = d ? Number(d.replace(/g/g, '9').replace(/O/g, '0').replace(/[lIt]/g, '1')) : NaN;
  return { month, day: day >= 1 && day <= 31 ? day : null };
}

/** Tek haneli gün, onlar basamağı kaybolmuş bir gün de olabilir: 1 → 1, 11, 21, 31 */
const daysLike = (d: number) => (d < 10 ? [d, d + 10, d + 20, ...(d < 2 ? [d + 30] : [])] : [d]);

/**
 * Atlas Funded, Trade History. TP / SL hücresi dört satırdır; satırın kendisi ortasında durur, stop bir alttaki satırdadır:
 *   TP · 4,070.5 · "Sell 0.02 4,120.5 4,070.5 … Mar 2 · 15:10:00 UTC Mar 3 · 02:40:00 UTC … +$99.90" · 4,159.5
 * Sol menünün yazıları satırlara karışır; tablo yana kaydırılmışsa parite görünmez.
 */
export function parseAtlas(text: ShotText, now: number = Date.now()): ShotResult {
  const lines = linesOf(text);
  const words = lines.map((l) => l.text);
  const CLOCK = /(\d\d)[:.]?(\d\d)[:.]?(\d\d)\d?\s?UTC/g;
  const rows = words.flatMap((line, i) => {
    const c = [...line.matchAll(CLOCK)].filter((m) => +m[1] < 24 && +m[2] < 60 && +m[3] < 60);
    if (c.length < 2) return [];
    const [o, x] = c;
    const time = (m: RegExpMatchArray) => `${m[1]}:${m[2]}:${m[3]}`;
    const oDate = monthDay(line.slice(0, o.index));
    const cDate = monthDay(line.slice(o.index! + o[0].length, x.index));
    // Tarihten önceki sayılar: lot, giriş, çıkış
    const head = line.slice(0, o.index).replace(/[A-Za-z]{2,4}\W?[\dgOlIt]{0,2}\W*$/, '');
    return [{ i, line, head, tail: line.slice(x.index! + x[0].length), oTime: time(o), cTime: time(x), oDate, cDate }];
  });
  const isRow = new Set(rows.map((r) => r.i));
  // Tablo kapanışa göre yeniden eskiye dizilir: sıraya uymayan gün, onlar basamağı eklenince uyuyorsa düzeltilir
  let last = Infinity;
  const closed = rows.map((r, k) => {
    if (!r.cDate?.day) return { at: null, sure: false };
    const after = rows.slice(k + 1).find((n) => n.cDate?.day);
    const floor = after ? Date.parse(`${stampAt(after.cDate!.month, after.cDate!.day!, after.cTime, now)}Z`) : -Infinity;
    const options = daysLike(r.cDate.day).filter((d) => d <= 31).map((d) => stampAt(r.cDate!.month, d, r.cTime, now));
    const fits = options.find((s) => { const t = Date.parse(`${s}Z`); return t <= last && t >= floor; });
    const at = fits ?? options[0];
    last = Math.min(last, Date.parse(`${at}Z`));
    return { at, sure: !!fits };
  });
  const positions: ShotPosition[] = [];
  const lost: Place[] = [];
  rows.forEach((r, k) => {
    // Hücrenin satırları: üstte TP, altta SL; komşu işlemin satırına geçilmez
    const [above, below] = [[r.i - 1, r.i - 2, r.i - 3], [r.i + 1, r.i + 2, r.i + 3]].map((list) => { const end = list.findIndex((j) => !words[j] || isRow.has(j)); return end < 0 ? list : list.slice(0, end); });
    const place = placeOf(lines[r.i], [...above, ...below].map((j) => lines[j]));
    const symbol = symbolIn(r.head);
    const deal = dealOf(tokens(r.head), moneyAtEnd(r.tail, true), true, symbol);
    const side = deal && sideOf(r.head, deal);
    const { at: closedAt, sure } = closed[k];
    if (!deal || !side || !closedAt) return void lost.push(place);
    const { type } = side;
    // Açılış kapanıştan sonra olamaz: gün okunamadıysa ya da sonraya düşüyorsa kapanışın günü alınır
    const opens = r.oDate?.day ? daysLike(r.oDate.day).filter((d) => d <= 31).map((d) => stampAt(r.oDate!.month, d, r.oTime, now)).filter((s) => s <= closedAt).sort() : [];
    const exact = opens.length > 0 && (r.oDate!.day! >= 10 || opens.length === 1 || Number(opens[opens.length - 1].slice(8, 10)) === r.oDate!.day);
    let openedAt: string | null = opens.length ? opens[opens.length - 1] : `${closedAt.slice(0, 10)}T${r.oTime}`;
    if (openedAt > closedAt) openedAt = null;
    const priceIn = (line: string) => tokens(line).flatMap((t) => t.values).find((v) => near(v, deal.entry));
    let stop: number | null = null;
    for (const j of below) if (/\bTP\b/.test(words[j]) || (stop = priceIn(words[j]) ?? null)) break;
    let target: number | null = null;
    const tp = above.find((j) => /\bTP\b/.test(words[j]));
    if (tp !== undefined) for (let j = tp; j < r.i; j++) if ((target = priceIn(words[j]) ?? null)) break;
    const dir = type === 'LONG' ? 1 : -1;
    if (target && dir * (target - deal.entry) <= 0) target = null;
    positions.push({ zone: 'utc', symbol, ...side, lots: deal.lots, entry: deal.entry, exit: deal.exit, stop, target, openedAt, closedAt, ticket: null, place, ...(sure && exact && openedAt ? {} : { unsure: 'price' as const }) });
  });
  return { positions, lost };
}

/** The5ers Hub, Trades: "EURUSD (Sell) 02.03.27 14:35 02.03.27 16:20 $1.20500 $1.20330 0.5 -$2 $0 +$83". Stop yazmaz */
export function parseHub(text: ShotText, now: number = Date.now()): ShotResult {
  // Küçük yazıda nokta ve iki nokta kaybolabilir: "2412261138". On rakam bir tarih oluyorsa ve yılı uyuyorsa tarihtir
  const DATE = /(?<!\d)(\d\d)[.,]?(\d\d)[.,]?(\d\d)\s?(\d\d):?(\d\d)(?!\d)/g;
  const year = new Date(now).getUTCFullYear() % 100;
  const recent = (m: RegExpMatchArray) => /\D\d\d\D/.test(m[0]) || (year - +m[3] >= 0 && year - +m[3] <= 1);
  const positions: ShotPosition[] = [];
  const lost: Place[] = [];
  for (const { text: line, ...at } of linesOf(text)) {
    const d = [...line.matchAll(DATE)].filter((m) => +m[1] >= 1 && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12 && +m[4] < 24 && +m[5] < 60 && recent(m));
    if (!d.length) continue;
    const stamp = (m: RegExpMatchArray) => `20${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00`;
    const lastDate = d[d.length - 1];
    const tail = line.slice(lastDate.index! + lastDate[0].length);
    const money = moneyAtEnd(tail, false);
    const head = line.slice(0, d[0].index);
    const symbol = symbolIn(head.toUpperCase());
    const deal = dealOf(tokens(tail), money, false, symbol);
    // Status sütunu sonucu ayrıca söyler
    const won = /\bw[il1|]n\b/i.test(tail) ? 1 : /\bl[o0]ss\b/i.test(tail) ? -1 : undefined;
    const side = deal && sideOf(head, deal, won);
    if (d.length < 2 || !deal || !side) { if (money.length || deal) lost.push(placeOf(at)); continue; }
    const [openedAt, closedAt] = [stamp(d[0]), stamp(d[1])];
    positions.push({ zone: 'tr', symbol, ...side, lots: deal.lots, entry: deal.entry, exit: deal.exit, stop: null, target: null, openedAt: openedAt <= closedAt ? openedAt : null, closedAt, ticket: null, place: placeOf(at) });
  }
  return { positions, lost };
}

/** Bir lotun girişten çıkışa dolar karşılığı; hesaplanamayan paritede null. Parite bilinmiyorsa fiyattan anlaşılır */
function grossPerLot(symbol: string, entry: number, exit: number): number | null {
  const name = symbol && (instrumentName(symbol) ?? symbol);
  const is = (re: RegExp, lo: number, hi: number) => (name ? re.test(name) : entry >= lo && entry < hi);
  const move = Math.abs(exit - entry);
  if (is(/^XAUUSD/, 1500, 6000)) return move * 100;
  if (is(/^XAGUSD/, 20, 95)) return move * 5_000;
  if (is(/^(EUR|GBP|AUD|NZD)USD/, 0.5, 2.5)) return move * 100_000;
  if (is(/^USDJPY/, 120, 250)) return (move * 100_000) / exit;
  return null;
}

/** Endekste bir puanın lot başına dolar karşılığı kurumdan kuruma değişir ama hep yuvarlak bir sayıdır */
const POINT_VALUES = [0.1, 1, 2, 5, 10, 20, 25, 50, 100];
const isIndex = (symbol: string) => /^(NAS100|SPX500|US30)$/.test(instrumentName(symbol) ?? '');

/**
 * Okunan sayıların sağlaması: giriş, çıkış ve lottan hesaplanan kâr / zarar ekrandakiyle aynı mı? 2 tutuyor, tek bir rakam yanlış okunsa
 * tutmazdı; 1 akla yatkın ama kanıtlanamıyor (lot görünmüyor, paritenin karşılığı bilinmiyor); 0 tutmuyor.
 */
export function soundness(p: ShotPosition): 0 | 1 | 2 {
  const { profit, zone, entry } = p;
  const web = zone !== 'mt5';
  // Fiyatları ve saatleri gerçek mumlarla eşlendi
  if (zone === 'table' || profit === null) return 1;
  const move = (p.type === 'LONG' ? 1 : -1) * (p.exit - entry);
  if (Math.sign(move) !== Math.sign(profit) && Math.abs(profit) >= SMALL_MONEY) return 0;
  const gross = grossPerLot(p.symbol, entry, p.exit);
  if (gross === null) {
    if (web || !p.lots || !isIndex(p.symbol)) return 1;
    const value = Math.abs(profit) / (Math.abs(move) * p.lots);
    return !Number.isFinite(value) ? 1 : POINT_VALUES.some((v) => Math.abs(value / v - 1) < 0.02) ? 2 : 0;
  }
  // MT5'te komisyon ayrı yazar; Atlas ve The5ers tablolarında kâr / zararın içindedir, gece taşınan işlemin swap'ı da
  const metal = entry > 1500 ? 100 : entry >= 20 && entry < 95 ? 5_000 : 0;
  const fee = !web ? 0 : zone === 'utc' ? 5 : metal ? entry * metal * 0.00002 : 4;
  const nights = web && p.openedAt ? Math.round((Date.parse(p.closedAt.slice(0, 10)) - Date.parse(p.openedAt.slice(0, 10))) / 86_400_000) : 0;
  const perLot = Math.max(1e-6, gross + (profit < 0 ? fee : -fee));
  const paid = Math.abs(profit);
  // Üç platform da kuruşu kuruşuna yazar; gecelik swap'ın tutarı ise bilinmez
  const explains = (lots: number) => Math.abs(perLot * lots - paid) <= 0.06 + lots * nights * (metal ? 40 : 12);
  if (p.lots) return explains(p.lots) ? 2 : 0;
  // Lot görünmüyorsa 0.01'in katı, akla yatkın bir lot kâr / zararı açıklamalı
  const lots = Math.max(0.01, Math.round((paid / perLot) * 100) / 100);
  return lots <= 10 && explains(lots) ? 1 : 0;
}

/**
 * Satır olduğu gibi kaydedilebilir mi? Fiyatla sınandıysa kaynak son sözü söyler; sınanamadıysa (eski işlem, bilinmeyen parite, bağlantı yok)
 * sağlaması tutmalıdır. Web tablolarında yazı küçük olduğundan sağlaması yapılamayan satır da "kontrol et" sayılır.
 */
export function isConsistent(p: ShotPosition): boolean {
  if (p.unsure || p.priced === false) return false;
  const sound = soundness(p);
  // Kâr / zarar yanlış okunmuş olabilir: fiyatları hem okumalar hem gerçek mumlar doğruluyorsa satır sağlamdır
  if (!sound && p.priced && p.agreed) return true;
  return sound > 0 && (sound === 2 || p.priced === true || p.zone === 'mt5' || p.zone === 'table' || (p.profit !== null && grossPerLot(p.symbol, p.entry, p.exit) !== null));
}

/** Bundan büyük R, stopun sonradan girişe yaklaştırıldığını gösterir: ekranda stopun son yeri yazar */
const MAX_R = 12;

/** Sonuç R: hareketin, girişle stop arasındaki mesafeye oranı. Stop yoksa ya da taşınmışsa hesaplanamaz (null) */
export function resultR(p: ShotPosition): number | null {
  if (p.stop === null) return null;
  const dir = p.type === 'LONG' ? 1 : -1;
  const risk = dir * (p.entry - p.stop);
  const r = risk > 0 ? (dir * (p.exit - p.entry)) / risk : null;
  return r !== null && Math.abs(r) <= MAX_R ? r : null;
}
