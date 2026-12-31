import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade, TradeFill } from '../src/types';
import { afterLoss, exactClocks, oneADay, tradeDays } from '../src/lib/dayOrder';
import { byCreatedDesc } from '../src/lib/recordStore';
import { applyGlobalFilters } from '../src/lib/tradeFilters';
import { byEntryTime, netROf, statusOfR } from '../src/lib/tradeModel';
import { entryTimestamp, nyInputToTs, toNyInput, trInput } from '../src/lib/tradingTime';

let n = 0;
/** Saati elle yazılmış (`clock`, New York) ya da saatsiz kayıt; `day` Türkiye günü */
const typed = (day: string, clock: string | null, rr: number, t: Partial<Trade> = {}): Trade => ({
  id: `t${++n}`, asset: 'EURUSD', type: 'LONG', rr, status: statusOfR(rr), notes: '', screenshot: null, prop: true,
  createdAt: clock ? entryTimestamp(day, clock)! : nyInputToTs(`${day}T12:00`)!, ...(clock ? { entryNy: clock } : {}), ...t,
});
const utc = (s: string) => Date.parse(`2026-${s}Z`);
/** Platformdan aktarılmış kayıt: açılış ve kapanış anı saniyesiyle ("11-19T09:20:14", UTC) */
const filled = (open: string, close: string, rr: number, t: Partial<Trade> = {}, fill: Partial<TradeFill> = {}): Trade => {
  const at = utc(open);
  return { ...typed('2026-01-05', null, rr), createdAt: nyInputToTs(trInput(at))!, entryNy: toNyInput(at).slice(11), fill: { entry: 1.1, exit: 1.1 + rr / 1000, stop: 1.099, openedAt: at, closedAt: utc(close), ...fill }, ...t };
};
/** `shown` verilmezse hepsi sayılır */
const both = (all: Trade[], shown: readonly Trade[] = all) => {
  const [days, ids] = [tradeDays(all), new Set(shown.map((t) => t.id))];
  return { one: oneADay(days, ids), after: afterLoss(days, ids) };
};
const shuffled = <T,>(list: readonly T[], k: number): T[] => list.map((x, i) => [x, (i * 7 + k * 3) % 11] as const).sort((a, b) => a[1] - b[1]).map(([x]) => x);

test('ilk −1R kapandıktan sonra ikinci +2R: gerçekleşen +1R, yalnız ilk −1R, fark ve katkı +2R', () => {
  const pair = [filled('11-17T08:12:20', '11-17T09:41:05', -1), filled('11-17T10:25:45', '11-17T12:50:15', 2, { asset: 'XAUUSD' })];
  const { one, after } = both(pair);
  assert.deepEqual([one.days, one.unclear, one.multi, one.all.netR, one.first.netR, one.all.netR - one.first.netR], [1, 0, 1, 1, -1, 2]);
  assert.deepEqual([one.all.n, one.first.n, one.all.perDay, one.all.drawdown, one.first.drawdown], [2, 1, 1, 0, 1], 'düşüş gün sonunda ölçülür');
  assert.deepEqual([after.days, after.n, after.netR, after.avgR, after.open, after.unclear], [1, 1, 2, 2, 0, 0]);
});

test('en iyi ikinci işlem hariç katkı: +3, +3, -1 → +2R, eşitlikte yalnızca biri çıkar; tek işlemde yazılmaz', () => {
  const day = (d: number, second: number) => [filled(`11-${d}T08:12:20`, `11-${d}T09:41:05`, -1), filled(`11-${d}T10:25:45`, `11-${d}T12:50:15`, second, { asset: 'XAUUSD' })];
  const of = (...rs: number[]) => { const { after } = both(rs.flatMap((r, i) => day(16 + i, r))); return [after.n, after.netR, after.withoutBest]; };
  assert.deepEqual([of(3, 3, -1), of(4.2), of(-1, -1), of(0.3, -0.2, -0.1)], [[3, 5, 2], [1, 4.2, null], [2, -2, -1], [3, 0, -0.3]]);
  assert.equal(both([filled('11-17T08:12:20', '11-17T09:41:05', -1)]).after.withoutBest, null);
});

