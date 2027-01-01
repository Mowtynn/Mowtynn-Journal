import type { Trade } from '../types';
import { instrumentKey } from './market/names';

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
}

/** Kayıtlı işlemin karşılaştırılan bilgileri; fiyatı yoksa null */
export const recordFacts = ({ asset, type, fill: f }: Pick<Trade, 'asset' | 'type' | 'fill'>): PositionFacts | null =>
  (f ? { asset, type, entry: f.entry, exit: f.exit, openedAt: f.openedAt, closedAt: f.closedAt, ticket: f.ticket, lots: f.lots } : null);

const MIN = 60_000;
/** Yuvarlanmış ortalamanın son basamağı oynayabilir: EURUSD'de 0.2 pip, altında 6 sent */
const SAME_PRICE = 1.5e-5;
export const samePrice = (a: number, b: number): boolean => Math.abs(a / b - 1) <= SAME_PRICE;
/** Lotlar yüzde birin katıdır, küçük fark yuvarlamadır. Biri bilinmiyorsa çelişki yoktur */
export const sameLots = (a: number | null | undefined, b: number | null | undefined): boolean => a == null || b == null || Math.abs(a - b) < 0.005;
/** Yalnızca dakikası bilinen an ":00" biter; öteki o dakikanın içindeyse aynı andır. İkisinin de saniyesi biliniyorsa bir saniye oynar */
export const sameMoment = (a: number, b: number): boolean => (a % MIN && b % MIN ? Math.abs(a - b) <= 1000 : Math.floor(a / MIN) === Math.floor(b / MIN));

/** Sunucu numaraları sırayla verir: aynı saniyenin iki emri birbirinden bu kadar uzak numara alamaz */
const NUMBERS_APART = 10_000;
/**
 * İki numara aynı kaydın mı; biri yazmıyorsa bilinmez (null). Aynı saniyede açılmış (`together`) ama çok uzak görünen iki numaranın birinde bir
 * hane yanlış okunmuştur: o zaman da numara bir şey söylemez, karar geri kalan bilgilerindir.
 */
export const sameNumber = (a: string | null | undefined, b: string | null | undefined, together: boolean): boolean | null =>
  !a || !b || (together && Math.abs(Number(a) - Number(b)) >= NUMBERS_APART) ? null : a === b;

const HALF_HOUR = 30 * MIN;
/** Platformun saat farkı kadar kayık: aynı görüntünün saati bir aktarımda fiyattan, ötekinde sabit farkla bulunmuş olabilir */
const clockShift = (d: number): boolean => Math.abs(d) <= 24 * HALF_HOUR && Math.abs(d - Math.round(d / HALF_HOUR) * HALF_HOUR) < MIN;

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
  const against = [shifted || sameMoment(a.closedAt, b.closedAt), exit, sameLots(a.lots, b.lots)].filter((ok) => !ok).length;
  if (sameOpen && entry) return against < 2 ? 'same' : opened === null ? 'unsure' : 'part';
  // Aynı saniyede açılmış aynı numara başka hesabın olamaz; giriş fiyatı yine de tutmuyorsa hangisinin doğru olduğu bilinmez
  if (sameOpen) return opened === null && against > 1 ? 'other' : 'unsure';
  if (entry) return !against ? 'same' : against > 1 ? 'other' : 'unsure';
  return against ? 'other' : 'unsure';
}

/** Emrin gerçekleştiği fiyat, yazılandan bu kadar (oran) kayabilir: altında 1.8 dolar, EURUSD'de 6 pip */
const SLIP = 5e-4;
export const slipped = (a: number, b: number, most = SLIP): boolean => Math.abs(a / b - 1) <= most;
const DAY = 48 * HALF_HOUR;
export interface OrderFacts { asset: string; type: Trade['type']; at: number | null; /** Piyasa emrinde yazmaz */ price: number | null; lots?: number | null; ticket?: string | null }
/** `same`: pozisyonu açan emir; `unsure`: numarası aynı ama anı, fiyatı ya da lotu çelişiyor; `other`: başka emir */
export type OrderFit = 'same' | 'unsure' | 'other';
/**
 * Emir bu pozisyonu açmış mı. Pozisyonun numarası onu açan emrinkidir ama tek başına, saniyesiyle birlikte bile, kanıt değildir: fiyatı ve lotu
 * da tutmalıdır. Emrin anı gerçekleştiği andır; o okunamadıysa bekleyen emrin verildiği an görünür: en çok bir gün önceyse ve fiyatı birebir
 * tutuyorsa kabul edilir, başka saatin yakın fiyatı sorulur. Bir kısmı gerçekleşen emir açtığı pozisyondan büyük olabilir, küçük olamaz. Numara
 * yazmıyorsa anı, fiyatı ve lotu birlikte tutmalıdır. Piyasa emri fiyatını yazmaz ama beklemez de: anı pozisyonun açılışı, lotu onunki olmalıdır.
 * Anlar aynı saatin anlarıdır (ms)
 */
export function orderFit(o: OrderFacts, p: PositionFacts): OrderFit {
  const waited = o.at !== null && p.openedAt ? p.openedAt - o.at : null;
  const together = waited !== null && sameMoment(p.openedAt!, o.at!);
  const number = sameNumber(o.ticket, p.ticket, together);
  const lots = sameLots(o.lots, p.lots);
  const exact = o.price === null ? lots : samePrice(o.price, p.entry);
  // Adı yanlış okunmuş parite: numarası, anı ve fiyatı (yazmıyorsa lotu) tutan emrinki
  if (o.type !== p.type || number === false || (instrumentKey(o.asset) !== instrumentKey(p.asset) && !(number && together && exact))) return 'other';
  if (o.price === null) {
    const exactly = together && !!p.lots && o.at! % MIN !== 0 && p.openedAt! % MIN !== 0;
    return lots && together && (number || exactly) ? 'same' : number && (lots || together) ? 'unsure' : 'other';
  }
  const price = slipped(o.price, p.entry);
  if (waited === null) {
    // Açılışı ekranda yazmayan pozisyonu, kapanışından en çok bir hafta önce gerçekleşmiş emir açmıştır
    const held = o.at === null ? -1 : p.closedAt - o.at;
    return lots && (number ? price : exact && !!p.lots) && held >= 0 && held <= 7 * DAY ? 'same' : number && price ? 'unsure' : 'other';
  }
  if (together) return price && (lots || (!!number && o.lots! > p.lots!)) ? 'same' : number ? 'unsure' : 'other';
  if (!number) return 'other';
  const waiting = clockShift(waited) || (waited > 0 && waited <= DAY);
  return price && lots ? (waiting && exact ? 'same' : 'unsure') : waiting && (price || lots) ? 'unsure' : 'other';
}
/** Numarasına bakmadan: iki satırın yazan her şeyi aynı mı */
export function sameFacts(a: PositionFacts, b: PositionFacts): boolean {
  return sameMoment(a.closedAt, b.closedAt) && samePrice(a.entry, b.entry) && samePrice(a.exit, b.exit)
    && (!a.openedAt || !b.openedAt || sameMoment(a.openedAt, b.openedAt)) && sameLots(a.lots, b.lots);
}
