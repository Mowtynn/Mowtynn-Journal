import { useEffect, useRef } from 'react';
import type { Trade } from '../types';
import { authFetch } from '../lib/api';
import type { MarketRecord } from '../lib/market/read';
import { dueMarket, packMarket } from '../lib/market/stored';

export interface MarketUpdate { id: string; market: string }

/** İki soru arası; bu kadar kayıt birikince birlikte yazılır */
const PAUSE_MS = 300;
const TOGETHER = 6;
/** Alınamayan fiyat bir süre sonra yeniden sorulur */
const RETRY_MS = 10 * 60_000;
const IDLE_MS = 5 * 60_000;

/**
 * İşlemlerin fiyat kaydını arka planda, sırayla hesaplatır (en yeni önce) ve sonuçları topluca verir: yeni işlemin grafiği kaydedince
 * birkaç saniyede hazır olur, bir gün sonra devamı da eklenir. Sayfa arka plandayken ya da internet yokken beklenir.
 */
export function useMarketRecords(trades: readonly Trade[], enabled: boolean, onRecords: (list: MarketUpdate[]) => void): void {
  const latest = useRef(trades);
  const write = useRef(onRecords);
  const wake = useRef<() => void>(() => {});
  useEffect(() => { write.current = onRecords; });
  useEffect(() => {
    latest.current = trades;
    wake.current();
  }, [trades]);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let busy = false;
    let timer = 0;
    let failures = 0;
    /** İşlem → bu andan önce yeniden sorulmaz */
    const skip = new Map<string, number>();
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
    const run = async () => {
      if (!live || busy || document.visibilityState === 'hidden' || !navigator.onLine) return;
      const now = Date.now();
      const waiting = new Set(ready.map((x) => x.id));
      let q = null;
      const next = latest.current.find((t) => !waiting.has(t.id) && (skip.get(t.id) ?? 0) <= now && (q = dueMarket(t, now)));
      if (!next || !q) {
        flush();
        later(IDLE_MS);
        return;
      }
      busy = true;
      let pause = PAUSE_MS;
      try {
        const res = await authFetch('/api/market', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q) });
        if (!res.ok && res.status !== 400) throw new Error(String(res.status));
        const record = res.ok ? ((await res.json()) as { record: MarketRecord | null }).record : null;
        // Mumu olmayan gün (tatil) ya da tanınmayan soru: bu oturumda yeniden sorulmaz
        if (record) ready.push({ id: next.id, market: packMarket(q, record) });
        else skip.set(next.id, Infinity);
        failures = 0;
        if (ready.length >= TOGETHER) flush();
      } catch {
        skip.set(next.id, now + RETRY_MS);
        // Kaynak arka arkaya vermiyorsa bir süre hiç sorulmaz
        if (++failures >= 3) { flush(); pause = RETRY_MS; failures = 0; }
      } finally {
        busy = false;
        later(pause);
      }
    };
    wake.current = () => { if (!busy && !failures) later(PAUSE_MS); };
    const resume = () => later(PAUSE_MS);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    later(1500);
    return () => {
      live = false;
      wake.current = () => {};
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [enabled]);
}
