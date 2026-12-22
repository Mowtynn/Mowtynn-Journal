import React, { useMemo, useState } from 'react';
import { smartUpper } from '../constants/constants';
import { FILTER_LABEL, FILTER_SELECT } from './filters/FilterControls';
import { Trade } from '../types';
import { MIN_SAMPLE } from '../lib/sampleSize';
import { rsigned } from '../lib/format';
import { nyHourInTr } from '../lib/tradingTime';
import {
  analyzeAsia,
  listPairs,
} from '../lib/asiaAnalytics';

interface AsiaEdgeLabProps {
  trades: Trade[];
}

const tone = (v: number) => (v > 0 ? 'text-emerald-400' : v < 0 ? 'text-rose-400' : 'text-zinc-300');

const Card: React.FC<{ title: string; hint?: string; className?: string; children: React.ReactNode }> = ({ title, hint, className = '', children }) => (
  <div className={`bg-zinc-950/60 border border-zinc-800 rounded-xl p-4 space-y-3 ${className}`}>
    <div className="border-b border-zinc-800 pb-2">
      <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-100 font-sans">{smartUpper(title)}</h4>
      {hint && <p className="text-label text-zinc-500 font-sans mt-0.5 leading-relaxed">{hint}</p>}
    </div>
    {children}
  </div>
);

const Empty: React.FC<{ text: string }> = ({ text }) => (
  <p className="text-label text-zinc-500 font-sans py-2">{text}</p>
);


export const AsiaEdgeLab = React.memo(function AsiaEdgeLab({ trades }: AsiaEdgeLabProps) {
  const [pair, setPair] = useState<string>('ALL');
  // Varsayılan eşik proje genelindeki tek örneklem eşiğiyle aynı (lib/sampleSize)
  const [minSample, setMinSample] = useState<number>(MIN_SAMPLE);

  const pairs = useMemo(() => listPairs(trades), [trades]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const r = useMemo(() => analyzeAsia(trades, { pair, minSample }), [trades, pair, minSample]);

  const sparseHourPair = r.hourPair.hours.length > 0 && r.hourPair.pairs.length > 0;

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="bg-zinc-950/60 border border-zinc-800 rounded-xl p-3 flex flex-wrap items-center gap-3">
        <select
          value={pair}
          onChange={(e) => setPair(e.target.value)}
          className={FILTER_SELECT}
          aria-label="Parite filtresi"
        >
          <option value="ALL">Tüm Pariteler</option>
          {pairs.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <label className={`flex items-center gap-1.5 ${FILTER_LABEL}`}>
          Min. Örneklem
          <select
            value={minSample}
            onChange={(e) => setMinSample(Number(e.target.value))}
            className={FILTER_SELECT}
          >
            {[5, 8, 10, 15, 20, 30].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>

      {r.overall.n === 0 ? (
        <Empty text="Bu filtrelerle işlem yok." />
      ) : (
        <>
          {/* Önce ısı tablosu, veri eksiği panosu (bakım aracı) en sonda. Kayan beklenti Performans Dağılımı'nda (tek yerde). */}
          <Card title="Giriş Saati × Parite Isı Tablosu" hint="Satır: giriş saati (New York, yanında Türkiye karşılığı). Hücre: beklenti (R) ve işlem sayısı. Soluk hücreler minimum örneklemin altındadır; onlara göre karar verme. Giriş saati girilmemiş işlemler tabloda yer almaz.">
            {!sparseHourPair ? (
              <Empty text="Giriş saati girilmiş işlem yok. Yeni işlemlerle dolar." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs font-sans">
                  <thead>
                    <tr className="text-label uppercase text-zinc-500">
                      <th className="text-left font-medium pb-1.5">Giriş Saati (NY)</th>
                      {r.hourPair.pairs.map((p) => (
                        <th key={p} className="font-medium pb-1.5 px-2 text-center">
                          {p}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {r.hourPair.hours.map((h) => (
                      <tr key={h} className="border-t border-zinc-800/70">
                        <td className="py-1.5 pr-2 text-label whitespace-nowrap tabular-nums">
                          <span className="text-zinc-300">{h.replace('-', '–')}</span>
                          <span className="block sm:inline sm:ml-2 text-zinc-500">{nyHourInTr(h)}</span>
                        </td>
                        {r.hourPair.pairs.map((p) => {
                          const c = r.hourPair.cells[`${h}|${p}`];
                          if (!c) return <td key={p} className="text-center text-zinc-700">·</td>;
                          return (
                            <td key={p} className={`text-center py-1.5 ${c.n < minSample ? 'opacity-40' : ''}`}>
                              <span className={`font-bold ${tone(c.expectancy)}`}>{rsigned(c.expectancy)}</span>
                              <span className="text-label text-zinc-500"> ({c.n})</span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Veri Eksiği Panosu" hint="Hangi alanı doldurmazsan hangi analiz çalışmıyor. Yüzde düşükse o analiz güvenilmez.">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
              {r.coverage.filter((c) => c.base > 0).map((c) => (
                <div key={c.field} className="p-2.5 bg-zinc-900 border border-zinc-800/80 rounded-lg text-xs font-sans">
                  <div className="flex justify-between">
                    <span className="text-zinc-200 font-medium">{c.label}</span>
                    <span className={c.pct >= 80 ? 'text-emerald-400' : c.pct >= 40 ? 'text-zinc-300' : 'text-rose-400'}>
                      %{c.pct} <span className="text-zinc-600">({c.filled}/{c.base})</span>
                    </span>
                  </div>
                  <div className="h-1 bg-zinc-800 rounded mt-1.5">
                    <div className="h-1 bg-zinc-500 rounded" style={{ width: `${c.pct}%` }} />
                  </div>
                  <span className="text-label text-zinc-500 block mt-1">{c.unlocks}</span>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
});

