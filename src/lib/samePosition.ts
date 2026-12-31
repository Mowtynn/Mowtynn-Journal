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

const MIN = 60_000;
/** Yuvarlanmış ortalamanın son basamağı oynayabilir: EURUSD'de 0.2 pip, altında 6 sent */
const SAME_PRICE = 1.5e-5;
export const samePrice = (a: number, b: number): boolean => Math.abs(a / b - 1) <= SAME_PRICE;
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

/**
 * Numarası ikisinde de yazıyorsa o söyler: farklı numaralı iki pozisyon, saati, lotu ve fiyatı aynı olsa da iki işlemdir. Yazmıyorsa (ya da
 * yanlış okunduğu belliyse) parite, yön, kapanış anı, giriş ve çıkış fiyatı, biliniyorsa açılış anı ve lot birlikte tutmalıdır; dakikanın,
 * paritenin ya da sonucun benzemesi yetmez.
 */
export function samePosition(a: PositionFacts, b: PositionFacts): boolean {
  if (a.type !== b.type || instrumentKey(a.asset) !== instrumentKey(b.asset)) return false;
  const together = !!a.lots && !!b.lots && !!a.openedAt && !!b.openedAt && a.openedAt % MIN !== 0 && sameMoment(a.openedAt, b.openedAt);
  return sameNumber(a.ticket, b.ticket, together) ?? sameFacts(a, b);
}
/** Numarasına bakmadan: iki satırın yazan her şeyi aynı mı */
export function sameFacts(a: PositionFacts, b: PositionFacts): boolean {
  return sameMoment(a.closedAt, b.closedAt) && samePrice(a.entry, b.entry) && samePrice(a.exit, b.exit)
    && (!a.openedAt || !b.openedAt || sameMoment(a.openedAt, b.openedAt)) && (!a.lots || !b.lots || Math.abs(a.lots - b.lots) < 0.005);
}