test('Challenge, Funded, firma ve hesap numarası günlük sırayı bölmez; Demo işlemi Prop sonucunu değiştirmez', () => {
  const lost = filled('11-17T08:12:20', '11-17T09:41:05', -1, { prop: undefined, accountCategory: 'CHALLENGE', accountId: 'a', platform: 'Birinci', accountStage: 1 });
  const won = filled('11-17T10:25:45', '11-17T12:50:15', 2, { asset: 'XAUUSD', prop: undefined, accountCategory: 'FUNDED', accountId: 'b', platform: 'İkinci', accountStage: 0 });
  const plain = both([lost, won]);
  assert.deepEqual([plain.one.days, plain.one.all.netR, plain.one.first.netR, plain.after.days, plain.after.n, plain.after.netR], [1, 1, -1, 1, 1, 2]);
  // Biri eski, öteki hesabı yazmayan yeni kayıt: yine tek havuz
  assert.deepEqual(both([lost, { ...won, accountCategory: undefined, accountId: undefined, platform: undefined, accountStage: undefined, prop: true }]).after.netR, 2);
  const demo = (open: string, close: string, rr: number) => filled(open, close, rr, { prop: undefined, accountCategory: 'DEMO' });
  const between = [demo('11-17T07:00:10', '11-17T07:30:10', 3), demo('11-17T10:00:10', '11-17T10:10:10', -1), demo('11-17T08:12:20', '11-17T09:00:10', -1)];
  const all = [lost, ...between, won];
  assert.deepEqual(both(all, [lost, won]), plain, 'havuzun sırası da sayıları da kendi içindedir');
  const own = both(all, between);
  assert.deepEqual([own.one.days, own.one.first.netR, own.one.all.netR, own.after.n], [1, 3, 1, 0]);
});

test('ilk işlem kapanmadan açılan ikinci, ilk zarar sonrasına girmez; gün paydada kalır', () => {
  const { one, after } = both([filled('11-17T08:12:20', '11-17T09:41:05', -1), filled('11-17T09:00:00', '11-17T12:50:15', 2, { asset: 'XAUUSD' })]);
  assert.equal(one.all.netR - one.first.netR, 2, 'günde tek işlem karşılaştırmasında sayılır');
  assert.deepEqual([after.days, after.n, after.netR, after.open, after.unclear], [1, 0, 0, 1, 0]);
  // Üçüncü işlem ilk zarar kapandıktan sonra açılsa da ikinci hak değildir
  const three = both([filled('11-19T09:20:14', '11-19T11:05:40', -1), filled('11-19T09:20:21', '11-19T09:32:10', 0, { asset: 'XAUUSD' }), filled('11-19T13:40:08', '11-19T14:10:30', -1)]);
  assert.deepEqual([three.after.days, three.after.n, three.after.open], [1, 0, 1]);
});

test('breakeven ve kazanç sonrası ikinci işlem gruba girmez; kullanılmayan hak yalnızca paydadadır', () => {
  const day = (d: string, first: number, second?: number) => [filled(`${d}T08:00:10`, `${d}T09:00:10`, first), ...(second === undefined ? [] : [filled(`${d}T10:00:10`, `${d}T11:00:10`, second)])];
  const { after, one } = both([...day('11-02', 0, 3), ...day('11-03', 2, 3), ...day('11-04', -1), ...day('11-05', -1, -1), ...day('11-06', -0.4, 2)]);
  assert.deepEqual([after.days, after.n, after.netR, after.avgR], [3, 2, 1, 0.5]);
  assert.deepEqual([one.days, one.all.netR, one.first.netR], [5, 6.6, -0.4]);
  // Birikimli: −1, −1−1 … gün sonlarında zirveden en derin
  assert.deepEqual([one.all.drawdown, one.first.drawdown], [3, 2.4]);
  assert.deepEqual([one.all.perDay, one.first.perDay], [6.6 / 5, -0.4 / 5], 'iki yan aynı günlere bölünür');
  // Girişten kapanan ilk işlem (−0.1R) zarar değildir, −0.2R zarardır
  const close = both([...day('11-09', -0.1, 2), ...day('11-10', -0.2, 2)]).after;
  assert.deepEqual([close.days, close.n], [1, 1]);
});

