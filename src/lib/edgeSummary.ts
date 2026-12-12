import { Trade } from '../types';
import { byEntryTime } from './tradeModel';
import { edgeOfTrades, EdgeStats, indexTradeOrder, SWEEP_FINE_MIN } from './asiaAnalytics';
import { tradeConfirmations } from './tradeModel';
import { computeEdgeDrift, DRIFT_RECENT } from './edgeDrift';
import { halfStatus, HALF_MIN, type HalfStatus } from './ruleSimulator';
import {
  buildSetupScorecard,
  signalStrength,
  verdictFor,
  dimensionValue,
  dimensionLabel,
  confDimension,
  isConfDimension,
  DEFAULT_SETUP_DIMENSIONS,
  SETUP_DIMENSIONS,
  SETUP_MIN_SAMPLE,
  UNSPECIFIED,
  ORDER_DIMS,
  type SetupDimension,
  type SetupRow,
} from './setupScorecard';

/**
 * Edge özeti: Derin Analiz'in en üstünde tek bakışta "neyi daha çok, neyi hiç yapmamalıyım".
 * Kurulum karnesi + tek boyutlu sızıntı/güç taraması (yalnızca formda girilen alanlar).
 */

export interface DimensionSlice {
  dimension: SetupDimension;
  dimensionLabel: string;
  value: string;
  edge: EdgeStats;
  /** Bu dilimin işlem başı R'si − geri kalan işlemlerin işlem başı R'si (kârlı bir sistemde "daha çok yap" buna bakar) */
  vsRest: number;
  /** vsRest farkının Welch z değeri (|z| ≥ 1.96 → fark %95 güvenle gerçek) */
  vsRestZ: number;
  /** Bu işlemlerin büyük kısmı başka bir alan değeriyle örtüşüyorsa (≥ %70 ve genel orandan belirgin yüksek) */
  overlap?: { label: string; pct: number };
}

/** İki giriş alanının birleşimi (ör. Asia Range: Trend + POI Sweep Saati: 02:00–02:30) */
interface PairSlice {
  dims: [SetupDimension, SetupDimension];
  values: [string, string];
  title: string;
  edge: EdgeStats;
  /** Birleşimin beklentisi − iki alanın tek başına en iyi (iyi kombinasyonda) / en kötü (kötüde) beklentisi */
  lift: number;
}

export const PAIR_MIN_LIFT = 0.25; // R / işlem

/** Kural kartı: kesinleşmiş bulgular "Al" / "Alma" kuralına dönüşür */
interface EdgeRule {
  kind: 'TAKE' | 'AVOID';
  title: string;
  source: 'Kurulum' | 'Alan' | 'Kombinasyon';
  edge: EdgeStats;
  /** Bu kuralla eşleşen işlemler (Alma kuralında son 7 günde yapılan ihlaller buradan sayılır) */
  match: (t: Trade) => boolean;
  /** Alma kuralı: son 7 günde bu kurala uymayan işlemler ve toplam R'ı */
  recentViolations?: { n: number; r: number };
  /** İki yarı testi: kuralın işlemlerin ilk ve ikinci yarısındaki sonucu (zamana göre) */
  halves?: { first: EdgeStats; second: EdgeStats; status: HalfStatus };
}


export interface EdgeSummary {
  total: number;
  overall: EdgeStats;
  bestSetups: SetupRow[];
  /** Kurulumların geri kalan işlemlere göre farkı ve Welch z'si (anahtar: SetupRow.key) */
  setupVsRest: Record<string, { vsRest: number; vsRestZ: number }>;
  worstSetups: SetupRow[];
  /** Negatif beklentili, yeterli örneklemli tekil alan değerleri (en çok R kaybettiren önce) */
  leaks: DimensionSlice[];
  /** Pozitif beklentili, yeterli örneklemli tekil alan değerleri (en güçlü önce) */
  strengths: DimensionSlice[];
  /** Kendi alanlarından belirgin iyi / kötü ikili birleşimler (en az 2 × minSample işlem) */
  bestPairs: PairSlice[];
  worstPairs: PairSlice[];
  rules: EdgeRule[];
  /** Taramada karşılaştırılan alan değeri sayısı (çoklu karşılaştırma uyarısı için) */
  testedSlices: number;
}

/** Sızıntı / güç taramasında ve kural simülatöründe bakılan sabit alanlar (yalnızca işleme girmeden önce bilinenler) */
export const SCAN_DIMENSIONS: SetupDimension[] = [
  'level',
  'poiZone',
  'target',
  'asiaRange',
  'sweptSide',
  'sweepHour',
  'sweepHour1h',
  'tradeOfDay',
  'prevTrade',
  'streakBefore',
  'ddState',
  'session',
  'premiumDiscount',
  'confCount',
  'trend',
  'weekday',
  'type',
  'asset',
];

/** En çok bu kadar tek confirmation boyutu taranır (en sık kullanılanlar) */
const CONF_DIM_MAX = 10;

