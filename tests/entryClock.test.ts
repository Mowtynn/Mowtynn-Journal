import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryRank, entryTimestamp, nyClockToTr, nyDateKey, nyInputToTs, recentSince, shiftDay, trClockToNy, trInput, trNow, trToday } from '../src/lib/tradingTime';
import { hourBucketOrder } from '../src/lib/edgeStats';
import { canonicalSession, SESSIONS, sessionForEntry } from '../src/lib/sessions';
import { asksEntryClock, byEntryTime, hasRenamedValues, isValidTrade, normalizeTrade } from '../src/lib/tradeModel';
import { trade } from './fixtures';

/* Tarih ve gün Türkiye takvimidir (gece yarısı değişir); giriş saati ve ondan gelen session New York saatidir. */

const clocks = Array.from({ length: 1440 }, (_, i) => `${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`);
const minutes = (c: string) => Number(c.slice(0, 2)) * 60 + Number(c.slice(3));

test("session yalnızca ASIA, LON, NY: günün her dakikası en yakın session'a düşer", () => {
  assert.deepEqual([...SESSIONS], ['ASIA', 'LON', 'NY']);
  // Session'ların kendi saatleri; aradaki dakikanın session'ı uzaklıkla bulunur (eşitse başlayacak olan)
  const own = { ASIA: [17 * 60, 24 * 60], LON: [2 * 60, 5 * 60], NY: [7 * 60, 17 * 60] } as const;
  for (const c of clocks) {
    const t = minutes(c);
    const gaps = SESSIONS.map((s) => {
      const [from, to] = own[s];
      if (t >= from && t < to) return { s, gap: 0, next: true };
      const before = (from - t + 1440) % 1440;
      const after = (t - to + 1440) % 1440;
      return before <= after ? { s, gap: before, next: true } : { s, gap: after, next: false };
    }).sort((a, b) => a.gap - b.gap || Number(b.next) - Number(a.next));
    assert.equal(sessionForEntry(c), gaps[0].s, c);
  }
  const say = (from: string, to: string) => clocks.slice(minutes(from), minutes(to) + 1).map(sessionForEntry);
  assert.ok(say('01:00', '05:59').every((s) => s === 'LON'));
  assert.ok(say('06:00', '16:59').every((s) => s === 'NY'));
  assert.ok([...say('17:00', '23:59'), ...say('00:00', '00:59')].every((s) => s === 'ASIA'));
  for (const bad of ['', '24:00', '9:05', '0905', undefined, null]) assert.equal(sessionForEntry(bad), '', String(bad));
});

test('eski session adları bugünkü adına çevrilir; tanınmayan ad giriş saatinden bulunur, saat de yoksa kalır', () => {
  const beklenen: Record<string, string[]> = {
    ASIA: ['Asia', 'asia kz', 'Asya', 'Asian Range', 'ASIA'],
    LON: ['London', 'London KZ', 'Londra', 'LON', 'ldn', 'London Close'],
    NY: ['NY', 'NY AM', 'ny pm', 'New York', 'New York PM', 'NY Lunch', 'Lunch', 'NYC'],
  };
  for (const [ad, eski] of Object.entries(beklenen)) for (const x of eski) assert.equal(canonicalSession(x), ad, x);
  assert.equal(canonicalSession('Overlap', '09:10'), 'NY');
  assert.equal(canonicalSession('Overlap'), 'Overlap');
  assert.equal(canonicalSession('Long Island'), 'Long Island'); // benzeyen ama farklı ad
  assert.equal(canonicalSession('  '), '');
});

test('gün Türkiye takvimidir: yazın da kışın da Türkiye\'de gece yarısı değişir, hafta sonu kendi günüdür', () => {
  const at = (iso: string) => trInput(Date.parse(iso));
  assert.equal(at('2026-12-22T20:59:00Z'), '2026-12-22T23:59');
  assert.equal(at('2026-12-22T21:00:00Z'), '2026-12-23T00:00');
  assert.equal(at('2026-07-14T20:59:00Z'), '2026-07-14T23:59');
  assert.equal(at('2026-07-14T21:00:00Z'), '2026-07-15T00:00');
  assert.equal(at('2026-12-31T21:30:00Z'), '2027-01-01T00:30'); // yıl dönümü
  // Cumartesi ve Pazar: seçilen gün o gündür, Cuma'ya çekilmez
  assert.equal(trToday(Date.parse('2026-12-19T12:00:00Z')), '2026-12-19');
  assert.equal(trToday(Date.parse('2026-12-20T12:00:00Z')), '2026-12-20');
  const d = trNow(Date.parse('2026-12-22T21:05:00Z'));
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()], [2026, 11, 23, 0, 5]);
  assert.equal(shiftDay('2027-01-01', -1), '2026-12-31');
  assert.equal(shiftDay('2028-02-28', 1), '2028-02-29');
});

