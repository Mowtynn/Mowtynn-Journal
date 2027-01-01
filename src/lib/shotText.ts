import type { Trade } from '../types';
import { assetByPrice, isDay, linesOf, near, placeOf, priceFits, stampAt, symbolIn, tokens, type Place, type ShotText, type Token } from './shotBasics';
import { grossPerLot, lengthened, SMALL_MONEY, soundness } from './shotMoney';
import { parseDesk, parsePhone, type CutRow, type Mt5Read, type Mt5View, type ShotLeg } from './shotMt5';
import { parseTable, type TableRow } from './shotTable';

/**
 * Ekran görüntüsünden okunan yazı → pozisyonlar. Önce ekranın türü anlaşılır: MT5'in Geçmiş ekranı (telefon ve masaüstü, üç sekmesiyle,
 * shotMt5), Atlas Funded'ın Trade History tablosu (stopla) ve The5ers Hub'ın Trades tablosu (stop yazmaz). Öteki platformların tablosu
 * satır satır alınır, fiyatla eşlenir (shotTable). Grafik görüntüsünde işlem satırı yoktur, boş döner. Ekranın kenarında yarım kalan
 * pozisyon da okunur; eksik alan null kalır. Saf fonksiyonlar.
 */
/** Ekrandaki saatin dilimi: MT5 sunucusu, UTC (Atlas) ya da Türkiye (The5ers, tarayıcının saati); 'table': fiyattan bulundu (`at`) */
export type ShotZone = 'mt5' | 'utc' | 'tr' | 'table';

export interface ShotPosition {
  zone: ShotZone;
  /** Ekranda yazmıyorsa boş: fiyattan bulunur (shotImport) */
  symbol: string;
  /** Platformun yazdığı ad ("EURUSD.r"); yanlış okunup düzeltildiyse yok */
  raw?: string;
  type: 'LONG' | 'SHORT';
  lots: number | null;
  entry: number;
  exit: number;
  /** Kapanıştaki stop ve hedef: platform son hallerini yazar */
  stop: number | null;
  target: number | null;
  /** Emirle verilen ilk stop ve hedef; yalnızca emri de görünüyorsa bilinir (shotLegs). `at`: pozisyondan önce verilmiş emrin anı (types · TradeFill) */
  first?: { stop: number | null; target: number | null; at?: number };
  /** Numarası bu pozisyonunkiyle aynı ama anı, fiyatı ya da lotu çelişen emir: ilk stop ondan alınmadı (shotOpeners) */
  odd?: ShotLeg;
  /** Açılış emri ve satırın ondan önceki hali: emrin kayıtlı başka bir işlemi açtığı anlaşılırsa geri alınır (shotOpeners) */
  opener?: { order: ShotLeg; before: Pick<ShotPosition, 'first' | 'openedAt' | 'ticket'> };
  /** Stopta ya da hedefte kapandığı platformda yazıyor */
  by?: 'sl' | 'tp';
  /** Ekrandaki kâr / zarar: MT5'te fiyat farkının karşılığı, Atlas ve The5ers'ta giderler düşülmüş hali */
  profit: number | null;
  /** Swap ile komisyon ve ücret; ekranda yazmıyorsa ya da okunamadıysa null */
  swap?: number | null;
  fees?: number | null;
  /** Swap'ı ya da komisyonu iki görüntüde başka okundu: hangisinin doğru olduğunu söyleyecek bir şey yoktur, çok olanı yazılıdır */
  disputed?: true;
  /** Ekrandaki saat, "YYYY-MM-DDTHH:mm:ss" */
  openedAt: string | null;
  closedAt: string;
  ticket: string | null;
  /** Görüntüdeki yeri: okumalar buna göre eşlenir, kontrol edilecek satır buradan gösterilir */
  place: Place;
  /** iPhone'da açılan ayrıntı kutusu: listedeki bir satırın kendisidir */
  box?: true;
  /** Göründüğü görüntülerin sırası */
  shots?: number[];
  /** Birden çok kapanışı görünüyorsa tek tek kapanışları, her biri kendi satırı gibi (shotParts) */
  parts?: readonly ShotPosition[];
  /** `parts` kapanışlarının hepsidir: İşlemler'den kuruldu (shotLegs) ya da bütünü de görünüyor */
  complete?: true;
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
  /** MT5'in hangi sekmesi */
  view?: Mt5View;
  /** MT5'in İşlemler ve Emirler satırları: pozisyonlar bunlardan kurulur, tek başlarına kayıt olmazlar */
  legs?: ShotLeg[];
  /** Henüz kapanmamış pozisyonlar */
  open?: Place[];
  /** Ekranın kenarında ya da bir çubuğun altında rakamları kesik satırlar: okunur ama güvenilmez, listeye girmez */
  cut?: CutRow[];
  /** Tanınmayan platformun tablosu: her okumanın satırları, fiyatla eşlenmeyi bekler */
  tables?: TableRow[][];
  /** Yalnızca bir satırın çevresi yakından okundu; oylamadan sonra kalmaz */
  near?: true;
}