test('aynı dakikada açılan iki işlem: saniyesi yazıyorsa sıra bellidir, yazmıyorsa gün iki yandan da çıkar', () => {
  const other = [filled('11-20T10:05:50', '11-20T12:30:25', 2), filled('11-24T11:15:35', '11-24T14:02:10', 2.7)];
  const [a, b, c] = [filled('11-19T09:20:14', '11-19T11:05:40', -1), filled('11-19T09:20:21', '11-19T09:32:10', 0, { asset: 'XAUUSD' }), filled('11-19T13:40:08', '11-19T14:10:30', -1)];
  const known = both([a, b, c, ...other]);
  assert.deepEqual([known.one.days, known.one.unclear, known.one.multi, known.one.bySecond, known.one.all.netR, known.one.first.netR], [3, 0, 1, 1, 2.7, 3.7]);
  // Saniyesi silinince günün −2R'si gerçekleşenden, −1R'si yalnız ilkten düşer
  const minute = (t: Trade): Trade => ({ ...t, fill: { ...t.fill!, openedAt: Math.floor(t.fill!.openedAt! / 60_000) * 60_000 } });
  const vague = both([minute(a), minute(b), c, ...other]);
  assert.deepEqual([vague.one.days, vague.one.unclear, vague.one.doubts, vague.one.all.netR, vague.one.first.netR], [2, 1, { clock: 0, tie: 1, r: 0 }, 4.7, 4.7]);
  assert.deepEqual([known.one.all.netR - vague.one.all.netR, Math.round((known.one.first.netR - vague.one.first.netR) * 10) / 10], [-2, -1]);
  // Eşitlik kimlikle, listenin sırasıyla ya da sonuçla bozulmaz
  for (const tie of [[-1, 2], [2, -1]].map(([x, y]) => [typed('2026-11-19', '04:20', x), typed('2026-11-19', '04:20', y, { asset: 'XAUUSD' })])) {
    for (const list of [tie, [...tie].reverse(), tie.map((t, i) => ({ ...t, id: `z${9 - i}` }))]) {
      const { one, after } = both(list);
      assert.deepEqual([one.days, one.unclear, one.all.n, after.days, after.unclear], [0, 1, 0, 0, 1]);
    }
  }
  // Biri yalnızca dakikasıyla biliniyorsa saniyesi bilinen onunla sıralanamaz
  assert.equal(both([a, typed('2026-11-19', '04:20', 2)]).one.unclear, 1);
  assert.equal(both([a, typed('2026-11-19', '04:21', 2)]).one.days, 1);
});

test('sonraki girişlerin eşitliği ilk girişi geçersiz kılmaz; yalnızca ilk zarar sonrasında belirsizdir', () => {
  const first = (close: string) => filled('11-19T07:00:10', close, -1);
  const rest = [typed('2026-11-19', '04:20', 2), typed('2026-11-19', '04:20', -1, { asset: 'XAUUSD' })];
  const after = both([first('11-19T08:30:40'), ...rest]);
  assert.deepEqual([after.one.days, after.one.all.netR, after.one.first.netR, after.after.days, after.after.unclear], [1, 0, -1, 0, 1], 'ikincinin hangisi olduğu belirsiz');
  // İkisi de ilki açıkken açıldıysa hangisi olursa olsun ilk zarar sonrası değildir
  const open = both([first('11-19T11:30:40'), ...rest]);
  assert.deepEqual([open.after.days, open.after.open, open.after.n, open.after.unclear], [1, 1, 0, 0]);
});

