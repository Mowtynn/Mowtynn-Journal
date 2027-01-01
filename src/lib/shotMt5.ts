import { isDay, linesOf, near, placeOf, priceFits, symbolFrom, symbolIn, type Place, type ShotLine, type ShotText } from './shotBasics';
import { grossPerLot } from './shotMoney';
import type { ShotPosition } from './shotText';

/**
 * MT5 (ve MT4) Geçmiş ekranı: Pozisyonlar, İşlemler ve Emirler; Android, iPhone ve masaüstü, Türkçe ve İngilizce. Telefonda her satır bir
 * blok, sayılar uydurma:
 *
 *   Pozisyonlar                                        İşlemler                                    Emirler
 *   EURUSD, sell 1.00        2027.03.02 16:20:00       EURUSD, buy, out     2027.03.02 16:20:00    EURUSD, sell limit   2027.03.02 15:10:00
 *   1.20500 → 1.20560                    -60.00        1.00 at 1.20560                   -60.00    1.00 / 1.00 at 1.20500            FILLED
 *   #10000001   Açılış:      2027.03.02 15:10:00       [sl 1.20560]                                2027.03.02 14:55:00
 *   S/L:  1.20560   Swap:                   0.00       Deal  10000051   Swap:           0.00       S / L:   1.20560
 *   T/P:  1.20320   Komisyon:              -5.00       Order 10000050   Charges:       -2.50       T / P:   1.20320             #10000001
 *
 * Piyasa emri fiyat yerine "at market" yazar; emrin numarası tek başına, borsa kimliği ("ID:") S/L'nin yanında, yorum en altta olabilir. Türkçe
 * İşlemler gidere "Masraflar" der. İşlemin altında "Pozisyon:" numarası da yazar: giriş ile çıkışta aynıdır.
 * iPhone'da kâr / zarar ilk satırda, saat ikinci satırdadır; dokununca açılan kutuda iki saat yan yanadır. Kısmen kapanmış pozisyonun lotu
 * "0.40 / 1.00" yazar. İşlem ve emir pozisyon değildir, onun parçasıdır (`ShotLeg`); pozisyon onlardan kurulur (shotLegs). Yeni satır
 * yaratmayanlar (bakiye, kredi, düzeltme) paritesi ve yönü olmadığı için alınmaz. Saf fonksiyonlar.
 */
export type Mt5View = 'positions' | 'deals' | 'orders';

export interface ShotLeg {
  view: 'deals' | 'orders';
  symbol: string;
  raw?: string;
  side: 'buy' | 'sell';
  /** İşlemin pozisyona göre yönü; `flip` ters dönüş. Emirde null */
  dir: 'in' | 'out' | 'flip' | null;
  /** Gerçekleşen lot; iptal edilen, reddedilen ve bekleyen emirde 0 */
  lots: number | null;
  /** Yalnızca piyasa emrinde yazmaz ("at market"): null */
  price: number | null;
  /** Ekrandaki saat, "YYYY-MM-DDTHH:mm:ss" */
  at: string;
  profit: number | null;
  /** Swap ile komisyon ve ücret; satırın ayrıntısı kapalıysa ya da okunamadıysa null */
  swap: number | null;
  fees: number | null;
  /** Emirle verilen stop ve hedef. Yazmıyorsa null: pozisyon açıldıktan sonra eklenmiş olabilir */
  stop: number | null;
  target: number | null;
  /** İşlem ya da emir numarası; işlemde bağlı olduğu emir ayrıca */
  id: string | null;
  order: string | null;
  /** İşlemin ait olduğu pozisyon: onu açan emrin numarası. Ayrıntısı kapalıysa ya da platform yazmıyorsa null */
  position?: string | null;
  /** Yorumda yazan kapanış nedeni ve değen seviye: "[sl 1.20560]" */
  by: 'sl' | 'tp' | null;
  level: number | null;
  /** Göründüğü görüntülerin sırası (shotLegs) */
  shots?: number[];
  place: Place;
  /** iPhone'da açılan ayrıntı kutusu: listedeki bir satırın kendisidir */
  box?: true;
  /** Okumalar ayrı söyledi */
  unsure?: true;
}

/** Rakamları kesik satırdan okunabilenler: tamamı başka görüntüde varsa oradan tanınır. Paritesi ve yönü okunamadıysa boş */
export interface CutRow { place: Place; view: Mt5View; symbol: string; buy: boolean | null; at: string[]; prices: number[] }
export const cutRow = (r: ShotPosition | ShotLeg): CutRow => ('entry' in r
  ? { place: r.place, view: 'positions', symbol: r.symbol, buy: r.type === 'LONG', at: [r.closedAt, ...(r.openedAt ? [r.openedAt] : [])], prices: [r.entry, r.exit] }
  : { place: r.place, view: r.view, symbol: r.symbol, buy: r.side === 'buy', at: [r.at], prices: r.price === null ? [] : [r.price] });
export interface Mt5Read { view: Mt5View | null; positions: ShotPosition[]; legs: ShotLeg[]; /** Kapanmamış pozisyonlar */ open: Place[]; lost: Place[]; cut: CutRow[] }

/**
 * Kesik satır: liste kaydırılınca ilk ya da son satırın bir parçası çubuğun altında kalır, birkaç piksel eksik rakam başka bir rakam gibi
 * okunur ("3" yerine "2"). Tam satırların sayıları aynı boydadır (en çok %4, başlıkta %9 oynar): `peers`'tekilerden kısası kesiktir. Az
 * satırda olağan boy bilinmez
 */