const found = ({ view, positions, legs, open, lost, cut }: Mt5Read): ShotResult => ({ positions, lost, view: view!, ...(legs.length ? { legs } : {}), ...(open.length ? { open } : {}), ...(cut.length ? { cut } : {}) });

/**
 * Görüntüdeki işlemler; hangi ekran olduğu yazının biçiminden anlaşılır. `now`: yılı yazmayan tarihler (Atlas) için. `view`: MT5'in hangi
 * sekmesi olduğu biliniyorsa
 */
export function parseShot(read: ShotText, now: number = Date.now(), view: Mt5View | null = null): ShotResult {
  const desk = parseDesk(read);
  if (desk.positions.length || desk.legs.length || desk.cut.length) return found(desk);
  const phone = parsePhone(read, view);
  if (phone.positions.length || phone.legs.length || phone.cut.length) return found(phone);
  // Öteki platformlarda satır tablodadır: resmin kenarına değen satır alınmaz, okunamamış sayılır
  const lines = linesOf(read);
  const text = lines.filter((l) => !l.edge);
  const halves = lines.filter((l) => l.edge && symbolIn(l.text.toUpperCase()) && (l.text.match(/\d[.,]\d/g)?.length ?? 0) > 1).map((l) => placeOf(l));
  const atlas = parseAtlas(text, now);
  if (atlas.positions.length) return { ...atlas, lost: [...atlas.lost, ...halves] };
  const hub = parseHub(text, now);
  if (hub.positions.length) return { ...hub, lost: [...hub.lost, ...halves] };
  const { rows, lost } = parseTable(text, now);
  // MT5'in İşlem sekmesi: yalnızca açık pozisyonlar
  if (!rows.length && phone.open.length) return found(phone);
  return rows.length ? { positions: [], lost: [...lost, ...halves], tables: [rows] } : { positions: [], lost: [phone.lost, desk.lost, hub.lost, lost].sort((a, b) => b.length - a.length)[0] };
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

/**
 * Kâr / zarardan önceki gider sütunları: Atlas'ta komisyon, ücret ve swap, The5ers'ta ücret ve swap. Yalnızca fiyat farkıyla birlikte kâr /
 * zararı kuruşu kuruşuna veriyorsa yazılır: "$0" bazen "50" okunur. Sonu düşmüş fiyat ("160.77", 160.777) da bu hesapla tamamlanır
 */
function withCosts(p: ShotPosition, tail: string, columns: 2 | 3): ShotPosition {
  const list = [...tail.matchAll(/([-–—]\s?)?[$§S]?\s?(\d[\d,]*(?:\.\d{1,2})?)(?![\d.])/g)].map((m) => (m[1] ? -1 : 1) * Number(m[2].replace(/,/g, '')));
  const paid = list.slice(-1 - columns, -1);
  if (paid.length < columns) return p;
  const read = { ...p, swap: paid[columns - 1], fees: -paid.slice(0, -1).reduce((s, v) => s + Math.abs(v), 0) || 0 };
  return soundness(read) === 3 ? read : lengthened(read) ?? p;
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
    const after = rows.slice(k + 1).flatMap((n) => (n.cDate?.day ? stampAt(n.cDate.month, n.cDate.day, n.cTime, now) : [])).find(isDay);
    const floor = after ? Date.parse(`${after}Z`) : -Infinity;
    const options = daysLike(r.cDate.day).map((d) => stampAt(r.cDate!.month, d, r.cTime, now)).filter(isDay);
    if (!options.length) return { at: null, sure: false };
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
    const opens = r.oDate?.day ? daysLike(r.oDate.day).map((d) => stampAt(r.oDate!.month, d, r.oTime, now)).filter((s) => isDay(s) && s <= closedAt).sort() : [];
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
    positions.push(withCosts({ zone: 'utc', symbol, ...side, lots: deal.lots, entry: deal.entry, exit: deal.exit, stop, target, openedAt, closedAt, ticket: null, place, ...(sure && exact && openedAt ? {} : { unsure: 'price' as const }) }, r.tail, 3));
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
    const d = [...line.matchAll(DATE)].filter((m) => isDay(`20${m[3]}-${m[2]}-${m[1]}`) && +m[4] < 24 && +m[5] < 60 && recent(m));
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
    positions.push(withCosts({ zone: 'tr', symbol, ...side, lots: deal.lots, entry: deal.entry, exit: deal.exit, stop: null, target: null, openedAt: openedAt <= closedAt ? openedAt : null, closedAt, ticket: null, place: placeOf(at) }, tail.replace(/[^\d]*(?:w[il1|]n|l[o0]ss).*$/i, ''), 2));
  }
  return { positions, lost };
}