/**
 * Bu işlemler için taranacak alanlar:
 * - POI Sweep saati: az veride 1 saatlik, yeterli veride (SWEEP_FINE_MIN) 30 dakikalık dilimler (ikisi birden taranmaz).
 * - Her confirmation ayrı ayrı "Var / Yok" olarak (birlikte seçilen kombinasyon örneklemi dağıtıyordu); yalnızca
 *   hem varken hem yokken en az minSample işlemi olan etiketler. Kombinasyonun kendisi ve confirmation sayısı da taranır.
 */
export function scanDimensionsFor(trades: Trade[], minSample = SETUP_MIN_SAMPLE): SetupDimension[] {
  const sweepN = trades.filter((t) => /^\d{2}:\d{2}$/.test(t.sweepTime || '')).length;
  const base = SCAN_DIMENSIONS.filter((d) => d !== (sweepN >= SWEEP_FINE_MIN ? 'sweepHour1h' : 'sweepHour'));
  const counts = new Map<string, { label: string; n: number }>();
  let withConf = 0;
  for (const t of trades) {
    const tags = tradeConfirmations(t);
    if (!tags.length) continue;
    withConf++;
    const seen = new Set<string>();
    for (const raw of tags) {
      let label = raw.trim();
      let k = label.toLocaleLowerCase('tr');
      // SMT Sweep POI Bölgesi boyutunda taranır; confirmation olarak SMT sayılır (ayrı boyut aynı bulguyu tekrarlardı)
      if (k === 'smt sweep') {
        label = 'SMT';
        k = 'smt';
      }
      if (!label || seen.has(k)) continue;
      seen.add(k);
      const c = counts.get(k);
      if (c) c.n++;
      else counts.set(k, { label, n: 1 });
    }
  }
  const conf = [...counts.values()]
    .filter((c) => c.n >= minSample && withConf - c.n >= minSample)
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'tr'))
    .slice(0, CONF_DIM_MAX)
    .map((c) => confDimension(c.label));
  return [...base, ...conf];
}

/** Aynı bilgiyi taşıyan alanlar ikili birleşimde eşleştirilmez (ör. iki confirmation boyutu, iki saat boyutu) */
const FAMILY = (d: SetupDimension): string =>
  isConfDimension(d) || d === 'premiumDiscount' || d === 'confCount'
    ? 'conf'
    : d === 'sweepHour' || d === 'sweepHour1h' || d === 'session'
      ? 'time'
      : ORDER_DIMS.has(d)
        ? 'seq' // günün kaçıncı işlemi, önceki işlem, seri ve hesap durumu birbirini büyük ölçüde içerir
        : d;

type ValueOf = (t: Trade, d: SetupDimension) => string;

/**
 * Boyut değeri tablosu: her işlemin taranan alan değerleri bir kez hesaplanır. Tarama, örtüşme ve ikili birleşimler
 * aynı değeri onlarca kez istediği için (çoklu alanlarda sıralama + birleştirme) bu, Edge Özeti'ni birkaç kat hızlandırır.
 */
function valueTable(trades: Trade[], dims: SetupDimension[]): ValueOf {
  const table = new Map<Trade, Map<SetupDimension, string>>();
  for (const t of trades) {
    const m = new Map<SetupDimension, string>();
    for (const d of dims) m.set(d, dimensionValue(t, d));
    table.set(t, m);
  }
  return (t, d) => table.get(t)?.get(d) ?? dimensionValue(t, d);
}

const rOf = (t: Trade) => (typeof t.rr === 'number' && Number.isFinite(t.rr) ? t.rr : 0);
const edgeOf = (list: Trade[]) => edgeOfTrades(list);
const labelOf = (d: SetupDimension) => dimensionLabel(d);

