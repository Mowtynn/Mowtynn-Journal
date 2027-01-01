import type { Trade } from '../types';
import type { MatchResult, MatchRow } from './market/match';
import { assetByPrice, isDay, linesOf, near, p2, placeOf, stampAt, symbolIn, tokens, type Place, type ShotText } from './shotBasics';
import type { ShotPosition, ShotResult } from './shotText';

/**
 * Tanınmayan platformların işlem geçmişi (cTrader, DXtrade, Match-Trader, TradeLocker, MT5 masaüstü…): sütunların sırası ve saatin dilimi
 * bilinmez. Satırdan yalnızca kesin olanlar alınır: parite, yön, iki tarih, sayılar. Hangi sayının giriş, hangisinin çıkış olduğunu ve saatin
 * dilimini gerçek fiyat söyler (market/match). Saf fonksiyonlar.
 */
export interface TableRow extends MatchRow {
  type: Trade['type'];
  place: Place;
}

const MONTHS: readonly (readonly string[])[] = [['jan', 'oca'], ['feb', 'şub', 'sub'], ['mar'], ['apr', 'nis'], ['may'], ['jun', 'haz'], ['jul', 'tem'], ['aug', 'ağu', 'agu'], ['sep', 'eyl'], ['oct', 'eki'], ['nov', 'kas'], ['dec', 'ara']];
const WORD = `(${MONTHS.flat().join('|')})[a-zğ]*\\.?`;
/** Tarihin yazılışları: 2026-12-22 · 22/12/2026, 12/22/26 · Dec 22, 2026 · 22 Dec 2026. Yıl yazmayabilir */
const DATE = new RegExp([
  String.raw`(20\d\d)[-./](\d{1,2})[-./](\d{1,2})(?!\d)`,
  String.raw`(?<![\d.,])(\d{1,2})[-./](\d{1,2})[-./](20\d\d|\d\d)(?!\d)`,
  String.raw`\b${WORD}\s?(\d{1,2})(?!\d|:)(?:(?:st|nd|rd|th)?,?\s?(20\d\d))?`,
  // "$12 Dec 24, 2026": aydan sonra gün geliyorsa öndeki sayı tarihten değildir
  String.raw`(?<![\d.,])(\d{1,2})[\s-]?${WORD}(?!\s?\d{1,2}(?![\d:]))(?:,?[\s-]?(20\d\d))?`,
].join('|'), 'gi');
const TIME = /(?<![\d.,])([01]?\d|2[0-3])\s?[:.]\s?([0-5]\d)(?:\s?[:.]\s?([0-5]\d)(?:[.,]\d{1,3})?)?(?!\d)\s?([ap]\.?m\b)?/gi;

interface Day { from: number; end: number; year: number | null; /** İki sayı: gün / ay sırası yazılışa göre değişir */ a: number; b: number; /** Sırası belli: a gün, b ay */ sure: boolean }
interface Clock { from: number; end: number; text: string }

const yearOf = (y: string | undefined) => (y ? Number(y.length === 2 ? `20${y}` : y) : null);

function daysIn(line: string): Day[] {
  return [...line.matchAll(DATE)].flatMap((m) => {
    const month = (w: string) => MONTHS.findIndex((names) => names.includes(w.toLowerCase())) + 1;
    const d: Omit<Day, 'from' | 'end'> = m[1] ? { year: Number(m[1]), a: +m[3], b: +m[2], sure: true }
      : m[4] ? { year: yearOf(m[6]), a: +m[4], b: +m[5], sure: false }
      : m[7] ? { year: yearOf(m[9]), a: +m[8], b: month(m[7]), sure: true }
      : { year: yearOf(m[12]), a: +m[10], b: month(m[11]), sure: true };
    const fits = (day: number, mon: number) => day >= 1 && day <= 31 && mon >= 1 && mon <= 12;
    return fits(d.a, d.b) || (!d.sure && fits(d.b, d.a)) ? [{ ...d, from: m.index!, end: m.index! + m[0].length }] : [];
  });
}

const clocksIn = (line: string): Clock[] => [...line.matchAll(TIME)].map((m) => {
  const half = m[4]?.[0].toLowerCase();
  const h = half ? (+m[1] % 12) + (half === 'p' ? 12 : 0) : +m[1];
  return { from: m.index!, end: m.index! + m[0].length, text: `${p2(h)}:${m[2]}:${m[3] ?? '00'}` };
});

const blank = (line: string, spans: readonly { from: number; end: number }[]) => spans.reduce((s, x) => s.slice(0, x.from) + '#'.repeat(x.end - x.from) + s.slice(x.end), line);

