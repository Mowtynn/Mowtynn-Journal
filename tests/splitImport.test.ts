import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade } from '../src/types';
import { doubtsIn, ideasOf } from '../src/lib/ideas';
import { prepareShots } from '../src/lib/recordStore';
import { fillPatch, guessR, recordOf, toDrafts, type ShotDraft } from '../src/lib/shotImport';
import { parseShot, type ShotPosition } from '../src/lib/shotText';
import { normalizeTrade } from '../src/lib/tradeModel';

/** MT5 Pozisyonlar'dan okunmuş satır (sayılar uydurma): short, 40 dolar risk, stop 1.20700. Tutar giriş, çıkış ve lottan */
const row = (open: string, close: string, entry: number, exit: number, o: Partial<ShotPosition> = {}): ShotPosition => {
  const stop = o.stop === undefined ? 1.207 : o.stop;
  const lots = o.lots ?? Math.round((40 / ((1.207 - entry) * 1e5)) * 100) / 100;
  return {
    zone: 'mt5', symbol: 'EURUSD', type: 'SHORT', lots, entry, exit, stop, target: null, profit: Math.round((entry - exit) * lots * 1e7) / 100, swap: 0, fees: 0,
    openedAt: `2027-03-02T${open}`, closedAt: `2027-03-02T${close}`, ticket: null, place: { y: 0, h: 6, top: -3, bottom: 3 }, ...o,
  };
};
/** Riski bölünmüş işlem: +3R ve -1R; `earlier` aynı hesabın daha eski işlemi */
const first = row('10:12:05', '15:20:10', 1.205, 1.199, { ticket: '5001' });
const second = row('10:40:31', '16:02:44', 1.2055, 1.207, { ticket: '5007' });
const earlier = row('08:01:15', '08:55:00', 1.204, 1.207, { ticket: '4990', stop: 1.207 });

let saves = 0;
/** İçe aktarma penceresinin yaptığı: okunanlar kayıtlarla eşlenir, seçili gelenler kaydedilir */
function importShots(list: Trade[], positions: ShotPosition[], all = false): { list: Trade[]; drafts: ShotDraft[]; added: number; patched: number } {
  const drafts = toDrafts(positions, list, ['EURUSD', 'XAUUSD']);
  const fresh = drafts.filter((d) => !d.existing && !fillPatch(d) && (all || (!d.twin && !d.suspect)));
  const patches = drafts.flatMap((d) => fillPatch(d) ?? []);
  const saved = prepareShots(list, fresh.map((d) => recordOf(d, d.r ?? guessR(d) ?? 0, 'PROP')), patches, new Set(), ++saves * 1000);
  const next = [...list];
  for (const { trade } of saved.list) { const i = next.findIndex((t) => t.id === trade.id); if (i < 0) next.push(trade); else next[i] = trade; }
  return { list: next, drafts, added: fresh.length, patched: patches.length };
}
const rs = (list: readonly Trade[]) => ideasOf(list).map((t) => t.rr).sort((a, b) => b - a);

test('Aynı görüntüdeki iki giriş aynı hesaptandır: tek işlem, +1R. Görüntü yeniden yüklenince hiçbir şey değişmez', () => {
  const one = importShots([], [second, first, earlier]);
  assert.deepEqual([one.added, one.list.map((t) => t.rr).sort((a, b) => b - a), rs(one.list)], [3, [3, -1, -1], [1, -1]]);
  assert.equal(new Set(one.list.map((t) => t.fill!.account)).size, 1);
  const again = importShots(one.list, [second, first, earlier]);
  assert.deepEqual([again.added, again.patched, again.list], [0, 0, one.list]);
  // İkinci cihaz aynı görüntüden aynı kaydı üretir
  assert.deepEqual(importShots([], [first, earlier, second]).list.map((t) => [t.id, t.fill]).sort(), one.list.map((t) => [t.id, t.fill]).sort());
  // Kayıt buluttan, yedekten ve eski sürümden geçince anahtar durur
  assert.deepEqual(one.list.map((t) => normalizeTrade(JSON.parse(JSON.stringify(t))).fill), one.list.map((t) => t.fill));
});