/** `now`: "son 7 gün" ihlalleri bugüne göre sayılır (son işleme göre değil: uzun aradan sonra eski ihlaller "son 7 gün" görünmesin) */
export function computeEdgeSummary(trades: Trade[], minSample = SETUP_MIN_SAMPLE, now: number = Date.now()): EdgeSummary {
  const valid = trades.filter((t) => typeof t.rr === 'number' && Number.isFinite(t.rr));
  const sorted = [...valid].sort(byEntryTime);
  indexTradeOrder(sorted);
  const dims = scanDimensionsFor(sorted, minSample);
  const val = valueTable(sorted, dims);

  const card = buildSetupScorecard(sorted, DEFAULT_SETUP_DIMENSIONS, { minSample });
  const judged = card.rows.filter((r) => r.verdict !== 'LOW_SAMPLE');
  const worstSetups = [...judged].reverse().filter((r) => r.edge.expectancy < 0).slice(0, 3);

  // Geri kalanla kıyas için toplamlar (dilim − geri kalan: Welch)
  const N = sorted.length;
  let totSum = 0;
  let totSq = 0;
  for (const t of sorted) {
    const r = rOf(t);
    totSum += r;
    totSq += r * r;
  }
  const vsRestOf = (list: Trade[]): { vsRest: number; vsRestZ: number } => {
    const n = list.length;
    const m = N - n;
    if (n < 2 || m < 2) return { vsRest: 0, vsRestZ: 0 };
    let sum = 0;
    let sq = 0;
    for (const t of list) {
      const r = rOf(t);
      sum += r;
      sq += r * r;
    }
    const mean = sum / n;
    const restMean = (totSum - sum) / m;
    const v1 = Math.max(0, (sq - n * mean * mean) / (n - 1));
    const v2 = Math.max(0, (totSq - sq - m * restMean * restMean) / (m - 1));
    const se = Math.sqrt(v1 / n + v2 / m);
    const diff = mean - restMean;
    return { vsRest: Math.round(diff * 1e6) / 1e6, vsRestZ: se > 0 ? diff / se : 0 };
  };

  // Kârlı bir sistemde neredeyse her kurulum pozitiftir: "daha çok yap" yalnızca geri kalandan daha iyi olanlar.
  // Farkın kesinliği (Welch z) ekranda "fark henüz kesin değil" notu ve rozet için taşınır.
  const setupVsRest: Record<string, { vsRest: number; vsRestZ: number }> = {};
  judged.forEach((r) => {
    setupVsRest[r.key] = vsRestOf(sorted.filter((t) => DEFAULT_SETUP_DIMENSIONS.every((d, i) => val(t, d) === r.labels[i])));
  });
  const bestSetups = judged.filter((r) => r.edge.expectancy > 0 && (setupVsRest[r.key]?.vsRest ?? 0) > 0).slice(0, 3);

  const scan = (dims: SetupDimension[]): DimensionSlice[] => {
  const slices: DimensionSlice[] = [];
  for (const d of dims) {
    const groups = new Map<string, Trade[]>();
    for (const t of sorted) {
      const v = val(t, d);
      if (v === UNSPECIFIED) continue;
      const g = groups.get(v);
      if (g) g.push(t);
      else groups.set(v, [t]);
    }
    // Tek değerli alan karşılaştırma vermez
    if (groups.size < 2) continue;
    groups.forEach((list, value) => {
      if (list.length < minSample) return;
      slices.push({ dimension: d, dimensionLabel: labelOf(d), value, edge: edgeOf(list), ...vsRestOf(list) });
    });
  }
  return slices;
  };
  const slices = scan(dims);
  const leaks = slices
    .filter((s) => s.edge.expectancy < 0)
    // kesinleşmiş sızıntılar önce, sonra en çok R kaybettiren
    .sort((a, b) => Number(signalStrength(b.edge) === 'CONFIRMED') - Number(signalStrength(a.edge) === 'CONFIRMED') || a.edge.netR - b.edge.netR)
    .slice(0, 4);
  // Çok sayıda alan tarandığı için olumlu bulguya daha yüksek eşik: kanıtlı değilse en az 2 × minSample işlem
  // "Daha çok yap": pozitif VE geri kalan işlemlerden daha iyi (kârlı sistemde sıfırla kıyas, ortalamanın altındaki büyük
  // grupları öne çıkarıyordu). Sıralama: farkı kesin olanlar önce, sonra örneklemle küçültülmüş fark.
  const strengths = slices
    .filter((s) => s.edge.expectancy > 0 && s.vsRest > 0 && (signalStrength(s.edge) === 'CONFIRMED' || s.edge.n >= minSample * 2))
    .sort(
      (a, b) =>
        Number(b.vsRestZ >= 1.96) - Number(a.vsRestZ >= 1.96) ||
        (b.vsRest * b.edge.n) / (b.edge.n + minSample) - (a.vsRest * a.edge.n) / (a.edge.n + minSample),
    )
    .slice(0, 4);

  // Birbirine bağlı alanlar: bulgu başka bir alanla büyük ölçüde örtüşüyorsa aynı etkiyi iki kez okumamak için not düşülür
  const overallShare = new Map<string, number>();
  const shareOf = (d: SetupDimension, v: string) => {
    const k = `${d}=${v}`;
    let x = overallShare.get(k);
    if (x === undefined) {
      x = sorted.filter((t) => val(t, d) === v).length / sorted.length;
      overallShare.set(k, x);
    }
    return x;
  };
  const overlapOf = (x: DimensionSlice): DimensionSlice['overlap'] => {
    const list = sorted.filter((t) => val(t, x.dimension) === x.value);
    let best: DimensionSlice['overlap'];
    for (const d of dims) {
      if (d === x.dimension) continue;
      const counts = new Map<string, number>();
      for (const t of list) {
        const v = val(t, d);
        if (v !== UNSPECIFIED) counts.set(v, (counts.get(v) || 0) + 1);
      }
      counts.forEach((c, v) => {
        const pct = c / list.length;
        // Genel oran yalnızca aday değerler için (eskiden her değer için tüm işlemler süzülüyordu)
        if (pct < 0.7 || (best && pct <= best.pct)) return;
        if (pct - shareOf(d, v) >= 0.2) best = { label: `${labelOf(d)}: ${v}`, pct };
      });
    }
    return best;
  };
  [...leaks, ...strengths].forEach((x) => (x.overlap = overlapOf(x)));

  const pairs = scanPairs(sorted, minSample, val, PAIR_MIN_LIFT, dims);
  const bestPairs = pairs
    .filter((p) => p.edge.expectancy > 0 && p.lift >= PAIR_MIN_LIFT)
    .sort((a, b) => b.edge.expLo - a.edge.expLo || b.lift - a.lift)
    .slice(0, 3);
  const worstPairs = pairs
    .filter((p) => p.edge.expectancy < 0 && p.lift <= -PAIR_MIN_LIFT)
    .sort((a, b) => a.edge.netR - b.edge.netR)
    .slice(0, 3);


  return {
    total: sorted.length,
    overall: edgeOf(sorted),
    bestSetups,
    setupVsRest,
    worstSetups,
    leaks,
    strengths,
    rules: buildRules(sorted, card.rows, slices, pairs, val, vsRestOf, now),
    bestPairs,
    worstPairs,
    testedSlices: slices.length + pairs.tested,
  };
}

