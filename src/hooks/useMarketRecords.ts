import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Trade } from '../types';
import { authFetch } from '../lib/api';
import { queryKey } from '../lib/market/query';
import type { MarketQuery, MarketRecord } from '../lib/market/read';
import { dueMarket, packMarket } from '../lib/market/stored';

export interface MarketUpdate { id: string; market: string }

/** İki soru arası; bu kadar kayıt birikince birlikte yazılır */
const PAUSE_MS = 300;
const TOGETHER = 6;
/** Alınamayan fiyat bir süre sonra yeniden sorulur */
const RETRY_MS = 10 * 60_000;
const IDLE_MS = 5 * 60_000;
/** Uyuyan sunucu bir dakikada açılır; ondan uzun süren istek kopmuş sayılır */
const TIMEOUT_MS = 90_000;

/** Kaydı hazırlanamayan işlem: 'retry' kaynak yanıt vermedi, yeniden sorulur; 'none' yazılan anın fiyatı yok */
export type MarketTrouble = 'retry' | 'none';
const troubles = new Map<string, MarketTrouble>();
const watchers = new Set<() => void>();
const report = (id: string, t: MarketTrouble | null) => {
  if ((troubles.get(id) ?? null) === t) return;
  if (t) troubles.set(id, t);
  else troubles.delete(id);
  watchers.forEach((f) => f());
};
const watch = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; };

/** Ekranda açık olan işlem: kaydı sıranın başında hesaplanır ve beklemeden yazılır */
let opened: string | null = null;
let hurry: (again: boolean) => void = () => {};
/** Şimdi yeniden sor (işlem detayındaki düğme) */
export const retryMarket = (): void => hurry(true);

/** Açık işlemin fiyat kaydı bekleniyorsa öne alınır; dönen değer, hazırlanamadıysa nedeni */
export function useOpenedMarket(id: string | undefined, waiting: boolean): MarketTrouble | null {
  useEffect(() => {
    if (!id || !waiting) return;
    opened = id;
    hurry(false);
    return () => { opened = null; };
  }, [id, waiting]);
  return useSyncExternalStore(watch, () => (id && troubles.get(id)) || null);
}

/**
 * İşlemlerin fiyat kaydını arka planda, sırayla hesaplatır (açık işlem, sonra en yeni) ve sonuçları topluca verir: yeni işlemin grafiği
 * kaydedince birkaç saniyede hazır olur, bir gün sonra devamı da eklenir. Yalnızca sayfa arka plandayken beklenir; girişe, buluta ve
 * tarayıcının "çevrimdışı" bilgisine bakılmaz (üçü de yanılabilir), yanıt gelmezse nedeni işlemde yazar.
 */
export function useMarketRecords(trades: readonly Trade[], onRecords: (list: MarketUpdate[]) => void): void {
  const latest = useRef(trades);
  const write = useRef(onRecords);
  const wake = useRef<() => void>(() => {});
  useEffect(() => { write.current = onRecords; });
  useEffect(() => {
    latest.current = trades;
    wake.current();
  }, [trades]);

  useEffect(() => {
    let live = true;
    let busy = false;
    let timer = 0;
    let failures = 0;
    /** Kaynak arka arkaya vermediyse bu ana kadar yalnızca ekranda açık işlem denenir */
    let paused = 0;
    /** İşlem ve sorusu → bu andan önce yeniden sorulmaz. İşlem düzenlenince soru değişir, hemen sorulur */
    const skip = new Map<string, number>();
    const keyOf = (t: Trade, q: MarketQuery) => `${t.id}|${queryKey(q)}`;
    let ready: MarketUpdate[] = [];
    const flush = () => {
      if (!ready.length) return;
      const list = ready;
      ready = [];
      write.current(list);
    };
    const later = (ms: number) => {
      window.clearTimeout(timer);
      if (live) timer = window.setTimeout(() => void run(), ms);
    };
    const pick = (now: number): { t: Trade; q: MarketQuery } | null => {
      const waiting = new Set(ready.map((x) => x.id));
      let next: { t: Trade; q: MarketQuery } | null = null;
      for (const t of latest.current) {
        if (next && t.id !== opened) continue;
        const q = waiting.has(t.id) ? null : dueMarket(t, now);
        if (q && (skip.get(keyOf(t, q)) ?? 0) <= now) next = { t, q };
        if (next?.t.id === opened) break;
      }
      return next;
    };
    const run = async () => {
      if (!live || busy || document.visibilityState === 'hidden') return;
      const now = Date.now();
      const next = pick(now);
      if (!next) {
        flush();
        later(IDLE_MS);
        return;
      }
      const { t, q } = next;
      if (now < paused && t.id !== opened) {
        flush();
        later(paused - now);
        return;
      }
      busy = true;
      const stop = new AbortController();
      const limit = window.setTimeout(() => stop.abort(), TIMEOUT_MS);
      try {
        const res = await authFetch('/api/market', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q), signal: stop.signal });
        if (!res.ok && res.status !== 400) throw new Error(String(res.status));
        const record = res.ok ? ((await res.json()) as { record: MarketRecord | null }).record : null;
        // Mumu olmayan an (tatil) ya da tanınmayan soru: bu oturumda yeniden sorulmaz. Alınan kayıt da hemen yeniden istenmez
        if (record) ready.push({ id: t.id, market: packMarket(q, record) });
        skip.set(keyOf(t, q), record ? now + RETRY_MS : Infinity);
        report(t.id, record ? null : 'none');
        failures = paused = 0;
        if (ready.length >= TOGETHER || t.id === opened) flush();
      } catch {
        skip.set(keyOf(t, q), now + RETRY_MS);
        report(t.id, 'retry');
        if (++failures >= 3) paused = now + RETRY_MS;
      } finally {
        window.clearTimeout(limit);
        busy = false;
        if (live) later(PAUSE_MS);
        else flush();
      }
    };
    /** Yanıt alınamayan sorular yeniden sorulabilir olur */
    const forgive = () => {
      failures = paused = 0;
      for (const [k, until] of skip) if (until !== Infinity) skip.delete(k);
    };
    wake.current = () => { if (!busy) later(PAUSE_MS); };
    hurry = (again) => {
      if (again) {
        forgive();
        if (opened) report(opened, null);
      }
      if (!busy) later(0);
    };
    const resume = () => later(PAUSE_MS);
    const online = () => { forgive(); resume(); };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', online);
    later(1500);
    return () => {
      live = false;
      wake.current = () => {};
      hurry = () => {};
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', online);
    };
  }, []);
}