test('Girişler ayrı günlerde aktarılsa da hesap bilinir: ortak bir pozisyon gösteren görüntü yeter', () => {
  const monday = importShots([], [first, earlier]);
  // İkinci giriş kapanınca alınan görüntü ilkini de gösteriyor
  assert.deepEqual(rs(importShots(monday.list, [second, first]).list), [1, -1]);
  // Yalnızca daha eski ortak bir işlemi gösteriyor: hesabı onun anahtarından bellidir, öteki hesabın kopyası mı diye sorulmaz
  const later = importShots(monday.list, [second, earlier]);
  assert.deepEqual([later.drafts.find((d) => d.fill.ticket === '5007')!.twin, later.added, rs(later.list)], [false, 1, [1, -1]]);
});

test('Ortak pozisyonu olmayan görüntüler başka hesap olabilir: sorulur, eklenirse ayrı işlemdir ve nedeni sayılır', () => {
  const monday = importShots([], [first, earlier]);
  // Birkaç dakika arayla açılmış: öteki hesabın kopyası olabilir, seçili gelmez
  const asked = importShots(monday.list, [{ ...second, openedAt: '2027-03-02T10:20:31' }]);
  assert.deepEqual([asked.added, asked.drafts[0].twin], [0, true]);
  const kept = importShots(monday.list, [second], true).list;
  assert.deepEqual([rs(kept), doubtsIn(kept, kept)], [[3, -1, -1], { account: 1, stop: 0, plan: 0, lots: 0 }]);
  // Birlikte seçilen iki ayrı hesabın görüntüsü de öyle: aynı anda, aynı yönde, aynı stopla
  const both = importShots([], [{ ...first, shots: [0] }, { ...second, shots: [1] }], true).list;
  assert.deepEqual([both.length, rs(both)], [2, [3, -1]]);
  // Üçüncü bir görüntü iki hesabın aynı olduğunu gösterirse yeni kayıt ikisini bağlar
  const next = row('17:30:09', '18:00:00', 1.204, 1.207, { ticket: '5020' });
  const linked = importShots(both, [next, first, second]).list;
  assert.deepEqual([rs(linked), doubtsIn(linked, linked).account], [[1, -1], 0]);
});

test('MT5 metninden uçtan uca: komisyon ve swap bir kez düşülür, işlem sonucu net toplam bölü toplam risk', () => {
  const text = `Geçmiş
POZISYONLAR EMIRLER ISLEMLER
XAUUSD, buy 0.04 2027.03.04 18:02:11
4 120.50 → 4 150.50 120.00
#70000001 Açılış: 2027.03.04 16:01:00
S/L: 4 110.50 Swap: -0.40
T/P: 4 150.50 Komisyon: -0.80
XAUUSD, buy 0.12 2027.03.04 19:15:40
4 123.83 → 4 110.50 -159.96
#70000009 Açılış: 2027.03.04 16:20:30
S/L: 4 110.50 Swap: 0.00
T/P: 4 150.50 Komisyon: -2.40`;
  const { list } = importShots([], parseShot(text).positions);
  assert.deepEqual(list.map((t) => [t.rr, t.fill!.net]).sort((a, b) => b[0]! - a[0]!), [[3, 118.8], [-1, -162.36]]);
  // (118.80 - 162.36) / (40 + 159.96)
  assert.deepEqual(rs(list), [-0.2]);
});