const VERDICT_TEXT: Record<string, string> = {
  EDGE: 'Kanıtlı Edge',
  PROMISING: 'Umut Verici',
  WEAK: 'Zayıf',
  LEAK: 'Sızıntı',
  LOW_SAMPLE: 'Az Veri',
};
const round = (v: number, d = 2) => (Number.isFinite(v) ? Number(v.toFixed(d)) : v > 0 ? '∞' : 0);

const DAY_MS = 86_400_000;

function buildRules(
  sorted: Trade[],
  setupRows: SetupRow[],
  slices: DimensionSlice[],
  pairs: PairSlice[],
  val: ValueOf = dimensionValue,
  vsRest: (list: Trade[]) => { vsRest: number; vsRestZ: number } = () => ({ vsRest: 0, vsRestZ: 0 }),
  now: number = Date.now(),
): EdgeRule[] {
  const rules: EdgeRule[] = [];
  // Dışarıya verilen eşleştirici dimensionValue ile (her işlemde çalışır); iç hesaplar önceden hesaplanmış tabloyla
  const fast = new Map<EdgeRule, (t: Trade) => boolean>();
  const add = (kind: EdgeRule['kind'], title: string, source: EdgeRule['source'], edge: EdgeStats, match: (t: Trade) => boolean, quick?: (t: Trade) => boolean) => {
    const r: EdgeRule = { kind, title, source, edge, match };
    rules.push(r);
    fast.set(r, quick || match);
  };
  // AL kuralı: kanıtlı kârlı VE geri kalandan %95 güvenle daha iyi (kârlı sistemde çoğunluğu oluşturan grup, ör.
  // "Session: London", ortalamaya çok yakın olduğu için kural olmaz). Geri kalan yoksa (tek grup) kural da yok.
  const SIG = 1.96;
  setupRows.forEach((r) => {
    const match = (t: Trade) => DEFAULT_SETUP_DIMENSIONS.every((d, i) => dimensionValue(t, d) === r.labels[i]);
    const quick = (t: Trade) => DEFAULT_SETUP_DIMENSIONS.every((d, i) => val(t, d) === r.labels[i]);
    // AL: kanıtlı kârlı VE geri kalandan iyi (kârlı sistemde ortalamanın altındaki bir kurulum "AL" kuralı olmaz)
    if (r.verdict === 'EDGE' && vsRest(sorted.filter(quick)).vsRestZ >= SIG) add('TAKE', r.labels.join(' · '), 'Kurulum', r.edge, match, quick);
    else if (r.verdict === 'LEAK') add('AVOID', r.labels.join(' · '), 'Kurulum', r.edge, match, quick);
  });
  slices.forEach((x) => {
    if (signalStrength(x.edge) !== 'CONFIRMED') return;
    if (x.edge.expectancy > 0 && x.vsRestZ < SIG) return; // kârlı ama geri kalandan belirgin iyi değil: AL kuralı değil
    const match = (t: Trade) => dimensionValue(t, x.dimension) === x.value;
    add(x.edge.expectancy > 0 ? 'TAKE' : 'AVOID', `${x.dimensionLabel}: ${x.value}`, 'Alan', x.edge, match, (t) => val(t, x.dimension) === x.value);
  });
  pairs.forEach((p) => {
    if (Math.abs(p.lift) < PAIR_MIN_LIFT || signalStrength(p.edge) !== 'CONFIRMED') return;
    // Kural yönü fark yönüyle aynı olmalı: alanlarından kötü bir birleşim "AL", iyi bir birleşim "ALMA" olmaz
    if ((p.edge.expectancy > 0 && p.lift <= 0) || (p.edge.expectancy < 0 && p.lift >= 0)) return;
    const match = (t: Trade) => dimensionValue(t, p.dims[0]) === p.values[0] && dimensionValue(t, p.dims[1]) === p.values[1];
    add(p.edge.expectancy > 0 ? 'TAKE' : 'AVOID', p.title, 'Kombinasyon', p.edge, match, (t) => val(t, p.dims[0]) === p.values[0] && val(t, p.dims[1]) === p.values[1]);
  });
  // İki yarı testi: tüm işlemler zamana göre ortadan bölünür; kural iki yarıda da aynı yönde mi?
  const mid = Math.floor(sorted.length / 2);
  const firstHalf = sorted.slice(0, mid);
  const secondHalf = sorted.slice(mid);
  rules.forEach((r) => {
    const m = fast.get(r)!;
    const first = edgeOf(firstHalf.filter(m));
    const second = edgeOf(secondHalf.filter(m));
    r.halves = { first, second, status: halfStatus(first, second, r.kind === 'TAKE' ? 1 : -1) };
  });
  // Alma kuralları: son 7 günde (bugüne göre) kurala uymayan işlemler
  const recent = sorted.filter((t) => t.createdAt > now - 7 * DAY_MS && t.createdAt <= now);
  rules.forEach((r) => {
    if (r.kind !== 'AVOID') return;
    const hit = recent.filter(fast.get(r)!);
    r.recentViolations = { n: hit.length, r: hit.reduce((s, t) => s + rOf(t), 0) };
  });
  return rules.sort((a, b) => (a.kind === b.kind ? b.edge.n - a.edge.n : a.kind === 'TAKE' ? -1 : 1));
}