interface Stamp { day: Day; clock: string }
/** Satırdaki tarihler, yanlarındaki saatle. Saat tarihin ardında, bazen önündedir; iki satırlık hücrede bir alttadır */
function stampsIn(line: string, below: string): { stamps: Stamp[]; rest: string } {
  const days = daysIn(line);
  const masked = blank(line, days);
  const clocks = clocksIn(masked);
  const used = new Set<Clock>();
  const beside = (d: Day) => clocks.find((c) => !used.has(c) && c.from >= d.end && c.from - d.end < 7) ?? clocks.find((c) => !used.has(c) && c.end <= d.from && d.from - c.end < 4);
  const stamps = days.flatMap((day) => { const c = beside(day); if (c) used.add(c); return c ? [{ day, clock: c.text }] : []; });
  if (!stamps.length && days.length >= 2 && !daysIn(below).length) {
    const under = clocksIn(below);
    if (under.length >= 2) stamps.push(...days.slice(0, 2).map((day, i) => ({ day, clock: under[i].text })));
  }
  return { stamps, rest: blank(masked, [...used]) };
}

const sideIn = (line: string): Trade['type'] | null => (/\b([b8]uy|long)\b/i.test(line) ? 'LONG' : /\b(se[l1i|]{2}|short)\b/i.test(line) ? 'SHORT' : null);

/** Fiyat olabilecek sayılar: en az dört basamak; noktasız uzun sayı işlem numarasıdır */
const pricesIn = (rest: string): number[][] => tokens(rest).filter((t) => t.digits >= 4 && !(t.whole && t.digits > 6)).map((t) => t.values);
const alike = (list: readonly number[][]): boolean => list.some((a, i) => list.slice(i + 1).some((b) => a.some((x) => b.some((y) => near(x, y)))));

/** Yazıdaki işlem satırları. `lost`: işleme benzeyen ama iki saati okunamayan satırlar */
export function parseTable(text: ShotText, now: number = Date.now()): { rows: TableRow[]; lost: Place[] } {
  const lines = linesOf(text);
  const lost: Place[] = [];
  const found = lines.flatMap(({ text: line, ...at }, i) => {
    const type = sideIn(line);
    if (!type) return [];
    const { stamps, rest } = stampsIn(line, lines[i + 1]?.text ?? '');
    const numbers = pricesIn(rest);
    const asset = symbolIn(rest) || assetByPrice(numbers.flat().find((v) => assetByPrice(v)) ?? 0);
    if (!asset || !alike(numbers)) return [];
    if (stamps.length < 2) { lost.push(placeOf(at)); return []; }
    return [{ type, asset, numbers, stamps: stamps.slice(0, 2), place: placeOf(at) }];
  });
  // 03/12: gün mü ay mı önce? Tablonun bir yerinde 12'den büyük bir sayı söyler; söylemiyorsa ikisi de denenir
  const loose = found.flatMap((r) => r.stamps.map((s) => s.day)).filter((d) => !d.sure);
  const orders = [loose.every((d) => d.b <= 12), loose.every((d) => d.a <= 12)].flatMap((ok, i) => (ok && (i === 0 || loose.length) ? [i === 0] : []));
  const write = ({ day, clock }: Stamp, dayFirst: boolean): string => {
    const [d, m] = day.sure || dayFirst ? [day.a, day.b] : [day.b, day.a];
    return day.year ? `${day.year}-${p2(m)}-${p2(d)}T${clock}` : stampAt(m, d, clock, now);
  };
  const rows = found.flatMap(({ stamps, ...r }) => {
    const read = (orders.length ? orders : [true]).map((dayFirst) => stamps.map((s) => write(s, dayFirst)).sort() as [string, string]).filter((pair) => pair.every(isDay));
    if (!read.length) lost.push(r.place);
    return read.length ? [{ ...r, stamps: read }] : [];
  });
  return { rows, lost };
}

/** Stop ve hedef girişten en çok bu kadar uzakta olabilir; daha uzaktaki sayı bakiye ya da başka bir şeydir */
const REACH = 0.015;

/** Fiyatla eşleşen satırlar → pozisyonlar, her okuma için ayrı. Girişin zarar tarafında kalan sayı stop, kâr tarafındaki hedeftir */
export function tablePositions(passes: readonly (readonly TableRow[])[], { rows, sure }: MatchResult): ShotResult[] {
  let k = 0;
  return passes.map((list) => {
    const positions: ShotPosition[] = [];
    const lost: Place[] = [];
    for (const row of list) {
      const m = rows[k++];
      if (!m) { lost.push(row.place); continue; }
      const dir = row.type === 'LONG' ? 1 : -1;
      const rest = row.numbers.filter((_, i) => !m.used.includes(i)).flatMap((v) => v.filter((x) => Math.abs(x / m.entry - 1) <= REACH).slice(0, 1));
      const [openedAt, closedAt] = row.stamps[Math.min(m.order, row.stamps.length - 1)];
      positions.push({
        zone: 'table', symbol: row.asset, type: row.type, lots: null, entry: m.entry, exit: m.exit,
        stop: rest.find((x) => (m.entry - x) * dir > 0) ?? null, target: rest.find((x) => (x - m.entry) * dir > 0) ?? null,
        profit: null, openedAt, closedAt, ticket: null, at: { open: m.open, close: m.close }, place: row.place, ...(sure ? {} : { unsure: 'look' as const }),
      });
    }
    return { positions, lost };
  });
}