test('Zarar yönünde genişletilen stop: ilk stop emirden biliniyorsa gerçek zarar, bilinmiyorsa kapanıştaki stop', () => {
  // 20 pip riskle girilmiş, stop 36 pipe açılmış ve orada kapanmış
  const wide = row('10:12:05', '15:20:10', 1.205, 1.2086, { stop: 1.2086, lots: 0.2 });
  const r = (p: ShotPosition) => { const [d] = toDrafts([p], [], ['EURUSD']); return [d.r, guessR(d)]; };
  assert.deepEqual(r({ ...wide, first: { stop: 1.207, target: null } }), [-1.8, null]);
  assert.deepEqual(r(wide), [-1, null]);
  // Girişe çekilmiş stopla kapanan zarar -1R sayılmaz, risk bilinmez; ilk stop biliniyorsa risk durur
  const flat = row('10:12:05', '15:20:10', 1.205, 1.206, { stop: 1.205, lots: 0.2 });
  assert.deepEqual([r(flat), r({ ...flat, first: { stop: 1.207, target: null } })], [[null, null], [-0.5, null]]);
});

test('İlk stop sonradan öğrenilince uygulamanın hesapladığı sonuç düzelir, elle yazılan sonuç durur', () => {
  const wide = row('10:12:05', '15:20:10', 1.205, 1.2086, { stop: 1.2086, lots: 0.2, ticket: '6001' });
  const known = { ...wide, first: { stop: 1.207, target: null } };
  const { list } = importShots([], [wide]);
  assert.equal(list[0].rr, -1);
  const later = importShots(list, [known]);
  assert.deepEqual([later.patched, later.list[0].rr, later.list[0].fill!.first, later.list[0].fill!.stop], [1, -1.8, { stop: 1.207 }, 1.2086]);
  // Elle -2R yazılmış kayıt: yalnızca eksik stop eklenir, not ve etiketler durur
  const typed = [{ ...list[0], rr: -2, notes: 'haber', trend: 'Reversal' }];
  const kept = importShots(typed, [known]).list[0];
  assert.deepEqual([kept.rr, kept.notes, kept.trend, kept.fill!.first], [-2, 'haber', 'Reversal', { stop: 1.207 }]);
  // Bir kez bilinen ilk stop yeniden aktarımda silinmez, sonuç oynamaz
  const again = importShots(later.list, [wide]);
  assert.deepEqual([again.patched, again.list], [0, later.list]);
});

test('Endekste gece maliyeti olan işlem: ilk stop sonradan gelince sonuç yine giderleriyle düzelir', () => {
  // 100 puan riskle girilmiş, stop 50 puana çekilmiş, 45 puan kârla kapanmış; lot başına puan 1 dolar, swap -4
  const p = { ...row('10:12:05', '15:20:10', 25000, 24955, { stop: 25050, lots: 2, ticket: '6002' }), symbol: 'NAS100', profit: 90, swap: -4, fees: 0 };
  const { list } = importShots([], [p]);
  assert.deepEqual([list[0].asset, list[0].rr, list[0].fill!.net], ['NAS100', 0.9, 86]);
  // Yalnızca emirler okunmuş: kâr / zarar bu kez bilinmiyor. 86 / 200
  const known = importShots(list, [{ ...p, profit: null, swap: null, fees: null, first: { stop: 25100, target: null } }]);
  assert.deepEqual([known.patched, known.list[0].rr, known.list[0].fill!.net], [1, 0.4, 86]);
  assert.equal(importShots([{ ...list[0], rr: 0.7 }], [{ ...p, first: { stop: 25100, target: null } }]).list[0].rr, 0.7, 'elle yazılmış');
});

test('Hesap anahtarı tek başına tamamlama nedeni değildir; başka bir eksik tamamlanırken eklenir, eskisi silinmez', () => {
  const { list } = importShots([], [first]);
  const { account, ticket: _t, ...old } = list[0].fill!;
  assert.deepEqual(importShots([{ ...list[0], fill: { ...old, ticket: '5001' } }], [first]).patched, 0);
  const filled = importShots([{ ...list[0], fill: old }], [first]);
  assert.deepEqual([filled.patched, filled.list[0].fill!.account], [1, account]);
  const linked = importShots([{ ...list[0], fill: { ...old, account: 'eskisi' } }], [first]).list[0].fill!.account;
  assert.equal(linked, 'eskisi');
});