/**
 * İkili birleşim taraması: tüm giriş alanı çiftleri, her iki değer de girilmiş işlemler. Yeni bilgi taşımayan birleşim
 * (işlemleri alanlardan biriyle aynı) atlanır. lift = birleşim beklentisi − alanların tek başına beklentisi
 * (pozitifse iki alanın iyisi, negatifse kötüsüyle kıyaslanır).
 */
export function scanPairs(
  trades: Trade[],
  minSample = SETUP_MIN_SAMPLE,
  val: ValueOf = dimensionValue,
  minLift = 0,
  dims: SetupDimension[] = scanDimensionsFor(trades, minSample),
): PairSlice[] & { tested: number } {
  const SCAN_DIMENSIONS = dims;
  const need = minSample * 2;
  // Alanların tek başına sonucu tek geçişte (eskiden her yeni değer için tüm işlemler yeniden süzülüyordu)
  const singles = new Map<string, { n: number; exp: number }>();
  {
    const acc = new Map<string, { n: number; sum: number }>();
    for (const t of trades) {
      const r = rOf(t);
      for (const d of SCAN_DIMENSIONS) {
        const k = `${d}=${val(t, d)}`;
        const x = acc.get(k);
        if (x) {
          x.n++;
          x.sum += r;
        } else acc.set(k, { n: 1, sum: r });
      }
    }
    acc.forEach((x, k) => singles.set(k, { n: x.n, exp: Math.round((x.sum / x.n) * 1000) / 1000 }));
  }
  const single = (d: SetupDimension, v: string) => singles.get(`${d}=${v}`) || { n: 0, exp: 0 };
  // Değerler alan başına sayıya çevrilir; her alan çifti için önce sayım (tipli dizi), yalnızca eşiği geçen
  // birleşimlerin işlemleri toplanır. Eskiden her işlem × her çift için metin anahtarlı harita kuruluyordu.
  const D = SCAN_DIMENSIONS.length;
  const N = trades.length;
  const rs = trades.map(rOf);
  let tested = 0;
  const dict: string[][] = SCAN_DIMENSIONS.map(() => []);
  const codes: Int32Array[] = SCAN_DIMENSIONS.map(() => new Int32Array(N));
  SCAN_DIMENSIONS.forEach((d, di) => {
    const index = new Map<string, number>();
    trades.forEach((t, ti) => {
      const v = val(t, d);
      if (v === UNSPECIFIED) {
        codes[di][ti] = -1;
        return;
      }
      let c = index.get(v);
      if (c === undefined) {
        c = dict[di].length;
        dict[di].push(v);
        index.set(v, c);
      }
      codes[di][ti] = c;
    });
  });
  const out: PairSlice[] = [];
  // Aynı işlemleri kapsayan birleşimler tek kez listelenir (ör. "Confirmations: Discount + Yön: Long" ile
  // "Confirmation Sayısı: 1 confirmation + Yön: Long" aynı işlemlerse); alan sırasında önce gelen kalır.
  const seen = new Set<string>();
  const pos = new Map<Trade, number>(trades.map((t, ti) => [t, ti]));
  for (let i = 0; i < D; i++) {
    for (let j = i + 1; j < D; j++) {
      const a = SCAN_DIMENSIONS[i];
      const b = SCAN_DIMENSIONS[j];
      if (FAMILY(a) === FAMILY(b)) continue;
      const ca = codes[i];
      const cb = codes[j];
      const vb = dict[j].length;
      if (!dict[i].length || !vb) continue;
      const counts = new Uint32Array(dict[i].length * vb);
      const sums = new Float64Array(dict[i].length * vb);
      for (let t = 0; t < N; t++) {
        if (ca[t] < 0 || cb[t] < 0) continue;
        const k = ca[t] * vb + cb[t];
        counts[k]++;
        sums[k] += rs[t];
      }
      const keep = new Map<number, Trade[]>();
      counts.forEach((c, k) => {
        if (c < need) return;
        const va = dict[i][Math.floor(k / vb)];
        const vbv = dict[j][k % vb];
        const sa = single(a, va);
        const sb = single(b, vbv);
        if (c === sa.n || c === sb.n) return; // birleşim alanlardan biriyle aynı işlemler
        tested++;
        // Fark eşiğinin altındaki birleşimler hiçbir yerde gösterilmez: tam istatistik hesaplanmaz
        const exp = Math.round((sums[k] / c) * 1000) / 1000;
        const lift = exp >= 0 ? exp - Math.max(sa.exp, sb.exp) : exp - Math.min(sa.exp, sb.exp);
        if (Math.abs(lift) + 1e-9 < minLift) return;
        keep.set(k, []);
      });
      if (!keep.size) continue;
      for (let t = 0; t < N; t++) {
        if (ca[t] < 0 || cb[t] < 0) continue;
        const list = keep.get(ca[t] * vb + cb[t]);
        if (list) list.push(trades[t]);
      }
      keep.forEach((list, k) => {
        const sig = list.map((t) => pos.get(t)).join(',');
        if (seen.has(sig)) return;
        seen.add(sig);
        const va = dict[i][Math.floor(k / vb)];
        const vbv = dict[j][k % vb];
        const sa = single(a, va);
        const sb = single(b, vbv);
        const edge = edgeOf(list);
        const lift = edge.expectancy >= 0 ? edge.expectancy - Math.max(sa.exp, sb.exp) : edge.expectancy - Math.min(sa.exp, sb.exp);
        out.push({ dims: [a, b], values: [va, vbv], title: `${labelOf(a)}: ${va} + ${labelOf(b)}: ${vbv}`, edge, lift });
      });
    }
  }
  return Object.assign(out, { tested });
}

