import { formatR } from '../../lib/format';
import type { EdgeSources } from '../../lib/market/insights';
import { rTone } from '../../lib/tone';

/**
 * İşlem başı kazanç nereden geliyor? Üç kaynak üst üste eklenir (şelale): her çubuk bir öncekinin bittiği yerden başlar, son satır
 * toplamdır. Rastgele girişin tanımı satırında yazar (hesabı: lib/market/insights · EdgeSources); giriş farkı tek bir şeye bağlanmaz.
 */
/** Çubukların en dar ölçeği (R): çok küçük farklar büyükmüş gibi görünmesin */
const LEAST = 0.5;
const GRID = 'grid items-center gap-x-5 grid-cols-[minmax(0,1fr)_auto]';

export function SourceCard({ data, all }: { data: EdgeSources; /** Sayılan bütün işlemler */ all: number }) {
  const steps = [
    { name: 'Yön ve Piyasa', text: 'Baz alınan, seninle aynı yöndeki rastgele giriş: önceki ve sonraki 10 gün, yarım saatte bir, aynı stop uzaklığı, 2R hedef, hafta kapanışına kadar. Cuma öğleden sonrası ve haftası henüz kapanmamış girişler sayılmaz.', from: 0, r: data.drift },
    { name: 'Giriş Farkı', text: 'Senin girişlerinin rastgeleden farkı, 2R hedefle. Saat, bölge, giriş modeli ve şans birlikte.', from: data.drift, r: data.pick },
    { name: 'Çıkışların', text: '2R’de kapatmak yerine senin kapattığın yer.', from: data.drift + data.pick, r: data.exits },
  ];
  const ends = [0, data.total, ...steps.map((s) => s.from + s.r)];
  const lo = Math.min(...ends);
  const span = Math.max(LEAST, Math.max(...ends) - lo);
  const x = (v: number) => ((v - lo) / span) * 100;
  const bar = (from: number, r: number) => ({ left: `${x(Math.min(from, from + r))}%`, width: `${Math.max(0.8, (Math.abs(r) / span) * 100)}%` });
  const Track = ({ from, r, own = false }: { from: number; r: number; own?: boolean }) => (
    <span className="relative block col-span-2 order-last mt-2.5 h-2.5" aria-hidden>
      <span className="absolute inset-0 rounded-full bg-zinc-800/50" />
      <span className={`bar-grow absolute inset-y-0 rounded-[3px] ${own ? 'bg-blue-400/80' : r >= 0 ? 'bg-emerald-400/75' : 'bg-rose-400/75'}`} style={bar(from, r)} />
      <span className="absolute -inset-y-1 w-px bg-zinc-500" style={{ left: `${x(0)}%` }} />
    </span>
  );
  return (
    <section className="card overflow-hidden flex flex-col" aria-label="Edge Nereden Geliyor">
      <div className="card-head">
        <h3 className="heading-1">Edge Nereden Geliyor</h3>
        <span className="text-label text-zinc-500 tabular-nums">{data.n}/{all} İşlem</span>
      </div>
      <div className="card-body pt-0! flex-1 flex flex-col">
        <p className="-mt-1 text-sm text-zinc-400">Fiyattan çıkan işlem başı R, üç kaynağa ayrılmış hali.</p>
        {/* Yanındaki kart daha uzunsa satırlar boşluğu paylaşır */}
        <ul className="mt-3 flex-1 flex flex-col justify-around">
          {steps.map((s) => (
            <li key={s.name} className={`${GRID} py-2.5`}>
              <span>
                <span className="block text-sm font-medium text-zinc-200">{s.name}</span>
                <span className="block text-label text-zinc-500">{s.text}</span>
              </span>
              <Track from={s.from} r={s.r} />
              <b className={`text-right text-base font-semibold tabular-nums ${rTone(s.r, 'text-zinc-300')}`}>{formatR(s.r)}</b>
            </li>
          ))}
        </ul>
      </div>
      <div className={`${GRID} card-x py-4 border-t border-zinc-800`}>
        <span className="text-sm font-medium text-zinc-100">İşlem Başı, Fiyattan</span>
        <Track from={0} r={data.total} own />
        <b className={`text-right text-xl font-semibold tabular-nums ${rTone(data.total, 'text-zinc-100')}`}>{formatR(data.total)}</b>
      </div>
    </section>
  );
}
