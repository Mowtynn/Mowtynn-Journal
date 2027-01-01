import type { Trade } from '../types';
import { instrumentKey, instrumentName } from './market/names';
import { ownsMoney } from './shotMoney';
import { serverStamp } from './tradingTime';

/**
 * İki kayıt aynı pozisyon mu: iki görüntüdeki aynı satır, aynı pozisyonun başka ekrandaki hali ve journal'da duran kaydı tek kuralla
 * karşılaştırılır. Saf fonksiyonlar.
 */
export interface PositionFacts {
  asset: string;
  type: Trade['type'];
  entry: number;
  exit: number;
  /** Gerçek anlar (ms); açılış ekranda yazmıyor olabilir */
  openedAt?: number | null;
  closedAt: number;
  ticket?: string | null;
  lots?: number | null;
  /** Fiyat farkının karşılığı (MT5): çıkışın ve lotun doğru okunduğunu söyler */
  gross?: number | null;
}

/** Kayıtlı işlemin karşılaştırılan bilgileri; fiyatı yoksa null */
export const recordFacts = ({ asset, type, fill: f }: Pick<Trade, 'asset' | 'type' | 'fill'>): PositionFacts | null =>
  (f ? { asset, type, entry: f.entry, exit: f.exit, openedAt: f.openedAt, closedAt: f.closedAt, ticket: f.ticket, lots: f.lots, gross: f.gross } : null);

const MIN = 60_000;
/** Yuvarlanmış ortalamanın son basamağı oynayabilir: EURUSD'de 0.2 pip, altında 6 sent */
const SAME_PRICE = 1.5e-5;
export const samePrice = (a: number, b: number): boolean => Math.abs(a / b - 1) <= SAME_PRICE;
/** Lotlar yüzde birin katıdır, küçük fark yuvarlamadır. Biri bilinmiyorsa çelişki yoktur */
export const sameLots = (a: number | null | undefined, b: number | null | undefined): boolean => a == null || b == null || Math.abs(a - b) < 0.005;
/** Yalnızca dakikası bilinen an ":00" biter; öteki o dakikanın içindeyse aynı andır. İkisinin de saniyesi biliniyorsa bir saniye oynar */
export const sameMoment = (a: number, b: number): boolean => (a % MIN && b % MIN ? Math.abs(a - b) <= 1000 : Math.floor(a / MIN) === Math.floor(b / MIN));

/** İki anın ekrandaki yazısı en çok bir hanede ayrılıyor: biri yanlış okunmuş olabilir. Birinin saniyesi bilinmiyorsa dakikasına bakılır */
function oneDigit(a: number, b: number): boolean {
  const [x, y] = [a, b].map((at) => serverStamp(at).slice(0, a % MIN && b % MIN ? 19 : 16));
  return [...x].filter((c, i) => c !== y[i]).length < 2;
}

/** Sunucu numaraları sırayla verir: aynı saniyenin iki emri birbirinden bu kadar uzak numara alamaz */
const NUMBERS_APART = 10_000;
/**
 * İki numara aynı kaydın mı; biri yazmıyorsa bilinmez (null). Aynı saniyede açılmış (`together`) ama çok uzak görünen iki numaranın birinde bir
 * hane yanlış okunmuştur: o zaman da numara bir şey söylemez, karar geri kalan bilgilerindir.
 */
export const sameNumber = (a: string | null | undefined, b: string | null | undefined, together: boolean): boolean | null =>
  !a || !b || (together && Math.abs(Number(a) - Number(b)) >= NUMBERS_APART) ? null : a === b;

