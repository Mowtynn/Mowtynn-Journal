import React, { useMemo } from 'react';
import { ArrowDown, ArrowDownRight, ArrowUp, ArrowUpRight, Pencil, Trash2 } from 'lucide-react';
import type { DefinitionTitles, Trade, TradeFilter } from '../../types';
import { formatR } from '../../lib/format';
import { nyWallDate } from '../../lib/tradingTime';
import { asksEntryClock } from '../../lib/tradeModel';
import { prefetchChart } from '../../lib/chartLink';
import { dayClusterKey } from '../../lib/edgeStats';
import type { DaySummary } from '../../lib/dayContext';
import { usePhone } from '../../hooks/useMedia';
import { peekEnter, peekHide, peekLeave, peekMove } from './ChartPeek';

/**
 * İşlem satırları: Ana Panel listesi ve İşlem Geçmişi penceresi aynı bileşeni kullanır. Rozet yok; renk yalnızca yönün okunda ve
 * sonuçta. Sonucun yanındaki çubuk R'nin büyüklüğünü 0 çizgisine göre gösterir. Telefonda satır iki satırlık karta döner.
 */

type SortBy = TradeFilter['sortBy'];
const DAY = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' });
const DAY_YEAR = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
const WEEKDAY = new Intl.DateTimeFormat('tr-TR', { weekday: 'short' });

const rOf = (t: Trade): number | null => (typeof t.rr === 'number' && Number.isFinite(t.rr) ? t.rr : null);
export const rText = (r: number | null) => (r === null ? '—' : r === 0 ? 'BE' : formatR(r));
export const rTone = (r: number | null) => (r === null ? 'text-zinc-500' : r > 1e-9 ? 'text-emerald-400' : r < -1e-9 ? 'text-rose-400' : 'text-zinc-300');

/** Yıl yalnızca bu yılın aynı ayıyla karışabilecek kadar eski işlemde yazılır (Ocak'ta Aralık işlemleri yılsız kalır) */
const YEAR_SHOWN_AFTER = 330 * 86_400_000;
const showsYear = (ts: number, now: number) => Number.isFinite(ts) && Math.abs(now - ts) > YEAR_SHOWN_AFTER;

const dateParts = (ts: number): [string, string] => {
  if (!Number.isFinite(ts)) return ['—', ''];
  const d = nyWallDate(ts);
  return [(showsYear(ts, Date.now()) ? DAY_YEAR : DAY).format(d), WEEKDAY.format(d)];
};

/** Yön: ok ve ad */
export function Direction({ type }: { type: Trade['type'] }) {
  const long = type === 'LONG';
  const Icon = long ? ArrowUpRight : ArrowDownRight;
  return (
    // Yazı yanındaki yazılarla aynı taban çizgisinde durur; ok satırın ortasında
    <span className="flex items-baseline gap-1.5 text-zinc-300">
      <Icon size={15} strokeWidth={2.2} className={`self-center shrink-0 ${long ? 'text-emerald-400' : 'text-rose-400'}`} aria-hidden />
      {long ? 'Long' : 'Short'}
    </span>
  );
}

/** 0 çizgisinden sağa kazanç, sola kayıp. `lo` / `hi`: çubuğun sol ve sağ ucundaki R (ikisi de artı sayı) */
export function RBar({ r, lo = 1, max }: { r: number | null; lo?: number; max: number }) {
  const span = lo + max || 1;
  const zero = (lo / span) * 100;
  const w = r === null ? 0 : (Math.min(Math.abs(r), r < 0 ? lo : max) / span) * 100;
  return (
    <span aria-hidden className="relative block h-[5px] w-full rounded-full bg-zinc-800/70">
      {!!r && <span className={`absolute inset-y-0 rounded-full ${r > 0 ? 'bg-emerald-400/75' : 'bg-rose-400/75'}`} style={{ left: `${r < 0 ? zero - w : zero}%`, width: `${Math.max(w, 1.5)}%` }} />}
      {lo > 0 && <span className="absolute -inset-y-[3px] w-px bg-zinc-600" style={{ left: `${zero}%` }} />}
    </span>
  );
}

interface RowInfo {
  trade: Trade;
  /** Aynı günün sayfadaki ilk satırı mı */
  first: boolean;
  /** Günde birden çok işlem varsa günün özeti (yalnızca ilk satırda) */
  day: DaySummary | null;
}

export interface TradeTableProps {
  trades: Trade[];
  onOpen: (t: Trade) => void;
  onEdit?: (t: Trade) => void;
  onDelete?: (t: Trade) => void;
  sortBy?: SortBy;
  onSort?: (s: SortBy) => void;
  /** Tarihe göre sıralı listede gün özetleri: aynı günün satırları tarihi bir kez yazar */
  days?: Map<string, DaySummary> | null;
  /** Az önce kaydedilen işlem: satırı kısa süre vurgulanır */
  freshId?: string | null;
  titles?: Partial<DefinitionTitles>;
}

