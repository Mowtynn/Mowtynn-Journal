import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWorker, type Worker } from 'tesseract.js';
import type { Trade } from '../src/types';
import { fillPatch, shotId, toDrafts, type ShotDraft } from '../src/lib/shotImport';
import { gather, halfRows } from '../src/lib/shotLegs';
import { netOf } from '../src/lib/shotMoney';
import { readPicture } from '../src/lib/shotFlow';
import { finish, inkMap, quarterTurn } from '../src/lib/shotImage';
import type { ReadBlock } from '../src/lib/shotLines';
import type { ShotResult } from '../src/lib/shotText';
import { decodePng } from './png';

/**
 * Görüntünün kendisinden başlayan okuma testleri: tests/gorsel içindeki PNG'ler uygulamanın okuyucusuyla okunur. Hepsi sentetiktir (uydurma
 * hesap, MT5 ekranlarının ve bir prop panelinin düzeninde çizildi): gerçek ekranlardaki başarıyı göstermezler, okumanın bozulmasını yakalarlar.
 * Okunan yazıdan sonrası shotLegs, shot ve shotTable testlerindedir.
 */
let worker: Promise<Worker> | null = null;
const reader = () => (worker ??= createWorker('eng', 1, { langPath: 'public/okuyucu', gzip: true, cacheMethod: 'none' }).then(async (w) => { await w.setParameters({ tessedit_pageseg_mode: '6' as never }); return w; }));
after(async () => { await (await worker)?.terminate(); });

interface Shot { w: number; h: number; px: Uint8Array }
const shot = (name: string): Shot => decodePng(readFileSync(new URL(`./gorsel/${name}.png`, import.meta.url)));
async function readPixels({ w, h, px }: Shot): Promise<ShotResult> {
  const recognize = async (bytes: Uint8Array) => (await (await reader()).recognize(Buffer.from(bytes) as never, {}, { text: false, blocks: true })).data.blocks as ReadBlock[] | null;
  return readPicture({ px, map: finish(inkMap(px, w, h)) }, 1, recognize, () => {}, async (steps) => finish(steps));
}
const cache = new Map<string, Promise<ShotResult>>();
const read = (name: string) => { if (!cache.has(name)) cache.set(name, readPixels(shot(name))); return cache.get(name)!; };

const NAMES = ['EURUSD', 'GBPUSD', 'XAUUSD'];
const drafts = async (names: string[], trades: Trade[] = []) => { const g = gather(await Promise.all(names.map(read))); return { ...g, list: toDrafts(g.positions, trades, NAMES, g.orders) }; };
const utc = (s: string) => Date.parse(`2027-03-${s}Z`);

/** Çizilen hesabın pozisyonları: parite, yön, lot, giriş, çıkış, açılış, kapanış (sunucu saati -2), kapanıştaki stop, hedef, giderler düşülmüş tutar */
const ACCOUNT = [
  ['GBPUSD', 'SHORT', 0.5, 1.3035, 1.3035, utc('05T08:00:07'), utc('05T10:30:45'), undefined, 1.298, 0, '70000901'],
  ['XAUUSD', 'SHORT', 0.1, 4204.12, 4190.1, utc('04T07:31:05'), utc('04T09:15:40'), 4211.12, 4190.1, 139.8, '70000622'],
  ['XAUUSD', 'SHORT', 0.1, 4204.15, 4190.1, utc('04T07:31:05'), utc('04T09:15:40'), 4211.12, 4190.1, 140.1, '70000621'],
  ['XAUUSD', 'LONG', 0.2, 4188.4, 4180.9, utc('03T14:05:33'), utc('04T00:10:09'), 4180.9, 4210, -152, '70000417'],
  ['EURUSD', 'LONG', 1, 1.102, 1.10504, utc('02T08:05:12'), utc('02T12:22:31'), 1.1005, 1.1056, 299, '70000101'],
] as const;
const row = ({ trade: t, fill: f }: ShotDraft) => [t.asset, t.type, f.lots, f.entry, f.exit, f.openedAt, f.closedAt, f.stop, f.target, f.net, f.ticket];
const sorted = <T extends readonly unknown[]>(list: readonly T[]) => [...list].sort((a, b) => String(b[10]).localeCompare(String(a[10])));