test('saatsiz iki işlemin kayıt sırası değişince sonuç değişmez', () => {
  const make = (first: number, second: number) => [typed('2026-12-17', null, first, { id: 'a' }), typed('2026-12-17', null, second, { id: 'b', createdAt: nyInputToTs('2026-12-17T18:30')! }), typed('2026-12-16', '05:00', 3)];
  const [x, y] = [both(make(2, -1)), both(make(-1, 2).reverse())];
  assert.deepEqual(x, y);
  assert.deepEqual([x.one.days, x.one.unclear, x.one.all.netR, x.after.days, x.after.unclear], [1, 1, 3, 0, 1]);
  // Günün hiçbir işlemi zarar değilse ilki de değildir: ilk zarar sonrası için belirsizlik yoktur
  assert.equal(both([typed('2026-12-08', null, 1.7), typed('2026-12-08', '10:15', 2.6)]).after.unclear, 0);
  // Tek saatsiz işlem kendi gününün ilkidir
  assert.deepEqual([both([typed('2026-11-25', null, 3)]).one.days, both([typed('2026-11-25', null, -1)]).after.days], [1, 1]);
});

test('kapanış anı bilinmiyorsa sıra kullanılır, ilk zarar sonrası varsayılmaz', () => {
  const { one, after } = both([typed('2026-12-15', '03:00', -1), typed('2026-12-15', '09:00', 2)]);
  assert.deepEqual([one.days, one.first.netR, one.all.netR], [1, -1, 1]);
  assert.deepEqual([after.days, after.n, after.unclear], [0, 0, 1]);
  // Aynı dakikada kapanıp açılmışsa da
  assert.equal(both([filled('12-15T08:00:00', '12-15T09:30:00', -1), filled('12-15T09:30:00', '12-15T10:00:00', 1, { asset: 'GBPUSD' })]).after.unclear, 1);
});

test('dünden taşınan pozisyon bugünün sırasına girmez', () => {
  const carried = filled('12-14T15:00:10', '12-15T11:00:10', -1);
  const today = [filled('12-15T08:00:10', '12-15T09:00:10', -1, { asset: 'XAUUSD' }), filled('12-15T12:00:10', '12-15T13:00:10', 2, { asset: 'XAUUSD' })];
  const { one, after } = both([carried, ...today]);
  assert.deepEqual([one.days, one.first.netR, one.all.netR], [2, -2, 0]);
  assert.deepEqual([after.days, after.n, after.netR], [2, 1, 2], 'dünün günü ikinci hak kullanılmamış sayılır');
});

test('doğrulanmış kopya tek karardır: aynı +2R fikrinin üç kopyası +2R katkı yapar', () => {
  const lost = filled('12-15T08:00:10', '12-15T09:00:10', -1);
  const copy = (ticket: string, rr = 2, t: Partial<Trade> = {}, fill: Partial<TradeFill> = {}) => filled('12-15T12:00:10', '12-15T13:00:10', rr, { asset: 'XAUUSD', ...t }, { exit: 1.102, ticket, ...fill });
  const three = [copy('71', 2, { accountCategory: 'FUNDED' }), copy('82', 2, { accountCategory: 'CHALLENGE' }), copy('93')];
  for (const list of [[lost, ...three], [...three, lost].reverse()]) {
    const { one, after } = both(list);
    assert.deepEqual([one.days, one.all.n, one.all.netR, one.first.netR, after.n, after.netR, after.trades.length], [1, 2, 1, -1, 1, 2, 1]);
    assert.equal(netROf(list), 5, 'ham geçmiş ve genel net R üçünü de sayar');
  }
  // Kopyaların R'si ayrı: başlangıç riskleri saklanmadığı için ortak R bulunamaz, gün belirsizdir
  const apart = both([lost, copy('71', 2), copy('82', 1.4, {}, { exit: 1.1014 })]);
  assert.deepEqual([apart.one.days, apart.one.unclear, apart.one.doubts.r, apart.after.days, apart.after.unclear], [0, 1, 1, 0, 1]);
  // İlk kararın kopyaları ayrı ama hepsi zararsa ikinci hak yine sayılır; karşılaştırma belirsizdir
  const losses = both([lost, { ...lost, id: 'k', rr: -0.9, fill: { ...lost.fill!, exit: 1.0991 } }, copy('71')]);
  assert.deepEqual([losses.one.unclear, losses.after.days, losses.after.netR], [1, 1, 2]);
  // Benzerlik yetmez: aynı saniye ama başka fiyat ya da başka stop, aynı fiyat ama başka saniye
  for (const near of [copy('82', 2, {}, { entry: 1.1001 }), copy('82', 2, {}, { stop: 1.0989 }), copy('82', 2, {}, { openedAt: utc('12-15T12:00:12') })]) assert.equal(tradeDays([copy('71'), near])[0].positions.length, 2);
  // Aynı dakikada bağımsız açılmış iki işlem: birleşmez, dakikadan sıra da çıkmaz
  const same = [copy('71', 2, {}, { openedAt: utc('12-15T12:00:00') }), copy('82', -1, {}, { openedAt: utc('12-15T12:00:00'), exit: 1.099, closedAt: utc('12-15T12:40:00') })];
  assert.deepEqual([tradeDays(same)[0].positions.length, both(same).one.doubts], [2, { clock: 0, tie: 1, r: 0 }]);
});

