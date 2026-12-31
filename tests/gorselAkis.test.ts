import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { scopeTrades } from '../src/lib/accountScope';
import { edgeOfTrades } from '../src/lib/edgeStats';
import { measuredR } from '../src/lib/market/stored';
import { computeBreakdowns, equityCurve } from '../src/lib/performance';
import { byCreatedDesc, prepareShots, upsertById } from '../src/lib/recordStore';
import { fillPatch, recordOf, toDrafts, type ShotDraft } from '../src/lib/shotImport';
import { gather, halfRows } from '../src/lib/shotLegs';
import type { ShotResult } from '../src/lib/shotText';
import { closeReader, crop, readPixels, shot, type Shot } from './pixels';

/**
 * Uçtan uca: ekranın pikselleri → okuma → eşleştirme → kaydetme → istatistik, uygulamanın kendi fonksiyonlarıyla. Görüntüler sentetiktir
 * (uydurma hesap, MT5 Android düzeni): gerçek ekranlardaki başarıyı göstermez, zincirin bir yerinde bozulmasını yakalar.
 */
after(closeReader);

const NAMES = ['EURUSD', 'GBPUSD', 'XAUUSD'];
const utc = (s: string) => Date.parse(`2027-03-${s}Z`);
/** Çizilen yedi pozisyon: parite, yön, lot, giriş, çıkış, açılış, kapanış (sunucu saati -2), giderler bir kez düşülmüş tutar, emirdeki ilk stop ve hedef, R */
const TRUTH = {
  71000815: ['EURUSD', 'SHORT', 0.5, 1.098, 1.095, utc('11T08:20:30'), utc('11T11:44:02'), 147.5, undefined, null], // stopsuz ve hedefsiz açılmış
  71000733: ['XAUUSD', 'LONG', 0.2, 4188.4, 4188.4, utc('10T12:05:33'), utc('11T00:10:09'), -2, { stop: 4180.9, target: 4210 }, 0], // stopu girişe taşınmış, swap'ı var
  71000622: ['XAUUSD', 'SHORT', 0.1, 4204.12, 4190.1, utc('10T07:31:05'), utc('10T09:15:40'), 139.8, { stop: 4211.12, target: 4190.1 }, 2],
  71000621: ['XAUUSD', 'SHORT', 0.1, 4204.15, 4190.1, utc('10T07:31:05'), utc('10T09:15:40'), 140.1, { stop: 4211.12, target: 4190.1 }, 2],
  71000344: ['GBPUSD', 'SHORT', 0.5, 1.3035, 1.305, utc('09T12:02:33'), utc('09T13:20:47'), -77.5, { stop: 1.305, target: 1.3 }, -1],
  71000207: ['EURUSD', 'LONG', 1, 1.102, 1.1068, utc('09T08:05:12'), utc('09T13:20:11'), 475, { stop: 1.1, target: 1.108 }, 2.4], // 1 lot giriş, 0.40 ve 0.60 lot iki çıkış
  71000101: ['XAUUSD', 'LONG', 0.1, 4201.3, 4194.3, utc('09T06:11:20'), utc('09T07:12:44'), -70.4, { stop: 4194.3, target: 4222.3 }, -1],
} as const;
const factsOf = (t: Pick<Trade, 'asset' | 'type'>, f: NonNullable<Trade['fill']>, r: number | null) => [t.asset, t.type, f.lots, f.entry, f.exit, f.openedAt, f.closedAt, f.net, f.first, r];

/** Telefonun bir ekranı: sabit başlığın altında listenin kaydırılmış parçası. Kenardaki satırlar kesiktir */
const HEAD = 208;
const phone = (s: Shot, from: number): Shot => {
  const [head, list] = [crop(s, 0, HEAD), crop(s, from, Math.min(s.h, from + 1600 - HEAD))];
  const px = new Uint8Array(head.px.length + list.px.length);
  px.set(head.px);
  px.set(list.px, head.px.length);
  return { w: s.w, h: head.h + list.h, px };
};
const CUTS = { islem1: ['akis-islemler', HEAD], islem2: ['akis-islemler', 1400], islem3: ['akis-islemler', 1600], emir1: ['akis-emirler', HEAD], emir2: ['akis-emirler', 1006], pozisyon: ['akis-pozisyonlar', HEAD] } as const;
type Name = keyof typeof CUTS;
const ALL = Object.keys(CUTS) as Name[];
const cache = new Map<string, Promise<ShotResult>>();
const read = (n: Name) => { if (!cache.has(n)) cache.set(n, readPixels(phone(shot(CUTS[n][0]), CUTS[n][1]))); return cache.get(n)!; };
const draftsOf = async (names: readonly Name[], trades: Trade[] = []) => { const g = gather(await Promise.all(names.map(read))); return { ...g, list: toDrafts(g.positions, trades, NAMES, g.orders) }; };