test('MT5 Android Pozisyonlar (Türkçe, koyu): beş pozisyon her alanıyla; özet ve bakiye işlem sayılmaz', async () => {
  const { list, open, orphans } = await drafts(['mt5-pozisyonlar']);
  assert.deepEqual(sorted(list.map(row)), sorted(ACCOUNT));
  assert.deepEqual([open, orphans, list.filter((d) => d.suspect || d.twin).length], [0, 0, 0]);
  // Stopu girişte kapanan işlemin ilk riski bilinmez: sonucu elle yazılır
  assert.deepEqual(list.map((d) => d.r), [null, 2, 2, -1, 2]);
});

test('MT5 İşlemler ve Emirler: parçalı çıkış tek pozisyon, bekleyen ve reddedilen emir yok, ilk stop emirden', async () => {
  const alone = await drafts(['mt5-islemler']);
  assert.deepEqual(alone.list.map((d) => [d.trade.asset, d.trade.type, d.fill.lots, d.fill.entry, d.fill.exit]), ACCOUNT.map((a) => [a[0], a[1], a[2], a[3], a[4]]));
  assert.equal((await drafts(['mt5-emirler'])).list.length, 0);
  const { list } = await drafts(['mt5-emirler', 'mt5-islemler']);
  assert.equal(list.length, 5);
  assert.deepEqual([list[0].fill.first, list[0].r], [{ stop: 1.305, target: 1.298 }, 0]);
  assert.deepEqual([list[4].fill.first, list[4].fill.by, list[4].r], [{ stop: 1.1005, target: 1.1056 }, 'tp', 2]);
});

test('MT5 iPhone (İngilizce, açık ve koyu) ve masaüstü: aynı hesap, aynı beş pozisyon', async () => {
  const facts = (list: ShotDraft[]) => list.map((d) => [d.trade.asset, d.trade.type, d.fill.lots, d.fill.entry, d.fill.exit, d.fill.closedAt]);
  const truth = ACCOUNT.map((a) => [a[0], a[1], a[2], a[3], a[4], a[6]]);
  const phone = await drafts(['mt5-iphone']);
  assert.deepEqual(facts(phone.list), truth);
  // Açılan kutu listedeki satırın kendisidir, altıncı işlem değil
  const box = await drafts(['mt5-iphone-ayrinti']);
  assert.deepEqual(facts(box.list), truth);
  assert.deepEqual([box.list[4].fill.ticket, box.list[4].fill.stop, box.list[4].fill.net], ['70000101', 1.1005, 299]);
  assert.deepEqual(facts((await drafts(['mt5-masaustu'])).list), truth);
});

test('Aynı hesabın altı ekranı birlikte: beş kayıt; sıra, tekrar ve yeniden aktarım sonucu değiştirmez', async () => {
  const all = ['mt5-pozisyonlar', 'mt5-islemler', 'mt5-emirler', 'mt5-iphone', 'mt5-iphone-ayrinti', 'mt5-masaustu'];
  const { list } = await drafts(all);
  assert.deepEqual(sorted(list.map(row)), sorted(ACCOUNT));
  const ids = (l: ShotDraft[]) => l.map((d) => [shotId(d), d.r, JSON.stringify(d.fill)]);
  assert.deepEqual(ids((await drafts([...all].reverse())).list), ids(list));
  assert.deepEqual(ids((await drafts([...all, 'mt5-islemler', 'mt5-pozisyonlar'])).list), ids(list));
  const trades = list.map((d) => ({ rr: 0, status: 'BREAKEVEN', ...d.trade, id: shotId(d), fill: d.fill, notes: 'not', screenshot: null }) as Trade);
  assert.deepEqual((await drafts([...all].reverse(), trades)).list.map((d) => [d.existing?.id, fillPatch(d)]), list.map((d) => [shotId(d), null]));
});

test('Örtüşen iki panel tablosu: 18 ayrı işlem, 9 kazanç 9 kayıp, +601.97 dolar', async () => {
  for (const names of [['panel-1', 'panel-2'], ['panel-2', 'panel-1']]) {
    const { positions } = await drafts(names);
    const net = positions.map((p) => netOf(p)!);
    assert.deepEqual([positions.length, net.filter((v) => v > 0).length, net.filter((v) => v < 0).length, Math.round(net.reduce((s, v) => s + v, 0) * 100) / 100], [18, 9, 9, 601.97]);
  }
});

test('Grafik görseli işlem değildir', async () => {
  const r = await read('grafik');
  assert.deepEqual([r.positions.length, r.legs?.length ?? 0, r.tables?.length ?? 0], [0, 0, 0]);
});