test('New York saati o Türkiye gününde hangi saate denk gelir: kışın 8, yazın 7 saat ileri; geçiş haftaları dahil', () => {
  assert.equal(nyClockToTr('2026-12-23', '05:20'), '13:20');
  assert.equal(nyClockToTr('2026-12-23', '18:30'), '02:30'); // New York'ta 22 Aralık akşamı
  assert.equal(nyClockToTr('2026-12-23', '16:30'), '00:30');
  assert.equal(nyClockToTr('2026-07-14', '05:20'), '12:20');
  assert.equal(nyClockToTr('2026-07-14', '17:00'), '00:00');
  assert.equal(nyClockToTr('2027-03-12', '05:20'), '13:20');
  assert.equal(nyClockToTr('2027-03-15', '05:20'), '12:20');
  assert.equal(nyClockToTr('2027-11-08', '05:20'), '13:20');
  // Eski kayıtları çeviren işlevin tersi: Türkiye → New York → Türkiye aynı saat
  for (const day of ['2026-12-29', '2026-07-14', '2027-03-15', '2027-11-08']) for (const c of clocks.filter((_, i) => i % 7 === 0)) assert.equal(nyClockToTr(day, trClockToNy(day, c)!), c, `${day} ${c}`);
  for (const [d, c] of [['', '05:20'], ['2026-12-29', ''], ['2026-12-29', '24:00'], ['29.12.2026', '05:20']]) assert.equal(nyClockToTr(d, c), null, `${d} ${c}`);
});

test('kayıt damgası: işlem her saatte seçilen Türkiye gününde kalır, aynı günün işlemleri giriş sırasıyla dizilir', () => {
  // Kış, yaz, geçiş günlerinin çevresi ve hafta sonu
  for (const day of ['2026-12-29', '2026-07-14', '2027-03-12', '2027-03-14', '2027-03-15', '2027-11-05', '2027-11-07', '2027-11-08', '2028-02-29', '2026-12-20']) {
    for (const c of clocks) assert.equal(nyDateKey(entryTimestamp(day, c)!), day, `${day} ${c}`);
  }
  // Kışın Türkiye günü New York'ta 16:00'da başlar: gece (ASIA) → London → NY
  const sirali = [...clocks].sort((a, b) => entryTimestamp('2026-12-29', a)! - entryTimestamp('2026-12-29', b)!);
  assert.deepEqual([sirali[0], sirali[1439]], ['16:00', '15:59']);
  assert.equal(entryTimestamp('2026-12-29', ''), null);
  assert.equal(entryTimestamp('29.12.2026', '05:20'), null);
  assert.equal(entryRank('17:00'), 0);
  assert.equal(entryRank('9:30'), null);
  // Gece girilen ile öğlen girilen aynı günde; gece olan önce
  const gece = trade({ id: 'g', status: 'WIN', rr: 1, createdAt: entryTimestamp('2026-12-29', '20:30')! });
  const oglen = trade({ id: 'o', status: 'WIN', rr: 1, createdAt: entryTimestamp('2026-12-29', '05:20')! });
  assert.deepEqual([oglen, gece].sort(byEntryTime).map((t) => t.id), ['g', 'o']);
});

test('"son N gün" bugünü sayar ve Türkiye gününün başından başlar', () => {
  const now = Date.parse('2026-12-23T09:00:00Z');
  assert.equal(nyDateKey(recentSince(7, now)), '2026-12-17');
  assert.equal(nyDateKey(recentSince(1, now)), '2026-12-23');
  // Gece 00:30 TSİ'de gün çoktan değişti
  assert.equal(nyDateKey(recentSince(1, Date.parse('2026-12-22T21:30:00Z'))), '2026-12-23');
  assert.ok(entryTimestamp('2026-12-17', '16:00')! >= recentSince(7, now));
  assert.ok(entryTimestamp('2026-12-16', '15:59')! < recentSince(7, now));
});

test('Türkiye saatli eski giriş New York saatine çevrilir: kışın 8, yazın 7 saat geri; geçiş haftaları dahil', () => {
  assert.equal(trClockToNy('2026-12-29', '13:20'), '05:20');
  assert.equal(trClockToNy('2026-07-14', '13:20'), '06:20');
  assert.equal(trClockToNy('2026-12-29', '02:30'), '18:30');
  assert.equal(trClockToNy('2026-12-29', '08:00'), '00:00');
  assert.equal(trClockToNy('2027-01-01', '00:10'), '16:10');
  // ABD yaz saatine 14 Mart 2027 Pazar geçer, 7 Kasım 2027'de döner
  assert.equal(trClockToNy('2027-03-12', '13:20'), '05:20');
  assert.equal(trClockToNy('2027-03-15', '13:20'), '06:20');
  assert.equal(trClockToNy('2027-11-05', '13:20'), '06:20');
  assert.equal(trClockToNy('2027-11-08', '13:20'), '05:20');
  for (const [d, c] of [['', '13:20'], ['2026-12-29', ''], ['2026-12-29', '24:00'], ['2026-12-29', '9:05'], ['29.12.2026', '13:20']]) {
    assert.equal(trClockToNy(d, c), null, `${d} ${c}`);
  }
});

