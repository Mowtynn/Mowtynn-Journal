import type { FocusKept, JournalEntry, Note, Trade } from '../types';
import { FOCUS_KEPT_VALUES } from '../types';
import { titleCase } from '../constants/constants';
import { normalizeTrade, openedSecond } from './tradeModel';
import { nyDateKey, toNyInput, trInput } from './tradingTime';

/**
 * Kayıt (işlem / not / günlük) listeleri üzerindeki saf işlemler.
 * App bu fonksiyonlarla iyimser güncelleme, hata durumunda geri alma ve bulut eşitlemesi yapar;
 * mantık burada olduğu için testlerle korunur (eskiden App.tsx içinde, test edilemeyen yerdeydi).
 */

type WithId = { id: string };

/** En yeni önce. Aynı dakikada açılmış işlemlerde platformun saniyesine göre sonraki, saniye yoksa sonra kaydedilen önce gelir: buluttan geri gelen liste satırların yerini değiştirmez */
export const byCreatedDesc = <T extends Pick<Trade, 'createdAt' | 'id' | 'fill'>>(a: T, b: T) =>
  (b.createdAt || 0) - (a.createdAt || 0) || openedSecond(b) - openedSecond(a) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
export const byUpdatedDesc = <T extends Pick<Note, 'updatedAt'>>(a: T, b: T) => (b.updatedAt || 0) - (a.updatedAt || 0);
/** Günlük: YYYY-MM-DD metin sırası tarih sırasıdır (saat dilimine bağlı Date ayrıştırması yok); aynı günde son güncellenen önce */
export const byJournalDateDesc = <T extends Pick<JournalEntry, 'date' | 'updatedAt'>>(a: T, b: T) =>
  (b.date || '').localeCompare(a.date || '') || (b.updatedAt || 0) - (a.updatedAt || 0);

/** Kaydı ekler ya da aynı kimliklinin yerine koyar; sıralama verilirse uygulanır */
export function upsertById<T extends WithId>(list: T[], item: T, sort?: (a: T, b: T) => number): T[] {
  const exists = list.some((x) => x.id === item.id);
  const next = exists ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list];
  return sort ? next.sort(sort) : next;
}

export const removeById = <T extends WithId>(list: T[], id: string): T[] => list.filter((x) => x.id !== id);

/**
 * Başarısız bulut yazımının geri alınması: yeni kayıt listeden çıkar, düzenleme önceki haline döner.
 * (Bu arada başka bir değişiklikle kayıt silinmişse geri getirilmez.)
 */
export function rollbackUpsert<T extends WithId>(list: T[], id: string, previous: T | undefined): T[] {
  if (!previous) return removeById(list, id);
  return list.map((x) => (x.id === id ? previous : x));
}

/** Başarısız bulut silmesinin geri alınması: kayıt listede yoksa geri eklenir */
export function restoreDeleted<T extends WithId>(list: T[], item: T | undefined, sort?: (a: T, b: T) => number): T[] {
  if (!item || list.some((x) => x.id === item.id)) return list;
  const next = [...list, item];
  return sort ? next.sort(sort) : next;
}

/** Yedekten gelen kayıtlar listeye karışır: aynı kimliklinin yerine geçer, diğerleri eklenir. Dosyada iki kez geçen kayıt bir kez alınır */
export function mergeImported<T extends WithId>(list: T[], incoming: readonly T[], sort: (a: T, b: T) => number): T[] {
  if (!incoming.length) return list;
  return [...new Map([...list, ...incoming].map((x) => [x.id, x] as const)).values()].sort(sort);
}

/** Tanımsız değerli alanlar düşer (Firestore ve JSON'da "alan yok" ile "undefined" aynı olsun) */
const dropUndefined = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** Platformdan gelen fiyatlar yalnızca okundukları işlemindir: günü ya da giriş saati değiştirilen işlemde geçersizdir */
const fillFits = (t: Pick<Trade, 'fill' | 'entryNy' | 'createdAt'>): boolean => {
  const at = t.fill?.openedAt;
  return !at || (toNyInput(at).slice(11) === t.entryNy && trInput(at).slice(0, 10) === nyDateKey(t.createdAt));
};

/**
 * İşlem kaydı hazırlığı. Düzenlemede mevcut kayıt + formdan gelen değerler birleşir; formun
 * bilerek boşalttığı (undefined gönderdiği) alanlar kayıttan düşer.
 */
