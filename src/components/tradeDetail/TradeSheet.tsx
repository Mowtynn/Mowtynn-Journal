import type { DefinitionTitles, Trade } from '../../types';
import { tradeFacts } from '../../lib/tradeFacts';
import type { Expectancy } from '../../lib/tradeInsight';
import { rOf } from '../../lib/tradeModel';
import { nyWallDate } from '../../lib/tradingTime';
import { Direction } from '../tradeList/TradeTable';
import { FactGrid, LeftPanel, RulesPanel } from './ModelPanel';
import { ResultPanel } from './TradeInsightPanels';

const DATE = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });

/** Sayfanın genişliği (px): grafik varsa yanında yer ayrılır */
export const tradeSheetWidth = (hasChart: boolean) => (hasChart ? 1380 : 620);

/** İşlemin indirilen hali: solda sonuç, girdiler, Kural Kontrolü ve masada kalan R, sağda grafik, altta not. Boş alan yazılmaz */
export function TradeSheet({ trade, clock, chart, expectancy, titles }: { trade: Trade; /** Saniyesiyle giriş saati (lib/dayOrder · exactClocks) */ clock?: string; /** Grafiğin kendisi (data adresi) */ chart: string | null; expectancy: Expectancy | null; titles: DefinitionTitles }) {
  const facts = tradeFacts(trade, titles, clock).filter((f) => f.value);
  return (
    <div className="px-10 py-9">
      <header className="flex items-center justify-between gap-8 pb-7">
        <h1 className="flex items-center gap-4 text-2xl font-semibold text-zinc-50">
          {trade.asset}
          <span className="text-base font-medium"><Direction type={trade.type} /></span>
        </h1>
        <p className="text-base text-right text-zinc-400 whitespace-nowrap">{DATE.format(nyWallDate(trade.createdAt))}</p>
      </header>
      <div className={chart ? 'grid grid-cols-[400px_minmax(0,1fr)] gap-11 items-start' : ''}>
        <div>
          <ResultPanel realizedR={rOf(trade)} expectancy={expectancy} />
          <FactGrid facts={facts} />
          <RulesPanel trade={trade} />
          <LeftPanel trade={trade} />
        </div>
        {chart && <img src={chart} alt="" className="block w-full h-auto rounded-xl" />}
      </div>
      {trade.notes && (
        <p className="mt-7 pt-6 border-t border-zinc-800 text-sm leading-relaxed text-zinc-200 whitespace-pre-wrap break-words">{trade.notes}</p>
      )}
    </div>
  );
}
