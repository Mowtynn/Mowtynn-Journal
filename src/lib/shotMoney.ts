import { instrumentName } from './market/names';
import type { ShotPosition } from './shotText';

/**
 * Okunan pozisyonun parası: fiyat farkının karşılığı, giderler, sağlama ve R. MT5 kâr / zararı giderler hariç yazar, komisyonu ve swap'ı
 * ayrı; Atlas ve The5ers giderler düşülmüş yazar. Hesabın para birimi dolardır. Saf fonksiyonlar.
 */

/** Bir lotun girişten çıkışa dolar karşılığı; hesaplanamayan paritede null. Parite bilinmiyorsa fiyattan anlaşılır */
export function grossPerLot(symbol: string, entry: number, exit: number): number | null {
  const name = symbol && (instrumentName(symbol) ?? symbol);
  const is = (re: RegExp, lo: number, hi: number) => (name ? re.test(name) : entry >= lo && entry < hi);
  const move = Math.abs(exit - entry);
  if (is(/^XAUUSD/, 1500, 6000)) return move * 100;
  if (is(/^XAGUSD/, 20, 95)) return move * 5_000;
  if (is(/^(EUR|GBP|AUD|NZD)USD/, 0.5, 2.5)) return move * 100_000;
  if (is(/^USDJPY/, 120, 250)) return (move * 100_000) / exit;
  return null;
}

/** Bu kadar küçük kâr / zararı komisyon tersine çevirebilir ($) */
export const SMALL_MONEY = 5;
/** Endekste bir puanın lot başına dolar karşılığı kurumdan kuruma değişir ama hep yuvarlak bir sayıdır */
const POINT_VALUES = [0.1, 1, 2, 5, 10, 20, 25, 50, 100];
const isIndex = (symbol: string) => /^(NAS100|SPX500|US30)$/.test(instrumentName(symbol) ?? '');
/**
 * O karşılık, hesaba geçen tutardan: aradaki fark giderlerdir. Gider kazancı azaltır, kaybı büyütür (az giden ama birkaç gece taşınan işlemde
 * çok); ters yöndeki fark, kazandıran swap, küçüktür. `move` işlemin yönündedir. Endeks değilse ya da hiçbiri tutmuyorsa null
 */
export function pointValue(symbol: string, move: number, lots: number, net: number): number | null {
  const costs = (v: number) => Math.log((move * lots * v) / net) * Math.sign(move);
  const [near] = POINT_VALUES.filter((v) => costs(v) > -0.1).sort((a, b) => Math.abs(costs(a)) - Math.abs(costs(b)));
  return isIndex(symbol) && near ? near : null;
}

/** Tek bir kapanışın kâr / zararı bu girişten çıkar mı: 1 çıkıyor, -1 çıkmıyor, 0 paritenin karşılığı ya da tutar bilinmiyor */
export function paysFrom(symbol: string, type: ShotPosition['type'], entry: number, exit: number, lots: number, profit: number | null): -1 | 0 | 1 {
  if (profit === null) return 0;
  const move = (type === 'LONG' ? 1 : -1) * (exit - entry);
  const gross = grossPerLot(symbol, entry, exit);
  if (gross !== null) return Math.abs(Math.sign(move) * gross * lots - profit) <= 0.03 + lots * 0.6 ? 1 : -1;
  if (!isIndex(symbol)) return 0;
  return POINT_VALUES.some((v) => Math.abs(move * lots * v - profit) <= 0.03 + lots * v * 0.006) ? 1 : -1;
}

/** Fiyatın bir basamağı: döviz 5, yen ve gümüş 3, altın 2 ondalıkla yazılır */
const stepAt = (price: number): number => (price < 10 ? 0.00001 : price < 250 ? 0.001 : 0.01);

/** Ekranda yazan giderlerin toplamı (eksi); bir kısmı okunamadıysa null */
const costsOf = ({ swap, fees }: Pick<ShotPosition, 'swap' | 'fees'>): number | null => (swap == null || fees == null ? null : swap + fees);

