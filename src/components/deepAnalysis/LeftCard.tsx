import type { Trade } from '../../types';
import { formatR, rnum } from '../../lib/format';
import { LEFT_SIDES, leftVerdict, type EarlyGroup, type LeftSide, type LeftSummary } from '../../lib/market/insights';
import { lackText } from '../../lib/market/left';
import { rTone } from '../../lib/tone';

/**
 * Masada kalan R: hedefe kadar tutulsaydı gerçek çıkışa göre ne değişirdi. Hedef platformdaki TP'dir, bilinmiyorsa fiyattan bulunan geçerli
 * referans (lib/market/left · referenceAim); hangisi olduğu yazar. Yalnızca adayı olan işlem sayılmaz, nedeni altta durur. Yalnızca kaçırılanı
 * saymak yanıltırdı, bu yüzden erken kapamanın koruduğu da aynı ölçekte yanında durur. Kıyasta yalnızca erken çıkışlar değişir; her işlemi
 * kurala göre yeniden kapatan Çıkış Testi'yle bu yüzden aynı sonucu vermez. Alttaki iki sayı aynı işlemler ve aynı R'dir (fiyattan). Sayıya
 * dokununca o işlemler açılır. Ölçülebilen işlem yoksa iki sayı da "—": sıfır, ölçülmüş bir sonuçtur.
 */
type OnOpen = (title: string, trades: Trade[], left: LeftSide) => void;

function Amount({ group, side, blank, right = false, onOpen }: { group: EarlyGroup; side: LeftSide; /** Ölçülebilen işlem yok */ blank: boolean; right?: boolean; onOpen: OnOpen }) {
  const none = !group.trades.length;
  const name = LEFT_SIDES[side];
  return (
    <button
      type="button"
      disabled={none}
      onClick={() => onOpen(`Masada Kalan R: ${name}`, group.trades, side)}
      className={`relative min-w-0 enabled:cursor-pointer enabled:hover:brightness-125 after:absolute after:-inset-2 ${right ? 'text-right' : 'text-left'}`}
    >
      <b className={`block text-xl font-semibold leading-tight tabular-nums ${none ? 'text-zinc-600' : right ? 'text-emerald-300' : 'text-amber-300'}`}>{blank ? '—' : `${rnum(group.r, 1)}R`}</b>
      <span className="block text-label text-zinc-500 whitespace-nowrap">{name}{none ? '' : `, ${group.trades.length} İşlem`}</span>
    </button>
  );
}

/** Neye göre ölçüldüğü */
const REFERENCE = 'Referans hedef, girişte duran ve en az 2R uzaktaki Asia ucu, o yoksa CRT ucudur.';
const measure = ({ early, broker }: LeftSummary): string =>
  !broker ? REFERENCE : broker === early ? "Kıyas platformda yazan TP'yedir." : `${broker} işlem platformdaki TP'ye, ${early - broker} işlem referans hedefe göredir. ${REFERENCE}`;
/** Erken çıkış yoksa ölçülen işlemlerin nasıl kapandığı */
const closings = ({ stopped, reached, near }: LeftSummary): string => {
  const parts = [stopped && `${stopped} işlem stopla`, reached && `${reached} işlem hedefte ya da ötesinde`, near && `${near} işlem hedefin hemen önünde`].filter(Boolean);
  return parts.length ? `${parts.join(', ')} kapandı.` : '';
};
/** Fiyatı bilindiği halde sayılmayanlar ve nedeni */
const missing = ({ skipped: x }: LeftSummary): string => {
  const parts = [x.stop && `${x.stop} işlemin stopu platformda yazmıyor`, ...lackText(x.goal), x.wait && `${x.wait} işlemin sonu henüz yaşanmadı`, x.unsure && `${x.unsure} işlemde hedef ve stop aynı mumda`].filter(Boolean);
  return parts.length ? `Sayılmayan: ${parts.join(', ')}.` : '';
};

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
        <p className="-mt-1 text-sm text-zinc-400">Yalnızca hedeften önce kapanan işlemler hedefe kadar açık kalsaydı ne değişirdi? Ötekiler gerçek çıkışında kalır.</p>
        {(data.early > 0 || !data.n) && (
          <div className="my-auto py-6">
            <div className="flex items-end justify-between gap-4">
              <Amount group={data.lost} side="lost" blank={!data.n} onOpen={onOpen} />
              <Amount group={data.won} side="won" blank={!data.n} right onOpen={onOpen} />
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
        <p className={`text-sm text-zinc-300 ${data.early ? '' : 'mt-4'}`}>{leftVerdict(data)}</p>
        <p className="mt-1 text-label text-zinc-500">{[data.early ? measure(data) : closings(data), missing(data)].filter(Boolean).join(' ')}</p>
      </div>
      {data.n > 0 && <dl className={`grid ${data.early ? 'grid-cols-2 divide-x' : ''} divide-zinc-800 border-t border-zinc-800`}>
        {[
          { label: 'Gerçek Çıkışın, Fiyattan', r: data.own },
          ...(data.early ? [{ label: 'Erken Çıkışlar Hedefe Kadar', r: data.held }] : []),
        ].map((x) => (
          <div key={x.label} className="card-x py-4 flex flex-col justify-between">
            <dt className="text-label text-zinc-500">{x.label}</dt>
            <dd className={`mt-0.5 text-xl font-semibold tabular-nums ${rTone(x.r, 'text-zinc-100')}`}>{formatR(x.r, 1)}</dd>
          </div>
        ))}
      </dl>}
    </section>
  );
}