/** Sütun adları formdaki alan adlarıdır (Tanımlamalar'dan değişebilir) */
const COLS: { key: keyof DefinitionTitles; label: string; width: string; sort?: [SortBy, SortBy] }[] = [
  { key: 'tradeDate', label: 'Tarih', width: '20%', sort: ['dateDes', 'dateAsc'] },
  { key: 'assets', label: 'Parite', width: '11%', sort: ['assetAsc', 'assetDes'] },
  { key: 'direction', label: 'Yön', width: '10%', sort: ['typeAsc', 'typeDes'] },
  { key: 'rr', label: 'Sonuç', width: '21%', sort: ['rrDes', 'rrAsc'] },
  { key: 'trendTypes', label: 'İşlem Tipi', width: '15%' },
  { key: 'entryClock', label: 'Giriş Saati', width: '13%', sort: ['timeAsc', 'timeDes'] },
  { key: 'sessions', label: 'Session', width: '10%' },
];

const Actions = ({ t, onEdit, onDelete }: { t: Trade; onEdit?: (t: Trade) => void; onDelete?: (t: Trade) => void }) => (
  <span className="flex justify-end gap-0.5 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity [@media(hover:none)]:opacity-100" onClick={(e) => e.stopPropagation()}>
    {onEdit && (
      <button type="button" aria-label="Düzenle" onClick={() => onEdit(t)} className="btn-icon w-8 h-8 rounded-lg">
        <Pencil size={14} />
      </button>
    )}
    {onDelete && (
      <button type="button" aria-label="Sil" onClick={() => onDelete(t)} className="btn-icon w-8 h-8 rounded-lg hover:text-rose-300!">
        <Trash2 size={14} />
      </button>
    )}
  </span>
);

const Quick = () => <span className="text-label font-medium text-amber-300">Hızlı</span>;

const TableRow = React.memo(function TableRow({ row, max, fresh, longDate, onOpen, onEdit, onDelete }: { row: RowInfo; max: number; fresh: boolean; /** Listede yıllı tarih var: tarih alanı bütün satırlarda geniş */ longDate: boolean } & Pick<TradeTableProps, 'onOpen' | 'onEdit' | 'onDelete'>) {
  const t = row.trade;
  const [date, weekday] = dateParts(t.createdAt);
  const r = rOf(t);
  return (
    <tr
      data-row=""
      data-id={t.id}
      data-fresh={fresh ? '' : undefined}
      onClick={() => onOpen(t)}
      onPointerEnter={(e) => {
        prefetchChart(t.screenshot);
        peekEnter(t, e);
      }}
      onPointerLeave={peekLeave}
      onPointerMove={(e) => peekMove(t, e)}
      onPointerDown={peekHide}
      className="group cursor-pointer select-none"
    >
      <td>
        <span className="flex items-baseline gap-2">
          {/* Tarih ve gün adı sabit genişlikte: gün adları ve gün toplamları alt alta aynı hizada */}
          <span className={`shrink-0 whitespace-nowrap ${longDate ? 'w-[5.6rem]' : 'w-[2.9rem]'} ${row.first ? 'text-zinc-200' : 'text-zinc-500'}`}>{date}</span>
          <span className="shrink-0 w-[1.85rem] text-zinc-500">{weekday}</span>
          {row.day && <span className={`text-label whitespace-nowrap ${longDate ? 'max-xl:hidden' : 'max-[1099px]:hidden'} ${rTone(row.day.netR)}`}>Gün {formatR(row.day.netR)}</span>}
        </span>
      </td>
      <td>
        <span className="flex items-baseline gap-2">
          <b className="font-semibold text-zinc-100">{t.asset}</b>
          {t.quickEntry === true && <Quick />}
        </span>
      </td>
      <td>
        <Direction type={t.type} />
      </td>
      <td>
        <span className="flex items-center gap-4 pr-6">
          <b className={`w-12 text-right font-semibold tabular-nums ${rTone(r)}`}>{rText(r)}</b>
          <span className="flex-1 max-w-[150px]">
            <RBar r={r} max={max} />
          </span>
        </span>
      </td>
      <td>
        <span lang="en" className={t.trend ? 'text-zinc-300' : 'text-zinc-600'}>{t.trend || '—'}</span>
      </td>
      <td>
        <span className={t.entryNy ? 'text-zinc-300' : 'text-zinc-600'}>{t.entryNy || (asksEntryClock(t) ? '—' : '')}</span>
      </td>
      <td>
        <span lang="en" className={t.session ? 'text-zinc-300' : 'text-zinc-600'}>{t.session || '—'}</span>
      </td>
      {(onEdit || onDelete) && (
        <td>
          <Actions t={t} onEdit={onEdit} onDelete={onDelete} />
        </td>
      )}
    </tr>
  );
});

