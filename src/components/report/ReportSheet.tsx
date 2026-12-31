import { Fragment, useMemo, type ReactNode } from 'react';
import type { DefinitionTitles, Trade } from '../../types';
import { ACCOUNT_KIND_LABELS, DEFAULT_DEFINITION_TITLES, getTradeAccountKind } from '../../constants/constants';
import { formatPct, formatR } from '../../lib/format';
import { resultTone, rText, rTone } from '../../lib/tone';
import { exactClocks } from '../../lib/dayOrder';
import { edgeOfTrades } from '../../lib/edgeStats';
import { breakevenWinRateOf } from '../../lib/stats';
import { partsOf } from '../../lib/ideas';
import { countedIn, startMark, statsStartFrom, statsStartTitle } from '../../lib/statsStart';
import { rOf } from '../../lib/tradeModel';
import { nyWallDate, trNow } from '../../lib/tradingTime';
import { trendOf } from '../../lib/market/stored';

const DATE = new Intl.DateTimeFormat('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const LONG_DATE = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
const day = (ts: number) => DATE.format(nyWallDate(ts));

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

/** Dar kâğıtta (telefon önizlemesi) gizlenen sütunlar */
const WIDE = '@max-xl:hidden';

/** Tablonun bir ucundan öbürüne uzanan satır. Dar kâğıtta kimi sütun gizlidir, kapladığı sütun sayısı da ona uyar (fazlası sütunları daraltır) */
function FullRow({ className, columns, children }: { className: string; /** Geniş kâğıttaki sütun sayısı */ columns: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={4} className={`@xl:hidden ${className}`}>{children}</td>
      <td colSpan={columns} className={`${WIDE} ${className}`}>{children}</td>
    </tr>
  );
}

/**
 * Raporun kâğıdı: pencerede, indirilen görselde ve PDF'te aynı bileşen. Yerleşim ekranın değil kâğıdın genişliğine bakar
 * (container query), bu yüzden telefondan indirilen rapor da masaüstü düzeninde çıkar. Özetteki dört sayı ile tablonun
 * sütunları aynı çizgilerden başlar: %0, %25, %50, %75. Başlangıç günü seçiliyse Ana Panel'deki gibi: özet o günden sayar, tablo
 * bütün işlemleri gösterir ve o güne ayraç koyar. Riski bölünmüş işlem (lib/ideas) özette bir kez sayılır, tabloda girişleri ayrı satırdır ve
 * altlarında işlemin sonucu yazar.
 */
export function ReportSheet({ trades, title, range, start = '', titles = DEFAULT_DEFINITION_TITLES }: { trades: readonly Trade[]; title: string; range: string; /** İstatistiklerin başlangıç günü */ start?: string; titles?: DefinitionTitles }) {
  const s = useMemo(() => {
    const { list, since } = countedIn(trades, start);
    // Performans ve Excel özetiyle aynı hesap
    return { ...edgeOfTrades(list), longs: list.filter((t) => t.type === 'LONG').length, breakeven: breakevenWinRateOf(list), span: spanOf(trades, range), since, mark: startMark(trades, since) };
  }, [trades, range, start]);
  /** Satırlar: işlemlerin girişleri; riski bölünmüşse işlemin sonucuyla */
  const rows = useMemo(() => trades.flatMap((idea) => partsOf(idea).map((p, _, all) => ({ t: p.trade, whole: all.length > 1 ? idea.rr : null }))), [trades]);
  const clocks = useMemo(() => exactClocks(rows.map((x) => x.t)), [rows]);
  // Liste her zaman tek hesap türünden gelir (üst çubuktaki Prop / Demo): tabloda sütun yerine başlıkta yazar
  const kind = trades.length ? ACCOUNT_KIND_LABELS[getTradeAccountKind(trades[0])] : '';
  const columns = 6;

  const summary = [
    { label: 'Net R', value: formatR(s.netR), cls: rTone(s.netR, 'text-zinc-100'), sub: s.since ? `${statsStartFrom(s.since)} Beri` : 'Toplam' },
    { label: 'İşlem', value: String(s.n), cls: 'text-zinc-100', sub: `${s.longs} Long, ${s.n - s.longs} Short` },
    {
      label: 'Kazanma Oranı',
      value: formatPct(s.winRate, 1),
      cls: 'text-zinc-100',
      sub: `${s.wins}\u00a0Kazanç, ${s.losses}\u00a0Kayıp${s.breakevens ? `, ${s.breakevens}\u00a0BE` : ''}`,
    },
    { label: 'İşlem Başı', value: formatR(s.expectancy), cls: rTone(s.expectancy, 'text-zinc-100'), sub: s.breakeven === null ? 'Ortalama' : `Breakeven Oranı ${formatPct(s.breakeven)}` },
  ];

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
            <th className="w-[30%] @xl:w-1/4">{titles.tradeDate || 'Tarih'}</th>
            <th className="@xl:w-[12.5%]">{titles.assets || 'Parite'}</th>
            <th className="w-[17%] @xl:w-[12.5%]">{titles.direction || 'Yön'}</th>
            <th className={`w-1/4 ${WIDE}`}>{titles.trendTypes || 'İşlem Tipi'}</th>
            <th className={`w-[17%] text-center ${WIDE}`}>{titles.entryClock || 'Giriş Saati'}</th>
            <th className="w-[17%] @xl:w-[8%] pr-0! text-right">R</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-800/80 border-t border-zinc-800/80">
          {rows.length === 0 && (
            <FullRow columns={columns} className="py-8 text-zinc-500">Seçili Aralıkta İşlem Yok</FullRow>
          )}
          {rows.map(({ t, whole }) => {
            const r = rOf(t);
            const type = trendOf(t);
            const clock = clocks.get(t.id) ?? t.entryNy;
            return (
              <Fragment key={t.id}>
              {t.id === s.mark && <FullRow columns={columns} className="py-2 text-center text-label text-zinc-400">{statsStartTitle(s.since)}</FullRow>}
              <tr className="align-baseline [&>td]:py-2 [&>td]:pr-3">
                <td className="text-zinc-400 whitespace-nowrap">
                  {day(t.createdAt)}
                  {clock && <span className="@xl:hidden block text-label text-zinc-500">{clock}</span>}
                </td>
                <td className="font-medium text-zinc-100 break-words">
                  {t.asset}
                  {type && <span lang="en" className="@xl:hidden block text-label font-normal text-zinc-500">{type}</span>}
                </td>
                <td className={t.type === 'LONG' ? 'text-emerald-300' : 'text-rose-300'}>{t.type === 'LONG' ? 'Long' : 'Short'}</td>
                <td lang="en" className={`text-zinc-300 break-words ${WIDE}`}>{type || '—'}</td>
                {/* Eski kayıtlarda giriş saati yok */}
                <td className={`text-center tabular-nums ${WIDE} ${clock ? 'text-zinc-300' : 'text-zinc-500'}`}>{clock || '—'}</td>
                <td className={`pr-0! text-right whitespace-nowrap font-semibold ${resultTone(r, 'text-zinc-100')}`}>
                  {rText(r)}
                  {whole !== null && <span className="block text-label font-normal text-zinc-500">İşlem {rText(whole)}</span>}
                </td>
              </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