/** Ekranın bir parçası */
const crop = ({ w, px }: Shot, top: number, bottom: number): Shot => ({ w, h: bottom - top, px: px.slice(top * w * 4, bottom * w * 4) });
/** Yarı boya küçültülmüş (dörder pikselin ortalaması): rakamlar okunaksızlaşır */
const halve = ({ w, h, px }: Shot): Shot => {
  const [W, H] = [w >> 1, h >> 1];
  const out = new Uint8Array(W * H * 4).fill(255);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) out[(y * W + x) * 4 + c] = ([0, 4, w * 4, w * 4 + 4].reduce((s, d) => s + px[(2 * y * w + 2 * x) * 4 + d + c], 0)) >> 2;
  return { w: W, h: H, px: out };
};

test('Kırpık ve bozuk görüntü: yanlış değer güvenilir kayda dönüşmez; net görüntü sonradan gelince tek kayıt kalır', async () => {
  const whole = shot('mt5-pozisyonlar');
  const truth = (d: ShotDraft) => ACCOUNT.some((a) => a[0] === d.trade.asset && a[1] === d.trade.type && a[3] === d.fill.entry && a[4] === d.fill.exit && a[6] === d.fill.closedAt && (d.fill.stop === undefined || d.fill.stop === a[7]));
  const parts = [await readPixels(crop(whole, 0, Math.round(whole.h * 0.55))), await readPixels(crop(whole, Math.round(whole.h * 0.45), whole.h)), await readPixels(halve(whole))];
  for (const part of parts) {
    const { positions, orders } = gather([part]);
    assert.deepEqual(toDrafts(positions, [], NAMES, orders).filter((d) => !d.suspect && !truth(d)).map(row), []);
  }
  // Ortadan bölünen satır iki parçadan tamamlanır; tam görüntü de eklenince sayı değişmez
  assert.equal(toDrafts(gather(parts.slice(0, 2)).positions, [], NAMES).length, 5);
  assert.equal(toDrafts(gather([...parts.slice(0, 2), await read('mt5-pozisyonlar')]).positions, [], NAMES).length, 5);
});

/** Yazı satırlarının üstü ve altı (px), soldaki sütundan */
const textRows = ({ w, h, px }: Shot): [number, number][] => {
  const inked = (y: number) => Array.from({ length: 180 }, (_, x) => Math.abs(px[(y * w + 20 + x) * 4] - px[0])).some((d) => d > 70);
  const out: [number, number][] = [];
  for (let y = 0; y < h; y++) if (inked(y)) { if (out.length && out[out.length - 1][1] === y) out[out.length - 1][1]++; else out.push([y, y + 1]); }
  return out.filter(([a, b]) => b - a > 12);
};

test('Çubuğun altında birkaç pikseli kesik satır: yanlış rakam listeye girmez, tam görüntü varsa eksik sayılmaz', async () => {
  const [whole, full] = [shot('mt5-pozisyonlar'), await read('mt5-pozisyonlar')];
  const rows = textRows(whole);
  // Son iki pozisyonun fiyat satırı: başlığın hemen altındaki
  for (const p of [...full.positions].sort((x, y) => x.place.y - y.place.y).slice(-2)) {
    const line = rows[rows.findIndex(([top]) => top >= p.place.top - 4) + 1];
    const px = whole.px.slice();
    for (let i = (line[1] - 3) * whole.w * 4; i < px.length; i++) px[i] = i % 4 === 3 ? 255 : 33;
    const part = await readPixels({ ...whole, px });
    assert.ok(part.positions.length >= 3 && part.positions.every((x) => full.positions.some((f) => f.entry === x.entry && f.exit === x.exit && f.closedAt === x.closedAt && f.profit === x.profit)));
    assert.deepEqual([halfRows([part])[0].length, halfRows([part, full]).flat().length, gather([part, full]).positions.length], [1, 0, full.positions.length]);
  }
});

test('Yan çevrilmiş ekran düzeltilip okunur', async () => {
  const { w, h, px } = shot('mt5-iphone');
  for (const right of [true, false]) {
    const { positions } = gather([await readPixels({ w: h, h: w, px: quarterTurn(px, w, h, right) })]);
    assert.deepEqual(toDrafts(positions, [], NAMES).map((d) => [d.trade.asset, d.fill.entry, d.fill.exit]), ACCOUNT.map((a) => [a[0], a[3], a[4]]));
  }
});