/** Penceredeki Kaydet: yeni satırlar ve eksiği tamamlananlar. `typed`: hesaplanamayan sonuca elle yazılan R, işlem numarasıyla */
const save = (trades: Trade[], drafts: readonly ShotDraft[], typed: Record<string, number> = {}, now = 1): Trade[] => {
  const added = drafts.filter((d) => !d.existing && !d.similar && !d.twin && !d.suspect);
  const { list } = prepareShots(trades, added.map((d) => recordOf(d, d.r ?? typed[d.fill.ticket!] ?? 0, 'PROP')), drafts.flatMap((d) => (d.existing && fillPatch(d)) || []), new Set(), now);
  return list.reduce((acc, p) => upsertById(acc, p.trade, byCreatedDesc), trades);
};
const TYPED = { 71000815: 1.5 };

test('Görüntüden istatistiğe: altı örtüşen ekran, yedi pozisyon, yedi kayıt; giderler bir kez düşülür', async () => {
  const { list, open, orphans } = await draftsOf(ALL);
  assert.deepEqual(Object.fromEntries(list.map((d) => [d.fill.ticket, factsOf(d.trade, d.fill, d.r)])), TRUTH);
  assert.deepEqual([list.length, open, orphans, list.filter((d) => d.suspect || d.twin || d.existing || d.similar).length, halfRows(await Promise.all(ALL.map(read))).flat().length], [7, 0, 0, 0, 0]);
  const trades = save([], list, TYPED);
  // Satışla kapanan alış yeni bir short değildir: yön girişindir
  assert.deepEqual(trades.map((t) => [t.asset, t.type]).sort(), Object.values(TRUTH).map((x) => [x[0], x[1]]).sort());
  const e = edgeOfTrades(scopeTrades(trades, 'PROP'));
  assert.deepEqual([e.n, e.wins, e.losses, e.breakevens, e.netR, e.maxDrawdownR, e.dailyDrawdown], [7, 4, 2, 1, 5.9, 1, undefined]);
  assert.equal(Math.round(trades.reduce((s, t) => s + t.fill!.net!, 0) * 100) / 100, 752.5);
  assert.equal(scopeTrades(trades, 'DEMO').length, 0);
  const { direction, asset } = computeBreakdowns(trades);
  assert.deepEqual([direction, asset].map((b) => b.rows.map((x) => [x.label, x.n, x.netR]).sort()), [[['Long', 3, 1.4], ['Short', 4, 4.5]], [['EURUSD', 2, 3.9], ['GBPUSD', 1, -1], ['XAUUSD', 4, 3]]]);
  // Kapanış sırası saniyesiyle bilinir: eğri kesin, aynı dakikada kapanan ikisi de yerindedir
  assert.deepEqual(equityCurve(trades).map((p) => p.cum), [-1, 1.4, 0.4, 2.4, 4.4, 4.4, 5.9]);
  // İlk stopu hiç yazmayan işlemin R'si elle yazılandır, fiyattan ölçülen hiçbir sonuca girmez; girişe taşınmış stop kayıp değil breakeven'dır
  const [bare, moved] = ['71000815', '71000733'].map((id) => trades.find((t) => t.fill!.ticket === id)!);
  assert.deepEqual([bare.rr, bare.fill!.first, bare.fill!.stop, measuredR(bare)], [1.5, undefined, undefined, null]);
  assert.deepEqual([moved.rr, moved.status, moved.fill!.first?.stop, moved.fill!.stop], [0, 'BREAKEVEN', 4180.9, undefined]);
});

test('Yeniden aktarım: ters sıra, tekrar ve ekran ekran ekleme kayıt sayısını da sonuçları da değiştirmez', async () => {
  const { list } = await draftsOf(ALL);
  const trades = save([], list, TYPED);
  const digest = (l: readonly Trade[]) => l.map((t) => JSON.stringify([t.id, t.rr, factsOf(t, t.fill!, t.rr)])).sort();
  for (const names of [[...ALL].reverse(), [...ALL, 'islem2', 'pozisyon'] as Name[], ['islem1', 'islem2', 'islem3'] as Name[], ['pozisyon'] as Name[]]) {
    const again = await draftsOf(names, trades);
    assert.deepEqual([again.list.filter((d) => !d.existing || fillPatch(d)).length, digest(save(trades, again.list, {}, 2))], [0, digest(trades)], names.join());
  }
  // Boş journal'a ters sırada: aynı kimlikler, aynı kayıtlar
  assert.deepEqual(digest(save([], (await draftsOf([...ALL].reverse())).list, TYPED, 9)), digest(trades));
  // Her ekran tek başına, art arda, iki yönde: pozisyonun yarısını gören ekran ikinci kayıt açmaz
  for (const names of [ALL, [...ALL].reverse()]) {
    let step: Trade[] = [];
    for (const [i, n] of names.entries()) step = save(step, (await draftsOf([n], step)).list, TYPED, 20 + i);
    assert.deepEqual([step.length, step.map((t) => [t.asset, t.type, t.fill!.entry, t.fill!.exit]).sort()], [7, trades.map((t) => [t.asset, t.type, t.fill!.entry, t.fill!.exit]).sort()], names.join());
  }
});