test('yeniden aktarılan kayıt ve parçalı kapanış bir kez sayılır; parça parça kapanan ilk işlem son parçayla kapanmıştır', () => {
  const part = (close: string, rr: number, fill: Partial<TradeFill> = {}) => filled('12-15T08:00:10', close, rr, {}, { ticket: '55', ...fill });
  const next = filled('12-15T12:00:10', '12-15T13:00:10', 2, { asset: 'XAUUSD' });
  const once = both([part('12-15T09:00:10', -1), next]);
  assert.deepEqual([once.one.all.n, once.one.all.netR, once.after.netR], [2, 1, 2]);
  for (const again of [[part('12-15T09:00:10', -1), part('12-15T09:00:10', -1), next, { ...next, id: 'zz' }], [part('12-15T09:00:10', -1), part('12-15T10:00:10', -1), next]]) {
    const x = both(again);
    assert.deepEqual([x.one.all, x.one.first, x.after.days, x.after.n, x.after.netR], [once.one.all, once.one.first, 1, 1, 2]);
  }
  // Parçalarının R'si ayrı: lotu saklanmadığı için ortak R bilinmez; ikisi de zararsa ilk zarar kapandıktan sonrası yine ölçülür
  const split = both([part('12-15T09:00:10', -1), part('12-15T10:00:10', -0.4), next]);
  assert.deepEqual([split.one.doubts.r, split.after.n, split.after.netR], [1, 1, 2]);
  // Son parça ikinciden sonra kapandıysa ilk işlem o sırada hâlâ açıktı
  assert.deepEqual([both([part('12-15T09:00:10', -1), part('12-15T12:30:10', -1), next]).after.open], [1]);
  // Numarası yazmayan kopyası ekranda kalan pozisyon da görünür
  const copy = { ...next, id: 'zy' };
  assert.deepEqual([both([next, copy], [copy]).one.all.n, both([next, copy], []).one.days], [1, 0]);
});

