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
export const isIndex = (symbol: string): boolean => /^(NAS100|SPX500|US30)$/.test(instrumentName(symbol) ?? '');
/**
 * Brüt kâr / zararı açıklayan karşılıklar. Çok az giden ya da parça parça kapanan işlemde yuvarlanmış çıkışın yarım basamağı (0.05 puan) oranı
 * bozar: tutarın kendisiyle de bakılır. Birkaç sentlik tutara birden çok karşılık uyar
 */
function pointValues(move: number, lots: number, gross: number): number[] {
  const [far, paid] = [Math.abs(move) * lots, Math.abs(gross)];
  return POINT_VALUES.filter((v) => Math.abs(paid / (far * v) - 1) < 0.02 || Math.abs(paid - far * v) <= 0.06 + 0.055 * lots * v);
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

/** Pozisyonun para tarafı. Tutarlar dolardır: `gross` fiyat farkının karşılığı, `net` giderler düşülünce hesaba geçen; o bilinmiyorsa görünen gider */
export interface Paid extends Costs { symbol: string; type: ShotPosition['type']; entry: number; exit: number; lots?: number | null }
interface Costs { gross?: number | null; net?: number | null; swap?: number | null; fees?: number | null }
const moveOf = ({ type, entry, exit }: Pick<Paid, 'type' | 'entry' | 'exit'>): number => (type === 'LONG' ? 1 : -1) * (exit - entry);
/** Brüt tutar bu fiyatlardan ve lottan çıkıyor mu: tek bir rakam yanlış okunsa çıkmazdı. Lot, tutar ya da paritenin karşılığı bilinmiyorsa null */
function explained(x: Paid): boolean | null {
  const { symbol, entry, exit, lots, gross } = x;
  const move = moveOf(x);
  const perLot = grossPerLot(symbol, entry, exit);
  if (!lots || gross == null || (perLot === null && (!isIndex(symbol) || !move))) return null;
  if (Math.sign(move) * Math.sign(gross) < 0) return false;
  // Parça parça kapanan pozisyonun ortalama fiyatı yuvarlanmıştır: lot başına yarım basamak oynar
  const slack = 0.06 + lots * (grossPerLot(symbol, entry, entry + 0.55 * stepAt(entry)) ?? 0);
  return perLot === null ? pointValues(move, lots, gross).length > 0 : Math.abs(perLot * lots - Math.abs(gross)) <= slack;
}
/** Brüt tutar kendi çıkışından ve lotundan çıkıyor, ötekininkilerden çıkmıyor: farkları yanlış okumadan değildir */
export const ownsMoney = (x: Paid, { exit, lots }: Pick<Paid, 'exit' | 'lots'>): boolean => explained(x) === true && explained({ ...x, exit, lots }) === false;
/**
 * Girişten stopa, bir lotun dolar karşılığı. Yalnızca brüt tutarı fiyatlardan ve lottan çıkan pozisyonda söylenir; endekste bir puanın karşılığı
 * o tutardandır. Bilinmiyorsa ya da tek bir karşılık çıkmıyorsa null
 */
export function riskPerLot(x: Paid, stop: number): number | null {
  if (!explained(x)) return null;
  const known = grossPerLot(x.symbol, x.entry, stop);
  const points = known === null ? pointValues(moveOf(x), x.lots!, x.gross!) : [];
  return known ?? (points.length === 1 ? points[0] * Math.abs(x.entry - stop) : null);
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
  // Giderleri de yazan panelde sayıların hepsi birbirini tutuyorsa sonucun işareti fiyatınkinden başka olabilir
  if (web && exact(p)) return 3;
  const move = moveOf(p);
  if (Math.sign(move) !== Math.sign(profit) && Math.abs(profit) >= SMALL_MONEY) return 0;
  // MT5 kâr / zararı giderler hariç yazar: doğrudan sınanır
  const sure = web ? null : explained({ ...p, gross: profit });
  if (sure !== null) return sure ? 2 : 0;
  const gross = grossPerLot(p.symbol, entry, p.exit);
  if (gross === null) return 1;
  const paid = Math.abs(profit);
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

/** Brüt tutar ile giderlerin toplamı, kuruşu kuruşuna */
export const paidOut = (gross: number, swap: number, fees: number): number => Math.round((gross + swap + fees) * 100) / 100;
/** Hesaba geçen tutar, giderler düşülmüş: MT5'te kâr / zarar, komisyon ve swap'ın toplamı. Giderlerinden biri okunamadıysa null */
export function netOf(p: ShotPosition): number | null {
  if (p.profit === null || p.zone === 'table') return null;
  if (p.zone !== 'mt5') return p.profit;
  return p.swap == null || p.fees == null ? null : paidOut(p.profit, p.swap, p.fees);
}
/**
 * Brüt tutarı yazan (MT5) pozisyonda okunamayan gider. Okunamayan sıfır değildir: net tutar bilinmez, gideri hiç yazmayan tabloda ve giderleri
 * düşülmüş yazan panelde null
 */
export const unseenCost = ({ gross, net, swap, fees }: Costs): 'swap' | 'fees' | 'both' | null =>
  (net != null || gross == null ? null : swap != null ? 'fees' : fees != null ? 'swap' : 'both');
/** Hesaba geçen tutar; bir gideri okunamadıysa yalnızca görünen düşülmüş hali. Hiçbiri görünmüyorsa null */
export const knownNet = (x: Costs): number | null => x.net ?? (x.gross == null || (x.swap == null && x.fees == null) ? null : paidOut(x.gross, x.swap ?? 0, x.fees ?? 0));

/**
 * Fiyat farkının karşılığı, giderler hariç: MT5 yazar. Paneller yalnızca giderler düşülmüşünü yazar; sağlaması tutan satırda fiyatlardan ve
 * lottan bulunur, tutmayanda null
 */
export function grossOf(p: ShotPosition): number | null {
  if (p.zone === 'mt5') return p.profit;
  const perLot = p.lots && soundness(p) >= 2 ? grossPerLot(p.symbol, p.entry, p.exit) : null;
  return perLot === null ? null : (Math.sign(moveOf(p)) * Math.round(perLot * p.lots! * 100)) / 100 || 0;
}

/** Fiyat bu orandan az gittiyse (EURUSD'de 1.6 pip) yerindedir: çıkış da girişin bu kadar yakınındaki stop da girişte sayılır */
export const FLAT = 1.5e-4;
/**
 * Okunamayan gider sonucu belirsiz bırakıyor mu. Yanında bir gider yazıyorsa hep: o hesapta gider vardır, ne kadarı görünmüyor bilinmez. İkisi de
 * yazmıyorsa (satırın ayrıntısı kapalı) sonuç fiyat farkındandır; yalnızca `won` ise ve fiyat giderlerin geri alabileceği kadar az gittiyse
 * belirsizdir: `FLAT`, taşındığı her gece için iki katı daha
 */
export function costDoubt(x: Paid, won: boolean, nights: number): boolean {
  const unseen = unseenCost(x);
  return !!unseen && (unseen !== 'both' || (won && moveOf(x) <= FLAT * (1 + 2 * nights) * x.entry));
}

/** Bundan büyük R, stopun sonradan girişe yaklaştırıldığını gösterir: ekranda stopun son yeri yazar */
const MAX_R = 12;

type Planned = Pick<Paid, 'type' | 'entry' | 'exit'> & { stop?: number | null; first?: { stop?: number | null } };
/**
 * Başlangıç riski ve fiyatın işlem yönünde gittiği yer, fiyat olarak. Stop, biliniyorsa emirle verilen ilk stoptur. Bilinmiyorsa kapanıştaki; o
 * da yoksa, girişe çekilmişse (birkaç puan gerisi de olsa) ya da girişin ötesine taşınmışsa ilk risk bilinmez: null
 */
export function riskOf(x: Planned): { stop: number; risk: number; move: number } | null {
  const stop = x.first?.stop ?? x.stop;
  if (!stop) return null;
  const [risk, move] = [-moveOf({ ...x, exit: stop }), moveOf(x)];
  return risk > (x.first?.stop ? 0 : FLAT * x.entry) && Math.abs(move / risk) <= MAX_R ? { stop, risk, move } : null;
}

/**
 * Sonuç R: hesaba geçen net tutarın ilk riske oranı. İlk aktarım da kaydı sonradan tamamlayan görüntü de bu hesabı, kayıttaki aynı bilgilerle
 * yapar: bilgiler hangi sırayla gelirse gelsin sonuç aynıdır. İlk riskin dolar karşılığı, brüt tutarı fiyatlardan ve lottan çıkan pozisyonda
 * bilinir. Net tutar ya da o karşılık bilinmiyorsa fiyat farkının orana bakılır; paritenin karşılığı ya da lot bilinmiyorsa giderler oranı brütteki
 * payları kadar değiştirir. Giderlerden biri okunamadıysa görünen yine düşülür (kesin değildir: costDoubt). Sonucu giderler belirlemişse (net tutar
 * fiyatın ters yönünde ya da brütün iki katından çok) oran geçersizdir. Sonuç söylenemiyorsa null
 */
export function paidR(x: Paid & Planned): number | null {
  const plan = riskOf(x);
  if (!plan) return null;
  const { stop, risk, move } = plan;
  const net = knownNet(x);
  if (net === null) return move / risk;
  const perLot = riskPerLot(x, stop);
  const byPrice = Math.sign(net) === Math.sign(move) && (x.gross == null || Math.abs(net) <= 2 * Math.abs(x.gross));
  const kept = x.gross && explained(x) === null ? net / x.gross : 1;
  const r = perLot ? net / (perLot * x.lots!) : byPrice ? (move / risk) * kept : !net && explained(x) ? 0 : null;
  return r !== null && Math.abs(r) <= MAX_R ? r : null;
}
