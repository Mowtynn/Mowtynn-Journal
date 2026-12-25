import type { Trade } from '../types';
import { instrumentName } from './market/names';

/**
 * Ekran görüntüsünden okunan yazı → pozisyonlar. Üç ekran tanınır: MT5 telefon uygulamasının Geçmiş ekranı (stop, hedef ve işlem
 * numarasıyla), Atlas Funded'ın Trade History tablosu (stopla) ve The5ers Hub'ın Trades tablosu (stop yazmaz).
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
/** Ekrandaki saatin dilimi: MT5 sunucusu, UTC (Atlas) ya da Türkiye (The5ers, tarayıcının saati) */
export type ShotZone = 'mt5' | 'utc' | 'tr';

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
  /** Okunamayan bir yer tahminle dolduruldu: kaydetmeden önce bakılmalı */
  unsure?: boolean;
}

export interface ShotResult {
  positions: ShotPosition[];
  /** İşleme benzeyen ama okunamayan satır sayısı */
  skipped: number;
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

const linesOf = (text: string) => text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);

/** Görüntüdeki işlemler; hangi ekran olduğu yazının biçiminden anlaşılır. `now`: yılı yazmayan tarihler (Atlas) için */
export function parseShot(text: string, now: number = Date.now()): ShotResult {
  const mt5 = parseMt5(text);
  if (mt5.positions.length) return mt5;
  const atlas = parseAtlas(text, now);
  if (atlas.positions.length) return atlas;
  const hub = parseHub(text);
  return hub.positions.length || !mt5.skipped ? hub : mt5;
}

/** Fiyat satırındaki sayılar: ok yazı olarak farklı okunabilir (→, —, =), yalnızca sayılara bakılır. İlk ikisi fiyat, sonuncusu kâr / zarar */
const amounts = (line: string) => [...line.matchAll(new RegExp(String.raw`(-\s?)?(${NUM})`, 'g'))];

