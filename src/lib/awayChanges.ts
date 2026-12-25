/**
 * Oturum kapalıyken bu cihazda silinen ve değişen kayıtlar. Bulut görüntüsü tek doğru kaynak sayıldığından bunlar tutulmasa girişte silinen
 * geri gelir, düzenlenen eski haline dönerdi. Girişte buluta da işlenir, işlenince listeden düşer.
 *
 * Yalnızca buluta ulaşmış kayıtlar tutulur (syncedIds): ötekiler zaten yeni kayıt olarak gönderilir. Değişen kaydın önceki hali de saklanır:
 * başka cihazda başka bir alanı değişmişse iki değişiklik birleşir.
 */
import { DATA_OWNER_KEY } from './appStorage';
import { sameRecord } from './recordStore';
import { loadSyncedIds, type RecordCollection } from './syncedIds';

export const AWAY_KEY = 'tj_away';

export interface Away {
  gone?: true;
  /** Oturum kapalıyken ilk değiştirilmeden önceki hali */
  base?: Record<string, unknown>;
}
type AwayRecords = Record<string, Away>;
type Store = Partial<Record<RecordCollection, AwayRecords>> & { settings?: Record<string, unknown> };

/** Büyük ve kendiliğinden yenilenen alan: önceki hali saklanmaz */
const DERIVED = 'market';

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function load(): Store {
  try {
    const v = JSON.parse(localStorage.getItem(AWAY_KEY) ?? 'null');
    return isObject(v) ? (v as Store) : {};
  } catch {
    return {};
  }
}

function save(store: Store): void {
  try {
    const kept = Object.entries(store).filter(([, v]) => isObject(v) && Object.keys(v).length);
    if (kept.length) localStorage.setItem(AWAY_KEY, JSON.stringify(Object.fromEntries(kept)));
    else localStorage.removeItem(AWAY_KEY);
  } catch {
    /* depolama kapalı ya da dolu: değişiklik cihazda durur, girişte bulut geçerli olur */
  }
}

/* ---------- kayıtlar ---------- */

export const awayRecords = (col: RecordCollection): AwayRecords => {
  const v = load()[col];
  return isObject(v) ? (v as AwayRecords) : {};
};

/** Kayıtların önceki ve sonraki hali: sonraki yoksa silindi, önceki yoksa geri alındı */
export function noteAway<T extends { id: string }>(col: RecordCollection, changes: readonly { before?: T; after?: T }[]): void {
  const synced = loadSyncedIds(col);
  const store = load();
  const marks: AwayRecords = { ...awayRecords(col) };
  changes.forEach(({ before, after }) => {
    const id = (before ?? after)?.id;
    if (!id || !synced.has(id)) return;
    const mark = marks[id] ?? {};
    if (!after) marks[id] = { ...mark, gone: true };
    else if (before) {
      const { [DERIVED]: _d, ...base } = before as Record<string, unknown>;
      marks[id] = { base: mark.base ?? base };
    } else if (mark.base) marks[id] = { base: mark.base };
    else delete marks[id];
  });
  save({ ...store, [col]: marks });
}

export function settleAway(col: RecordCollection, ids: Iterable<string>): void {
  const store = load();
  const marks = { ...awayRecords(col) };
  let changed = false;
  for (const id of ids) {
    if (!(id in marks)) continue;
    delete marks[id];
    changed = true;
  }
  if (changed) save({ ...store, [col]: marks });
}

/** Alan alan birleştirme: cihazda değişen alan cihazdaki, ötekiler buluttaki haliyle kalır */
function mergeFields<T extends object>(base: Record<string, unknown>, here: T, cloud: T): T {
  const [mine, theirs] = [here as Record<string, unknown>, cloud as Record<string, unknown>];
  const out: Record<string, unknown> = { ...theirs };
  new Set([...Object.keys(mine), ...Object.keys(base)]).forEach((key) => {
    if (key === DERIVED ? mine[key] === undefined : sameRecord(mine[key], base[key])) return;
    if (mine[key] === undefined) delete out[key];
    else out[key] = mine[key];
  });
  return out as T;
}

