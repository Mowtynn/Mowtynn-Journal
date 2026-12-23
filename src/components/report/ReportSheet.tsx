import { useMemo } from 'react';
import type { DefinitionTitles, Trade } from '../../types';
import { ACCOUNT_KIND_LABELS, DEFAULT_DEFINITION_TITLES, getTradeAccountKind } from '../../constants/constants';
import { formatR } from '../../lib/format';
import { breakevenWinRateOf } from '../../lib/stats';
import { nyWallDate, trNow } from '../../lib/tradingTime';

const DATE = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const LONG_DATE = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
const day = (ts: number) => DATE.format(nyWallDate(ts));
const rOf = (t: Trade) => (typeof t.rr === 'number' && Number.isFinite(t.rr) ? t.rr : 0);
const tone = (r: number) => (r > 0 ? 'text-emerald-400' : r < 0 ? 'text-rose-400' : 'text-zinc-200');

/** Rapordaki ilk ve son işlem günü; başlıkta aynı gün yazıyorsa boş */
function spanOf(trades: readonly Trade[], range: string): string {
  if (!trades.length) return '';
  let lo = Infinity;
  let hi = -Infinity;
  for (const t of trades) {
    if (t.createdAt < lo) lo = t.createdAt;
    if (t.createdAt > hi) hi = t.createdAt;
  }
  if (day(lo) !== day(hi)) return `${day(lo)} – ${day(hi)}`;
  return LONG_DATE.format(nyWallDate(lo)) === range ? '' : day(lo);
}

/**
 * Raporun kâğıdı: pencerede, indirilen görselde ve PDF'te aynı bileşen. Yerleşim ekranın değil kâğıdın genişliğine bakar
 * (container query), bu yüzden telefondan indirilen rapor da masaüstü düzeninde çıkar. Özetteki dört sayı ile tablonun
 * sütunları aynı çizgilerden başlar: %0, %25, %50, %75.
 */
export function ReportSheet({ trades, title, range, titles = DEFAULT_DEFINITION_TITLES }: { trades: readonly Trade[]; title: string; range: string; titles?: DefinitionTitles }) {
  const s = useMemo(() => {
    const n = trades.length;
    const wins = trades.filter((t) => t.status === 'WIN').length;
    const losses = trades.filter((t) => t.status === 'LOSS').length;
    const longs = trades.filter((t) => t.type === 'LONG').length;
    const netR = trades.reduce((sum, t) => sum + rOf(t), 0);
    return { n, wins, losses, be: n - wins - losses, longs, netR, avg: n ? netR / n : 0, winRate: n ? (wins / n) * 100 : 0, breakeven: breakevenWinRateOf(trades), span: spanOf(trades, range) };
  }, [trades, range]);
  // Liste her zaman tek hesap türünden gelir (üst çubuktaki Prop / Demo): tabloda sütun yerine başlıkta yazar
  const kind = trades.length ? ACCOUNT_KIND_LABELS[getTradeAccountKind(trades[0])] : '';

  const summary = [
    { label: 'Net R', value: formatR(s.netR), cls: tone(s.netR), sub: 'Toplam' },
    { label: 'İşlem', value: String(s.n), cls: 'text-zinc-100', sub: `${s.longs} Long, ${s.n - s.longs} Short` },
    {
      label: 'Kazanma Oranı',
      value: `%${s.winRate.toFixed(1)}`,
      cls: 'text-zinc-100',
      sub: `${s.wins}\u00a0Kazanç, ${s.losses}\u00a0Kayıp${s.be ? `, ${s.be}\u00a0BE` : ''}`,
    },
    { label: 'İşlem Başı', value: formatR(s.avg), cls: tone(s.avg), sub: s.breakeven === null ? 'Ortalama' : `Başabaş Oranı %${s.breakeven.toFixed(0)}` },
  ];
  const wide = '@max-xl:hidden';
  // Giriş saati sütunu yalnızca saati olan işlem varsa (eski kayıtlarda saat yok)
  const clocks = trades.some((t) => t.entryNy);

  return (
    <div className="report-sheet px-[var(--sheet-x,1.75rem)] py-7 @xl:py-9">
      <header className="flex flex-col @xl:flex-row justify-between items-start gap-x-8 gap-y-3 pb-6">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-zinc-50 leading-tight">{title}</h1>
          <p className="mt-1.5 text-sm text-zinc-400">{[kind, range, s.span].filter(Boolean).join(', ')}</p>
        </div>
        <p className="@xl:text-right text-sm text-zinc-500 shrink-0">
          Trading Journal<span className="@xl:block"> {DATE.format(trNow())}</span>
        </p>
      </header>

      <dl className="grid grid-cols-2 @xl:grid-cols-4 gap-y-6 py-6 border-y border-zinc-800">
        {summary.map((x) => (
          <div key={x.label} className="pr-4 min-w-0">
            <dt className="text-sm text-zinc-400">{x.label}</dt>
            <dd className={`mt-0.5 text-2xl font-semibold ${x.cls}`}>{x.value}</dd>
            <dd className="mt-1 text-label text-zinc-500">{x.sub}</dd>
          </div>
        ))}
      </dl>

      <table className="mt-4 w-full table-fixed border-collapse text-left text-sm">
        <thead>
          <tr className="text-label text-zinc-500 [&>th]:py-2.5 [&>th]:pr-3 [&>th]:font-medium">
            <th className={`w-[30%] ${clocks ? '@xl:w-[12.5%]' : '@xl:w-1/4'}`}>{titles.tradeDate || 'Tarih'}</th>
            {clocks && <th className={`w-[12.5%] ${wide}`}>{titles.entryClock || 'Giriş Saati'}</th>}
            <th className="@xl:w-[12.5%]">{titles.assets || 'Parite'}</th>
            <th className="w-[17%] @xl:w-[12.5%]">{titles.direction || 'Yön'}</th>
            <th className={`w-1/4 ${wide}`}>{titles.trendTypes || 'İşlem Tipi'}</th>
            <th className={`w-[17%] ${wide}`}>{titles.sessions || 'Session'}</th>
            <th className="w-[17%] @xl:w-[8%] pr-0! text-right">R</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-800/80 border-t border-zinc-800/80">
          {trades.length === 0 && (
            <tr><td colSpan={7} className="py-8 text-zinc-500">Seçili Aralıkta İşlem Yok</td></tr>
          )}
          {trades.map((t) => {
            const r = rOf(t);
            const setup = [t.trend, t.session].filter(Boolean).join(', ');
            return (
              <tr key={t.id} className="align-baseline [&>td]:py-2 [&>td]:pr-3">
                <td className="text-zinc-400 whitespace-nowrap">
                  {day(t.createdAt)}
                  {t.entryNy && <span className="@xl:hidden block text-label text-zinc-500">{t.entryNy}</span>}
                </td>
                {clocks && <td className={`text-zinc-300 ${wide}`}>{t.entryNy || '—'}</td>}
                <td className="font-medium text-zinc-100 break-words">
                  {t.asset}
                  {setup && <span lang="en" className="@xl:hidden block text-label font-normal text-zinc-500">{setup}</span>}
                </td>
                <td className={t.type === 'LONG' ? 'text-emerald-300' : 'text-rose-300'}>{t.type === 'LONG' ? 'Long' : 'Short'}</td>
                <td lang="en" className={`text-zinc-300 break-words ${wide}`}>{t.trend || '—'}</td>
                <td lang="en" className={`text-zinc-300 ${wide}`}>{t.session || '—'}</td>
                <td className={`pr-0! text-right whitespace-nowrap font-semibold ${tone(r)}`}>{r === 0 ? 'BE' : formatR(r)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
