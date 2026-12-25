import type { Trade } from '../../types';
import { formatR, rnum } from '../../lib/format';
import type { EarlyGroup, EarlySide, LeftSummary } from '../../lib/market/insights';
import { LEFT_LABELS, type LeftKey } from '../../lib/market/steps';
import { rTone } from '../../lib/tone';

/**
 * Masada kalan R: hedefe kadar tutulsaydı ve 5M onayında girilseydi ne değişirdi. Yalnızca kaçırılanı saymak yanıltırdı, bu yüzden
 * böylesinin kazandırdığı da aynı ölçekte yanında durur. Sayıya dokununca o işlemler açılır.
 */
type OnOpen = (title: string, trades: Trade[], left: LeftKey) => void;

function Amount({ group, name, of, right = false, onOpen }: { group: EarlyGroup; name: string; of: LeftKey; right?: boolean; onOpen: OnOpen }) {
  const none = !group.trades.length;
  return (
    <button
      type="button"
      disabled={none}
      onClick={() => onOpen(`${LEFT_LABELS[of]}: ${name}`, group.trades, of)}
      className={`relative min-w-0 enabled:cursor-pointer enabled:hover:brightness-125 after:absolute after:-inset-2 ${right ? 'max-sm:text-right sm:text-left' : 'max-sm:text-left sm:text-right'}`}
    >
      <b className={`block text-lg font-semibold leading-tight tabular-nums ${none ? 'text-zinc-600' : right ? 'text-emerald-300' : 'text-amber-300'}`}>{rnum(group.r, 1)}R</b>
      <span className="block text-label text-zinc-500 whitespace-nowrap">{name}</span>
    </button>
  );
}

function Side({ of, saved, side, max, text, onOpen }: { of: LeftKey; saved: string; side: EarlySide; /** Satırların ortak ölçeği */ max: number; text: string; onOpen: OnOpen }) {
  const bar = (g: EarlyGroup) => `${(g.r / max) * 100}%`;
  return (
    <div>
      <p className="flex items-baseline justify-between gap-4">
        <span className="text-sm font-medium text-zinc-200">{LEFT_LABELS[of]}</span>
        <span className="text-label text-zinc-500">{side.n} İşlem</span>
      </p>
      {/* Telefonda çubuk sayıların altında tam genişliktedir */}
      <div className="mt-2 grid grid-cols-2 sm:grid-cols-[5.75rem_minmax(0,1fr)_5.75rem] items-center gap-x-4">
        <Amount group={side.left} name="Masada Kaldı" of={of} onOpen={onOpen} />
        <span className="grid grid-cols-2 h-2.5 max-sm:order-last max-sm:col-span-2 max-sm:mt-2.5" aria-hidden>
          <span className="flex justify-end rounded-l-full bg-zinc-800/70"><span className="bar-grow bar-left rounded-l-full bg-amber-300/75" style={{ width: bar(side.left) }} /></span>
          <span className="relative rounded-r-full bg-zinc-800/70">
            <span className="bar-grow block h-full rounded-r-full bg-emerald-400/75" style={{ width: bar(side.saved) }} />
            <span className="absolute -inset-y-1 left-0 w-px bg-zinc-500" />
          </span>
        </span>
        <Amount group={side.saved} name={saved} of={of} right onOpen={onOpen} />
      </div>
      <p className="mt-2 text-sm text-zinc-400">{text}</p>
    </div>
  );
}

/** "0.7R daha az kazanırdın": bu kadar küçük fark yazıya dökülmez (R) */
const EVEN = 0.5;
const verdict = (start: string, s: EarlySide): string => {
  const net = s.left.r - s.saved.r;
  if (!s.n) return '';
  return Math.abs(net) < EVEN ? `${start}, toplamda değişen bir şey olmazdı.` : `${start}, toplamda ${rnum(Math.abs(net), 1)}R ${net > 0 ? 'fazla' : 'daha az'} kazanırdın.`;
};

export function LeftCard({ data, onOpen }: { data: LeftSummary; onOpen: OnOpen }) {
  const { exit, entry, late } = data;
  const max = Math.max(1, ...[exit, entry, late].flatMap((x) => [x.left.r, x.saved.r]));
  return (
    <section className="card overflow-hidden flex flex-col" aria-label="Masada Kalan R">
      <div className="card-head">
        <h3 className="heading-1">Masada Kalan R</h3>
        <span className="text-label text-zinc-500">{data.n} İşlem</span>
      </div>
      <div className="card-body pt-0! flex-1 flex flex-col gap-6">
        <p className="-mt-1 text-sm text-zinc-400">Erken kapamak ve 5M onayında girmemek sana ne kaybettirdi, ne kazandırdı?</p>
        {exit.n > 0 && <Side of="exit" saved="Korudun" side={exit} max={max} text={verdict('Hepsini hedefe kadar tutsaydın', exit)} onOpen={onOpen} />}
        {entry.n > 0 && <Side of="entry" saved="Kazandırdı" side={entry} max={max} text={verdict('Hepsinde onayı bekleseydin', entry)} onOpen={onOpen} />}
        {late.n > 0 && <Side of="late" saved="Kazandırdı" side={late} max={max} text={verdict('Hepsinde onay gelince girseydin', late)} onOpen={onOpen} />}
        {exit.n + entry.n + late.n === 0 && <p className="text-sm text-zinc-300">Hepsine onayda girip hedefe kadar tutmuşsun.</p>}
      </div>
      <dl className="grid grid-cols-2 divide-x divide-zinc-800 border-t border-zinc-800">
        {[
          { label: 'Senin Sonucun', r: data.own },
          { label: 'Onayda Girip Hedefe Tutsaydın', r: data.own + data.net },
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
