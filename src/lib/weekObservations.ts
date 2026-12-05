import type { Trade } from '../types';
import { nyDateKey, normalizePair } from './tradingTime';
import { formatR, trPossessive } from './format';
import { byEntryTime } from './tradeModel';
import { dayClusterKey } from './asiaAnalytics';
import { usdSideOf } from './usdExposure';

/**
 * Haftalık değerlendirmenin otomatik gözlemleri: en çok üç kısa, olgusal cümle. Tavsiye ya da kural yazılmaz.
 *  1. USD yönü: işlemlerin USD long / short dağılımı ve bağımsız USD kararı
 *  2. Gün yoğunluğu: aynı gün açılan işlemler (gün toplamıyla)
 *  3. Sonuçlar: kayıpların hangi paritede olduğu ve en büyük katkı
 * İkiden az işlemli haftada gözlem yok (özet kutuları zaten yeterli). Saf fonksiyon.
 */

const DAY_FULL = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
const COUNT_WORD = ['', 'tek', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi'];
const countWord = (n: number) => COUNT_WORD[n] || String(n);
/** n'in iyeliği: "6'sı", "5'i", "3'ü" */
const ofN = (n: number) => `${n}'${trPossessive(n)}`;

const rOf = (t: Trade) => (typeof t.rr === 'number' && Number.isFinite(t.rr) ? t.rr : 0);
const round = (v: number) => Math.round(v * 1e6) / 1e6;

/** "2026-11-10" → 0 (Pazartesi) … 6 (Pazar) */
const weekdayIndex = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return (new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay() + 6) % 7;
};

function usdSentence(list: Trade[]): string | null {
  const n = list.length;
  const side = { LONG: { n: 0, r: 0, days: new Set<string>() }, SHORT: { n: 0, r: 0, days: new Set<string>() } };
  for (const t of list) {
    const s = usdSideOf(t);
    if (!s) continue;
    side[s].n++;
    side[s].r += rOf(t);
    side[s].days.add(dayClusterKey(t));
  }
  const L = side.LONG;
  const S = side.SHORT;
  const usd = L.n + S.n;
  if (!usd) return null;
  const decisions = L.days.size + S.days.size;
  const decisionNote = decisions < usd ? ` (${decisions} bağımsız USD kararı)` : '';
  if (!L.n || !S.n) {
    const k = L.n || S.n;
    return `${n} işlemin ${ofN(k)} USD ${L.n ? 'long' : 'short'}${decisionNote}.`;
  }
  const other = n - usd;
  return `USD long ${L.n} işlem ${formatR(round(L.r))}, USD short ${S.n} işlem ${formatR(round(S.r))}${other ? `, ${other} işlem USD dışı` : ''}${decisionNote}.`;
}

function daySentence(list: Trade[]): string | null {
  const days = new Map<string, { key: string; n: number; r: number }>();
  for (const t of list) {
    const k = dayClusterKey(t);
    const d = days.get(k) || { key: nyDateKey(t.createdAt), n: 0, r: 0 };
    d.n++;
    d.r += rOf(t);
    days.set(k, d);
  }
  const multi = [...days.values()].filter((d) => d.n >= 2).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  if (!multi.length) return null;
  const name = (d: { key: string }) => DAY_FULL[weekdayIndex(d.key)];
  if (days.size === 1) return `${list.length} işlem tek günde: ${name(multi[0])}, toplam ${formatR(round(multi[0].r))}.`;
  if (multi.length === 1) return `${multi[0].n} işlem aynı günde: ${name(multi[0])}, gün toplamı ${formatR(round(multi[0].r))}.`;
  const total = multi.reduce((s, d) => s + d.n, 0);
  return `${total} işlem ${countWord(multi.length)} günde: ${multi.map((d) => `${name(d)} ${d.n} (${formatR(round(d.r))})`).join(', ')}.`;
}

function resultSentence(list: Trade[]): string | null {
  const byPair = new Map<string, number>();
  const lossByPair = new Map<string, { n: number; r: number }>();
  let lossN = 0;
  let lossR = 0;
  for (const t of list) {
    const p = normalizePair(t.asset);
    byPair.set(p, (byPair.get(p) || 0) + rOf(t));
    if (t.status !== 'LOSS') continue;
    lossN++;
    lossR += rOf(t);
    const g = lossByPair.get(p) || { n: 0, r: 0 };
    g.n++;
    g.r += rOf(t);
    lossByPair.set(p, g);
  }
  let loss: string;
  if (!lossN) loss = 'Kayıp yok';
  else if (lossN === 1) {
    const [pair, g] = [...lossByPair.entries()][0];
    loss = `Tek kayıp ${pair} işleminde (${formatR(round(g.r))})`;
  } else if (lossByPair.size === 1) {
    loss = `${lossN} kaybın hepsi ${[...lossByPair.keys()][0]} işlemlerinde (${formatR(round(lossR))})`;
  } else {
    // En çok kaybın olduğu parite (eşitlikte daha çok R kaybettiren); kayıplar dağınıksa yalnızca parite sayısı
    const [pair, top] = [...lossByPair.entries()].sort((a, b) => b[1].n - a[1].n || a[1].r - b[1].r)[0];
    loss =
      top.n >= 2
        ? `${lossN} kaybın ${ofN(top.n)} ${pair} işlemlerinde`
        : `${lossN} kayıp ${countWord(lossByPair.size)} farklı paritede (${formatR(round(lossR))})`;
  }
  // Tek paritelik haftada "en büyük katkı" söylenmez (karşılaştırma yok)
  let bestPair = '';
  let bestR = 0;
  if (byPair.size >= 2) {
    for (const [p, r] of byPair) {
      if (r > 1e-9 && r > bestR) {
        bestPair = p;
        bestR = r;
      }
    }
  }
  const contrib = bestPair ? `en büyük katkı ${bestPair} ${formatR(round(bestR))}` : '';
  return `${[loss, contrib].filter(Boolean).join('; ')}.`;
}

export function weekObservations(trades: Trade[]): string[] {
  const list = trades.filter((t) => Number.isFinite(t.createdAt)).sort(byEntryTime);
  if (list.length < 2) return [];
  return [usdSentence(list), daySentence(list), resultSentence(list)].filter((s): s is string => !!s);
}
