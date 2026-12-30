import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarMonth, dayTint, weekdayRows } from '../src/lib/calendarMonth';
import { entryTimestamp, nyDateKey } from '../src/lib/tradingTime';
import { trade } from './fixtures';

const at = (day: string, rr: number, clock = '05:20') =>
  trade({ id: `${day}-${clock}`, rr, status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', createdAt: entryTimestamp(day, clock)! });

test('takvim ayı: haftalar Pazartesiden, toplamlar gün ve haftaya doğru dağılır', () => {
  const list = [at('2026-12-01', 3), at('2026-12-03', 2.6), at('2026-12-03', 2, '20:30'), at('2026-12-10', -1), at('2026-11-30', 9), at('2027-01-01', 9)];
  const m = calendarMonth(list, 2026, 11);
  assert.deepEqual([m.key, m.title, m.columns, m.tradingDays, m.netR, m.peak], ['2026-12', 'Aralık 2026', 5, 3, 6.6, 4.6]);
  assert.deepEqual(m.weeks.map((w) => [w.label, w.trades.length, w.netR]), [['1–6 Aralık', 3, 7.6], ['7–13 Aralık', 1, -1], ['14–20 Aralık', 0, 0], ['21–27 Aralık', 0, 0], ['28–31 Aralık', 0, 0]]);
  assert.deepEqual(m.weeks[0].days.map((d) => d?.day ?? null), [null, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(m.weeks[4].days.map((d) => d?.day ?? null), [28, 29, 30, 31, null, null, null]);
  assert.equal(m.weeks[0].days[3]?.netR, 4.6);
});

test('takvim ayı: hafta sonu sütunları yalnızca o günlerde işlem varsa; boş ay sıfırdır', () => {
  assert.equal(calendarMonth([at('2026-12-05', 1)], 2026, 11).columns, 7);
  const bos = calendarMonth([], 2026, 1);
  // 1 Şubat 2026 Pazar: hafta sonu sütunu yokken yalnızca o günü taşıyan ilk hafta boş satır olarak çizilmez
  assert.deepEqual([bos.columns, bos.tradingDays, bos.netR, bos.peak, bos.weeks.length], [5, 0, 0, 1, 4]);
  assert.equal(bos.weeks[0].days[0]?.day, 2);
  assert.equal(calendarMonth([at('2026-02-01', 1)], 2026, 1).weeks.length, 5);
  // Şubat 2027 Pazartesi başlar ve 28 gün sürer: tam dört hafta
  assert.equal(calendarMonth([], 2027, 1).weeks.length, 4);
});

test('takvim ayı: bütün yıl boyunca her gün bir kez ve doğru sütunda; hiçbir işlem kaybolmaz', () => {
  const list = Array.from({ length: 365 }, (_, i) => at(new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), i % 3 ? 1 : -1, i % 2 ? '17:05' : '16:55'));
  let trades = 0;
  for (let mo = 0; mo < 12; mo++) {
    const m = calendarMonth(list, 2026, mo);
    const days = m.weeks.flatMap((w) => w.days.map((d, i) => ({ d, i }))).filter((x) => x.d);
    days.forEach(({ d, i }) => {
      assert.equal((new Date(`${d!.key}T12:00:00Z`).getUTCDay() + 6) % 7, i, d!.key);
      assert.deepEqual(d!.trades.map((t) => nyDateKey(t.createdAt)), [d!.key]);
    });
    assert.deepEqual(days.map((x) => x.d!.day), Array.from({ length: days.length }, (_, k) => k + 1));
    trades += m.weeks.reduce((s, w) => s + w.trades.length, 0);
  }
  assert.equal(trades, 365);
});

test('gün zemini: işarete göre renk, büyüklüğe göre koyuluk; breakeven nötr', () => {
  assert.equal(dayTint(0, 5), 'rgb(45 49 59 / 0.55)');
  assert.equal(dayTint(5, 5), 'rgb(69 186 142 / 0.26)');
  assert.equal(dayTint(-2.5, 5), 'rgb(226 128 128 / 0.18)');
});

test('haftanın günleri: işlem yapılan gün sayısı, toplam ve gün başına ortalama; işlemsiz gün paydaya girmez', () => {
  // 7 ve 14 Aralık 2026 Pazartesi, 8 Aralık Salı, 12 Aralık Cumartesi; 21 Aralık Pazartesi işlemsiz
  const rows = weekdayRows([at('2026-12-07', 2), at('2026-12-07', -1, '20:30'), at('2026-12-14', -1), at('2026-12-08', 3), at('2026-12-12', 1)]);
  assert.deepEqual(rows.map((r) => [r.days, r.netR, r.avgR]), [[2, 0, 0], [1, 3, 3], [0, 0, 0], [0, 0, 0], [0, 0, 0], [1, 1, 1], [0, 0, 0]]);
  // Gece girilen işlem Türkiye'de ertesi günündür: takvimdeki hücresiyle aynı sütun
  assert.deepEqual(weekdayRows([at('2026-12-09', 1, '18:30')]).filter((r) => r.days).map((r) => r.index), [2]);
  assert.ok(weekdayRows([]).every((r) => r.days === 0));
});
