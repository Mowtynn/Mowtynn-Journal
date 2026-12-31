import type { Trade } from '../../types';
import { afterLoss, oneADay, type DaySide, type TradeDay } from '../../lib/dayOrder';
import { formatR } from '../../lib/format';
import { rangeNote } from '../../lib/rangeNote';
import { MIN_SAMPLE } from '../../lib/sampleSize';
import { rTone } from '../../lib/tone';
import { Metric } from './Metric';

/**
 * Günlük tek işlem: aynı günlerde gerçekleşen toplam ile yalnızca günün ilk işleminin toplamı yan yana. Yanında ilk zarar kapandıktan sonra
 * açılan ikinci işlemlerin kattığı. Kayıtların tekrarıdır, alınmamış fırsata sonuç yazılmaz; gözlem yoksa sıfır değil "—" görünür. Filtre
 * açıkken sıra ve ikinci hakkın oranı yine bütün işlemlerdendir, toplamlar yalnızca filtredekilerden; öyle olduğu yazar.
 */
const tone = (v: number) => rTone(v, 'text-zinc-100');
const CELL = 'py-2.5 pl-3 text-right';

/** Kullanılan ve kanıtlanamadığı için dışarıda kalan günler */
const Days = ({ used, unclear }: { used: number; unclear: number }) => (
  <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap">{used} Gün{unclear > 0 && `, ${unclear} Belirsiz`}</span>
);

interface DayCardProps {
  /** Havuzun bütün kayıtlarının günleri: sıra filtreye bakmaz */
  days: readonly TradeDay[];
  /** Ekranda sayılan işlemler */
  shown: ReadonlySet<string>;
  /** Aynı tarih aralığının bütün işlemleri, filtreler uygulanmadan */
  pool: ReadonlySet<string>;
  /** Sonuç filtresi açık: ortalamanın aralığı yazılmaz */
  byResult: boolean;
  onOpen: (title: string, trades: Trade[]) => void;
}

export function DayCard({ days, shown, pool, byResult, onOpen }: DayCardProps) {
  const one = oneADay(days, shown);
  const after = afterLoss(days, shown, pool);
  const filtered = shown.size < pool.size;
  if (!one.days && !one.unclear) return null;
  const extra = one.all.n - one.first.n;
  const { clock, tie, r: apart } = one.doubts;
  const why = [clock && `${clock} günde giriş saati eksik`, tie && `${tie} günde ilk girişler aynı anda`, apart && `${apart} günde kopyaların ortak R'si bilinmiyor`].filter(Boolean).join(', ');
  /** Bir ölçü: iki yan ve farkı. Hiç işlemi olmayan yanda değer yoktur */
  const row = (label: string, read: (s: DaySide) => number) => (
    <tr>
      <th scope="row" className="py-2.5 text-left font-normal text-zinc-400">{label}</th>
      {[one.all, one.first].map((s, i) => <td key={i} className={`${CELL} font-semibold ${s.n ? tone(read(s)) : 'text-zinc-600'}`}>{s.n ? formatR(read(s)) : '—'}</td>)}
      <td className={`${CELL} font-semibold ${extra ? tone(read(one.all) - read(one.first)) : 'text-zinc-600'}`}>{extra ? formatR(read(one.all) - read(one.first)) : '—'}</td>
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
            <p className="-mt-1 text-sm text-zinc-400">
              Her gün yalnızca ilk işlemini alsaydın ne değişirdi?
              {one.days > 0 && (one.multi ? <> <b className="font-medium text-zinc-200">{one.multi} günde birden fazla işlem var</b>, fark oradan gelir.</> : ' Hiçbir günde ikinci işlem yok.')}
            </p>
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
                  <th scope="row" className="py-2.5 text-left font-normal text-zinc-400">En Derin Düşüş<span className="block text-label text-zinc-500">Gün Sonu</span></th>
                  {[one.all, one.first].map((s, i) => <td key={i} className={`${CELL} font-semibold ${s.drawdown ? 'text-rose-400' : s.n ? 'text-zinc-100' : 'text-zinc-600'}`}>{s.n ? formatR(-s.drawdown) : '—'}</td>)}
                  <td />
                </tr>
                <tr>
                  <th scope="row" className="py-2.5 text-left font-normal text-zinc-400">İşlem</th>
                  {[one.all.n, one.first.n, extra].map((n, i) => <td key={i} className={`${CELL} text-zinc-300`}>{n}</td>)}
                </tr>
              </tbody>
            </table>
            {(why || one.bySecond > 0 || filtered) && (
              <p className="mt-auto pt-3 text-label text-zinc-500">
                {filtered && 'Sıra filtreden önce belirlenir, toplamlar yalnızca filtredeki işlemlerden. '}
                {why && `Belirsiz günler iki yana da girmez: ${why}. `}
                {one.bySecond > 0 && `${one.bySecond} günde ilk girişler aynı dakikada, sıra saniyeden belli.`}
              </p>
            )}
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
                  <button type="button" onClick={() => onOpen('İlk Zarar Sonrası', after.trades)} className="cursor-pointer underline decoration-zinc-700 underline-offset-4 hover:decoration-blue-400">{after.used}/{after.days} Gün</button>
                ) : after.days ? `${after.used}/${after.days} Gün` : '—'}
                cls={after.days ? undefined : 'text-zinc-600'}
              />
              <Metric label="Toplam Katkı" value={after.n ? formatR(after.netR) : '—'} cls={after.n ? tone(after.netR) : 'text-zinc-600'} note={after.n ? `${after.n} İşlem` : undefined} />
              <Metric label="En İyi İkinci İşlem Hariç" value={after.withoutBest === null ? '—' : formatR(after.withoutBest)} cls={after.withoutBest === null ? 'text-zinc-600' : tone(after.withoutBest)} />
              <Metric label="İşlem Başı" value={after.n ? formatR(after.avgR) : '—'} cls={after.n ? tone(after.avgR) : 'text-zinc-600'} note={after.n >= MIN_SAMPLE ? rangeNote(after.edge, byResult) : undefined} />
            </dl>
            {(after.open > 0 || after.unclear > 0 || filtered) && (
              <p className="mt-auto pt-3 text-label text-zinc-500">
                {filtered && 'İkinci hakkın oranı filtreden önceki bütün günlerden, katkı yalnızca filtredeki işlemlerden. '}
                {after.open > 0 && `${after.open} günde ikinci işlem ilki açıkken açılmış, sayılmadı. `}
                {after.unclear > 0 && 'Belirsiz günde sıra ya da ilk işlemin kapanış saati bilinmiyor.'}
              </p>
            )}
          </div>
        </div>
      </div>
      <div className="card-x py-3.5 border-t border-zinc-800 text-label text-zinc-500">
        <p>Fark, ilk girişten sonraki bütün işlemleri sayar, İlk Zarar Sonrası ise yalnızca zararla kapanan ilk işlemden sonra açılan ikinciyi, bu yüzden iki sayı ayrı olabilir.</p>
        <p className="mt-1">Riski birden çok girişe bölünmüş işlem tek işlemdir, girişleri ikinci hak sayılmaz. Alınmamış fırsatlar sayılmaz, bütün hesaplar aynı günlük sırayı paylaşır.</p>
      </div>
    </section>
  );
}