export function prepareTradeSave(
  list: Trade[],
  data: Partial<Trade> & { id?: string; createdAt?: number },
  now: number,
  newId: () => string,
): { trade: Trade; isNew: boolean; previous: Trade | undefined } {
  const previous = data.id ? list.find((t) => t.id === data.id) : undefined;
  const id = data.id || newId();
  const isNew = !previous;
  const merged = dropUndefined({ ...previous, ...data, id, createdAt: data.createdAt || previous?.createdAt || now }) as Trade;
  const moved = previous && (previous.asset !== merged.asset || previous.type !== merged.type);
  if (merged.fill && (moved || !fillFits(merged))) delete merged.fill;
  return { trade: merged, isNew, previous };
}

/**
 * Görüntüden gelen işlemler: yeniler ve eksiği tamamlananlar, kaydedilmeye hazır. Kimlik pozisyonun kendisinden çıkar (shotId): başka
 * cihazdan da eklense işlem bir tanedir, listede olan yeniden eklenmez. `removed`: buluttan silinmiş kimlikler; o işlem yeni kimlikle eklenir
 */
export function prepareShots(list: Trade[], read: readonly Partial<Trade>[], patches: readonly Partial<Trade>[], removed: ReadonlySet<string>, now: number): { fresh: Partial<Trade>[]; list: { trade: Trade; isNew: boolean; previous: Trade | undefined }[] } {
  const fresh = read.filter((t) => !list.some((x) => x.id === t.id)).map((t) => (t.id && removed.has(t.id) ? { ...t, id: undefined } : t));
  const saved = [...fresh, ...patches].map((data, i) => prepareTradeSave(list, data, now + i, () => `trade-${now + i}-${Math.random().toString(36).slice(2, 6)}`));
  return { fresh, list: saved.map((p) => ({ ...p, trade: normalizeTrade(p.trade) })) };
}

/**
 * Giriş yapılmadan (ya da buluta ulaşmadan) tamamlanan işlem: cihazda giriş saati, fiyatlar, fiyat kaydı varken buluttaki halinde yoksa
 * bunlar bulut kaydına eklenir, yoksa ilk eşitlemede silinip giderlerdi. Öteki alanlarda bulut geçerlidir. Eklenecek bir şey yoksa null.
 */
export function missingInCloud(cloud: Trade, local: Trade): Partial<Trade> | null {
  const patch: Partial<Trade> = {};
  if (!cloud.entryNy && local.entryNy && Math.abs(Date.parse(nyDateKey(cloud.createdAt)) - Date.parse(nyDateKey(local.createdAt))) <= 86_400_000) {
    patch.entryNy = local.entryNy;
    patch.createdAt = local.createdAt;
    if (local.session) patch.session = local.session;
  }
  const same = cloud.asset === local.asset && cloud.type === local.type && (patch.entryNy ?? cloud.entryNy) === local.entryNy;
  if (same && !cloud.fill && local.fill) patch.fill = local.fill;
  if (same && !cloud.market && local.market) patch.market = local.market;
  if (!cloud.reason && local.reason) patch.reason = local.reason;
  if (cloud.confirmed === undefined && local.confirmed !== undefined) patch.confirmed = local.confirmed;
  return Object.keys(patch).length ? patch : null;
}

/** Not kaydı hazırlığı (kimlik yoksa yeni) */
export function prepareNoteSave(
  list: Note[],
  data: Note,
  newId: () => string,
): { note: Note; isNew: boolean; previous: Note | undefined } {
  const id = data.id || newId();
  const previous = list.find((n) => n.id === id);
  // Başlıkta her kelimenin ilk harfi büyük; içerik olduğu gibi kalır
  return { note: { ...data, title: titleCase(data.title), id }, isNew: !previous, previous };
}

/**
 * Bulut anlık görüntüsü ile yerel listenin birleştirilmesi. Bulut tek doğru kaynaktır; istisnalar:
 * - `held` (yazımı süren ya da buluta ulaşamamış kayıt): cihazdaki hali geçerlidir. Yeni kayıt listeden düşmez, düzenleme
 *   eski haline dönmez, silinen kayıt geri gelmez.
 * - Cihazda olup bulutta olmayan kayıt yalnızca daha önce buluta ulaştıysa (`synced`) başka cihazda silinmiş sayılır ve
 *   listeden düşer. Buluta hiç gönderilmemiş kayıt kalır ve `unsent` içinde döner.
 * - Önbellek görüntüsünde (`fromServer: false`) bulunmamak silindiği anlamına gelmez: önbellek boşalmış olabilir.
 */