/**
 * Edge raporu (dışa aktarım): her girdinin her değeri tek satır — işlem, WR, net R, beklenti ve %95 aralığı, PF, hüküm.
 * Ekrandaki Edge Özeti ile aynı ölçü (güven aralığı + örneklem eşiği). Boyut içinde beklentiye göre sıralı.
 */
export function edgeReportRows(trades: Trade[], minSample = SETUP_MIN_SAMPLE): Record<string, string | number>[] {
  const valid = trades.filter((t) => typeof t.rr === 'number' && Number.isFinite(t.rr));
  indexTradeOrder(valid);
  const rows: Record<string, string | number>[] = [];
  const push = (dim: string, value: string, list: Trade[], kind = 'Giriş') => {
    const e = edgeOf(list);
    const v = verdictFor(e, minSample);
    rows.push({
      Tür: kind,
      Girdi: dim,
      Değer: value,
      'İşlem': e.n,
      'Kazanma Oranı (%)': round(e.winRate, 1),
      'Net R': round(e.netR),
      'Beklenti (R/İşlem)': round(e.expectancy, 3),
      'Beklenti Alt %95': e.n > 1 ? round(e.expLo, 3) : '-',
      'Beklenti Üst %95': e.n > 1 ? round(e.expHi, 3) : '-',
      'Kâr Faktörü': e.profitFactor >= 999 ? '∞' : round(e.profitFactor),
      'Hüküm': VERDICT_TEXT[v] + (v !== 'LOW_SAMPLE' && signalStrength(e) === 'EARLY' ? ' (Erken Sinyal)' : ''),
    });
  };
  const confDims = scanDimensionsFor(valid, minSample).filter(isConfDimension);
  const reportDims: { id: SetupDimension; label: string }[] = [...SETUP_DIMENSIONS, ...confDims.map((id) => ({ id, label: dimensionLabel(id) }))];
  const val = valueTable(valid, reportDims.map((d) => d.id));
  for (const d of reportDims) {
    const groups = new Map<string, Trade[]>();
    for (const t of valid) {
      const v = val(t, d.id);
      if (v === UNSPECIFIED) continue;
      (groups.get(v) || groups.set(v, []).get(v)!).push(t);
    }
    // Sıralama için beklenti bir kez hesaplanır (karşılaştırıcıda her seferinde yeniden hesaplanıyordu)
    [...groups.entries()]
      .map(([value, list]) => ({ value, list, exp: edgeOf(list).expectancy }))
      .sort((a, b) => b.exp - a.exp)
      .forEach(({ value, list }) => push(d.label, value, list, 'Giriş'));
  }
  // Kurallarım (ekrandaki Edge Özeti ile aynı)
  const summary = computeEdgeSummary(valid, minSample);
  summary.rules.forEach((r) => {
    push(r.kind === 'TAKE' ? 'Kural · AL' : 'Kural · ALMA', r.title, valid.filter(r.match), 'Kural');
    if (r.halves && r.halves.status !== 'THIN') rows[rows.length - 1]['Hüküm'] = `${rows[rows.length - 1]['Hüküm']} · ${r.halves.status === 'CONSISTENT' ? 'iki yarıda tutarlı' : 'şans olabilir'}`;
    if (r.recentViolations?.n) rows[rows.length - 1]['Hüküm'] = `${rows[rows.length - 1]['Hüküm']} · son 7 gün ${r.recentViolations.n} ihlal (${round(r.recentViolations.r)}R)`;
  });
  // Zamanla değişim: son 20 işlem ↔ öncesi
  const drift = computeEdgeDrift(valid);
  if (drift.ready) {
    const dirText = drift.direction === 'STABLE' ? 'Stabil' : `${drift.direction === 'WEAKENING' ? 'Zayıflıyor' : 'Güçleniyor'}${drift.strength === 'EARLY' ? ' (Erken Sinyal)' : ''}`;
    push('Zamanla Değişim', `Son ${DRIFT_RECENT} İşlem`, [...valid].sort(byEntryTime).slice(-DRIFT_RECENT), 'Zaman');
    rows[rows.length - 1]['Hüküm'] = dirText;
    push('Zamanla Değişim', 'Önceki İşlemler', [...valid].sort(byEntryTime).slice(0, -DRIFT_RECENT), 'Zaman');
  }
  // İkili birleşimler: alanların tek başına sonucundan belirgin farklı olanlar
  // İyi ve kötü kombinasyonlar ayrı bölümler: önce en iyiler (beklentiye göre), sonra en kötüler (en çok R kaybettiren önce)
  const pairs = scanPairs(valid, minSample, val, PAIR_MIN_LIFT, scanDimensionsFor(valid, minSample)).filter((p) => Math.abs(p.lift) >= PAIR_MIN_LIFT);
  const pushPair = (p: PairSlice, label: string) => {
    const [a, b] = p.dims;
    const [va, vb] = p.values;
    push(label, p.title, valid.filter((t) => val(t, a) === va && val(t, b) === vb), 'Kombinasyon');
  };
  pairs.filter((p) => p.lift > 0).sort((a, b) => b.edge.expectancy - a.edge.expectancy).forEach((p) => pushPair(p, 'Kombinasyon · En İyi'));
  pairs.filter((p) => p.lift < 0).sort((a, b) => a.edge.netR - b.edge.netR).forEach((p) => pushPair(p, 'Kombinasyon · En Kötü'));
  // Tesadüf testi: ilk yarıda bulunan bulgular, ikinci yarıdaki sonuçlarıyla
  const oos = validateOutOfSample(valid, minSample);
  const OOS_TEXT: Record<OosStatus, string> = { HELD: 'Tuttu', FAILED: 'Tutmadı', UNTESTED: 'Az Veri' };
  const testHalf = [...valid].sort(byEntryTime).slice(Math.floor(valid.length / 2));
  oos.findings.forEach((f) => {
    push(`Tesadüf Testi · ${f.kind === 'TAKE' ? 'AL' : 'ALMA'}`, f.title, testHalf.filter(f.match), 'Tesadüf Testi');
    rows[rows.length - 1]['Hüküm'] = `${OOS_TEXT[f.status]} (ilk yarı ${round(f.discovery.expectancy, 3)}R/işlem, ${f.discovery.n} işlem → ikinci yarı)`;
  });
  // Kurulumlar (varsayılan boyutların birleşimi)
  buildSetupScorecard(valid, DEFAULT_SETUP_DIMENSIONS, { minSample }).rows.forEach((r) => {
    const list = valid.filter((t) => DEFAULT_SETUP_DIMENSIONS.map((d) => val(t, d)).join(' | ') === r.key);
    push('Kurulum (Asia Range · İşlem Tipi)', r.labels.join(' · '), list, 'Kurulum');
  });
  return rows;
}