test('Yalnızca kapanış satırları: giriş görünmüyorsa satışla kapanan alıştan yeni short çıkmaz', async () => {
  const s = shot('akis-islemler');
  const [head, rows] = [crop(s, 0, HEAD), crop(s, 1686, 2098)]; // GBPUSD buy out, EURUSD sell out
  const px = new Uint8Array(head.px.length + rows.px.length);
  px.set(head.px);
  px.set(rows.px, head.px.length);
  const g = gather([await readPixels({ w: s.w, h: head.h + rows.h, px })]);
  assert.deepEqual([g.positions.length, g.orphans], [0, 2]);
});

test('Elle kaydedilmiş işlemler: görüntü saniyeyi ve ilk emri tamamlar, elle yazılan R ve not durur; kapanış sırası kesinleşir', async () => {
  const minute = (ms: number) => ms - (ms % 60_000);
  const { list } = await draftsOf(ALL);
  // Aynı üç pozisyon daha önce, saniye yazmayan bir ekrandan eklenmiş ve sonucu elle düzeltilmiş
  const own: Record<string, number> = { 71000101: -1, 71000207: 2.2, 71000344: -1 };
  const old = save([], list.filter((d) => d.fill.ticket! in own)).map((t, i): Trade => {
    const { first: _f, ticket: _t, net: _n, stop: _s, target: _g, by: _b, ...f } = t.fill!;
    return { ...t, id: `eski-${i}`, rr: own[t.fill!.ticket!], notes: 'kendi notum', trend: 'Reversal', fill: { ...f, openedAt: minute(f.openedAt!), closedAt: minute(f.closedAt) } };
  });
  const before = edgeOfTrades(old);
  // Aynı dakikada bir kazanç bir kayıp: hangisi önce kapandı bilinmez, düşüş gün sonundan ölçülür
  assert.deepEqual([before.netR, before.dailyDrawdown, before.maxDrawdownR], [0.2, true, 0]);
  const after = save(old, (await draftsOf(ALL, old)).list, TYPED);
  const kept = after.filter((t) => t.id.startsWith('eski-'));
  assert.equal(after.length, 7);
  assert.deepEqual(kept.map((t) => [t.rr, t.notes, t.trend]).sort(), old.map((t) => [t.rr, t.notes, t.trend]).sort());
  assert.deepEqual(kept.map((t) => factsOf(t, { ...t.fill!, net: undefined }, null)).sort(), kept.map((t) => { const [a, y, l, e, x, o, c, , first] = TRUTH[t.fill!.ticket as unknown as keyof typeof TRUTH]; return [a, y, l, e, x, o, c, undefined, first, null]; }).sort());
  const e = edgeOfTrades(kept);
  assert.deepEqual([e.netR, e.dailyDrawdown, e.maxDrawdownR], [0.2, undefined, 1]);
});

test('Kesik satır tek başına kayda dönüşmez; tamamı başka ekranda görününce tek kayıt olur', async () => {
  const truth = (d: ShotDraft) => { const t = TRUTH[d.fill.ticket as unknown as keyof typeof TRUTH]; return !!t && JSON.stringify(factsOf(d.trade, d.fill, null).slice(0, 5)) === JSON.stringify(t.slice(0, 5)) && d.fill.closedAt === t[6]; };
  // Son satırın başlığı ya da fiyatı ortasından kesik
  for (const bottom of [1492, 1500, 1524, 1532]) {
    const part = await readPixels(crop(shot('akis-pozisyonlar'), 0, bottom));
    const drafts = toDrafts(gather([part]).positions, [], NAMES);
    assert.deepEqual(drafts.filter((d) => !d.suspect && !truth(d)).map((d) => factsOf(d.trade, d.fill, d.r)), [], `${bottom}`);
    assert.ok(drafts.length >= 6, `${bottom}`);
    const whole = toDrafts(gather([part, await read('islem2'), await read('islem3')]).positions, [], NAMES);
    assert.equal(whole.filter((d) => d.fill.openedAt === TRUTH[71000101][5]).length, 1, `${bottom}`);
  }
});