test('filtre ilk işlemi gizleyince sonraki ilk sıraya yükselmez', () => {
  const all = [
    filled('11-17T08:12:20', '11-17T09:41:05', -1), filled('11-17T10:25:45', '11-17T12:50:15', 4, { asset: 'XAUUSD', type: 'SHORT' }),
    filled('11-20T10:05:50', '11-20T12:30:25', 2, { asset: 'XAUUSD' }),
  ];
  const none = { activeAccountCategory: 'PROP', globalDateLimit: 'all', globalSelectedAssets: [], globalSelectedSessions: [], globalSelectedStatuses: [], globalSelectedTypes: [], globalSelectedTrendTypes: [] } as const;
  const under = (f: object) => both(all, applyGlobalFilters(all, { ...none, ...f } as never, utc('12-30T12:00:00')));
  const gold = under({ globalSelectedAssets: ['XAUUSD'] });
  assert.deepEqual([gold.one.days, gold.one.all.netR, gold.one.first.netR, gold.one.first.n], [2, 6, 2, 1], 'altının ikinci işlemi ilk sayılmaz');
  assert.deepEqual([gold.after.days, gold.after.n, gold.after.netR], [1, 1, 4], 'ilk zarar gizli de olsa ikinci ondan sonradır');
  const wins = under({ globalSelectedStatuses: ['WIN'] });
  assert.deepEqual([wins.one.first.netR, wins.one.all.netR], [2, 6]);
  const shorts = under({ globalSelectedTypes: ['SHORT'] });
  assert.deepEqual([shorts.one.days, shorts.one.all.netR, shorts.one.first.n], [1, 4, 0], 'yalnız ilk için gözlem yok');
  assert.deepEqual(under({ globalSelectedAssets: ['GBPUSD'] }).one.days, 0);
});

test('ikinci hakkın oranı filtreden önceki günlerden, katkı yalnızca filtreden geçen ikinci işlemlerden', () => {
  // İlk işlemi zararla kapanan dört gün: ikinci işlem birinde altında kazandı, birinde euroda kaybetti, birinde ilki açıkken açıldı, birinde hiç açılmadı
  const all = [
    filled('11-04T08:00:10', '11-04T09:00:10', -1), filled('11-04T10:00:10', '11-04T11:00:10', 2.6, { asset: 'XAUUSD', type: 'SHORT' }),
    filled('11-05T08:00:10', '11-05T09:00:10', -1, { asset: 'XAUUSD' }), filled('11-05T10:00:10', '11-05T11:00:10', -1),
    filled('11-11T08:00:10', '11-11T09:00:10', -1), filled('11-11T08:30:10', '11-11T11:00:10', 3, { asset: 'XAUUSD' }),
    filled('11-12T08:00:10', '11-12T09:00:10', -1),
    // İlki kazanan gün ve öteki havuz ne payda ne paydadadır
    filled('11-16T08:00:10', '11-16T09:00:10', 2), filled('11-16T10:00:10', '11-16T11:00:10', 1.5),
    filled('11-04T07:00:10', '11-04T07:30:10', -1, { prop: undefined, accountCategory: 'DEMO' }),
  ];
  const none = { activeAccountCategory: 'PROP', globalDateLimit: 'all', globalSelectedAssets: [], globalSelectedSessions: [], globalSelectedStatuses: [], globalSelectedTypes: [], globalSelectedTrendTypes: [] } as const;
  const read = (f: object, range: object = {}) => {
    const ids = (g: object) => new Set(applyGlobalFilters(all, { ...none, ...range, ...g } as never, utc('11-17T12:00:00')).map((t) => t.id));
    const x = afterLoss(tradeDays(all), ids(f), ids({}));
    return [x.used, x.days, x.open, x.n, x.netR, x.trades.map((t) => t.asset).join()];
  };
  assert.deepEqual(read({}), [2, 4, 1, 2, 1.6, 'XAUUSD,EURUSD']);
  // Sonuca, pariteye ya da yöne göre seçmek oranı değiştirmez; gizlenen ikinci işlemin katkısı başkasına yazılmaz
  assert.deepEqual(read({ globalSelectedStatuses: ['WIN'] }), [2, 4, 1, 1, 2.6, 'XAUUSD']);
  assert.deepEqual(read({ globalSelectedStatuses: ['LOSS'] }), [2, 4, 1, 1, -1, 'EURUSD']);
  assert.deepEqual(read({ globalSelectedStatuses: ['BREAKEVEN'] }), [2, 4, 1, 0, 0, '']);
  assert.deepEqual(read({ globalSelectedAssets: ['EURUSD'] }), [2, 4, 1, 1, -1, 'EURUSD']);
  assert.deepEqual(read({ globalSelectedAssets: ['XAUUSD'] }), [2, 4, 1, 1, 2.6, 'XAUUSD']);
  assert.deepEqual(read({ globalSelectedAssets: ['EURUSD'], globalSelectedStatuses: ['WIN'] }), [2, 4, 1, 0, 0, '']);
  // Tarih aralığı günleri seçer: son bir haftada (11 Kasım'dan bu yana) zararla başlayan iki gün var, ikisinde de hak kullanılmamış
  assert.deepEqual(read({}, { globalDateLimit: '1w' }), [0, 2, 1, 0, 0, '']);
  assert.deepEqual(read({}, { activeAccountCategory: 'DEMO' }), [0, 1, 0, 0, 0, '']);
});

