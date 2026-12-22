import { test } from 'node:test';
import assert from 'node:assert/strict';
import { entryNyClock, nyDateKey, nyHourInTr, nyInputToTs, trAheadOfNy, trClockToNy } from '../src/lib/tradingTime';
import { hourBucketOrder } from '../src/lib/asiaAnalytics';
import { sessionForEntry } from '../src/lib/sessions';
import { asksEntryClock, isValidTrade, normalizeTrade } from '../src/lib/tradeModel';
import { trade } from './fixtures';

/* Giriş saati Türkiye saatiyle girilir; session ve saat analizleri New York karşılığını kullanır. */

test('Türkiye saati → New York: kışın 8, yazın 7 saat geri; gece işlemi önceki akşama düşer', () => {
  assert.equal(trClockToNy('2026-12-29', '13:20'), '05:20');
  assert.equal(trClockToNy('2026-07-14', '13:20'), '06:20');
  assert.equal(trClockToNy('2026-12-29', '02:30'), '18:30');
  assert.equal(trClockToNy('2026-12-29', '08:00'), '00:00');
  assert.equal(trClockToNy('2027-01-01', '00:10'), '16:10');
  // ABD yaz saatine 14 Mart 2027 Pazar 02:00'de geçer (o an Türkiye'de 10:00), 7 Kasım 2027'de döner
  assert.equal(trClockToNy('2027-03-12', '13:20'), '05:20');
  assert.equal(trClockToNy('2027-03-14', '09:59'), '01:59');
  assert.equal(trClockToNy('2027-03-14', '10:00'), '03:00');
  assert.equal(trClockToNy('2027-03-15', '13:20'), '06:20');
  assert.equal(trClockToNy('2027-11-05', '13:20'), '06:20');
  assert.equal(trClockToNy('2027-11-08', '13:20'), '05:20');
  for (const [d, c] of [['', '13:20'], ['2026-12-29', ''], ['2026-12-29', '24:00'], ['2026-12-29', '9:05'], ['29.12.2026', '13:20']]) {
    assert.equal(trClockToNy(d, c), null, `${d} ${c}`);
  }
});

test('işlemin tarihi seçilen Türkiye günüdür: gece girişi de o günde kalır, saati New York akşamıdır', () => {
  // Formun yazdığı: seçilen gün + giriş saati
  const night = trade({ status: 'WIN', rr: 2, entryClock: '02:30', createdAt: nyInputToTs('2026-12-29T02:30')! });
  assert.equal(nyDateKey(night.createdAt), '2026-12-29');
  assert.equal(entryNyClock(night), '18:30');
  assert.equal(entryNyClock(trade({ status: 'WIN', rr: 2 })), null);
  assert.equal(entryNyClock({ createdAt: Number.NaN, entryClock: '13:20' }), null);
});

test('saat dilimi yardımcıları: güncel fark ve NY diliminin Türkiye karşılığı', () => {
  const winter = Date.UTC(2026, 11, 29, 10, 0);
  const summer = Date.UTC(2026, 6, 14, 10, 0);
  assert.equal(trAheadOfNy(winter), 8);
  assert.equal(trAheadOfNy(summer), 7);
  // Gece yarısına yakın anlarda da (New York hâlâ önceki günde)
  assert.equal(trAheadOfNy(Date.UTC(2026, 11, 29, 2, 0)), 8);
  assert.equal(nyHourInTr('05:00–06:00', winter), 'TSİ 13–14');
  assert.equal(nyHourInTr('05:00-06:00', summer), 'TSİ 12–13');
  assert.equal(nyHourInTr('18:00–19:00', winter), 'TSİ 02–03');
  assert.equal(nyHourInTr('15:00–16:00', winter), 'TSİ 23–00');
  assert.equal(nyHourInTr('05:00–05:30', winter), '');
  assert.equal(nyHourInTr('London', winter), '');
});

test('session giriş saatinden gelir; listede o session yoksa bilinen adı yazılır (hiç boş kalmaz)', () => {
  const list = ['London', 'NY AM'];
  const at = (tr: string, sessions = list) => sessionForEntry(trClockToNy('2026-12-29', tr), sessions);
  assert.equal(at('13:20'), 'London'); // 05:20 NY: kill zone dışında ama London bloğunda
  assert.equal(at('08:30'), 'London');
  assert.equal(at('15:10'), 'NY AM');
  assert.equal(at('02:30'), 'Asia');
  assert.equal(at('20:30'), 'NY Lunch');
  assert.equal(at('22:00'), 'NY PM');
  // Kullanıcının kendi adı önce gelir
  assert.equal(at('02:30', ['Asia KZ', 'London']), 'Asia KZ');
  assert.equal(at('22:00', ['New York PM']), 'New York PM');
  assert.equal(sessionForEntry(null, list), '');
  // Piyasanın günü New York 17:00'de döner: sonrası gece (Asia)
  assert.equal(sessionForEntry('16:59', []), 'NY PM');
  assert.equal(sessionForEntry('17:00', []), 'Asia');
  assert.equal(at('01:30'), 'Asia');
});

test('giriş saati alanı: onarılır, geçersizse düşer; eski "entryTime" etiketiyle karışmaz', () => {
  assert.equal(normalizeTrade(trade({ status: 'WIN', rr: 1, entryClock: '9:05' })).entryClock, '09:05');
  assert.equal('entryClock' in normalizeTrade(trade({ status: 'WIN', rr: 1, entryClock: '25:00' })), false);
  const old = normalizeTrade({ ...trade({ status: 'WIN', rr: 1 }), entryTime: 'London Open' } as never) as unknown as Record<string, unknown>;
  assert.equal('entryTime' in old, false);
  assert.equal('entryClock' in old, false);
  assert.ok(isValidTrade(trade({ status: 'WIN', rr: 1, entryClock: '13:20' })));
  assert.ok(isValidTrade(trade({ status: 'WIN', rr: 1 })));
  assert.equal(isValidTrade({ ...trade({ status: 'WIN', rr: 1 }), entryClock: '1320' }), false);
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

test('session kısa adlarla da tanınır: LON, NY, ASIA listede dururken yanına London ya da NY AM eklenmez', () => {
  const kisa = ['ASIA', 'LON', 'NY'];
  const say = new Map<string, number>();
  for (let h = 0; h < 24; h++) {
    for (const m of ['00', '30']) {
      const s = sessionForEntry(`${String(h).padStart(2, '0')}:${m}`, kisa);
      assert.ok(kisa.includes(s), `${h}:${m} → ${s}`);
      say.set(s, (say.get(s) || 0) + 1);
    }
  }
  assert.deepEqual([...say], [['LON', 14], ['NY', 20], ['ASIA', 14]]);
  assert.equal(sessionForEntry('08:00', ['NY', 'NY AM']), 'NY AM'); // bölünmüş ad varsa önce o
  assert.equal(sessionForEntry('14:00', ['NY', 'NY AM']), 'NY');
  assert.equal(sessionForEntry('03:00', ['Londra', 'New York']), 'Londra');
  assert.equal(sessionForEntry('12:15', ['Londra', 'New York']), 'New York');
  assert.equal(sessionForEntry('03:00', ['Long Island']), 'London'); // benzeyen ama farklı ad sayılmaz
});