/** Bulut görüntüsüne cihazdaki değişiklikler işlenir. `changed` ve `gone` buluta da yazılacak olanlardır */
export function applyAway<T extends { id: string }>(cloud: readonly T[], local: readonly T[], marks: AwayRecords): { list: T[]; changed: T[]; gone: T[] } {
  const mine = new Map(local.map((x) => [x.id, x] as const));
  const changed: T[] = [];
  const gone: T[] = [];
  const list = cloud.flatMap((x) => {
    const mark = marks[x.id];
    const here = mine.get(x.id);
    if (mark?.gone && !here) {
      gone.push(x);
      return [];
    }
    if (!mark?.base || !here) return [x];
    const next = mergeFields(mark.base, here, x);
    if (sameRecord(next, x)) return [x];
    changed.push(next);
    return [next];
  });
  return { list, changed, gone };
}

/** Kimliğin içindeki an ("trade-1793389195999-ztby") */
const madeAt = (id: string): number => Number(/\d{13}/.exec(id)?.[0] ?? NaN);
const MOST_OLD_REMOVALS = 5;

/**
 * Bu liste tutulmaya başlamadan önce, oturum kapalıyken silinmiş işlemler: buluta ulaştığı bilinen ama cihazda olmayanlar. Bir kez bakılır.
 * Az sayıda ve cihazdaki en yeni işlemden eski olmalı: liste okunamadıysa ya da son kayıt cihaza yazılamadıysa silinmiş sayılmaz.
 */
export function noteOldRemovals(trades: readonly { id: string }[]): void {
  if (localStorage.getItem(AWAY_KEY) !== null) return;
  const here = new Set(trades.map((t) => t.id));
  const newest = Math.max(0, ...[...here].map(madeAt).filter(Number.isFinite));
  const missing = [...loadSyncedIds('trades')].filter((id) => !here.has(id));
  const marks = missing.length <= MOST_OLD_REMOVALS && missing.every((id) => madeAt(id) < newest) ? missing : [];
  try {
    localStorage.setItem(AWAY_KEY, JSON.stringify({ trades: Object.fromEntries(marks.map((id) => [id, { gone: true }])) }));
  } catch {
    /* depolama kapalı */
  }
}

/* ---------- ayarlar ---------- */

/** Ayarın (tanım listesi, payout'lar, başlangıç günü …) oturum kapalıyken ilk değiştirilmeden önceki hali. Hesabı olmayan cihazda tutulmaz */
export function noteAwaySetting(field: string, before: unknown): void {
  if (!localStorage.getItem(DATA_OWNER_KEY)) return;
  const store = load();
  if (store.settings && field in store.settings) return;
  save({ ...store, settings: { ...store.settings, [field]: before ?? null } });
}

export const awaySettings = (): Record<string, unknown> => load().settings ?? {};

export function settleAwaySettings(fields: readonly string[]): void {
  const { settings, ...rest } = load();
  if (!settings) return;
  save({ ...rest, settings: Object.fromEntries(Object.entries(settings).filter(([k]) => !fields.includes(k))) });
}

const keyOf = (v: unknown): unknown => (isObject(v) && typeof v.id === 'string' ? v.id : v);

/** İki yanda da değişmiş ayar: listelerde cihazda eklenen, değişen ve çıkarılan buluttakine işlenir; tek değerde cihazdaki geçerlidir */
export function mergeAwaySetting(before: unknown, here: unknown, cloud: unknown): unknown {
  if (!Array.isArray(here) || !Array.isArray(cloud)) return here;
  const old = new Map((Array.isArray(before) ? before : []).map((x) => [keyOf(x), x] as const));
  const mine = new Map(here.map((x) => [keyOf(x), x] as const));
  const theirs = new Set(cloud.map(keyOf));
  const kept = cloud.flatMap((x) => {
    const key = keyOf(x);
    if (!mine.has(key)) return old.has(key) ? [] : [x];
    const own = mine.get(key);
    return [sameRecord(own, old.get(key)) ? x : own];
  });
  const added = here.filter((x) => !theirs.has(keyOf(x)) && !old.has(keyOf(x)));
  // Buluttaki liste değişmediyse cihazdaki sıra korunur
  return cloud.length === old.size && sameRecord(cloud, before) ? here : [...kept, ...added];
}
