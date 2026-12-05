import { RBadge, TrendBadge, PoiCell, TimeframeCell } from "./TradeBadges";
import { TradeMobileCard } from "./TradeMobileCard";
import React, { useMemo } from 'react';
import { smartUpper } from '../../constants/constants';
import { Trade } from '../../types';
import { Edit3, Trash2 } from 'lucide-react';
import { nyWallDate } from '../../lib/tradingTime';
import { prefetchChart } from '../../lib/chartLink';
import { formatR } from '../../lib/format';
import { usdSideLabel } from '../../lib/usdExposure';
import type { DaySummary } from '../../lib/dayContext';
import { peekEnter, peekLeave, peekHide } from './ChartPeek';

const tradeRowDateFormatter = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
export const TR_COLLATOR = new Intl.Collator('tr', { sensitivity: 'base' });

const CELL = 'py-1 px-2 bg-transparent border-y border-zinc-800/80 align-middle';

/** Gün bağlantısı (bit): 1 = üstteki satırla aynı gün, 2 = alttaki satırla aynı gün */
export const DAY_UP = 1;
export const DAY_DOWN = 2;

/** Aynı günün satırlarını birleştiren çizgi ve satırın noktası (satırın solundaki boşlukta) */
function DayRail({ link }: { link: number }) {
  return (
    <span aria-hidden className="day-rail" data-up={link & DAY_UP ? '' : undefined} data-down={link & DAY_DOWN ? '' : undefined}>
      <span className="day-rail-line" />
      <span className="day-rail-dot" />
    </span>
  );
}

const dayTone = (v: number) => (v > 1e-9 ? 'text-emerald-400/90' : v < -1e-9 ? 'text-rose-400/90' : 'text-zinc-400');
/** Günün özeti (ilk satırın üstüne gelince tamamı): "3 işlem · gün toplamı +4R · hepsi USD long" */
export const dayTitle = (d: DaySummary) =>
  `Aynı gün ${d.n} işlem · gün toplamı ${formatR(d.netR)}${d.usdAll ? ` · hepsi ${usdSideLabel(d.usdAll)}` : ''}`;

export const MemoizedTradeRow = React.memo(function MemoizedTradeRow({
  trade,
  onViewDetails,
  onEdit,
  onDelete,
  dayLink = 0,
  dayHead = null,
}: {
  trade: Trade;
  onViewDetails: (trade: Trade) => void;
  onEdit: (trade: Trade) => void;
  onDelete: (trade: Trade) => void;
  /** Tarihe göre sıralı listede aynı günün diğer satırlarıyla bağlantı (DAY_UP / DAY_DOWN) */
  dayLink?: number;
  /** Günün sayfadaki ilk satırıysa günün özeti */
  dayHead?: DaySummary | null;
}) {
  const formattedDateOnly = useMemo(
    () => (Number.isFinite(trade.createdAt) ? tradeRowDateFormatter.format(nyWallDate(trade.createdAt)) : '—'),
    [trade.createdAt],
  );

  return (
    <>
      {/* Telefon: kart */}
      <tr className="block sm:hidden">
        <td className="block pb-2" colSpan={8}>
          <TradeMobileCard trade={trade} onOpen={onViewDetails} onEdit={onEdit} onDelete={onDelete} dayNote={dayHead ? dayTitle(dayHead) : undefined} />
        </td>
      </tr>
      {/* Masaüstü: tablo satırı */}
      <tr
        onClick={() => onViewDetails(trade)}
        onPointerEnter={(e) => {
          prefetchChart(trade.screenshot);
          peekEnter(trade, e);
        }}
        onPointerLeave={peekLeave}
        onPointerDown={peekHide}
        className="group select-none relative hidden sm:table-row bg-zinc-900 align-middle cursor-pointer hover:bg-zinc-800/50 transition-colors duration-100">
        <td className={`${CELL} relative px-3 text-zinc-400 rounded-l-xl border-l w-[13%] min-w-[110px] group-hover:text-zinc-100`} title={dayHead ? dayTitle(dayHead) : undefined}>
          {dayLink > 0 && <DayRail link={dayLink} />}
          <div>
            {dayHead ? (
              <span className="flex flex-col items-center min-w-0 max-w-full">
                <span className="text-label text-zinc-400 font-medium leading-tight">{formattedDateOnly}</span>
                <span className="text-label text-zinc-500 leading-tight whitespace-nowrap truncate max-w-full">
                  Gün <b className={`font-bold tabular-nums ${dayTone(dayHead.netR)}`}>{formatR(dayHead.netR)}</b>
                  {dayHead.usdAll && <> · {usdSideLabel(dayHead.usdAll)}</>}
                </span>
              </span>
            ) : (
              <span className="text-label text-zinc-400 font-medium">{formattedDateOnly}</span>
            )}
          </div>
        </td>
        <td className={`${CELL} px-3 w-[11%] min-w-[90px]`}>
          <div className="flex flex-col items-center gap-0.5">
            <span className="text-white font-bold text-label uppercase">{trade.asset}</span>
            {trade.quickEntry === true && <span className="px-1 py-px rounded text-label font-bold uppercase border border-amber-500/30 bg-amber-500/10 text-amber-300 leading-none">{smartUpper("Hızlı")}</span>}
          </div>
        </td>
        <td className={`${CELL} w-[9%] min-w-[65px]`}>
          <div>
            {trade.type === 'LONG' ? (
              <span className="whitespace-nowrap inline-flex items-center justify-center h-[20px] px-2 text-label font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 group-hover:border-emerald-500/50 rounded-full uppercase tracking-wider w-[54px]">LONG</span>
            ) : (
              <span className="whitespace-nowrap inline-flex items-center justify-center h-[20px] px-2 text-label font-bold text-rose-400 bg-rose-500/10 border border-rose-500/20 group-hover:border-rose-500/50 rounded-full uppercase tracking-wider w-[54px]">SHORT</span>
            )}
          </div>
        </td>
        <td className={`${CELL} w-[9%] min-w-[65px]`}>
          <div>
            <RBadge rr={trade.rr} />
          </div>
        </td>
        <td className={`${CELL} w-[15%] min-w-[75px]`}>
          <div>
            <TrendBadge trend={trade.trend} />
          </div>
        </td>
        <td className={`${CELL} w-[14%] min-w-[90px]`}>
          <div>
            <TimeframeCell value={trade.poiTimeframe} />
          </div>
        </td>
        <td className={`${CELL} w-[20%] min-w-[130px]`}>
          <div>
            <PoiCell sweepTime={trade.sweepTime} session={trade.session} />
          </div>
        </td>
        <td className={`${CELL} px-1.5 rounded-r-xl border-r w-[9%] min-w-[80px]`}>
          <div className="gap-1" onClick={(e) => e.stopPropagation()}>
            <button
              aria-label="Düzenle"
              type="button"
              onClick={() => onEdit(trade)}
              className="w-7 h-7 flex items-center justify-center hover:bg-zinc-800 hover:text-blue-400 text-zinc-400 rounded-lg transition duration-150 ease-out cursor-pointer"
            >
              <Edit3 size={13} />
            </button>
            <button
              aria-label="Sil"
              type="button"
              onClick={() => onDelete(trade)}
              className="w-7 h-7 flex items-center justify-center hover:bg-rose-500/20 hover:text-rose-400 text-zinc-400 rounded-lg transition duration-150 ease-out cursor-pointer"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </td>
      </tr>
    </>
  );
});
