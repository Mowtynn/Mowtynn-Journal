import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Trade, TradeFill } from '../src/types';
import { afterLoss, oneADay, stageOf, tradeDays } from '../src/lib/dayOrder';
import { applyGlobalFilters } from '../src/lib/tradeFilters';
import { netROf, statusOfR } from '../src/lib/tradeModel';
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
  const { one, after } = both([filled('11-17T08:12:20', '11-17T09:41:05', -1), filled('11-17T10:25:45', '11-17T12:50:15', 2, { asset: 'XAUUSD' })]);
  assert.deepEqual([one.days, one.unclear, one.all.netR, one.first.netR, one.all.netR - one.first.netR], [1, 0, 1, -1, 2]);
  assert.deepEqual([one.all.n, one.first.n, one.all.perDay, one.all.drawdown, one.first.drawdown], [2, 1, 1, 0, 1], 'düşüş gün sonunda ölçülür');
  assert.deepEqual([after.days, after.n, after.netR, after.avgR, after.open, after.unclear], [1, 1, 2, 2, 0, 0]);
});

test('ilk işlem kapanmadan açılan ikinci, ilk zarar sonrasına girmez; gün paydada kalır', () => {
  const { one, after } = both([filled('11-17T08:12:20', '11-17T09:41:05', -1), filled('11-17T09:00:00', '11-17T12:50:15', 2, { asset: 'XAUUSD' })]);
  assert.equal(one.all.netR - one.first.netR, 2, 'günde tek işlem karşılaştırmasında sayılır');
  assert.deepEqual([after.days, after.n, after.netR, after.open, after.unclear], [1, 0, 0, 1, 0]);
  // Üçüncü işlem ilk zarar kapandıktan sonra açılsa da ikinci hak değildir
  const three = both([filled('11-19T09:20:14', '11-19T11:05:40', -1), filled('11-19T09:20:21', '11-19T09:32:10', 0, { asset: 'XAUUSD' }), filled('11-19T13:40:08', '11-19T14:10:30', -1)]);
  assert.deepEqual([three.after.days, three.after.n, three.after.open], [1, 0, 1]);
  assert.deepEqual([three.one.all.netR, three.one.first.netR], [-2, -1], 'platformun yazdığı saniye sırayı kanıtlar');
});

test('breakeven ve kazanç sonrası ikinci işlem gruba girmez; kullanılmayan hak yalnızca paydadadır', () => {
  const day = (d: string, first: number, second?: number) => [filled(`${d}T08:00:10`, `${d}T09:00:10`, first), ...(second === undefined ? [] : [filled(`${d}T10:00:10`, `${d}T11:00:10`, second)])];
  const { after, one } = both([...day('11-02', 0, 3), ...day('11-03', 2, 3), ...day('11-04', -1), ...day('11-05', -1, -1), ...day('11-06', -0.4, 2)]);
  assert.deepEqual([after.days, after.n, after.netR, after.avgR], [3, 2, 1, 0.5]);
  assert.deepEqual([one.days, one.all.netR, one.first.netR], [5, 6.6, -0.4]);
  // Birikimli: −1, −1−1 … gün sonlarında zirveden en derin
  assert.deepEqual([one.all.drawdown, one.first.drawdown], [3, 2.4]);
  assert.deepEqual([one.all.perDay, one.first.perDay], [6.6 / 5, -0.4 / 5], 'iki yan aynı günlere bölünür');
});