/* ------------------------------------------------------------------ */
/* Tesadüf testi (out-of-sample)                                       */
/* ------------------------------------------------------------------ */

const OOS_MIN_TOTAL = 40;
export type OosStatus = 'HELD' | 'FAILED' | 'UNTESTED';
export interface OosFinding {
  title: string;
  kind: 'TAKE' | 'AVOID';
  source: 'Kurulum' | 'Alan' | 'Kombinasyon';
  /** İlk yarıda (keşif) */
  discovery: EdgeStats;
  /** İkinci yarıda (sınama): keşifte hiç kullanılmamış işlemler */
  test: EdgeStats;
  status: OosStatus;
  match: (t: Trade) => boolean;
}
export interface OosResult {
  ready: boolean;
  need: number;
  /** İkinci yarının ilk işleminin zamanı */
  splitAt: number | null;
  findings: OosFinding[];
  held: number;
  failed: number;
  untested: number;
}

/**
 * Tesadüf testi: bulgular işlemlerin yalnızca ilk yarısında aranır (Edge Özeti'yle aynı tarama), sonra hiç görülmemiş
 * ikinci yarıda sınanır. Çok sayıda alan / birleşim tarandığında bazı "parlak" sonuçlar şans eseri çıkar; ikinci yarıda
 * aynı yönde tutan bulgu gerçek olma olasılığı yüksek olandır. Tutma oranı, taramanın genel güvenilirliğini gösterir.
 */
