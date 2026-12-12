/**
 * Model Kontrolü: 100 işlemde verilecek strateji kararlarının verisi, soru başına tek tablo.
 * Kural koymaz; yalnızca kullanıcının girdilerini gruplar (POI bölgesi, Seviye, bias, SMT, parite, işlem tipi).
 * Hüküm, kurulum karnesindeki aynı kuraldan gelir (beklentinin %95 güven aralığı).
 */
import type { Trade } from '../types';
import { edgeFromR, type EdgeStats } from './asiaAnalytics';
import { dimensionValue, verdictFor, POI_ZONES, UNSPECIFIED, type SetupVerdict } from './setupScorecard';
import { tradeConfirmations, byEntryTime } from './tradeModel';
import { DEFAULT_LEVELS, DEFAULT_TARGETS } from '../constants/constants';

/** Kararların verileceği işlem sayısı */
export const MODEL_CHECK_TARGET = 100;

export interface ModelRow {
  label: string;
  edge: EdgeStats;
  verdict: SetupVerdict;
  trades: Trade[];
}

export interface ModelQuestion {
  id: 'zone' | 'level' | 'target' | 'bias' | 'smt' | 'asset' | 'trend';
  title: string;
  question: string;
  rows: ModelRow[];
  /** Bu soru için alanı boş işlem sayısı */
  unspecified: number;
}

const hasTag = (t: Trade, tag: string) => {
  const want = tag.toLocaleLowerCase('tr');
  return tradeConfirmations(t).some((x) => x.trim().toLocaleLowerCase('tr') === want);
};

function group(
  trades: Trade[],
  valueOf: (t: Trade) => string,
  order: readonly string[] = [],
): { rows: ModelRow[]; unspecified: number } {
  const map = new Map<string, Trade[]>();
  let unspecified = 0;
  trades.forEach((t) => {
    const v = valueOf(t);
    if (!v || v === UNSPECIFIED) {
      unspecified++;
      return;
    }
    const list = map.get(v);
    if (list) list.push(t);
    else map.set(v, [t]);
  });
  const rank = (k: string) => {
    const i = order.findIndex((o) => o.toLocaleLowerCase('tr') === k.toLocaleLowerCase('tr'));
    return i < 0 ? order.length : i;
  };
  const rows = [...map.entries()]
    .map(([label, list]) => {
      const edge = edgeFromR(list.map((t) => Number(t.rr) || 0), list.map((t) => t.status));
      return { label, edge, verdict: verdictFor(edge), trades: list };
    })
    // Bilinen sıra (POI bölgeleri, seviyeler) önce; diğerleri işlem sayısına göre
    .sort((a, b) => rank(a.label) - rank(b.label) || b.edge.n - a.edge.n || a.label.localeCompare(b.label, 'tr'));
  return { rows, unspecified };
}

/** İşlemler (kapanmış; R girilmiş) için yedi karar sorusu. Satır sırası: Seviye ve Target kendi tanım listelerinin sırası */
export function buildModelCheck(
  input: readonly Trade[],
  levelOrder: readonly string[] = DEFAULT_LEVELS,
  targetOrder: readonly string[] = DEFAULT_TARGETS,
): ModelQuestion[] {
  const trades = input.filter((t) => Number.isFinite(Number(t.rr))).slice().sort(byEntryTime);
  const q = (
    id: ModelQuestion['id'],
    title: string,
    question: string,
    valueOf: (t: Trade) => string,
    order?: readonly string[],
  ): ModelQuestion => ({ id, title, question, ...group(trades, valueOf, order) });
  return [
    // POI bölgesi türetilir: SMT Sweep etiketi → gap'siz; yoksa Reversal → 4H+ gap, Continuation → Asia içi 1H gap
    q('zone', 'POI bölgesi', '4H+ gap, Asia içi 1H continuation ve gap\'siz SMT Sweep işlemler ne veriyor?', (t) => dimensionValue(t, 'poiZone'), POI_ZONES),
    // Seviye: Asia'nın ötesindeki referans (alınan seviye, yalnızca FVG ya da Asia'da gap'siz SMT Sweep)
    q('level', 'Seviye', 'Asia\'nın ötesinde hangisi kazandırıyor: alınan seviye, yalnızca FVG ya da SMT Sweep?', (t) => dimensionValue(t, 'level'), levelOrder),
    q('target', 'Target', 'Hangi hedef daha çok TP\'ye ulaşıyor?', (t) => dimensionValue(t, 'target'), targetOrder),
    // Etiketsiz işlem trend yönünde sayılır: cTrend yalnızca bias'a karşı işlemlerde işaretlenir
    q('bias', 'Bias', 'Bias\'a karşı (cTrend) işlemler bias yönündekilerle aynı mı?', (t) => (hasTag(t, 'cTrend') ? 'cTrend' : 'Bias yönünde'), ['Bias yönünde', 'cTrend']),
    // SMT Sweep seviyeyi SMT ile alır: SMT etiketi ayrıca işaretlenmese de SMT var sayılır
    q('smt', 'SMT', 'SMT olan işlemler daha mı iyi?', (t) => (hasTag(t, 'SMT') || dimensionValue(t, 'poiZone') === 'SMT Sweep' ? 'SMT var' : 'SMT yok'), ['SMT var', 'SMT yok']),
    q('asset', 'Parite', 'Hangi parite kalmalı?', (t) => dimensionValue(t, 'asset')),
    q('trend', 'İşlem tipi', 'Continuation mı, reversal mı?', (t) => dimensionValue(t, 'trend'), ['Continuation', 'Reversal']),
  ];
}