test('açılışı ekranda görünmeyen pozisyonun günü bilinmez; boş veri sıfır gözlemdir', () => {
  const late: Trade = { ...filled('12-15T08:00:10', '12-15T09:00:10', -1), entryNy: undefined };
  delete late.fill!.openedAt;
  assert.deepEqual([both([late]).one.days, both([late]).one.unclear], [0, 1]);
  const empty = both([]);
  assert.deepEqual([empty.one.days, empty.one.all.n, empty.after.days, empty.after.n], [0, 0, 0, 0]);
});

test('kayıtlara dokunulmaz, kayıt sırası sonucu değiştirmez, genel net R hepsini sayar', () => {
  const list = [
    filled('11-17T08:12:20', '11-17T09:41:05', -1), filled('11-17T10:25:45', '11-17T12:50:15', 2.6, { asset: 'XAUUSD' }), typed('2026-12-17', null, 2), typed('2026-12-17', null, -1),
    filled('11-24T11:15:35', '11-24T14:02:10', 2.7), typed('2026-12-01', '01:10', -1), typed('2026-12-01', '05:00', 1.5),
    // Aynı saniyede, birinin numarası yok: hangisinin parçası olduğu sıraya göre değişmez
    ...['5', undefined, '6'].map((ticket, i) => filled('11-18T09:00:10', `11-18T1${i}:00:10`, 1 - i, {}, { ticket })),
  ];
  const before = JSON.stringify(list);
  const whole = both(list);
  for (let k = 0; k < 6; k++) assert.deepEqual({ ...both(shuffled(list, k)), after: { ...both(shuffled(list, k)).after, trades: [] } }, { ...whole, after: { ...whole.after, trades: [] } });
  assert.equal(JSON.stringify(list), before);
  assert.deepEqual([netROf(list), whole.one.all.netR, whole.one.unclear], [5.8, 4.8, 2], 'belirsiz gün yalnızca karşılaştırmanın dışındadır');
});

test('aynı dakikada açılanların saati saniyesiyle yazar ve liste o sıradadır; tek başına açılanda ve saniyesi bilinmeyende yazmaz', () => {
  const [a, b, lone] = [filled('11-19T09:20:21', '11-19T11:05:40', -1, { id: 'a' }), filled('11-19T09:20:04', '11-19T09:32:10', 0, { id: 'b', asset: 'XAUUSD' }), filled('11-19T13:40:08', '11-19T14:10:30', -1, { id: 'c' })];
  const clocks = (list: Trade[]) => Object.fromEntries(exactClocks(list));
  assert.deepEqual(clocks([a, b, lone]), { a: '04:20:21', b: '04:20:04' });
  assert.deepEqual([a, b, lone].sort(byEntryTime).map((t) => t.id), ['b', 'a', 'c'], 'kimlik sırası değil');
  assert.deepEqual([b, a, lone].sort(byCreatedDesc).map((t) => t.id), ['c', 'a', 'b']);
  const typedToo = typed('2026-11-19', '04:20', 1, { id: 'd' });
  assert.deepEqual(clocks([a, typedToo]), { a: '04:20:21' });
  // Dakika yazan platform ve öteki havuz
  assert.deepEqual(clocks([{ ...a, fill: { ...a.fill!, openedAt: utc('11-19T09:20:00') } }, typedToo]), {});
  assert.deepEqual(clocks([a, { ...b, prop: undefined, accountCategory: 'DEMO' }]), {});
});