test('eşit saatte açılan iki işlemden biri ilk seçilmez; saniyesi yazıyorsa sıra bellidir', () => {
  const tie = [typed('2026-11-19', '04:20', -1), typed('2026-11-19', '04:20', 2, { asset: 'XAUUSD' })];
  for (const list of [tie, [...tie].reverse()]) {
    const { one, after } = both(list);
    assert.deepEqual([one.days, one.unclear, one.all.n, after.days, after.unclear], [0, 1, 0, 0, 1]);
  }
  // Biri yalnızca dakikasıyla biliniyorsa saniyesi bilinen onunla sıralanamaz
  assert.equal(both([filled('11-19T09:20:14', '11-19T11:05:40', -1), typed('2026-11-19', '04:20', 2)]).one.unclear, 1);
  assert.equal(both([filled('11-19T09:20:14', '11-19T11:05:40', -1), typed('2026-11-19', '04:21', 2)]).one.days, 1);
  // The5ers dakika yazar: aynı dakika bir saniye değil bir dakikalık aralıktır
  assert.equal(both([filled('11-19T09:20:00', '11-19T11:05:00', -1), filled('11-19T09:20:20', '11-19T11:05:40', 2, { asset: 'XAUUSD' })]).one.unclear, 1);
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

test('aynı pozisyonun parçaları tek işlemdir, tekrar aktarılan kayıt bir kez sayılır, aynı dakikanın başka pozisyonu birleşmez', () => {
  const part = (close: string, rr: number, t: Partial<Trade> = {}, fill: Partial<TradeFill> = {}) => filled('12-15T08:00:10', close, rr, t, { exit: 1.1 + rr / 1000, ...fill });
  const next = filled('12-15T12:00:10', '12-15T13:00:10', 2, { asset: 'XAUUSD' });
  const split = both([part('12-15T09:00:10', -0.3), part('12-15T10:00:10', -0.7), next]);
  assert.deepEqual([split.one.all.n, split.one.first.n, split.one.first.netR, split.after.n, split.after.netR], [2, 1, -1, 1, 2]);
  // İkinci parça sonrakinden sonra kapandıysa ilk işlem henüz tamamen kapanmamıştır
  assert.deepEqual([both([part('12-15T09:00:10', -0.3), part('12-15T12:30:10', -0.7), next]).after.n], [0]);
  const once = both([part('12-15T09:00:10', -1), next]);
  assert.deepEqual(both([part('12-15T09:00:10', -1), part('12-15T09:00:10', -1), next, { ...next, id: 'zz' }]), once);
  // Ekranda yalnızca kopyası görünen pozisyon da görünür
  const copy = { ...next, id: 'zy' };
  assert.deepEqual([both([next, copy], [copy]).one.all.n, both([next, copy], []).one.days], [1, 0]);
  const numbered = (id: string, close: string, rr: number) => part(close, rr, {}, { ticket: id, openedAt: utc('12-15T08:00:00') });
  assert.equal(both([numbered('71', '12-15T09:00:00', -0.5), numbered('71', '12-15T10:00:00', -0.5)]).one.all.n, 1);
  // Dakikası aynı iki ayrı pozisyon: birleşmez, sırası da bilinmez
  const twins = both([numbered('71', '12-15T09:00:00', -1), numbered('72', '12-15T10:00:00', 1)]);
  assert.deepEqual([twins.one.days, twins.one.unclear], [0, 1]);
  assert.equal(both([part('12-15T09:00:00', -1, {}, { openedAt: utc('12-15T08:00:00') }), part('12-15T10:00:00', 1, {}, { openedAt: utc('12-15T08:00:00') })]).one.unclear, 1);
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

test('Prop ve Demo, bilinen iki hesap ve aşamalar ayrı sıradadır', () => {
  const a = filled('12-15T08:00:10', '12-15T09:00:10', -1);
  const b = filled('12-15T10:00:10', '12-15T11:00:10', 2);
  assert.equal(both([a, { ...b, prop: undefined, accountCategory: 'DEMO' }]).after.n, 0);
  const apart = both([{ ...a, accountId: 'x' }, { ...b, accountId: 'y' }]);
  assert.deepEqual([apart.one.days, apart.one.first.netR, apart.after.days, apart.after.n], [2, 1, 1, 0]);
  assert.deepEqual([both([{ ...a, accountId: 'x' }, b]).one.unclear, both([{ ...a, accountCategory: 'FUNDED' }, { ...b, accountCategory: 'CHALLENGE' }]).after.n], [1, 0], 'hesabı yazmayan kayıt bilinen hesabın devamı sayılmaz');
  const stages = (t: Partial<Trade>) => stageOf(tradeDays([{ ...a, ...t }])[0]);
  assert.deepEqual([stages({}), stages({ accountCategory: 'FUNDED' }), stages({ accountCategory: 'CHALLENGE' }), stages({ accountId: 'x', accountStage: 0 }), stages({ accountId: 'x', accountStage: 2 })], [null, 'Funded', 'Challenge', 'Funded', 'Challenge']);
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