const SHORTEST = { head: 0.9, price: 0.92 };
function clipped(l: ShotLine, peers: readonly ShotLine[], part: keyof typeof SHORTEST): boolean {
  const list = peers.flatMap((x) => x.digits ?? []).sort((a, b) => a - b);
  return !!l.edge || (!!l.digits && list.length >= 3 && l.digits < SHORTEST[part] * list[list.length >> 1]);
}

/** Binlik boşluklu ondalık sayı: "4 120.50", "1.20500". Virgül de ondalık sayılır */
const NUM = String.raw`\d+(?: \d{3})*[.,]\d+`;
/** Lot: en çok iki ondalık, iPhone'da ondalıksız da yazar */
const LOT = String.raw`\d{1,4}(?:[.,]\d{1,2})?(?![\d.,])`;
const STAMP = /(20\d\d)[.,\s-]{0,2}(\d\d)[.,\s-]{0,2}(\d\d)\s*(\d\d)\s?[:.;°'"*]?\s?(\d\d)(?:\s?[:.;°'"*]\s?(\d\d)|(\d\d))?(?!\d)/g;
/** Parite, yön ve satırın kalanı */
const HEAD = /(?:^|[^A-Za-z0-9.])([A-Za-z][A-Za-z0-9#._]{2,14})[,.;:]?\s+(b[uv][yv]|se[l1I|!]{2})(?![A-Za-z0-9])[,.;:]?\s*(.*)$/i;
const DIR = /^(in\s?[/|\\]\s?out|out\s?by|in|out|giri[sş]\s?[/|\\]\s?[cç][iı]k[iı][sş]|giri[sş]|[cç][iı]k[iı][sş])(?![A-Za-z])/i;
const PENDING = /^(?:stop\s?limit|limit|stop)(?![A-Za-z])/i;
/** Durum yazısının yalın hali: küçük harf, Türkçe harfler işaretsiz ("İPTAL EDİLDİ" → "iptal edildi", "Süresi" → "suresi") */
const plain = (text: string): string => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i');
/**
 * Emrin durumu, yalın yazıda; ilk tutan geçerlidir. `undone`: iptal edildi, süresi doldu ya da hâlâ bekliyor. Okuyucu Türkçe harfleri benzerleriyle
 * yazar ("lptal", "Siiresi", "GERGEKLESTI"), kelimenin içinde bir iki harf de yanlış okunabilir. "Doldu" tek başına gerçekleşti de demektir
 */
const STATES = [['refused', /\b(?:reje|redded)/], ['undone', /\b(?:canc\w*d\b|\w?ptal|exp\w*d\b|s\w{1,4}res|placed\b)/], ['part', /\b(?:partial|kism)/], ['filled', /\b(?:fil+ed\b|ger[cg]ekles)/]] as const;
const stateOf = (text: string): (typeof STATES)[number][0] | null => { const t = plain(text); return STATES.find(([, re]) => re.test(t))?.[0] ?? null; };
/**
 * Emrin gerçekleşen lotu: istenen ile gerçekleşen yan yana yazar ("1.00 / 0.40"). Gerçekleşmediği yazan emrin lotları eşitse ya da istenen
 * görünmüyorsa gerçekleştiğinin kanıtı yoktur, 0'dır; iptalden önce bir kısmı gerçekleşmiş olabilir. Tek lot yazıyorsa (`done` null) onu durumu söyler
 */
function doneLots(asked: number, done: number | null, text: string): number {
  const state = stateOf(text);
  if (done === null) return state === 'filled' ? asked : 0;
  return state === 'refused' || !asked || (state === 'undone' && done >= asked) ? 0 : done;
}
const LOTS = new RegExp(String.raw`^(${LOT})(?:\s*[/|]\s*(${LOT}))?`);
const TICKET = /#\s?(\d{5,19})/;
/** Sonuna kadar okunmuş numara: ortasındaki hanesi okunamamış olan ("10000/01", "1000000 1") eksiktir, alınmaz */
const NUMBER = String.raw`(\d{5,19})(?!\S?\d|\s\d{1,4}(?![\d.:]))`;
const numbered = (lines: readonly string[], label: RegExp): string | null => lines.map((l) => new RegExp(`${label.source}\\s*${NUMBER}`, 'i').exec(l)?.[1]).find(Boolean) ?? null;
/**
 * MT5 para işareti yazmaz: sayının içindeki "§", "$" ve başındaki "S" okunamamış bir rakamdır ("-522.00" → "-§22.00", "1.10550" → "1.10§50").
 * Böyle sayının rakamlarının hepsi örtülür: kalanı başka bir sayı gibi okunmaz, satır yakından okunur. "S1L:" bir etikettir, örtülmez
 */
const TORN = '¤';
const veiled = (text: string): string => text.replace(/(?<!\S)(?:\S*[§$]\S*|[+\-–—]?S\d[\d.,]*(?!\S))/g, (w) => (/\d/.test(w) ? w.replace(/[§$\d]/g, TORN) : w));
const torn = (text: string): boolean => text.includes(TORN);
/** Parite adındaki "@" okunamamış bir harf ya da rakamdır: "US10@cash", "EUR@SD.r"; "NAS10@buy" iki kelimedir. "1.00@1.20560" lot ve fiyattır */
const whole = (text: string): string => text.replace(/(?<=\b[A-Za-z][\w.]*)@(?=\s?(?:buy|sell)\b)/gi, '0 ').replace(/(?<=\b[A-Za-z][\w.]*)@(?=[\w.])/g, '0');
const LABEL = /S\s?[/|\\lI1f(]?\s?L[il1|]?\s*[:;.]|T\s?[/|\\lI1f(]?\s?P\s*[:;.]|\bSwap\b|Komisyon|Commission|Charges|Masra\w*/i;

const num = (s: string): number => Number(s.replace(/ /g, '').replace(',', '.'));
const positive = (s: string | undefined): number | null => {
  const v = s ? num(s) : NaN;
  return v > 0 ? v : null;
};
const decimals = (s: string): number => /[.,](\d+)$/.exec(s)?.[1].length ?? 0;
/** Fiyat en çok beş ondalıkla yazılır; fazlası ekranın kenarında yarım kalmış satırdır */
const quote = (s: string | undefined): number | null => (s && decimals(s) > 5 ? null : positive(s));

/** Yazıdaki tarihler. Saniyesi yazmayan an ":00" biter: sıra hesabında dakikası bilinen an sayılır (lib/dayOrder) */
export function stampsOf(line: string): string[] {
  return [...line.matchAll(STAMP)].flatMap(([, y, mo, d, h, mi, a, b]) => {
    const s = a ?? b ?? '00';
    return !isDay(`${y}-${mo}-${d}`) || +h > 23 || +mi > 59 || +s > 59 ? [] : [`${y}-${mo}-${d}T${h}:${mi}:${s}`];
  });
}
/** Tarihe benzeyen ama takvimde olmayan yazı var mı: saati okunamamıştır, yok değildir */
const misdated = (lines: readonly string[]): boolean => lines.some((l) => [...l.matchAll(STAMP)].length > stampsOf(l).length);
const timeless = (line: string): string => line.replace(STAMP, ' ').replace(/#\s?\d{5,19}/g, ' ');

/** Satırdaki ondalıklı sayılar, varsa önündeki eksiyle. Ok yazı olarak farklı okunabilir (→, —, =), yalnızca sayılara bakılır */
const amounts = (line: string) => [...line.matchAll(new RegExp(String.raw`([-–—]\s?)?(${NUM})`, 'g'))].map((m) => ({ text: m[2], value: num(m[2]), signed: (m[1] ? -1 : 1) * num(m[2]) }));
/** İki fiyat: aynı paritenin olabilecek ve aynı basamakla yazılmış iki sayı */
const pairIn = (line: string, strict: boolean) => {
  const [a, b, ...rest] = amounts(line);
  return a && b && decimals(a.text) <= 5 && decimals(b.text) <= 5 && a.value > 0 && b.value > 0 && near(a.value, b.value) && (!strict || decimals(a.text) === decimals(b.text)) ? { a: a.value, b: b.value, rest } : null;
};
const FILLED = new RegExp(String.raw`(?:^|[^\d.,])(${LOT})\s*[/|]\s*(${LOT})\D{1,7}?(${NUM})`);
/** Piyasa emrinin lotu: "0.05 / 0.05 at market". Kelimenin bir iki harfi yanlış okunabilir */
const WORD = String.raw`[a-z]{0,2}ark[a-z]{0,2}|piyas`;
const MARKET = new RegExp(String.raw`(?:^|[^\d.,])(${LOT})\s*[/|]\s*(${LOT})\W*(?:[a-z@]{1,2}\s*)?(?:${WORD})`, 'i');
const ordered = (line: string): boolean => FILLED.test(line) || MARKET.test(line);
const DEALT = new RegExp(String.raw`(?:^|[^\d.,])(${LOT})\D{1,7}?(${NUM})(.*)$`);
/** Fiyatın sonuna kadar okunamamış rakam varsa lot ya da fiyat eksiktir: "§4 769.7" 769.7 değildir */
const legible = (re: RegExp, line: string): RegExpExecArray | null => {
  const m = re.exec(line);
  return m && torn(line.slice(0, line.indexOf(m[re === DEALT ? 2 : 3], m.index))) ? null : m;
};

/** "S/L: 1.20560 Swap: 0.00": etiketin hemen ardındaki sayı. Stop yoksa ("S/L: Swap: 0.00") yandaki sayı alınmaz */
const labelled = (line: string, label: RegExp): number | null => positive(new RegExp(`${label.source}\\s*[:;.]?\\s*(${NUM})`, 'i').exec(line)?.[1]);
const [SL, TP] = [/S\s?[/|\\lI1f(]?\s?L[il1|]?/, /T\s?[/|\\lI1f(]?\s?P/];
/** Etiketin yanındaki tutar: çizgi "yok" demektir (0), silik çizgi tırnak gibi okunabilir. Okunamıyorsa ya da etiket görünmüyorsa null */
function money(lines: readonly string[], label: RegExp): number | null {
  for (const l of lines) {
    const m = new RegExp(`${label.source}\\s*[:;.]?\\s*(.*)$`, 'i').exec(l);
    if (!m) continue;
    const v = new RegExp(String.raw`^([-–—~_“”"'«]?)\s?(${NUM})`).exec(m[1]);
    return v ? (v[1] ? -1 : 1) * num(v[2]) : /^[^A-Za-z0-9]{0,3}$/.test(m[1].trim()) ? 0 : null;
  }
  return null;
}
/** Komisyon ve ücret hep giderdir: eksisi okunamasa da eksidir. Ücret satırı yalnızca iPhone'da vardır */
function feesIn(lines: readonly string[]): number | null {
  const [fees, extra] = [money(lines, /(?:Komisyon|Com+is+ion|Charges|Masra\w*)/), money(lines, /(?:\bFee|[UÜ]cret)/)];
  return fees === null ? null : -(Math.abs(fees) + Math.abs(extra ?? 0)) || 0;
}
/** Yorumdaki "[sl 1.20560]" stop etiketi sanılmasın */
const uncommented = (l: string): string => l.replace(/[[({|]?\s?\b(?:s[l1I|]|tp)\s+\d.*$/, '');
/** Etiketi okunamayan seviye ("Sik: 1.20560"): kısa bir yazı ve sayı */
const NAMELESS = new RegExp(String.raw`^\W*[A-Za-z/|]{1,3}\W{0,3}(?:[A-Za-z]{1,2})?\s?[:;.]?\s+(${NUM})`);
/** Girişten bu kadar (oran) uzak seviye yanlış okunmuştur ("92.602", 52.515) */
export const FAR_LEVEL = 0.2;
/** Stop ve hedef alt alta yazılır: birinin etiketi okunamadıysa yeri ötekinden bellidir. Girişi yazmayan emrinki pozisyonla eşlenince sınanır */
function levelsIn(lines: readonly string[], entry: number | null): Pick<ShotLeg, 'stop' | 'target'> {
  const clean = lines.map(uncommented);
  const level = (v: number | null | undefined) => (v && (entry === null || Math.abs(v / entry - 1) < FAR_LEVEL) ? v : null);
  const [sl, tp] = [SL, TP].map((re) => clean.findIndex((l) => new RegExp(`${re.source}\\s*[:;.]`).test(l)));
  const nameless = (i: number) => level(positive(NAMELESS.exec(clean[i] ?? '')?.[1]));
  return {
    stop: sl < 0 && tp > 0 ? nameless(tp - 1) : level(clean.map((l) => labelled(l, SL)).find((v) => v !== null)),
    target: tp < 0 && sl >= 0 ? nameless(sl + 1) : level(clean.map((l) => labelled(l, TP)).find((v) => v !== null)),
  };
}
const reasonIn = (lines: readonly string[]): Pick<ShotLeg, 'by' | 'level'> => {
  const m = lines.map((l) => new RegExp(String.raw`[[({|]\s?(s[l1I|]|tp)\s+(${NUM})`, 'i').exec(l)).find(Boolean);
  return m ? { by: /^t/i.test(m[1]) ? 'tp' : 'sl', level: positive(m[2]) } : { by: null, level: null };
};
/** "1 at 4 204.12": lotun başı okunamadıysa binlik lot sanılır ("4", 204.12). Paritenin olamayacak fiyat binliğiyle birleşir, lotu bilinmez */
function dealt(symbol: string, m: RegExpExecArray | null | undefined): [number | null, number | null] {
  const [lots, price] = [positive(m?.[1]), quote(m?.[2])];
  const joined = m && quote(`${m[1]} ${m[2]}`);
  return price && joined && !priceFits(symbolFrom(symbol, joined), price) && priceFits(symbolFrom(symbol, joined), joined) ? [null, joined] : [lots, price];
}
/** Paritenin adı ve platformdaki yazılışı */
const nameOf = (text: string, price: number): Pick<ShotLeg, 'symbol' | 'raw'> => {
  const raw = text.replace(/[._]+$/, '').replace(/\.{2,}/g, '.');
  const symbol = symbolFrom(raw, price);
  return { symbol, ...(raw.toUpperCase() === symbol ? { raw } : {}) };
};
/**
 * iPhone'da lot ile kâr / zarar yan yanadır: "buy 1   602.20" binlik gibi okunur ve yazının rengi işaret olarak lota konur ("+1 602.20").
 * 1 lot 602.20 mi, lotu okunamamış 1602.20 mi olduğunu fiyat farkı söyler
 */
function glued(rest: string, symbol: string, { a, b }: { a: number; b: number }): { lots: number; profit: number } | null {
  const m = /^([+\-–—])\s?(\d{1,3}) (\d{3}[.,]\d\d)$/.exec(rest);
  if (!m) return null;
  const [lots, paid] = [num(m[2]), num(m[3])];
  const gross = grossPerLot(symbolFrom(symbol, a), a, b);
  return gross === null || Math.abs(gross * lots - paid) <= 0.06 + lots * 0.6 ? { lots, profit: m[1] === '+' ? paid : -paid } : null;
}
const dirOf = (word: string): ShotLeg['dir'] => (/[/|\\]/.test(word) ? 'flip' : /^(?:out|[cç])/i.test(word) ? 'out' : 'in');

/** Bakiye satırı ve listenin altındaki (iPhone) ya da üstündeki (Android) özet: işlem değildir, üstündeki işlemin ayrıntısı da değildir */
const SUMMARY = /^\W*(?:Deposit|Yat[iı]r[iı]lan|Withdrawal|[CÇ]ekilen|Profit|Kar|Balance|Bakiye|Credit|Kredi|Correction|D[uü]zeltme|Fil+ed|Cancel+ed|Total|Toplam)\b(?!.*(?:S\/L|T\/P))/i;

/** Başlığı okunamayan açılmış kutu ("G?U buv #10000001"): numarası üstündeki satırın değildir. "close #… by #…" ise işlemin yorumudur */
const isBoxTop = (text: string): boolean =>
  /^\W*[A-Za-z]\S{2,14}\s+\S*[A-Za-z]{2}[^#]*#\s?\d{5,19}\W*$/.test(text) && !LABEL.test(text) && !HEAD.test(text) && !/\b(?:close[ds]?|partial|split|hedge|from|to|by)\b/i.test(text);

interface Block { head: RegExpExecArray; line: ShotLine; body: ShotLine[]; /** iPhone'da açılan kutu (`boxAt`) */ box: boolean }

/**
 * iPhone'da dokunulan satırın kutusu listenin üstüne açılır, satırın kendisi altta durur: ikinci bir işlem değildir. Numarası başlıktadır, iki
 * saati yan yanadır, stop ve gider etiketleri vardır; listedeki satırda bunların hiçbiri yoktur. Biri okunamasa öteki yeter. Android etiketleri
 * listede de gösterir ama saati başlığa yazar
 */
const boxAt = (head: string, own: readonly ShotLine[]): boolean => TICKET.test(head) || own.some((l) => stampsOf(l.text).length > 1) || (!stampsOf(head).length && own.some((l) => LABEL.test(l.text)));

function blocksOf(lines: readonly ShotLine[]): Block[] {
  const heads = lines.flatMap((l, i) => { const m = HEAD.exec(l.text); return m ? [{ i, m }] : []; });
  return heads.map(({ i, m }, k) => {
    const body = lines.slice(i + 1, Math.min(heads[k + 1]?.i ?? lines.length, i + 9));
    const end = body.findIndex((l) => SUMMARY.test(l.text) || isBoxTop(l.text));
    const own = end < 0 ? body : body.slice(0, end);
    return { head: m, line: lines[i], body: own, box: boxAt(lines[i].text, own) };
  });
}

/** Hangi sekme: işlemde yön ("in", "out"), emirde "1.00 / 1.00" ya da emrin türü ve durumu, pozisyonda başlıkta lot yazar */
function viewOf(blocks: readonly Block[]): Mt5View | null {
  const votes = { deals: 0, orders: 0, positions: 0 };
  for (const { head, body } of blocks) {
    const [rest, next] = [timeless(head[3]).trim(), timeless(body[0]?.text ?? '')];
    if (DIR.test(rest)) votes.deals++;
    else if (PENDING.test(rest) || ordered(next) || !!stateOf(rest) || !!stateOf(next)) votes.orders++;
    // Lotu başlıkta yalnızca pozisyon yazar
    else if (LOTS.test(rest) || body.slice(0, 3).some((l) => pairIn(timeless(l.text), true))) votes.positions++;
  }
  const [[view, n]] = (Object.entries(votes) as [Mt5View, number][]).sort((a, b) => b[1] - a[1]);
  return n ? view : null;
}

/** Fiyatların yazdığı satır: başlığın hemen altındadır */
const HAS_PRICE: Record<Mt5View, (line: string) => boolean> = {
  positions: (l) => !LABEL.test(l) && !!pairIn(timeless(l), false),
  deals: (l) => DEALT.test(timeless(l)),
  orders: (l) => ordered(timeless(l)),
};
const priceLine = ({ body }: Block, view: Mt5View): number => body.slice(0, view === 'positions' ? 3 : 2).findIndex((l) => HAS_PRICE[view](l.text));

/** Fiyat satırının puntosu: Android'de işlemin girişi ile çıkışı ayrı yazılır */
const fontOf = ({ head }: Block, view: Mt5View): string => (view === 'deals' ? dirOf(DIR.exec(timeless(head[3]).trim())?.[1] ?? '') ?? '' : '');

/** Telefon ekranının satırları. `view`: hangi sekme olduğu önceki okumalardan biliniyorsa (tek satır yakından okunurken) */
export function parsePhone(text: ShotText, view: Mt5View | null = null): Mt5Read {
  const lines = linesOf(text).map((l) => ({ ...l, text: veiled(whole(l.text)) }));
  // İki tarihli ve yönlü satır masaüstü tablosudur
  const blocks = blocksOf(lines).filter(({ line, head }) => stampsOf(line.text).length < 2 && !stampsOf(line.text.slice(0, line.text.indexOf(head[1]))).length);
  const seen = view ?? viewOf(blocks);
  /** Kapanış saati olmayanlar: geçmişte saati okunamamış satır, İşlem sekmesinde açık pozisyon */
  const running: Place[] = [];
  const out: Mt5Read = { view: seen, positions: [], legs: [], open: [], lost: [], cut: [] };
  if (!seen) return out;
  const listed = blocks.filter((b) => !b.box);
  /** Listenin kenarındaki ya da açılan kutunun yanındaki satırın rakamları kesik mi */
  const half = (b: Block, k: number): boolean => {
    if (b.box || (k > 0 && k < blocks.length - 1 && !blocks[k - 1].box && !blocks[k + 1].box)) return false;
    const price = b.body[priceLine(b, seen)];
    return clipped(b.line, listed.map((x) => x.line), 'head') || (!!price && clipped(price, listed.filter((x) => fontOf(x, seen) === fontOf(b, seen)).flatMap((x) => x.body[priceLine(x, seen)] ?? []), 'price'));
  };
  blocks.forEach((b, k) => {
    const { head, line, body } = b;
    const place = placeOf(line, body);
    const last = k === blocks.length - 1;
    // Açılan kutunun altında kalan satır: yarısı görünür, okunamamış sayılmaz
    const hidden = !!blocks[k + 1]?.box || !!blocks[k - 1]?.box;
    const own = body.map((l) => l.text);
    const rest = timeless(head[3]).trim();
    const side = /^b/i.test(head[2]) ? 'buy' : 'sell';
    const stampLine = [line.text, ...own.slice(0, 2)].map(stampsOf);
    const priceAt = priceLine(b, seen);
    /** Başlığında, fiyatlarının yanında ya da etiketli sayılarında okunamamış rakam var */
    const worn = torn(line.text) || own.some((l, i) => torn(l) && (i === priceAt || LABEL.test(l)));
    /** Rakamı kesik satır okunmuş görünse de güvenilmez */
    const put = <T extends ShotPosition | ShotLeg>(row: T, to: T[]) => void (half(b, k) ? out.cut.push(cutRow(row)) : to.push(row));
    const fail = () => { if (!hidden && (!last || own.some((l) => TICKET.test(l) || LABEL.test(l)))) out.lost.push(place); };

    if (seen === 'positions') {
      const [, lots, of] = LOTS.exec(rest) ?? [];
      const pair = priceAt < 0 ? null : pairIn(timeless(own[priceAt]), false);
      if (!pair) return fail();
      const both = own.map(stampsOf).find((s) => s.length > 1);
      const closedAt = both?.[1] ?? stampLine[0][0] ?? stampsOf(own[priceAt])[0];
      // Bir kısmı hâlâ açık olan pozisyon tamamlanmamıştır
      if (of && num(of) > num(lots)) return void out.open.push(place);
      if (!closedAt) return misdated([line.text, ...own]) ? fail() : void (hidden || running.push(place));
      const details = own.slice(priceAt + 1).map(uncommented);
      const one = pair.rest.length ? null : glued(rest, head[1], pair);
      // Kâr / zarar Android'de fiyatların yanında, iPhone'da başlıktadır; sıfırsa iPhone hiç yazmaz
      const tail = pair.rest[0] ?? amounts(lots ? rest.slice(rest.indexOf(of ?? lots) + (of ?? lots).length) : /[+\-–—]\s?\d/.exec(rest) ? rest.slice(rest.search(/[+\-–—]\s?\d/)) : '')[0];
      return put<ShotPosition>({
        zone: 'mt5', ...nameOf(head[1], pair.a), type: side === 'buy' ? 'LONG' : 'SHORT', lots: one?.lots ?? positive(lots), entry: pair.a, exit: pair.b,
        ...levelsIn(details, pair.a),
        profit: one ? one.profit : tail ? tail.signed : pair.a === pair.b ? 0 : null,
        swap: money(details, /Swap/),
        fees: feesIn(details),
        openedAt: both?.[0] ?? details.flatMap(stampsOf)[0] ?? null,
        closedAt,
        ticket: numbered([line.text, ...details], /#/),
        place,
        ...(b.box ? { box: true as const } : {}),
        ...(worn ? { unsure: 'look' as const } : {}),
      }, out.positions);
    }

    const at = [...stampLine, ...own.slice(2).map(stampsOf)].flat()[0];
    const base = { side, place, stop: null, target: null, profit: null, swap: null, fees: null, order: null, ...reasonIn(own), ...(b.box ? { box: true as const } : {}), ...(worn ? { unsure: true as const } : {}) } as const;
    if (seen === 'deals') {
      const dir = DIR.exec(rest)?.[1];
      const m = legible(DEALT, timeless(own[priceAt] ?? ''));
      const [lots, price] = dealt(head[1], m);
      if (!dir || !m || !price || !at) return fail();
      const tail = amounts(m[3])[0] ?? amounts(rest.slice(dir.length))[0];
      return put<ShotLeg>({ ...base, view: 'deals', ...nameOf(head[1], price), dir: dirOf(dir), lots, price, at, profit: tail?.signed ?? null, swap: money(own, /Swap/), fees: feesIn(own), id: numbered(own, /(?:\bDeal|[iıl1I]slem)\s*[:;.]?/) ?? numbered([line.text], /#/), order: numbered(own, /(?:\bOrder|\bEmir)\s*[:;.]?/), position: numbered(own, /\bPo[sz]\w{2,4}on\s*[:;.]?/) }, out.legs);
    }
    const text = timeless(own[priceAt] ?? '');
    const market = MARKET.exec(text);
    const m = market ?? legible(FILLED, text);
    const price = market ? null : quote(m?.[3]);
    if (!m || !at || (!market && !price)) return fail();
    const levels = levelsIn(own, price);
    put<ShotLeg>({
      ...base, view: 'orders', ...nameOf(head[1], price ?? levels.stop ?? levels.target ?? 0), dir: null, lots: doneLots(num(m[1]), num(m[2]), `${rest} ${text}`), price, at, id: numbered([line.text, ...own], /#/), ...levels,
    }, out.legs);
  });
  (view || out.positions.length ? out.lost : out.open).push(...running);
  lines.forEach((l, i) => { if (isBoxTop(l.text)) out.lost.push(placeOf(l, lines.slice(i + 1, i + 6))); });
  // Fiyatları okunan ama başlığı çözülemeyen satır sessizce kaybolmaz, sayılır. Ekranın üstünde başlığı görünmeyen sayılmaz
  const used = new Set(blocks.flatMap((b) => b.body.slice(0, 3)));
  const end = (b: Block) => b.body[b.body.length - 1] ?? b.line;
  lines.forEach((l, i) => {
    const above = lines[i - 1];
    if (!above || used.has(l) || HEAD.test(l.text) || LABEL.test(l.text) || HEAD.test(above.text)) return;
    const line = timeless(l.text);
    const like = seen === 'positions' ? pairIn(line, true) && (pairIn(line, true)!.rest.length || stampsOf(l.text).length) : seen === 'orders' ? ordered(line) : false;
    const headed = /\b(?:buy|sell)\b/i.test(above.text) || stampsOf(above.text).length > 0 || stampsOf(l.text).length > 0;
    const covered = blocks.some((b) => b.box && Math.abs(end(b).y - above.y) < 4 * l.h);
    if (!like || !headed || TICKET.test(above.text) || covered) return;
    // Listenin ilk satırında başlık okunamayacak kadar kesikse satır okunamamış değil, yarımdır
    if (l.y < (blocks[0]?.line.y ?? 0) && clipped(above, listed.map((x) => x.line), 'head')) out.cut.push({ place: placeOf(above, [l]), view: seen, symbol: '', buy: null, at: stampsOf(l.text), prices: amounts(line).slice(0, seen === 'positions' ? 2 : 0).map((v) => v.value) });
    else out.lost.push(placeOf(above, [l]));
  });
  return out;
}

/* ---------- masaüstü ----------
   Bütün sütunlar tek satırdadır:
     Pozisyonlar  2027.03.02 15:10:00 EURUSD 10000001 sell 1 1.20500 1.20560 1.20320 2027.03.02 16:20:00 1.20560 -5.00 0.00 -60.00
     İşlemler     2027.03.02 16:20:00 EURUSD 10000051 10000050 buy out 1 1.20560 … -60.00 [sl 1.20560]
     Emirler      2027.03.02 15:10:00 EURUSD 10000001 sell 1 / 1 1.20500 1.20560 1.20320 2027.03.02 15:10:00 filled
   MT4'te numara başta, parite lottan sonradır. Boş stop ve hedef yer bırakmaz: tek sayı kaldıysa hangisi olduğunu girişe göre yeri söyler. */
const DESK_SIDE = /(?:^|[^A-Za-z])(buy|sell)(?=\s|limit|stop)/i;
const FIGURE = new RegExp(String.raw`([-–—]\s?)?(\d{1,3}(?: \d{3})+(?!\d)(?:[.,]\d+)?|\d+(?:[.,]\d+)?)(\s?%)?`, 'g');
const VOLUME = /^\W*(\d{1,4}(?:[.,]\d{1,3})?)[.,]?(?:\s*\/\s*(\d{1,4}(?:[.,]\d{1,3})?)[.,]?)?\s+/;
const AT_MARKET = new RegExp(String.raw`^\W*(?:[a-z@]{1,2}\s+)?(?:${WORD})`, 'i');
/** Noktası kaybolmuş lot: "05" 0.5 */
const volume = (s: string): number => (/^0\d+$/.test(s) ? Number(`0.${s.slice(1)}`) : num(s));
const sumOf = (list: readonly number[]): number => Math.round(list.reduce((s, v) => s + v, 0) * 100) / 100;

/** Noktası kaybolmuş fiyat, paritenin olabileceği yerden bölünür: NAS100'de "244808" 24480.8 */
function priced(text: string, symbol: string): number {
  const v = num(text);
  if (/[.,]/.test(text) || !symbol || priceFits(symbol, v)) return v;
  return [10, 100, 1000, 100_000].map((k) => v / k).find((x) => priceFits(symbol, x)) ?? v;
}

/** Masaüstü tablosunun satırları */
export function parseDesk(text: ShotText): Mt5Read {
  const lines = linesOf(text).map((l) => ({ ...l, text: veiled(l.text) })).filter((l) => DESK_SIDE.test(l.text) && stampsOf(l.text).length);
  const out: Mt5Read = { view: null, positions: [], legs: [], open: [], lost: [], cut: [] };
  const votes = { positions: 0, deals: 0, orders: 0 };
  /** Satırın para sütunları (komisyon, ücret, swap, kâr / zarar) */
  const paid: { row: ShotLeg | ShotPosition; amounts: number[] }[] = [];
  for (const [i, row] of lines.entries()) {
    const line = row.text;
    const half = (i === 0 || i === lines.length - 1) && clipped(row, lines, 'price');
    const when = stampsOf(line);
    const type = DESK_SIDE.exec(line);
    const ids = [...line.matchAll(/(?<![\d.,:])\d{5,19}(?![\d.,:])/g)].filter((m) => m.index < (type?.index ?? 0)).map((m) => m[0]);
    // MetaTrader günü noktayla yazar; çizgiyle ya da bölüyle yazan başka platformdur (shotTable)
    if (!when.length || !type || !ids.length || /(?<![\d.,])20\d\d\s?[-/]/.test(line)) continue;
    const place = placeOf(row);
    const lose = () => void (half || out.lost.push(place));
    const side = type[1].toLowerCase() as ShotLeg['side'];
    // MT4'te parite yönden sonradır
    const raw = /\s([A-Za-z][A-Za-z0-9#._]{2,14})\s/.exec(line.slice(0, type.index + 1))?.[1] ?? symbolIn(line.toUpperCase());
    if (!raw) continue;
    let after = line.slice(type.index + type[0].length).replace(new RegExp(`(?<![A-Za-z])${raw.replace(/[.#]/g, '\\$&')}\\S*`, 'i'), ' ').trim();
    const eat = (re: RegExp): string => { const w = re.exec(after)?.[0] ?? ''; after = after.slice(w.length).trim(); return w; };
    const dir = eat(DIR);
    const pending = eat(PENDING);
    const vol = VOLUME.exec(after);
    if (!vol) { lose(); continue; }
    // Yorum en sağdaki sütundur ("[sl 1.20560]"): içindeki fiyat kâr / zarar sanılmasın. Ayracı okunamadıysa harflerinden tanınır
    const numbers = after.slice(vol[0].length).replace(/[[({].*$/, ' ').replace(/[|\s]\s?(?:s[l1I|!\]]|tp)\s?\d[\d .,]*[\])}|]?/i, ' ');
    const close = [...numbers.matchAll(STAMP)][0];
    const [first, second] = close ? [numbers.slice(0, close.index), numbers.slice(close.index! + close[0].length)] : [numbers, ''];
    const figures = (s: string) => [...s.matchAll(FIGURE)].filter((m) => !m[3]);
    // Para hep iki ondalıkla yazılır: noktasız tutarın noktası kaybolmuştur ("434" 4.34)
    const cash = (list: readonly RegExpMatchArray[]) => list.map((m) => ((m[1] ? -1 : 1) * num(m[2])) / (/[.,]/.test(m[2]) || m[2].length < 3 ? 1 : 100));
    /** Yazının, o sayının sonuna kadarı ve sonrası */
    const split = (s: string, m: RegExpMatchArray | undefined): [string, string] => { const end = m ? m.index! + m[0].length : 0; return [s.slice(0, end + 1), s.slice(end)]; };
    // Piyasa emrinde fiyatın yerinde "market" yazar: sayılar stop ile hedeftir. Tek sayı kaldıysa hangisi olduğu girişsiz bilinmez
    const market = !dir && AT_MARKET.test(numbers);
    const [start, ...left] = figures(first);
    const likely = start ? symbolFrom(raw, num(start[2])) : '';
    const [upToPrice, tail] = split(first, start);
    const price = start && !torn(upToPrice) ? priced(start[2], likely) : 0;
    if (!market && !(price > 0)) { lose(); continue; }
    // Stop ve hedef fiyatın basamağıyla yazılır; işaretli ya da kısa sayı komisyondur ("-1.25", GBPUSD 1.29146)
    const isLevel = (m: RegExpMatchArray) => !m[1] && (!/[.,]/.test(m[2]) || decimals(m[2]) >= decimals(start[2]) - 1);
    const levels = torn(tail) ? [] : left.slice(0, 2).filter(isLevel).map((m) => priced(m[2], likely)).filter((v) => v > 0 && near(v, price));
    const sign = side === 'buy' ? 1 : -1;
    const [stop = null, target = null] = market ? (levels.length ? [price, levels[0]] : []) : levels.length === 2 ? levels : levels.length && (price - levels[0]) * sign < 0 ? [null, levels[0]] : levels;
    const name = nameOf(raw, price);
    const [lots, filled] = [volume(vol[1]), vol[2] === undefined ? null : volume(vol[2])];
    const worn = torn(tail) || torn(second);
    const leg = { ...name, side, price: market ? null : price, at: when[0], place, stop, target, profit: null, swap: null, fees: null, ...reasonIn([line]), ...(worn ? { unsure: true as const } : {}) };
    if (dir) {
      votes.deals++;
      const kind = dirOf(dir);
      const amounts = torn(tail) ? [] : cash(left.slice(levels.length));
      const deal: ShotLeg = { ...leg, view: 'deals', dir: kind, lots, id: ids[0], order: ids[1] ?? null, ...(kind === 'in' ? {} : { profit: amounts[amounts.length - 1] ?? null, stop: null, target: null }) };
      if (half) out.cut.push(cutRow(deal)); else out.legs.push(deal);
      paid.push({ row: deal, amounts });
    } else if (pending || market || filled !== null || stateOf(after)) {
      votes.orders++;
      const order: ShotLeg = { ...leg, view: 'orders', dir: null, at: when[1] ?? when[0], lots: doneLots(lots, filled, after), id: ids[0], order: null };
      if (half) out.cut.push(cutRow(order)); else out.legs.push(order);
    } else {
      votes.positions++;
      const [last, ...rest] = figures(second);
      const [upToExit, money] = split(second, last);
      const exit = last && !torn(upToExit) ? priced(last[2], likely) : 0;
      if (when.length < 2 || !(exit > 0) || !near(exit, price)) { lose(); continue; }
      const amounts = torn(money) ? [] : cash(rest);
      const position: ShotPosition = {
        zone: 'mt5', ...name, type: side === 'buy' ? 'LONG' : 'SHORT', lots, entry: price, exit, stop, target, profit: amounts[amounts.length - 1] ?? null, swap: null, fees: null, openedAt: when[0], closedAt: when[1], ticket: ids[0], place, ...(worn ? { unsure: 'look' as const } : {}),
      };
      if (half) out.cut.push(cutRow(position)); else out.positions.push(position);
      paid.push({ row: position, amounts });
    }
  }
  // Giderler, öteki satırlar kadar sütunu okunmuşsa bilinir: biri eksikse toplam yanlış olurdu. Swap kârın hemen solundadır, ötekiler hep eksidir
  const columns = Math.max(0, ...paid.map((p) => p.amounts.length));
  for (const { row, amounts } of paid) if (columns > 1 && amounts.length === columns) Object.assign(row, { swap: amounts[columns - 2], fees: -sumOf(amounts.slice(0, -2).map(Math.abs)) || 0 });
  const [[view, n]] = (Object.entries(votes) as [Mt5View, number][]).sort((a, b) => b[1] - a[1]);
  return { ...out, view: n ? view : null };
}
