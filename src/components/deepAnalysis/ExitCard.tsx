import { useMemo, useState } from 'react';
import type { Trade } from '../../types';
import { formatPct, formatR, rnum } from '../../lib/format';
import { exitTest, type ExitTest } from '../../lib/market/insights';
import type { ExitRule } from '../../lib/market/model';
import { rTone } from '../../lib/tone';
import { RBar } from '../charts/RBar';
import { Segmented } from '../ui/Segmented';

/**
 * Çıkış testi: aynı girişler, aynı stop. Üstte stopun kuralı seçilir, satırlar hedeflerdir: her işlem, hedefi geçmiş ya da stop olmuş olsa da
 * kurala göre yeniden kapatılır. Kural, işlemlerle birlikte saklanan 5M mumlarda oynatılır. Beyaz çizgi rastgele girişin aynı kuraldaki
 * sonucudur (lib/market/read · randomRuns). Son satır gerçek çıkış, o da fiyattan: bütün satırlar aynı işlemler ve aynı R'dir.
 */
const GRID = 'grid items-center gap-x-4 grid-cols-[6.25rem_minmax(0,1fr)_2.75rem_3.75rem]';

const RULES: { value: ExitRule; label: string }[] = [
  { value: 'hold', label: 'Stop Yerinde' },
  { value: 'be', label: 'Breakeven' },
  { value: 'half', label: 'Yarısını Kapat' },
];
const TELLS: Record<ExitRule, string> = {
  hold: 'Stop ilk yerinde kalır. Cuma kapanışına kadar hedefe de stopa da varmayan işlem o anki yerinden kapanmış sayılır.',
  be: "Fiyat 1R'yi görünce stop girişe çekilir.",
  half: "1R'de yarısı kapanır, kalanın stopu girişe çekilir.",
};

/** Kuralın iki yanı: kurtardığı ve götürdüğü. Yalnızca birini saymak yanıltırdı */
function verdict({ change }: ExitTest): string {
  if (!change) return '';
  const { saved, lost } = change;
  const sum = (x: typeof saved) => `${x.n} işlemde ${rnum(x.r, 1)}R`;
  if (!saved.n && !lost.n) return 'Karşı uca tutarken hiçbir işlemin sonucunu değiştirmezdi.';
  if (saved.n && lost.n) return `Karşı uca tutarken ${sum(saved)} kurtarır, ${sum(lost)} götürürdü.`;
  return `Karşı uca tutarken ${saved.n ? `${sum(saved)} kurtarırdı` : `${sum(lost)} götürürdü`}.`;
}

export function ExitCard({ trades }: { /** Sayılan bütün işlemler */ trades: readonly Trade[] }) {
  const [rule, setRule] = useState<ExitRule>('hold');
  const tests = useMemo(() => new Map(RULES.map((r) => [r.value, exitTest(trades, r.value)])), [trades]);
  const data = tests.get(rule);
  const rows = data
    ? [
      ...data.rows.map((r) => ({ name: r.target === null ? 'Karşı Uç' : `${r.target}R`, wins: r.wins, avg: r.netR / data.n, random: r.random, own: false })),
      { name: 'Senin Çıkışın', wins: data.own.wins, avg: data.own.netR / data.n, random: null, own: true },
    ]
    : [];
  // Çubukların ölçeği üç kuralda ortaktır: kural değişince uzayan ya da kısalan gerçekten sonuçtur
  const all = [...tests.values()].flatMap((d) => (d ? [d.own.netR / d.n, ...d.rows.flatMap((r) => [r.netR / d.n, r.random ?? 0])] : []));
  const hi = Math.max(0, ...all);
  const lo = Math.max(0, ...all.map((v) => -v));
  const compared = rows.some((r) => r.random !== null);
  return (
    <section className="card overflow-hidden flex flex-col" aria-label="Çıkış Testi">
      <div className="card-head">
        <h3 className="heading-1">Çıkış Testi</h3>
        <span className="text-label text-zinc-500 tabular-nums">{data?.n ?? 0}/{trades.length} İşlem</span>
      </div>
      <div className="card-body pt-0! flex-1 flex flex-col">
        <p className="-mt-1 text-sm text-zinc-400">Her işlem seçilen kurala göre yeniden kapatılsaydı işlem başına ne kalırdı?{compared && ' Beyaz çizgi rastgele giriş: önceki ve sonraki 10 gün, haftası kapanmış olanlar, aynı kural.'}</p>
        <Segmented options={RULES} value={rule} onChange={setRule} label="Çıkış Kuralı" className="mt-4" itemClassName="sm:basis-0 max-sm:px-2" />
        {/* En uzun cümlenin yeri hep durur: kural değişince tablo oynamaz */}
        <p className="mt-3 min-h-16 sm:min-h-11 text-sm text-zinc-300">{TELLS[rule]} {data && verdict(data)}</p>
        {!data ? (
          <p className="mt-3 text-sm text-zinc-500">Bu kuralı deneyecek fiyat henüz hazır değil.</p>
        ) : (
          <>
            <div className={`${GRID} mt-3 text-label text-zinc-500`}>
              <span>Hedef</span>
              <span />
              <span className="text-right">WR</span>
              <span className="text-right">Ort.</span>
            </div>
            {/* Yanındaki kart daha uzunsa satırlar boşluğu paylaşır */}
            <ul className="flex-1 flex flex-col">
              {rows.map((r) => (
                <li key={r.name} className={`${GRID} flex-1 min-h-9 text-sm tabular-nums ${r.own ? 'mt-1.5 pt-1.5 border-t border-zinc-800' : ''}`}>
                  <span className={r.own || r.name === 'Karşı Uç' ? 'font-medium text-zinc-100' : 'text-zinc-300'}>{r.name}</span>
                  <RBar r={r.avg} lo={lo} max={hi} mark={r.random} />
                  <span className="text-right text-zinc-300">{formatPct((r.wins / data.n) * 100)}</span>
                  <b className={`text-right font-semibold ${rTone(r.avg)}`}>{formatR(r.avg)}</b>
                </li>
              ))}
            </ul>
            {data.unsure > 0 && <p className="mt-2 text-label text-zinc-500">{data.unsure} işlem sayılmadı: hedef ve stop aynı mumda görüldü.</p>}
          </>
        )}
      </div>
    </section>
  );
}