export function mergeCloudSnapshot<T extends WithId>(
  cloud: T[],
  local: T[],
  opts: { fromServer: boolean; held: ReadonlySet<string>; synced: ReadonlySet<string>; sort: (a: T, b: T) => number },
): { list: T[]; unsent: T[] } {
  const { fromServer, held, synced, sort } = opts;
  const inCloud = new Set(cloud.map((x) => x.id));
  const unsent = local.filter((x) => !inCloud.has(x.id) && (held.has(x.id) || !fromServer || !synced.has(x.id)));
  const mine = new Map(local.filter((x) => held.has(x.id)).map((x) => [x.id, x] as const));
  const shown = held.size ? cloud.map((x) => (held.has(x.id) ? mine.get(x.id) : x)).filter((x): x is T => x !== undefined) : cloud;
  return { list: reconcileList(local, [...shown, ...unsent].sort(sort)), unsent };
}

/** İki kaydın içerik olarak aynı olup olmadığı (anahtar sırası önemsiz; undefined alan = alan yok) */
export function sameRecord(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const bb = b as unknown[];
    return a.length === bb.length && a.every((v, i) => sameRecord(v, bb[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao).filter((k) => ao[k] !== undefined);
  const bk = Object.keys(bo).filter((k) => bo[k] !== undefined);
  return ak.length === bk.length && ak.every((k) => sameRecord(ao[k], bo[k]));
}

/**
 * Yapısal paylaşım: içeriği değişmeyen kayıtlar önceki nesneyle aynı kalır; hiçbir şey değişmediyse önceki
 * dizi döner. Böylece bulut / diğer sekme aynı veriyi tekrar gönderdiğinde liste, analizler ve yerel kayıt
 * yeniden hesaplanmaz (React aynı referansı görünce çizimi atlar).
 */
export function reconcileList<T extends WithId>(prev: readonly T[], next: T[]): T[] {
  if (prev.length === 0 && next.length === 0) return prev as T[];
  const byId = new Map(prev.map((x) => [x.id, x] as const));
  let changed = prev.length !== next.length;
  const out = next.map((item, i) => {
    const old = byId.get(item.id);
    const kept = old && sameRecord(old, item) ? old : item;
    if (kept !== prev[i]) changed = true;
    return kept;
  });
  return changed ? out : (prev as T[]);
}

/* ---------- okuma onarımı (yerel kopya, bulut, yedek) ---------- */

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const ts = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback);
const MOODS = ['excellent', 'good', 'neutral', 'bad', 'terrible'] as const;

/** Bozuk / eksik alanlı not kaydını onarır; kimliği yoksa null (liste ve sıralama çökmesin) */
export function normalizeNote(raw: unknown): Note | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id) return null;
  const createdAt = ts(r.createdAt, 0);
  const updatedAt = ts(r.updatedAt, createdAt);
  return dropUndefined({
    id: r.id,
    title: titleCase(str(r.title)),
    content: str(r.content),
    createdAt: createdAt || updatedAt,
    updatedAt,
    isPinned: r.isPinned === true ? true : undefined,
  });
}

/** Bozuk / eksik alanlı günlük kaydını onarır; kimliği ya da geçerli tarihi yoksa null */
export function normalizeJournal(raw: unknown): JournalEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id) return null;
  if (typeof r.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return null;
  const createdAt = ts(r.createdAt, 0);
  const updatedAt = ts(r.updatedAt, createdAt);
  const w = r.weekly && typeof r.weekly === 'object' ? (r.weekly as Record<string, unknown>) : null;
  return dropUndefined({
    id: r.id,
    date: r.date,
    title: titleCase(str(r.title)),
    content: str(r.content),
    mood: MOODS.includes(r.mood as (typeof MOODS)[number]) ? (r.mood as JournalEntry['mood']) : undefined,
    tags: Array.isArray(r.tags) ? r.tags.filter((x): x is string => typeof x === 'string') : undefined,
    isFavorite: r.isFavorite === true ? true : undefined,
    weekly: w ? { good: str(w.good), avoid: str(w.avoid), focus: str(w.focus) } : undefined,
    focusKept: FOCUS_KEPT_VALUES.includes(r.focusKept as FocusKept) ? (r.focusKept as FocusKept) : undefined,
    createdAt: createdAt || updatedAt,
    updatedAt,
  });
}

export const normalizeNotes = (v: unknown): Note[] =>
  Array.isArray(v) ? v.map(normalizeNote).filter((x): x is Note => x !== null) : [];
export const normalizeJournals = (v: unknown): JournalEntry[] =>
  Array.isArray(v) ? v.map(normalizeJournal).filter((x): x is JournalEntry => x !== null) : [];
