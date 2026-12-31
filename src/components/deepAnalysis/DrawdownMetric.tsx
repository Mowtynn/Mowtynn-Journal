import { formatR, rnum } from '../../lib/format';
import type { Recovery, Spell } from '../../lib/recovery';

const spell = ({ days, trades }: Spell): string => `${days} Gün, ${trades} İşlem`;
const LINE = 'flex flex-wrap items-baseline justify-between gap-x-3';

/** En derin düşüş, altında en uzun tamamlanmış toparlanma ve bugünkü durum: üçü de aynı birikimli R'den ve aynı sıradan */
export function DrawdownMetric({ data: { deepest, longest, now, daily } }: { data: Recovery }) {
  return (
    <div className="py-3">
      <div className="flex items-baseline justify-between gap-4">
        <dt className="shrink-0 text-sm text-zinc-400">En Derin Düşüş{daily && <span className="ml-2 text-label text-zinc-500">Gün Sonu</span>}</dt>
        <dd className={`text-base font-semibold ${deepest > 0 ? 'text-rose-400' : 'text-zinc-100'}`}>{deepest > 0 ? formatR(-deepest) : '0R'}</dd>
      </div>
      <dd className="mt-1.5 grid gap-1 text-label text-zinc-500 tabular-nums">
        <p className={LINE}>En Uzun Toparlanma <span className="text-zinc-300">{longest ? spell(longest) : '—'}</span></p>
        <p className={LINE}>Şu An <span className="text-zinc-300">{now ? `Zirvenin ${rnum(now.r)}R Altında, ${spell(now)}` : 'Zirvede'}</span></p>
      </dd>
    </div>
  );
}
