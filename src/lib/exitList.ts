/** Listeden çıkan öğeler: kapanış geçişi bitene kadar eski yerlerinde durur */
export interface ExitItem<T> {
  key: string;
  item: T;
  /** Listeden çıktı, kapanıyor */
  leaving: boolean;
  /** Liste ilk çizildiğinde vardı: açılış geçişi oynatmaz */
  still: boolean;
}

/** Aynı anda bundan çok öğe değişirse (arama, filtre) satır satır geçiş oynamaz */
const MAX_MOVES = 2;

/** Yeni liste + önceki listede olup yenisinde olmayanlar (kendilerinden önceki öğenin arkasında). `prev` null: ilk çizim */
export function mergeLeaving<T>(prev: readonly ExitItem<T>[] | null, next: readonly T[], keyOf: (item: T) => string): ExitItem<T>[] {
  const was = new Map((prev ?? []).map((x) => [x.key, x]));
  const many = next.filter((item) => !was.has(keyOf(item))).length > MAX_MOVES;
  const out: ExitItem<T>[] = next.map((item) => {
    const key = keyOf(item);
    return { key, item, leaving: false, still: prev === null || (was.has(key) ? was.get(key)!.still : many) };
  });
  const alive = new Set(out.map((x) => x.key));
  if ((prev ?? []).filter((x) => !alive.has(x.key)).length > MAX_MOVES) return out;
  (prev ?? []).forEach((p, i, all) => {
    if (alive.has(p.key)) return;
    // Önceki listede kendisinden önce gelen ve çıktıda bulunan en yakın öğe
    let at = 0;
    for (let k = i - 1; k >= 0; k--) {
      const j = out.findIndex((x) => x.key === all[k].key);
      if (j >= 0) {
        at = j + 1;
        break;
      }
    }
    out.splice(at, 0, { ...p, leaving: true, still: false });
  });
  return out;
}