export function validateOutOfSample(trades: Trade[], minSample = SETUP_MIN_SAMPLE): OosResult {
  const sorted = trades.filter((t) => typeof t.rr === 'number' && Number.isFinite(t.rr)).sort(byEntryTime);
  const base: OosResult = { ready: false, need: OOS_MIN_TOTAL, splitAt: null, findings: [], held: 0, failed: 0, untested: 0 };
  if (sorted.length < OOS_MIN_TOTAL) return base;
  indexTradeOrder(sorted);
  const mid = Math.floor(sorted.length / 2);
  const discovery = sorted.slice(0, mid);
  const testSet = sorted.slice(mid);
  const s = computeEdgeSummary(discovery, minSample);
  indexTradeOrder(sorted); // keşif kendi listesini indekslemiş olabilir (uygulamada global sıra varken etkisiz)

  const cands: Array<Omit<OosFinding, 'test' | 'status'>> = [];
  const setupMatch = (labels: string[]) => (t: Trade) => DEFAULT_SETUP_DIMENSIONS.every((d, i) => dimensionValue(t, d) === labels[i]);
  s.bestSetups.forEach((r) => cands.push({ title: r.labels.join(' · '), kind: 'TAKE', source: 'Kurulum', discovery: r.edge, match: setupMatch(r.labels) }));
  s.worstSetups.forEach((r) => cands.push({ title: r.labels.join(' · '), kind: 'AVOID', source: 'Kurulum', discovery: r.edge, match: setupMatch(r.labels) }));
  const sliceMatch = (x: DimensionSlice) => (t: Trade) => dimensionValue(t, x.dimension) === x.value;
  s.strengths.forEach((x) => cands.push({ title: `${x.dimensionLabel}: ${x.value}`, kind: 'TAKE', source: 'Alan', discovery: x.edge, match: sliceMatch(x) }));
  s.leaks.forEach((x) => cands.push({ title: `${x.dimensionLabel}: ${x.value}`, kind: 'AVOID', source: 'Alan', discovery: x.edge, match: sliceMatch(x) }));
  const pairMatch = (p: PairSlice) => (t: Trade) => dimensionValue(t, p.dims[0]) === p.values[0] && dimensionValue(t, p.dims[1]) === p.values[1];
  s.bestPairs.forEach((p) => cands.push({ title: p.title, kind: 'TAKE', source: 'Kombinasyon', discovery: p.edge, match: pairMatch(p) }));
  s.worstPairs.forEach((p) => cands.push({ title: p.title, kind: 'AVOID', source: 'Kombinasyon', discovery: p.edge, match: pairMatch(p) }));

  const findings: OosFinding[] = cands.map((c) => {
    const hit = testSet.filter(c.match);
    const test = edgeOf(hit);
    const rest = testSet.filter((t) => !c.match(t));
    const restExp = rest.length ? rest.reduce((a, t) => a + rOf(t), 0) / rest.length : 0;
    // AL bulgusu ikinci yarıda da kârlı VE geri kalandan iyi, ALMA bulgusu ikinci yarıda da kaybettiren VE geri kalandan kötü
    // olmalı (yalnızca sıfırla kıyas, kârlı sistemde AL'leri, zararlı sistemde ALMA'ları kendiliğinden "Tuttu" yapıyordu).
    const held = c.kind === 'TAKE' ? test.expectancy > 0 && test.expectancy > restExp : test.expectancy < 0 && test.expectancy < restExp;
    const status: OosStatus = test.n < HALF_MIN ? 'UNTESTED' : held ? 'HELD' : 'FAILED';
    return { ...c, test, status };
  });
  const order: Record<OosStatus, number> = { FAILED: 0, HELD: 1, UNTESTED: 2 };
  findings.sort((a, b) => order[a.status] - order[b.status] || b.test.n - a.test.n);
  return {
    ready: true,
    need: OOS_MIN_TOTAL,
    splitAt: testSet[0]?.createdAt ?? null,
    findings,
    held: findings.filter((f) => f.status === 'HELD').length,
    failed: findings.filter((f) => f.status === 'FAILED').length,
    untested: findings.filter((f) => f.status === 'UNTESTED').length,
  };
}

export interface EdgeAnalysis {
  summary: EdgeSummary;
  oos: OosResult;
}
const analysisCache = new WeakMap<Trade[], { key: string; value: EdgeAnalysis }>();

/**
 * Edge Özeti ekranının ağır hesabı (özet + tesadüf testi), girdi listesine bağlı saklanır. Alt sekme her açılışta yeniden
 * kurulduğu için eskiden her dönüşte baştan hesaplanıyordu (800 işlemde yarım saniye); şimdi aynı liste ve aynı takvim
 * gününde sonuç anında gelir. Liste değişince (işlem / filtre) yeniden hesaplanır; WeakMap
 * olduğu için eski listeler bellekte tutulmaz. Dönen nesne salt okunurdur.
 */
export function cachedEdgeAnalysis(trades: Trade[], now: number = Date.now()): EdgeAnalysis {
  // "Son 7 gün" ihlalleri bugüne göre sayıldığı için anahtar takvim günüdür
  const key = String(Math.floor(now / DAY_MS));
  const hit = analysisCache.get(trades);
  if (hit && hit.key === key) return hit.value;
  const value: EdgeAnalysis = { summary: computeEdgeSummary(trades, SETUP_MIN_SAMPLE, now), oos: validateOutOfSample(trades) };
  analysisCache.set(trades, { key, value });
  return value;
}