/** Panelde fiyat farkı, giderler ve kâr / zarar kuruşu kuruşuna tutuyor mu */
function exact(p: ShotPosition): boolean {
  const [costs, gross] = [costsOf(p), grossPerLot(p.symbol, p.entry, p.exit)];
  if (costs === null || gross === null || !p.lots || p.profit === null) return false;
  return Math.abs((p.type === 'LONG' ? 1 : -1) * Math.sign(p.exit - p.entry) * gross * p.lots + costs - p.profit) <= 0.06;
}

/** Sonu okunamamış fiyatın, satırın öteki sayılarını kuruşu kuruşuna tutan tek devamı; yoksa ya da birden çoksa null */
export function lengthened(p: ShotPosition): ShotPosition | null {
  const longer = (v: number): number[] => {
    const full = -Math.round(Math.log10(stepAt(v)));
    const room = full - (`${v}`.split('.')[1]?.length ?? 0);
    return room < 1 || room > 3 ? [] : Array.from({ length: 10 ** room - 1 }, (_, k) => Number((v + (k + 1) * stepAt(v)).toFixed(full)));
  };
  const fits = [...longer(p.entry).map((entry) => ({ ...p, entry })), ...longer(p.exit).map((exit) => ({ ...p, exit }))].filter(exact);
  return fits.length === 1 ? fits[0] : null;
}

/**
 * Okunan sayıların sağlaması: giriş, çıkış ve lottan hesaplanan kâr / zarar ekrandakiyle aynı mı? 3 giderleriyle birlikte kuruşu kuruşuna
 * tutuyor; 2 tutuyor, tek bir rakam yanlış okunsa tutmazdı; 1 akla yatkın ama kanıtlanamıyor (lot görünmüyor, paritenin karşılığı
 * bilinmiyor); 0 tutmuyor.
 */
export function soundness(p: ShotPosition): 0 | 1 | 2 | 3 {
  const { profit, zone, entry } = p;
  const web = zone !== 'mt5';
  // Fiyatları ve saatleri gerçek mumlarla eşlendi
  if (zone === 'table' || profit === null) return 1;
  const move = (p.type === 'LONG' ? 1 : -1) * (p.exit - entry);
  if (Math.sign(move) !== Math.sign(profit) && Math.abs(profit) >= SMALL_MONEY) return 0;
  const gross = grossPerLot(p.symbol, entry, p.exit);
  if (gross === null) {
    if (web || !p.lots || !isIndex(p.symbol)) return 1;
    // Çok az giden ya da parça parça kapanan işlemde yuvarlanmış çıkışın yarım basamağı (0.05 puan) oranı bozar: tutarın kendisiyle de bakılır
    const [far, paid, lots] = [Math.abs(move), Math.abs(profit), p.lots];
    return !far ? 1 : POINT_VALUES.some((v) => Math.abs(paid / (far * lots * v) - 1) < 0.02 || Math.abs(paid - far * lots * v) <= 0.06 + 0.055 * lots * v) ? 2 : 0;
  }
  const paid = Math.abs(profit);
  if (!web) {
    // Parça parça kapanan pozisyonun ortalama fiyatı yuvarlanmıştır: lot başına yarım basamak oynar
    const slack = 0.06 + (p.lots ?? 1) * (grossPerLot(p.symbol, entry, entry + 0.55 * stepAt(entry)) ?? 0);
    if (p.lots) return Math.abs(gross * p.lots - paid) <= slack ? 2 : 0;
  } else {
    if (exact(p)) return 3;
  }
  // Giderler okunamadıysa: Atlas ve The5ers'ta lot başına komisyonu, gece taşınan işlemin swap'ı kâr / zararın içindedir
  const metal = entry > 1500 ? 100 : entry >= 20 && entry < 95 ? 5_000 : 0;
  const fee = !web ? 0 : zone === 'utc' ? 5 : metal ? entry * metal * 0.00002 : 4;
  const nights = web && p.openedAt ? Math.round((Date.parse(p.closedAt.slice(0, 10)) - Date.parse(p.openedAt.slice(0, 10))) / 86_400_000) : 0;
  const perLot = Math.max(1e-6, gross + (profit < 0 ? fee : -fee));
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
  // MT5 kâr / zararı her satırda yazar (iPhone yalnızca sıfırı yazmaz): okunamadıysa lotu da yönü de sınanamaz
  if (p.zone === 'mt5' && p.profit === null) return false;
  const sound = soundness(p);
  // Kâr / zarar yanlış okunmuş olabilir: fiyatları hem okumalar hem gerçek mumlar doğruluyorsa satır sağlamdır
  if (!sound && p.priced && p.agreed) return true;
  return sound > 0 && (sound >= 2 || p.priced === true || p.zone === 'mt5' || p.zone === 'table' || (p.profit !== null && grossPerLot(p.symbol, p.entry, p.exit) !== null));
}