/** İki numaranın ortak başı ve sonu çıkınca kalan haneleri */
const leftover = (a: string, b: string): [number, number] => {
  const most = Math.min(a.length, b.length);
  let [head, tail] = [0, 0];
  while (head < most && a[head] === b[head]) head++;
  while (tail < most - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return [a.length - head - tail, b.length - head - tail];
};
/** Bir sunucunun numaraları aynı uzunluktadır: biri ötekinin eksik ya da fazla haneli haliyse yanlış okunmuş aynı numaradır */
export const sameDigits = (a: string, b: string): boolean => a === b || (a.length !== b.length && Math.min(...leftover(a, b)) === 0);
/** Tek hanesi başka: yanlış okunmuş aynı numara da olabilir, hemen ardından açılmış pozisyonunki de */
export const oneOff = (a: string, b: string): boolean => a.length === b.length && Math.max(...leftover(a, b)) === 1;

const HALF_HOUR = 30 * MIN;
/** Platformun saat farkı kadar kayık: aynı görüntünün saati bir aktarımda fiyattan, ötekinde sabit farkla bulunmuş olabilir */
const clockShift = (d: number): boolean => Math.abs(d) <= 24 * HALF_HOUR && Math.abs(d - Math.round(d / HALF_HOUR) * HALF_HOUR) < MIN;

/** Çıkışları ya da lotları başka, ikisinin tutarı da kendininkileri söylüyor: biri ötekinin yanlış okunmuş hali değildir */
export const bothSound = (a: PositionFacts, b: PositionFacts): boolean => ownsMoney({ symbol: a.asset, ...a }, b) && ownsMoney({ symbol: b.asset, ...b }, a);

/**
 * İki kaydın yakınlığı. `same`: aynı pozisyon (bir hanesi yanlış okunmuş olabilir); `part`: aynı pozisyonun başka bir kapanışı; `unsure`:
 * numaraları aynı ama bilgilerinin bir kısmı çelişiyor; `other`: başka işlem
 */
export type Likeness = 'same' | 'part' | 'unsure' | 'other';
/**
 * Farklı numaralı iki pozisyon, saati, lotu ve fiyatı aynı olsa da iki işlemdir. Aynı numara ise tek başına kanıt değildir: her sunucu kendi
 * sırasından verir, iki hesapta aynısı çıkabilir. Açılışı (an, giriş fiyatı) ve kapanışı (an, çıkış fiyatı, lot) ile birlikte tutmalıdır.
 * Numara yazmıyorsa (ya da yanlış okunduğu belliyse) parite, yön, kapanış anı, giriş ve çıkış fiyatı, biliniyorsa açılış anı ve lot birlikte
 * tutmalıdır; dakikanın, paritenin ya da sonucun benzemesi yetmez.
 */
export function likeness(a: PositionFacts, b: PositionFacts): Likeness {
  if (a.type !== b.type || instrumentKey(a.asset) !== instrumentKey(b.asset)) return 'other';
  const together = !!a.lots && !!b.lots && !!a.openedAt && !!b.openedAt && a.openedAt % MIN !== 0 && sameMoment(a.openedAt, b.openedAt);
  const number = sameNumber(a.ticket, b.ticket, together);
  if (number === null) return sameFacts(a, b) ? 'same' : 'other';
  if (!number) return 'other';
  const [entry, exit] = [samePrice(a.entry, b.entry), samePrice(a.exit, b.exit)];
  const opened = a.openedAt && b.openedAt ? a.openedAt - b.openedAt : null;
  const shifted = entry && exit && opened !== null && clockShift(opened) && Math.abs(opened - (a.closedAt - b.closedAt)) < MIN;
  const sameOpen = shifted || opened === null || sameMoment(a.openedAt!, b.openedAt!);
  const sameClose = shifted || sameMoment(a.closedAt, b.closedAt);
  const against = [sameClose, exit, sameLots(a.lots, b.lots)].filter((ok) => !ok).length;
  // Tek çelişki yanlış okunmuş bir sayı olabilir; tutarları da ayrıysa değildir. Birden çok hanesi başka kapanış saati aynı fiyattan ikinci bir kapanıştır
  if (sameOpen && entry) return against < 2 && !(against && bothSound(a, b)) && (sameClose || oneDigit(a.closedAt, b.closedAt)) ? 'same' : opened === null ? 'unsure' : 'part';
  // Aynı saniyede açılmış aynı numara başka hesabın olamaz; giriş fiyatı yine de tutmuyorsa hangisinin doğru olduğu bilinmez
  if (sameOpen) return opened === null && against > 1 ? 'other' : 'unsure';
  if (entry) return !against ? 'same' : against > 1 ? 'other' : 'unsure';
  return against ? 'other' : 'unsure';
}

/** Emrin gerçekleştiği fiyat, yazılandan bu kadar (oran) kayabilir: altında 1.8 dolar, EURUSD'de 6 pip */
const SLIP = 5e-4;
export const slipped = (a: number, b: number, most = SLIP): boolean => Math.abs(a / b - 1) <= most;
const DAY = 48 * HALF_HOUR;
export interface OrderFacts { asset: string; /** Fiyatı bu paritenin olamaz: adı yanlış okunmuştur */ misnamed?: boolean; type: Trade['type']; at: number | null; /** Piyasa emrinde yazmaz */ price: number | null; lots?: number | null; ticket?: string | null }
/**
 * `same`: pozisyonu açan emir; `unsure`: numarası aynı ama anı, fiyatı ya da lotu çelişiyor ya da her şeyi tutuyor ama numarası başka; `other`:
 * başka emir
 */
export type OrderFit = 'same' | 'unsure' | 'other';
/**
 * Emir bu pozisyonu açmış mı. Pozisyonun numarası onu açan emrinkidir ama tek başına, saniyesiyle birlikte bile, kanıt değildir: fiyatı ve lotu
 * da tutmalıdır. Emrin anı gerçekleştiği andır; o okunamadıysa bekleyen emrin verildiği an görünür: en çok bir gün önceyse ve fiyatı birebir
 * tutuyorsa kabul edilir, başka saatin yakın fiyatı sorulur. Bir kısmı gerçekleşen emir açtığı pozisyondan büyük olabilir, küçük olamaz. Numara
 * yazmıyorsa anı, fiyatı ve lotu birlikte tutmalıdır. Piyasa emri fiyatını yazmaz ama beklemez de: anı pozisyonun açılışı, lotu onunki olmalıdır.
 * Anlar aynı saatin anlarıdır (ms)
 *
 * İki ayrı numara, aralarındaki fark ne olursa olsun, iki ayrı emirdir; saniyesi, fiyatı ve lotu da tutuyorsa biri yanlış okunmuş olabilir,
 * sorulur. Eksik haneli numara okunamamış sayılır. Bilinen iki ayrı parite hiç eşlenmez. Kapanıştan sonra verilmiş emir pozisyonu açmış
 * olamaz; fark tam yarım saatlerse sunucunun saati başka bulunmuş olabilir, sorulur
 */
export function orderFit(o: OrderFacts, p: PositionFacts): OrderFit {
  const waited = o.at !== null && p.openedAt ? p.openedAt - o.at : null;
  const together = waited !== null && sameMoment(p.openedAt!, o.at!);
  const number = !o.ticket || !p.ticket || (o.ticket !== p.ticket && sameDigits(o.ticket, p.ticket)) ? null : o.ticket === p.ticket;
  const lots = sameLots(o.lots, p.lots);
  const exact = o.price === null ? lots : samePrice(o.price, p.entry);
  /** Saniyesi ve lotu, yazıyorsa fiyatı da birebir aynı */
  const exactly = together && exact && lots && !!p.lots && o.at! % MIN !== 0 && p.openedAt! % MIN !== 0;
  if (o.type !== p.type || (number === false && !exactly)) return 'other';
  if (instrumentKey(o.asset) !== instrumentKey(p.asset)) {
    // Adı okunamamış parite: numarası, anı ve fiyatı tutan emrinki; fiyatı da yazmıyorsa paritesi bilinmez
    if ((instrumentName(o.asset) && !o.misnamed && instrumentName(p.asset)) || !number || !together || !exact) return 'other';
    if (o.price === null) return 'unsure';
  }
  if (number === false) return 'unsure';
  if (o.price === null) return lots && together && (number || exactly) ? 'same' : number && (lots || together) ? 'unsure' : 'other';
  const price = slipped(o.price, p.entry);
  if (waited === null) {
    // Açılışı ekranda yazmayan pozisyonu, kapanışından en çok bir hafta önce gerçekleşmiş emir açmıştır
    const held = o.at === null ? -1 : p.closedAt - o.at;
    return lots && (number ? price : exact && !!p.lots) && held >= 0 && held <= 7 * DAY ? 'same' : number && price ? 'unsure' : 'other';
  }
  if (together) return price && (lots || (!!number && o.lots! > p.lots!)) ? 'same' : number ? 'unsure' : 'other';
  if (!number || (o.at! > p.closedAt && !clockShift(waited))) return 'other';
  const waiting = waited > 0 && waited <= DAY;
  return price && lots ? (waiting && exact ? 'same' : 'unsure') : waiting && (price || lots) ? 'unsure' : 'other';
}
/** Numarasına bakmadan: iki satırın yazan her şeyi aynı mı */
export function sameFacts(a: PositionFacts, b: PositionFacts): boolean {
  return sameMoment(a.closedAt, b.closedAt) && samePrice(a.entry, b.entry) && samePrice(a.exit, b.exit)
    && (!a.openedAt || !b.openedAt || sameMoment(a.openedAt, b.openedAt)) && sameLots(a.lots, b.lots);
}
