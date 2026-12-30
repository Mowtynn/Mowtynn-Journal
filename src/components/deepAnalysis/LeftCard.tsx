import type { Trade } from '../../types';
import { formatR, rnum } from '../../lib/format';
import type { EarlyGroup, LeftSummary } from '../../lib/market/insights';
import { rTone } from '../../lib/tone';

/**
 * Masada kalan R: hedefe kadar tutulsaydı gerçek çıkışa göre ne değişirdi. Hedef platformdaki TP'dir, bilinmiyorsa fiyattan bulunan referans
 * (süpürülen seviyenin karşı ucu); hangisi olduğu yazar. Yalnızca kaçırılanı saymak yanıltırdı, bu yüzden erken kapamanın koruduğu da aynı
 * ölçekte yanında durur. Alttaki iki sayı aynı işlemler ve aynı R'dir (fiyattan). Sayıya dokununca o işlemler açılır.
 */
type OnOpen = (title: string, trades: Trade[], left: true) => void;

function Amount({ group, name, right = false, onOpen }: { group: EarlyGroup; name: string; right?: boolean; onOpen: OnOpen }) {
  const none = !group.trades.length;
  return (
    <button
      type="button"
      disabled={none}
      onClick={() => onOpen(`Masada Kalan R: ${name}`, group.trades, true)}
      className={`relative min-w-0 enabled:cursor-pointer enabled:hover:brightness-125 after:absolute after:-inset-2 ${right ? 'text-right' : 'text-left'}`}
    >
      <b className={`block text-xl font-semibold leading-tight tabular-nums ${none ? 'text-zinc-600' : right ? 'text-emerald-300' : 'text-amber-300'}`}>{rnum(group.r, 1)}R</b>
      <span className="block text-label text-zinc-500 whitespace-nowrap">{name}{none ? '' : `, ${group.trades.length} İşlem`}</span>
    </button>
  );
}

/** Bu kadar küçük fark yazıya dökülmez (R) */
const EVEN = 0.5;
const verdict = ({ early, lost, won }: LeftSummary): string => {
  if (!early) return 'Hepsini hedefe kadar tutmuşsun.';
  const net = lost.r - won.r;
  return Math.abs(net) < EVEN ? 'Hepsini hedefe kadar tutsaydın toplamda değişen bir şey olmazdı.' : `Hepsini hedefe kadar tutsaydın toplamda ${rnum(Math.abs(net), 1)}R ${net > 0 ? 'fazla' : 'daha az'} kazanırdın.`;
};

/** Neye göre ölçüldüğü: planlanan hedef bilinmiyorsa referanstır, öyle yazar */
const measure = ({ early, broker }: LeftSummary): string =>
  !early || !broker ? 'Referans hedefe göre: süpürülen seviyenin karşı ucu.' : broker === early ? "Platformda yazan TP'ye göre." : `${broker} işlem platformdaki TP'ye, ${early - broker} işlem referans hedefe göre.`;

export function LeftCard({ data, all, onOpen }: { data: LeftSummary; /** Sayılan bütün işlemler */ all: number; onOpen: OnOpen }) {
  const max = Math.max(1, data.lost.r, data.won.r);
  const bar = (g: EarlyGroup) => `${(g.r / max) * 100}%`;
  return (
    <section className="card overflow-hidden flex flex-col" aria-label="Masada Kalan R">
      <div className="card-head">
        <h3 className="heading-1">Masada Kalan R</h3>
        <span className="text-label text-zinc-500 tabular-nums">{data.n}/{all} İşlem</span>
      </div>
      <div className="card-body pt-0! flex-1 flex flex-col">
        <p className="-mt-1 text-sm text-zinc-400">Hedeften önce kapamak sana ne kaybettirdi, ne korudu?</p>
        {data.early > 0 && (
          <div className="my-auto py-6">
            <div className="flex items-end justify-between gap-4">
              <Amount group={data.lost} name="Masada Kaldı" onOpen={onOpen} />
              <Amount group={data.won} name="Korudun" right onOpen={onOpen} />
            </div>
            <span className="mt-3 grid grid-cols-2 h-2.5" aria-hidden>
              <span className="flex justify-end rounded-l-full bg-zinc-800/70"><span className="bar-grow bar-left rounded-l-full bg-amber-300/75" style={{ width: bar(data.lost) }} /></span>
              <span className="relative rounded-r-full bg-zinc-800/70">
                <span className="bar-grow block h-full rounded-r-full bg-emerald-400/75" style={{ width: bar(data.won) }} />
                <span className="absolute -inset-y-1 left-0 w-px bg-zinc-500" />
              </span>
            </span>
          </div>
        )}
        <p className={`text-sm text-zinc-300 ${data.early ? '' : 'mt-4'}`}>{verdict(data)}</p>
        <p className="mt-1 text-label text-zinc-500">{measure(data)}{data.unsure > 0 && ` ${data.unsure} işlem sayılmadı: hedef ve stop aynı mumda görüldü.`}</p>
      </div>
      <dl className="grid grid-cols-2 divide-x divide-zinc-800 border-t border-zinc-800">
        {[
          { label: 'Gerçek Çıkışın, Fiyattan', r: data.own },
          { label: 'Hedefe Kadar Tutsaydın', r: data.held },
        ].map((x) => (
          <div key={x.label} className="card-x py-4 flex flex-col justify-between">
            <dt className="text-label text-zinc-500">{x.label}</dt>
            <dd className={`mt-0.5 text-xl font-semibold tabular-nums ${rTone(x.r, 'text-zinc-100')}`}>{formatR(x.r, 1)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
