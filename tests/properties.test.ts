import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeWeekReview, weekStartOf } from '../src/lib/weeklyReview';
import { nyDateKey, getNyParts, shiftDay, toNyInput, nyInputToTs } from '../src/lib/tradingTime';
import { NOW, DAY, trade } from './fixtures';
import type { Trade } from '../src/types';

/** Özellik testleri: haftalık özet ve New York saati, kütüphaneden bağımsız ikinci bir hesapla (Intl) karşılaştırılır */

let seed = Number(process.env.PROP_SEED) || 4242;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
const make = (n: number): Trade[] =>
  Array.from({ length: n }, () => {
    const rr = [2.1, -1, -1, 0, 1.4][Math.floor(rnd() * 5)];
    return trade({ rr, status: rr > 0 ? 'WIN' : rr < 0 ? 'LOSS' : 'BREAKEVEN', createdAt: NOW - Math.floor(rnd() * 120) * DAY - Math.floor(rnd() * 1440) * 60_000 });
  });
const weekDays = (ws: string) => Array.from({ length: 7 }, (_, i) => shiftDay(ws, i));
const NY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
const nyKeyIntl = (ts: number) => NY.format(new Date(ts));
const assertClose = (a: number, b: number, path: string) => assert.ok(Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b)), `${path}: ${a} ≠ ${b}`);

test('haftalık değerlendirme bağımsız hesapla aynı: hafta Pazartesi başlar, günler NY takvimine göre', () => {
  const tr = make(160);
  for (const back of [0, 7, 21, 63]) {
    const ws = weekStartOf(nyDateKey(NOW - back * DAY));
    assert.equal(new Date(`${ws}T12:00:00Z`).getUTCDay(), 1, 'hafta başı Pazartesi');
    const days = weekDays(ws);
    const w = computeWeekReview(tr, ws);
    const mine = tr.filter((t) => days.includes(nyKeyIntl(t.createdAt)));
    assert.equal(w.totals.n, mine.length);
    assertClose(w.totals.netR, sum(mine.map((t) => t.rr as number)), 'hafta net R');
    assert.equal(w.totals.wins, mine.filter((t) => t.status === 'WIN').length);
    days.forEach((d, i) => {
      const dayTrades = mine.filter((t) => nyKeyIntl(t.createdAt) === d);
      assert.equal(w.days[i].n, dayTrades.length, `gün ${d}`);
      assertClose(w.days[i].netR, sum(dayTrades.map((t) => t.rr as number)), `gün ${d} R`);
    });
    const prevDays = weekDays(weekStartOf(nyDateKey(Date.parse(`${ws}T12:00:00Z`) - 7 * DAY)));
    assert.equal(w.previous.n, tr.filter((t) => prevDays.includes(nyKeyIntl(t.createdAt))).length, 'önceki hafta');
  }
});

test('NY saati: gün anahtarı, saat ve gün adı Intl ile aynı; form girişi ↔ zaman damgası gidiş-dönüş tutarlı', () => {
  const HM = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const start = Date.UTC(2023, 0, 1);
  const span = Date.UTC(2029, 0, 1) - start;
  // Rastgele anlar + yaz saati geçişlerinin çevresi (dakika dakika)
  const samples: number[] = Array.from({ length: 4000 }, () => start + Math.floor((rnd() * span) / 60_000) * 60_000);
  for (const [y, mo, d] of [[2026, 2, 8], [2026, 10, 1], [2027, 2, 14], [2027, 10, 7], [2025, 2, 9], [2025, 10, 2]]) {
    for (let m = -180; m <= 600; m += 7) samples.push(Date.UTC(y, mo, d, 4, 0) + m * 60_000);
  }
  for (const ts of samples) {
    assert.equal(nyDateKey(ts), nyKeyIntl(ts), `gün anahtarı ${new Date(ts).toISOString()}`);
    const parts = HM.formatToParts(new Date(ts));
    const get = (t: string) => parts.find((p) => p.type === t)!.value;
    const ny = getNyParts(ts)!;
    assert.equal(ny.hour, Number(get('hour')), `saat ${new Date(ts).toISOString()}`);
    assert.equal(ny.minute, Number(get('minute')));
    assert.equal(ny.weekday, WD.indexOf(get('weekday')), 'gün adı');
    // Gidiş-dönüş: aynı an (geri alınan saatte duvar saati iki ana karşılık gelir: 1 saat fark olabilir)
    const back = nyInputToTs(toNyInput(ts));
    assert.ok(back !== null && (back === ts || Math.abs(back - ts) === 3_600_000), `gidiş-dönüş ${new Date(ts).toISOString()} → ${back}`);
    assert.equal(nyDateKey(back as number), nyDateKey(ts));
  }
});