export function parseMt5(text: string): ShotResult {
  const lines = linesOf(text);
  const heads = lines.flatMap((l, i) => (HEAD.test(l) && stampOf(l) ? [i] : []));
  // Fiyatları okunan ama başlığı çözülemeyen pozisyon sessizce kaybolmaz, sayılır. Ekranın üstünde başlığı görünmeyen sayılmaz
  let skipped = lines.filter((l, i) => {
    const [a, b, money] = amounts(l).map((m) => positive(m[2]) ?? 0);
    const above = lines[i - 1] ?? '';
    return money !== undefined && a > 0 && b > 0 && near(a, b) && !heads.includes(i - 1) && !above.includes('#') && (/\b(buy|sell)\b/i.test(above) || !!stampOf(above));
  }).length;
  const positions = heads.flatMap((at, k) => {
    const head = HEAD.exec(lines[at])!;
    const block = lines.slice(at + 1, Math.min(heads[k + 1] ?? lines.length, at + 6));
    const [priceLine = '', ...rest] = block;
    const values = amounts(priceLine);
    const entry = positive(values[0]?.[2]);
    const exit = positive(values[1]?.[2]);
    if (!entry || !exit) {
      // Ekranın altında yarım kalan sayılmaz
      if (k + 1 < heads.length || rest.some((l) => /#\s?\d{5}/.test(l))) skipped++;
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
      closedAt: stampOf(lines[at])!,
      ticket: rest.map((l) => /#\s?(\d{5,12})/.exec(l)?.[1]).find(Boolean) ?? null,
    } satisfies ShotPosition];
  });
  return { positions, skipped };
}

/* ---------- web tabloları (bilgisayardan alınan görüntü) ----------
   Yazı küçük ve renkli etiketli: tek tük harf ve nokta yanlış okunur. Satır, birbirini doğrulayan bilgilerle toparlanır: fiyatlar kâr /
   zararla, günler tablonun yeniden eskiye sırasıyla. Toparlanamayan satır atılmaz, sayılır. */
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const p2 = (n: number | string) => String(n).padStart(2, '0');
/** İki sayı aynı paritenin fiyatı olabilir mi */
const near = (a: number, b: number) => Math.abs(a / b - 1) < 0.05;

const CCY = 'EUR|GBP|USD|JPY|CHF|AUD|NZD|CAD';
export const SYMBOL = new RegExp(String.raw`\b((?:XAU|XAG|${CCY})(?:${CCY})|NAS100|US100|USTEC|NDX100|SPX500|US500|US30|GER40|USOIL|UKOIL|XTIUSD)\b`);

/** Satırdaki parite: iki para birimi ya da bilinen bir aracın herhangi bir adı ("US Tech 100" değil "USTECH100") */
const symbolIn = (text: string): string => SYMBOL.exec(text)?.[1] ?? text.split(/[^A-Za-z0-9.&]+/).find((w) => w.length > 3 && instrumentName(w)) ?? '';

/** Yazılan sayının olası değerleri: "4,120.5" kesindir; noktası kaybolmuş "120560" 1.20560, "1420560" 1.20560 olabilir */
function valuesOf(token: string): number[] {
  if (/^(\d{1,3}(,\d{3})+(\.\d+)?|\d+\.\d+)$/.test(token)) return [Number(token.replace(/,/g, ''))];
  const d = token.replace(/\D/g, '');
  if (d.length < 5) return [Number(token.replace(/,/g, ''))].filter(Number.isFinite);
  const forms = [`${d[0]}.${d.slice(1)}`, ...(d[1] === '4' ? [`${d[0]}.${d.slice(2)}`, `${d[0]}.1${d.slice(2)}`] : [])];
  return [...forms.map(Number), Number(d)];
}
/** Bir sayı: olası değerleri ve yazıldığı basamak sayısı ("1.20000" → 1.2, 6 basamak) */
interface Token { values: number[]; digits: number }
const tokens = (s: string): Token[] => [...s.matchAll(/\d[\d.,]*\d|\d/g)].map((m) => ({ values: valuesOf(m[0]), digits: m[0].replace(/\D/g, '').length }));

/**
 * Satırın sonundaki kâr / zararın olası değerleri: "+$99.90", "-$20.10". İşaret esastır; dolar işareti S, § ya da rakam gibi
 * okunabilir ("+8152.84"), o zaman ilk rakamı atılmış hali de adaydır.
 */
function moneyAtEnd(tail: string, cents: boolean): number[] {
  const all = [...tail.matchAll(/([+\-−–—])\s?[^\d\s+\-−]{0,2}\s?(\d[\d,]*(?:\.\d{1,2})?)(?![\d.])/g)];
  const m = all[all.length - 1];
  if (!m) return [];
  const sign = m[1] === '+' ? 1 : -1;
  // Atlas her tutarı kuruşuyla yazar: "3040", noktası okunmamış 30.40'tır
  const value = (t: string) => { const v = Number(t.replace(/,/g, '')); return sign * (cents && !t.includes('.') ? v / 100 : v); };
  return [value(m[2]), ...(/^[3568]\d/.test(m[2]) ? [value(m[2].slice(1))] : [])];
}

interface Deal { lots: number | null; entry: number; exit: number; profit: number | null }

/** Fiyat en az bu kadar basamakla yazılır; lot ve komisyon fiyat sanılmaz */
const PRICE_DIGITS = 4;

/** Art arda lot, giriş, çıkış (ya da giriş, çıkış … lot): kâr / zararla en iyi tutan okuma seçilir */
function dealOf(list: Token[], money: number[], lotFirst: boolean): Deal | null {
  let best: Deal | null = null;
  let low = 0.6;
  const offer = (lots: number | null, entry: number, exit: number, cost: number) => {
    if (!(entry > 0.3 && exit > 0.3) || !near(entry, exit)) return;
    const gross = grossPerLot('', entry, exit);
    for (const [i, profit] of (money.length ? money : [null]).entries()) {
      const miss = gross !== null && lots && profit !== null ? Math.max(0, Math.abs(gross * lots - Math.abs(profit)) - lots * 6) / Math.max(5, Math.abs(profit)) : 0.02;
      const total = miss + cost + i * 0.01;
      if (total < low) { low = total; best = { lots, entry, exit, profit }; }
    }
  };
  // Lotun noktası kaybolabilir: "03" 0.3, "05" 0.5
  const lotsOf = (vs: number[]) => vs.flatMap((v) => (Number.isInteger(v) ? [v, v / 10, v / 100] : [v])).filter((v) => v >= 0.01 && v <= 50);
  const pairs = (first: Token, second: Token, lots: (number | null)[]) => {
    if (Math.max(first.digits, second.digits) < PRICE_DIGITS) return;
    for (const a of first.values) for (const b of second.values) for (const l of lots) {
      offer(l, a, b, 0);
      // Tam kısmı yanlış okunmuş fiyat ("2.20560" ↔ "1.20500"): yalnızca kâr / zararla tutarsa
      if (!near(a, b) && Math.abs(a - b) < 3 && a < 10 && b < 10) { offer(l, Math.floor(b) + (a % 1), b, 0.03); offer(l, a, Math.floor(a) + (b % 1), 0.03); }
    }
  };
  if (lotFirst) for (let i = 0; i + 2 < list.length; i++) pairs(list[i + 1], list[i + 2], lotsOf(list[i].values));
  // Lot ayrı sütunda; hiçbiri tutmazsa bilinmez
  else if (list.length > 1) pairs(list[0], list[1], [...lotsOf(list.slice(2, 5).flatMap((t) => t.values)), null]);
  return best;
}

/** Yön: Side sütunundaki renkli etiket okunmadıysa kâr / zarardan bulunur */
function sideOf(line: string, d: Deal): Trade['type'] | null {
  if (/\bbuy\b/i.test(line)) return 'LONG';
  if (/\bsell\b/i.test(line)) return 'SHORT';
  if (!d.profit || d.entry === d.exit) return null;
  return Math.sign(d.exit - d.entry) === Math.sign(d.profit) ? 'LONG' : 'SHORT';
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

/** Yılı yazmayan tarih: bugünden ileri düşmeyen en yakın yıl */
function stampAt(month: number, day: number, time: string, now: number): string {
  const year = new Date(now).getUTCFullYear();
  const at = (y: number) => `${y}-${p2(month)}-${p2(day)}T${time}`;
  return Date.parse(`${at(year)}Z`) <= now + 86_400_000 ? at(year) : at(year - 1);
}
/** Tek haneli gün, onlar basamağı kaybolmuş bir gün de olabilir: 1 → 1, 11, 21, 31 */
const daysLike = (d: number) => (d < 10 ? [d, d + 10, d + 20, ...(d < 2 ? [d + 30] : [])] : [d]);

/**
 * Atlas Funded, Trade History. TP / SL hücresi dört satırdır; satırın kendisi ortasında durur, stop bir alttaki satırdadır:
 *   TP · 4,070.5 · "Sell 0.02 4,120.5 4,070.5 … Mar 2 · 15:10:00 UTC Mar 3 · 02:40:00 UTC … +$99.90" · 4,159.5
 * Sol menünün yazıları satırlara karışır; tablo yana kaydırılmışsa parite görünmez.
 */
export function parseAtlas(text: string, now: number = Date.now()): ShotResult {
  const lines = linesOf(text);
  const CLOCK = /(\d\d)[:.]?(\d\d)[:.]?(\d\d)\d?\s?UTC/g;
  const rows = lines.flatMap((line, i) => {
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
  let skipped = 0;
  rows.forEach((r, k) => {
    const deal = dealOf(tokens(r.head), moneyAtEnd(r.tail, true), true);
    const type = deal && sideOf(r.head, deal);
    const { at: closedAt, sure } = closed[k];
    if (!deal || !type || !closedAt) return void skipped++;
    // Açılış kapanıştan sonra olamaz: gün okunamadıysa ya da sonraya düşüyorsa kapanışın günü alınır
    const opens = r.oDate?.day ? daysLike(r.oDate.day).filter((d) => d <= 31).map((d) => stampAt(r.oDate!.month, d, r.oTime, now)).filter((s) => s <= closedAt).sort() : [];
    const exact = opens.length > 0 && (r.oDate!.day! >= 10 || opens.length === 1 || Number(opens[opens.length - 1].slice(8, 10)) === r.oDate!.day);
    let openedAt: string | null = opens.length ? opens[opens.length - 1] : `${closedAt.slice(0, 10)}T${r.oTime}`;
    if (openedAt > closedAt) openedAt = null;
    const priceIn = (line: string) => tokens(line).flatMap((t) => t.values).find((v) => near(v, deal.entry));
    let stop: number | null = null;
    for (let j = r.i + 1; j <= r.i + 3 && j < lines.length && !isRow.has(j) && !/\bTP\b/.test(lines[j]); j++) if ((stop = priceIn(lines[j]) ?? null)) break;
    let target: number | null = null;
    const tp = [r.i - 1, r.i - 2, r.i - 3].find((j) => j >= 0 && !isRow.has(j) && /\bTP\b/.test(lines[j]));
    if (tp !== undefined) for (let j = tp; j < r.i; j++) if ((target = priceIn(lines[j]) ?? null)) break;
    const dir = type === 'LONG' ? 1 : -1;
    if (target && dir * (target - deal.entry) <= 0) target = null;
    positions.push({ zone: 'utc', symbol: symbolIn(r.head), type, lots: deal.lots, entry: deal.entry, exit: deal.exit, stop, target, profit: deal.profit, openedAt, closedAt, ticket: null, ...(sure && exact && openedAt ? {} : { unsure: true }) });
  });
  return { positions, skipped };
}

/** The5ers Hub, Trades: "EURUSD (Sell) 02.03.27 14:35 02.03.27 16:20 $1.20500 $1.20330 0.5 -$2 $0 +$83". Stop yazmaz */
export function parseHub(text: string): ShotResult {
  const DATE = /(\d\d)[.,](\d\d)[.,](\d\d)\s?(\d\d):(\d\d)/g;
  const positions: ShotPosition[] = [];
  let skipped = 0;
  for (const line of linesOf(text)) {
    const d = [...line.matchAll(DATE)].filter((m) => +m[1] >= 1 && +m[1] <= 31 && +m[2] >= 1 && +m[2] <= 12 && +m[4] < 24 && +m[5] < 60);
    if (!d.length) continue;
    const stamp = (m: RegExpMatchArray) => `20${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00`;
    const lastDate = d[d.length - 1];
    const tail = line.slice(lastDate.index! + lastDate[0].length);
    const money = moneyAtEnd(tail, false);
    const deal = dealOf(tokens(tail), money, false);
    const head = line.slice(0, d[0].index);
    const type = deal && sideOf(head, deal);
    if (d.length < 2 || !deal || !type) { if (money.length || deal) skipped++; continue; }
    const [openedAt, closedAt] = [stamp(d[0]), stamp(d[1])];
    positions.push({ zone: 'tr', symbol: symbolIn(head.toUpperCase()), type, lots: deal.lots, entry: deal.entry, exit: deal.exit, stop: null, target: null, profit: deal.profit, openedAt: openedAt <= closedAt ? openedAt : null, closedAt, ticket: null });
  }
  return { positions, skipped };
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
 * Okunan sayıların sağlaması: giriş, çıkış ve lottan hesaplanan kâr / zarar ekrandakiyle aynı mı? Tek bir rakam yanlış okunursa
 * tutmaz. Web tablolarında yazı küçük olduğundan sağlaması yapılamayan satır da "kontrol et" sayılır.
 */
export function isConsistent(p: ShotPosition): boolean {
  const { profit, zone, entry } = p;
  const web = zone !== 'mt5';
  if (p.unsure) return false;
  if (profit === null) return !web;
  const move = (p.type === 'LONG' ? 1 : -1) * (p.exit - entry);
  if (Math.sign(move) !== Math.sign(profit) && Math.abs(profit) >= 5) return false;
  const gross = grossPerLot(p.symbol, entry, p.exit);
  if (gross === null) {
    if (!web && p.lots && isIndex(p.symbol)) {
      const value = Math.abs(profit) / (Math.abs(move) * p.lots);
      return !Number.isFinite(value) || POINT_VALUES.some((v) => Math.abs(value / v - 1) < 0.02);
    }
    return !web;
  }
  // MT5'te komisyon ayrı yazar; Atlas ve The5ers tablolarında kâr / zararın içindedir, gece taşınan işlemin swap'ı da
  const metal = entry > 1500 ? 100 : entry >= 20 && entry < 95 ? 5_000 : 0;
  const fee = !web ? 0 : zone === 'utc' ? 5 : metal ? entry * metal * 0.00002 : 4;
  const nights = web && p.openedAt ? Math.round((Date.parse(p.closedAt.slice(0, 10)) - Date.parse(p.openedAt.slice(0, 10))) / 86_400_000) : 0;
  const perLot = Math.max(1e-6, gross + (profit < 0 ? fee : -fee));
  const paid = Math.abs(profit);
  const explains = (lots: number) => Math.abs(perLot * lots - paid) <= Math.max(0.3, perLot * lots * 0.004) + lots * nights * (metal ? 40 : 12);
  if (p.lots) return explains(p.lots);
  // Lot görünmüyorsa 0.01'in katı, akla yatkın bir lot kâr / zararı açıklamalı
  const lots = Math.max(0.01, Math.round((paid / perLot) * 100) / 100);
  return lots <= 10 && explains(lots);
}

/** Aynı görüntünün iki okuması tek listede: sağlaması tutan satır seçilir, birinde kaçan satır ötekinden gelir */
export function mergeShots(a: ShotResult, b: ShotResult): ShotResult {
  const clock = (s: string | null) => s?.slice(11, 16) ?? '';
  const shared = (x: ShotPosition, y: ShotPosition) =>
    +(clock(x.openedAt) === clock(y.openedAt)) + +(clock(x.closedAt) === clock(y.closedAt)) + +(x.entry === y.entry) + +(x.exit === y.exit) + +(x.profit === y.profit);
  const rest = [...b.positions];
  const out = a.positions.map((x) => {
    const score = rest.map((y) => shared(x, y));
    const top = Math.max(0, ...score);
    const y = rest[score.indexOf(top)];
    // Beş bilgiden dördü aynıysa aynı işlemdir; iki saati ve kâr / zararı aynıysa ya da biri kuşkuluysa üçü yeter
    const twin = top === 3 && clock(x.openedAt) === clock(y.openedAt) && clock(x.closedAt) === clock(y.closedAt) && x.profit === y.profit;
    if (top < 3 || (top === 3 && !twin && isConsistent(x) && isConsistent(y))) return x;
    rest.splice(score.indexOf(top), 1);
    const [good, other] = isConsistent(x) || !isConsistent(y) ? [x, y] : [y, x];
    // Saat, stop ve küçük fiyat farkı kâr / zararla sınanamaz: iki okuma ayrı söylüyorsa hangisinin doğru olduğu bilinmez
    const differ = (m: string | number | null, n: string | number | null) => m !== null && n !== null && m !== n;
    const unsure = isConsistent(x) && isConsistent(y) ? differ(x.openedAt, y.openedAt) || differ(x.stop, y.stop) || x.entry !== y.entry || x.exit !== y.exit : good.unsure;
    return { ...good, ...(unsure ? { unsure } : {}), symbol: good.symbol || other.symbol, lots: good.lots ?? other.lots, stop: good.stop ?? other.stop, target: good.target ?? other.target };
  });
  const positions = [...out, ...rest].sort((x, y) => y.closedAt.localeCompare(x.closedAt));
  const rows = Math.max(a.positions.length + a.skipped, b.positions.length + b.skipped);
  return { positions, skipped: Math.max(0, rows - positions.length) };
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
