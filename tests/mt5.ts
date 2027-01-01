import type { AccountCategory, Trade } from '../src/types';
import { ideasOf } from '../src/lib/ideas';
import { byCreatedDesc, prepareShots } from '../src/lib/recordStore';
import { fillPatch, guessR, needsLook, recordOf, toDrafts, type ShotDraft } from '../src/lib/shotImport';
import { acrossZones, gather } from '../src/lib/shotLegs';
import { grossOf, netOf, paidR } from '../src/lib/shotMoney';
import type { ShotLeg } from '../src/lib/shotMt5';
import type { ShotPosition } from '../src/lib/shotText';
import { normalizeTrades } from '../src/lib/tradeModel';

/** MT5 ekranlarından okunmuş satırlar ve içe aktarma penceresinin yaptığı. Sayılar uydurmadır */

/** Okunan satırın sonucu, yuvarlanmadan */
export const resultR = (p: ShotPosition): number | null => paidR({ ...p, net: netOf(p), gross: grossOf(p) });
export const place = { y: 0, h: 6, top: -3, bottom: 3 };
export const gold = (o: Partial<ShotPosition>): ShotPosition => ({
  zone: 'mt5', symbol: 'XAUUSD', type: 'LONG', lots: 0.04, entry: 3600, exit: 3630, stop: 3590, target: null, profit: 120, swap: 0, fees: 0,
  openedAt: '2026-12-30T10:01:01', closedAt: '2026-12-30T11:01:01', ticket: '1313101', place, ...o,
});
export const order = (p: ShotPosition, stop: number | null, target: number | null = null): ShotLeg => ({
  view: 'orders', symbol: p.symbol, side: p.type === 'LONG' ? 'buy' : 'sell', dir: null, lots: p.lots, price: p.entry, at: p.openedAt!, profit: null, swap: null, fees: null,
  stop, target, id: p.ticket, order: null, by: null, level: null, place,
});
export type Image = ShotPosition[] | { legs: ShotLeg[] };
interface Choice { kind?: AccountCategory; /** Kullanıcının listede yazdığı sonuç, numarasına göre */ typed?: Record<string, number>; /** İncelenecekler de seçilir */ all?: boolean }
let saves = 0;
/** İçe aktarma penceresinin yaptığı: görüntüler birleşir, satırlar kayıtlarla eşlenir, seçili gelenler kaydedilir */
export function upload(list: Trade[], images: Image[], { kind = 'PROP', typed = {}, all = false }: Choice = {}) {
  const g = gather(images.map((x) => ({ positions: Array.isArray(x) ? x : [], lost: [], ...(Array.isArray(x) ? {} : { legs: x.legs, view: x.legs[0].view }) })));
  const zones = [...new Set(g.positions.map((p) => p.zone))].map((zone) => g.positions.filter((p) => p.zone === zone));
  const drafts = toDrafts(acrossZones(zones), list, ['XAUUSD', 'EURUSD'], g.orders, kind);
  const on = (d: ShotDraft) => all || !needsLook(d);
  const fresh = drafts.filter((d) => !d.existing && !fillPatch(d));
  const patches = drafts.filter(on).flatMap((d) => fillPatch(d) ?? []);
  const hand = (d: ShotDraft): number | undefined => (d.r === null ? typed[d.fill.ticket ?? ''] : undefined);
  const records = fresh.filter(on).map((d) => recordOf(d, hand(d) ?? d.r ?? guessR(d) ?? 0, kind, hand(d) !== undefined));
  const next = [...list];
  for (const { trade } of prepareShots(list, records, patches, new Set(), ++saves * 1000).list) { const i = next.findIndex((t) => t.id === trade.id); if (i < 0) next.push(trade); else next[i] = trade; }
  return { list: next.sort(byCreatedDesc), drafts, added: records.length, patched: patches.length, asked: fresh.filter(needsLook) };
}
export const from = (...rounds: Image[][]) => rounds.reduce<Trade[]>((list, images) => upload(list, images).list, []);
/** Uygulama kapanıp açılmış gibi: kayıt JSON'dan ve temizlikten geçer */
export const reopened = (list: Trade[]) => normalizeTrades(JSON.parse(JSON.stringify(list)));
export const rs = (list: readonly Trade[]) => ideasOf(list).map((t) => t.rr).sort((a, b) => b - a);
/** Kaydın kullanıcıyı ilgilendiren hali; hesap anahtarlarının sırası önemsizdir */
export const state = (list: readonly Trade[]) => list.map((t) => JSON.stringify([t.id, t.rr, t.status, Object.entries({ ...t.fill, account: t.fill?.account?.split(' ').length ? 'var' : 'yok' }).sort()])).sort();