/** Hesaba geçen tutar, giderler düşülmüş: MT5'te kâr / zarar, komisyon ve swap'ın toplamı. Giderleri okunamadıysa null */
export function netOf(p: ShotPosition): number | null {
  if (p.profit === null || p.zone === 'table') return null;
  if (p.zone !== 'mt5') return p.profit;
  const costs = costsOf(p);
  return costs === null ? null : Math.round((p.profit + costs) * 100) / 100;
}

/** Fiyat bu orandan az gittiyse (EURUSD'de 1.6 pip) yerindedir: çıkış da girişin bu kadar yakınındaki stop da girişte sayılır */
export const FLAT = 1.5e-4;
/** Bundan büyük R, stopun sonradan girişe yaklaştırıldığını gösterir: ekranda stopun son yeri yazar */
const MAX_R = 12;

interface Planned { type: ShotPosition['type']; entry: number; exit: number; stop?: number | null; first?: { stop?: number | null } }
/**
 * Başlangıç riski ve fiyatın işlem yönünde gittiği yer, fiyat olarak. Stop, biliniyorsa emirle verilen ilk stoptur. Bilinmiyorsa kapanıştaki; o
 * da yoksa, girişe çekilmişse (birkaç puan gerisi de olsa) ya da girişin ötesine taşınmışsa ilk risk bilinmez: null
 */
export function riskOf({ type, entry, exit, stop: last, first }: Planned): { stop: number; risk: number; move: number } | null {
  const stop = first?.stop ?? last;
  if (!stop) return null;
  const dir = type === 'LONG' ? 1 : -1;
  const [risk, move] = [dir * (entry - stop), dir * (exit - entry)];
  return risk > (first?.stop ? 0 : FLAT * entry) && Math.abs(move / risk) <= MAX_R ? { stop, risk, move } : null;
}
/** Fiyat, riskin bu kadarından az gittiyse kâr / zararla orantı güvenilmez: neredeyse yerinde kapanmıştır */
export const LEAST_MOVE = 0.1;

/**
 * Sonuç R: hesaba geçen tutarın ilk riske oranı. İlk risk, girişle stop arasının lot başına karşılığıdır; paritenin karşılığı bilinmiyorsa
 * ekrandaki kâr / zarardan orantıyla bulunur. Giderler okunamadıysa ya da sayılar birbirini tutmuyorsa yalnızca fiyat farkının orana bakılır.
 * İlk risk bilinmiyorsa null: tutardan R üretilmez
 */
export function resultR(p: ShotPosition): number | null {
  const x = riskOf(p);
  if (!x) return null;
  const { stop, risk, move } = x;
  const net = netOf(p);
  if (net === null || soundness(p) < 2 || !p.lots) return move / risk;
  const perLot = grossPerLot(p.symbol, p.entry, stop);
  const money = perLot !== null ? perLot * p.lots : Math.abs(move) >= LEAST_MOVE * risk ? (Math.abs(p.profit!) * risk) / Math.abs(move) : null;
  return money ? net / money : move / risk;
}