const PhoneRow = React.memo(function PhoneRow({ row, max, fresh, onOpen }: { row: RowInfo; max: number; fresh: boolean; onOpen: (t: Trade) => void }) {
  const t = row.trade;
  const [date, weekday] = dateParts(t.createdAt);
  const r = rOf(t);
  return (
    <li data-id={t.id}>
      <button
        type="button"
        data-row=""
        data-fresh={fresh ? '' : undefined}
        onClick={() => onOpen(t)}
        onPointerDown={() => prefetchChart(t.screenshot)}
        className="trade-card w-full text-left grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 card-x py-3.5 active:scale-100! active:bg-zinc-800/50 cursor-pointer select-none"
      >
        <span className="flex items-baseline gap-2.5 min-w-0">
          <b className="text-base font-semibold text-zinc-100">{t.asset || '—'}</b>
          <span className="text-sm"><Direction type={t.type} /></span>
          {t.quickEntry === true && <Quick />}
        </span>
        <b className={`text-lg font-semibold leading-none text-right tabular-nums ${rTone(r)}`}>{rText(r)}</b>
        <span className="flex flex-wrap gap-x-3 text-label text-zinc-400 min-w-0">
          <span className="text-zinc-300">{[date, weekday, t.entryNy].filter(Boolean).join(' ')}</span>
          {t.trend && <span lang="en">{t.trend}</span>}
          {t.session && <span lang="en">{t.session}</span>}
        </span>
        <span className="self-center w-16">
          <RBar r={r} max={max} />
        </span>
        {row.day && (
          <span className="col-span-2 text-label text-zinc-500">
            Aynı Gün {row.day.n} İşlem, Toplam <span className={rTone(row.day.netR)}>{formatR(row.day.netR)}</span>
          </span>
        )}
      </button>
    </li>
  );
});

function SortHead({ col, label, sortBy, onSort }: { col: (typeof COLS)[number]; label: string; sortBy?: SortBy; onSort?: (s: SortBy) => void }) {
  // Sonuç sütununda sayılar sağa yaslı: başlık da onların sağ kenarında biter
  const text = col.key === 'rr' ? <span className="inline-block min-w-12 text-right">{label}</span> : label;
  if (!onSort || !col.sort) return <th style={{ width: col.width }}>{text}</th>;
  const [first, second] = col.sort;
  const on = sortBy === first || sortBy === second;
  const up = !!sortBy && /Asc$/.test(sortBy);
  return (
    <th style={{ width: col.width }} aria-sort={on ? (up ? 'ascending' : 'descending') : undefined}>
      <button type="button" onClick={() => onSort(sortBy === first ? second : first)} className={`group/th inline-flex items-center gap-1 cursor-pointer hover:text-zinc-200 ${on ? 'text-zinc-200' : ''}`}>
        {text}
        <span className={on ? 'text-blue-400' : 'text-zinc-600 opacity-0 group-hover/th:opacity-100 transition-opacity'}>{on && up ? <ArrowUp size={13} /> : <ArrowDown size={13} />}</span>
      </button>
    </th>
  );
}

export const TradeTable = React.memo(function TradeTable({ trades, onOpen, onEdit, onDelete, sortBy, onSort, days, freshId, titles }: TradeTableProps) {
  const phone = usePhone();
  const rows = useMemo<RowInfo[]>(() => {
    let prev = '';
    return trades.map((trade) => {
      if (!days) return { trade, first: true, day: null };
      const k = dayClusterKey(trade);
      const first = k !== prev;
      prev = k;
      const day = days.get(k);
      return { trade, first, day: first && day && day.n > 1 ? day : null };
    });
  }, [trades, days]);
  // Ölçek: listedeki en büyük kazanç (3R ile 8R arası; tek uç işlem diğerlerini ezmesin)
  const max = useMemo(() => Math.min(8, Math.max(3, ...trades.map((t) => rOf(t) || 0))), [trades]);
  const longDate = useMemo(() => { const now = Date.now(); return trades.some((t) => showsYear(t.createdAt, now)); }, [trades]);

  if (phone) {
    return (
      <ul className="divide-y divide-zinc-800/80">
        {rows.map((row) => (
          <PhoneRow key={row.trade.id} row={row} max={max} fresh={row.trade.id === freshId} onOpen={onOpen} />
        ))}
      </ul>
    );
  }
  return (
    <table className="trade-table w-full text-sm">
      <thead>
        <tr>
          {COLS.map((c) => (
            <SortHead key={c.key} col={c} label={titles?.[c.key] || c.label} sortBy={sortBy} onSort={onSort} />
          ))}
          {(onEdit || onDelete) && <th className="w-[84px]" aria-label="Eylemler" />}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <TableRow key={row.trade.id} row={row} max={max} fresh={row.trade.id === freshId} longDate={longDate} onOpen={onOpen} onEdit={onEdit} onDelete={onDelete} />
        ))}
      </tbody>
    </table>
  );
});
