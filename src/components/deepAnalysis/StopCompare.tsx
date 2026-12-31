import type { Trade } from '../../types';
import { formatPct, formatR } from '../../lib/format';
import { stopCases, stopTest, type StopSide } from '../../lib/market/stopTest';

/**
 * Gövde stopu ile fitil stopu, Çıkış Testi'nin altında. 5M Tynn'in hangi grubu kırdığı kayıtta yoksa tek satırdır: fiyattan tahmin edilen bir
 * mum gerçek referansın yerine geçmez
 */
const ROWS: readonly [string, (s: StopSide, n: number) => string][] = [
  ['Kazanma Oranı', (s, n) => formatPct((s.wins / n) * 100)],
  ['Ortalama Kazanç', (s) => (s.avgWin === null ? '—' : formatR(s.avgWin))],
  ['İşlem Başı', (s) => formatR(s.perTrade)],
  ['En Derin Düşüş', (s) => formatR(-s.drawdown)],
];

export function StopCompare({ trades }: { trades: readonly Trade[] }) {
  const cases = stopCases(trades);
  if (!cases.length) {
    return (
      <p className="card-x py-3.5 border-t border-zinc-800 flex items-baseline justify-between gap-4 text-sm text-zinc-400">
        Gövde ve Fitil Stopu <span className="text-right text-label text-zinc-500">Tynn Referansı Doğrulanamadı</span>
      </p>
    );
  }
  const { n, body, wick, narrow, cut, saved } = stopTest(cases);
  return (
    <div className="card-body border-t border-zinc-800">
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="text-label text-zinc-500">
            <th scope="col" className="pb-1.5 text-left text-sm font-medium text-zinc-200">Gövde ve Fitil Stopu <span className="text-label font-normal text-zinc-500">{n} İşlem</span></th>
            {['Gövde', 'Fitil'].map((x) => <th key={x} scope="col" className="pb-1.5 pl-3 text-right font-normal">{x}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-800/80">
          {ROWS.map(([label, read]) => (
            <tr key={label}>
              <th scope="row" className="py-2 text-left font-normal text-zinc-400">{label}</th>
              {[body, wick].map((s, i) => <td key={i} className="py-2 pl-3 text-right font-semibold text-zinc-100">{s ? read(s, n) : '—'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-label text-zinc-500">
        Gövde stopu önce değen {cut} işlemin {saved} tanesi fitile değmeden hedefe gitti.{narrow > 0 && ` ${narrow} işlem yalnızca fitil stopuyla 2R altına düştüğü için kıyasta yok.`}
      </p>
    </div>
  );
}