test('eski kayıt bir kez çevrilir: Türkiye saati düşer, günü ve session yerinde kalır', () => {
  const eski = (over: Record<string, unknown>) => ({ ...trade({ status: 'WIN', rr: 2 }), ...over }) as never;
  const t = normalizeTrade(eski({ createdAt: nyInputToTs('2026-12-23T13:20')!, entryClock: '13:20', session: 'LON' }));
  assert.deepEqual([t.entryNy, t.session, nyDateKey(t.createdAt), 'entryClock' in t], ['05:20', 'LON', '2026-12-23', false]);
  assert.deepEqual(normalizeTrade(t), t); // ikinci okumada değişmez
  // Gece işlemi: aynı günde kalır, saati New York akşamıdır
  const gece = normalizeTrade(eski({ createdAt: nyInputToTs('2026-12-24T02:30')!, entryClock: '02:30', session: 'Asia' }));
  assert.deepEqual([gece.entryNy, gece.session, nyDateKey(gece.createdAt)], ['18:30', 'ASIA', '2026-12-24']);
  // İki alan birlikteyse kaydı en son eski sürüm yazmıştır: Türkiye saati geçerli
  assert.equal(normalizeTrade(eski({ createdAt: nyInputToTs('2026-12-23T13:20')!, entryNy: '09:00', entryClock: '13:20' })).entryNy, '05:20');
  // Tarihi bozuk kayıtta saat uydurulmaz
  assert.equal('entryNy' in normalizeTrade(eski({ createdAt: Number.NaN, entryClock: '13:20' })), false);
});

test('buluttaki eski biçim bir kez yeniden yazılır, yeni biçim yazılmaz', () => {
  const kontrol = (raw: Record<string, unknown>) => hasRenamedValues(raw, normalizeTrade({ ...trade({ status: 'WIN', rr: 1, createdAt: nyInputToTs('2026-12-23T13:20')! }), ...raw } as never));
  assert.equal(kontrol({ entryClock: '13:20', session: 'LON' }), true);
  assert.equal(kontrol({ session: 'London' }), true);
  assert.equal(kontrol({ entryNy: '05:20', session: 'LON' }), false);
  assert.equal(kontrol({ session: 'NY' }), false);
  assert.equal(kontrol({}), false);
});

test('giriş saati alanı: onarılır, geçersizse düşer; eski "entryTime" etiketiyle karışmaz', () => {
  assert.equal(normalizeTrade(trade({ status: 'WIN', rr: 1, entryNy: '9:05' })).entryNy, '09:05');
  assert.equal('entryNy' in normalizeTrade(trade({ status: 'WIN', rr: 1, entryNy: '25:00' })), false);
  const old = normalizeTrade({ ...trade({ status: 'WIN', rr: 1 }), entryTime: 'London Open' } as never) as unknown as Record<string, unknown>;
  assert.equal('entryTime' in old || 'entryNy' in old, false);
  assert.ok(isValidTrade(trade({ status: 'WIN', rr: 1, entryNy: '05:20' })));
  assert.ok(isValidTrade(trade({ status: 'WIN', rr: 1 })));
  assert.equal(isValidTrade({ ...trade({ status: 'WIN', rr: 1 }), entryNy: '0520' }), false);
});

test('giriş saati 23 Aralık 2026 tarihli işlemden itibaren sorulur', () => {
  assert.equal(asksEntryClock({ createdAt: nyInputToTs('2026-12-22T23:59')! }), false);
  assert.equal(asksEntryClock({ createdAt: nyInputToTs('2026-12-23T00:00')! }), true);
  assert.equal(asksEntryClock({}), true); // yeni form: tarih henüz yazılmadıysa sorulur
});

test('saat dilimleri işlem gününün akışıyla sıralanır: gece → London → NY', () => {
  const keys = ['16:00–17:00', '05:00–06:00', '17:00–18:00', '00:00–01:00', '20:00–21:00', '09:00–10:00'];
  assert.deepEqual([...keys].sort((a, b) => hourBucketOrder(a) - hourBucketOrder(b)), ['17:00–18:00', '20:00–21:00', '00:00–01:00', '05:00–06:00', '09:00–10:00', '16:00–17:00']);
});
