import type { Trade } from '../../types';
import { afterLoss, oneADay, stageOf, type DaySide, type TradeDay } from '../../lib/dayOrder';
import { formatR, rnum } from '../../lib/format';
import { MIN_SAMPLE } from '../../lib/sampleSize';
import { rTone } from '../../lib/tone';
import { Metric } from './Metric';

/**
 * Günlük tek işlem: aynı günlerde gerçekleşen toplam ile yalnızca günün ilk işleminin toplamı yan yana. Yanında ilk zarar kapandıktan sonra
 * açılan ikinci işlemlerin kattığı. Kayıtların tekrarıdır, alınmamış fırsata sonuç yazılmaz; gözlem yoksa sıfır değil "—" görünür.
 */
const tone = (v: number) => rTone(v, 'text-zinc-100');
const CELL = 'py-2.5 pl-3 text-right';

/** Kullanılan ve sırası kanıtlanamadığı için dışarıda kalan günler */
const Days = ({ used, unclear }: { used: number; unclear: number }) => (
  <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap">{used} Gün{unclear > 0 && `, ${unclear} Belirsiz`}</span>
);

export function DayCard({ days, shown, onOpen }: { /** Bütün kayıtların günleri: sıra filtreye bakmaz */ days: readonly TradeDay[]; /** Ekranda sayılan işlemler */ shown: ReadonlySet<string>; onOpen: (title: string, trades: Trade[]) => void }) {
  const one = oneADay(days, shown);
  const after = afterLoss(days, shown);
  // Aşama yalnızca eski kayıtlarda yazar; bilinmiyorsa satırları yoktur
  const stages = (['Challenge', 'Funded'] as const).flatMap((name) => { const o = oneADay(days.filter((d) => stageOf(d) === name), shown); return o.days ? [{ name, o }] : []; });
  if (!one.days && !one.unclear) return null;
  const extra = one.all.n - one.first.n;
  /** Bir ölçü: iki yan ve (toplanabiliyorsa) farkı. Hiç işlemi olmayan yanda değer yoktur */
  const row = (label: string, read: (s: DaySide) => number, { all, first } = one, more = extra) => (
    <tr key={label}>
      <th scope="row" className="py-2.5 text-left font-normal text-zinc-400">{label}</th>
      {[all, first].map((s, i) => <td key={i} className={`${CELL} font-semibold ${s.n ? tone(read(s)) : 'text-zinc-600'}`}>{s.n ? formatR(read(s)) : '—'}</td>)}
      <td className={`${CELL} font-semibold ${more ? tone(read(all) - read(first)) : 'text-zinc-600'}`}>{more ? formatR(read(all) - read(first)) : '—'}</td>
    </tr>
  );
  return (
    <section className="card overflow-hidden" aria-label="Günlük Tek İşlem">
      <div className="grid lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="min-w-0 flex flex-col">
          <div className="card-head">
            <h3 className="heading-1">Günlük Tek İşlem</h3>
            <Days used={one.days} unclear={one.unclear} />
          </div>
          <div className="card-body pt-0! flex-1 flex flex-col">
            <p className="-mt-1 text-sm text-zinc-400">Her gün yalnızca ilk işlemini alsaydın ne değişirdi?</p>
            <table className="mt-4 w-full text-sm tabular-nums">
              <thead>
                <tr className="text-label text-zinc-500">
                  <td />
                  {['Gerçekleşen', 'Yalnız İlk', 'Fark'].map((x) => <th key={x} scope="col" className="pb-1.5 pl-3 text-right font-normal">{x}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {row('Net R', (s) => s.netR)}
                {row('Gün Başına', (s) => s.perDay)}
                <tr>
                  <th scope="row" className="py-2.5 text-left font-normal text-zinc-400">En Derin Düşüş</th>
                  {[one.all, one.first].map((s, i) => <td key={i} className={`${CELL} font-semibold ${s.drawdown ? 'text-rose-400' : s.n ? 'text-zinc-100' : 'text-zinc-600'}`}>{s.n ? formatR(-s.drawdown) : '—'}</td>)}
                  <td />
                </tr>
                <tr>
                  <th scope="row" className="py-2.5 text-left font-normal text-zinc-400">İşlem</th>
                  {[one.all.n, one.first.n, extra].map((n, i) => <td key={i} className={`${CELL} text-zinc-300`}>{n}</td>)}
                </tr>
                {stages.map(({ name, o }) => row(`${name}, ${o.days} Gün`, (s) => s.netR, o, o.all.n - o.first.n))}
              </tbody>
            </table>
            {one.unclear > 0 && <p className="mt-auto pt-3 text-label text-zinc-500">Belirsiz günde işlemlerin sırası bilinmiyor: saati yazılmamış ya da aynı anda açılmış.</p>}
          </div>
        </div>
        <div className="min-w-0 flex flex-col border-t lg:border-t-0 lg:border-l border-zinc-800">
          <div className="card-head">
            <h3 className="heading-1">İlk Zarar Sonrası</h3>
            <Days used={after.days} unclear={after.unclear} />
          </div>
          <div className="card-body pt-0! flex-1 flex flex-col">
            <p className="-mt-1 text-sm text-zinc-400">Günün ilk işlemi zararla kapandıktan sonra açtığın ikinci işlem ne kattı?</p>
            <dl className="mt-2 divide-y divide-zinc-800/80 tabular-nums">
              <Metric
                label="İkinci Hak"
                value={after.n ? (
                  <button type="button" onClick={() => onOpen('İlk Zarar Sonrası', after.trades)} className="cursor-pointer underline decoration-zinc-700 underline-offset-4 hover:decoration-blue-400">{after.n}/{after.days} Gün</button>
                ) : after.days ? `0/${after.days} Gün` : '—'}
                cls={after.days ? undefined : 'text-zinc-600'}
              />
              <Metric label="Toplam Katkı" value={after.n ? formatR(after.netR) : '—'} cls={after.n ? tone(after.netR) : 'text-zinc-600'} />
              <Metric label="İşlem Başı" value={after.n ? formatR(after.avgR) : '—'} cls={after.n ? tone(after.avgR) : 'text-zinc-600'} note={after.n >= MIN_SAMPLE ? `%95: ${rnum(after.lo)} ile ${rnum(after.hi)}R Arası` : undefined} />
            </dl>
            {(after.open > 0 || after.unclear > 0) && (
              <p className="mt-auto pt-3 text-label text-zinc-500">
                {after.open > 0 && `${after.open} günde ikinci işlem ilki açıkken açılmış, sayılmadı. `}
                {after.unclear > 0 && 'Belirsiz günde sıra ya da ilk işlemin kapanış saati bilinmiyor.'}
              </p>
            )}
          </div>
        </div>
      </div>
      <p className="card-x py-3.5 border-t border-zinc-800 text-label text-zinc-500">Pozisyon bazlı: her kayıt ayrı bir işlemdir, alınmamış fırsatlar sayılmaz. Hesap numarası saklanmadığı için aynı günün işlemleri tek sıradadır.</p>
    </section>
  );
}
