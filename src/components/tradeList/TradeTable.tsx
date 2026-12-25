import React, { useMemo } from 'react';
import { ArrowDown, ArrowDownRight, ArrowUp, ArrowUpRight, Pencil, Trash2 } from 'lucide-react';
import type { DefinitionTitles, Trade, TradeFilter } from '../../types';
import { formatR, rnum } from '../../lib/format';
import { rText, rTone } from '../../lib/tone';
import { nyWallDate } from '../../lib/tradingTime';
import { asksEntryClock, rOrNull } from '../../lib/tradeModel';
import { reasonOf } from '../../lib/market/stored';
import { LEFT_LABELS, leftRows, leftTone, type LeftKey } from '../../lib/market/steps';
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

/** 0 çizgisinden sağa kazanç, sola kayıp. `lo` / `max`: çubuğun sol ve sağ ucundaki R (ikisi de artı sayı). `mark`: kıyas çizgisi */
export function RBar({ r, lo = 1, max, mark = null }: { r: number | null; lo?: number; max: number; mark?: number | null }) {
  const span = lo + max || 1;
  const zero = (lo / span) * 100;
  const w = r === null ? 0 : (Math.min(Math.abs(r), r < 0 ? lo : max) / span) * 100;
  return (
    <span aria-hidden className="relative block h-[5px] w-full rounded-full bg-zinc-800/70">
      {!!r && <span className={`absolute inset-y-0 rounded-full ${r > 0 ? 'bg-emerald-400/75' : 'bg-rose-400/75'}`} style={{ left: `${r < 0 ? zero - w : zero}%`, width: `${Math.max(w, 1.5)}%` }} />}
      {lo > 0 && <span className="absolute -inset-y-[3px] w-px bg-zinc-600" style={{ left: `${zero}%` }} />}
      {mark !== null && <span className="absolute -inset-y-[4px] w-0.5 -ml-px rounded-full bg-zinc-100 ring-2 ring-zinc-900" style={{ left: `${((mark + lo) / span) * 100}%` }} />}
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
  /** Bu işlemin üstüne ince bir ayraç konur (istatistiklerin başlangıcı) */
  mark?: { id: string; text: string } | null;
  /** Az önce kaydedilen işlem: satırı kısa süre vurgulanır */
  freshId?: string | null;
  /** Masada kalan R'den açılan liste: her işlemde ne kadar kaldığı Session'ın yerinde yazar */
  left?: LeftKey;
  titles?: Partial<DefinitionTitles>;
}

/** Dar tabloda gizlenen sütun (tablonun kendi genişliğine bakar) */
const WIDE = '@max-[920px]:hidden';

/** Sütun adları formdaki alan adlarıdır (Tanımlamalar'dan değişebilir). `center`: kısa ve eşit boylu değerler başlığın ortasında durur */
const COLS: { key: keyof DefinitionTitles | 'reason'; label: string; width: string; center?: boolean; wide?: boolean; sort?: [SortBy, SortBy] }[] = [
  { key: 'tradeDate', label: 'Tarih', width: '18%', sort: ['dateDes', 'dateAsc'] },
  { key: 'assets', label: 'Parite', width: '10%', sort: ['assetAsc', 'assetDes'] },
  { key: 'direction', label: 'Yön', width: '9.5%', sort: ['typeAsc', 'typeDes'] },
  { key: 'rr', label: 'Sonuç', width: '19%', sort: ['rrDes', 'rrAsc'] },
  { key: 'trendTypes', label: 'İşlem Tipi', width: '12.5%' },
  { key: 'reason', label: 'Giriş Sebebi', width: '12%', wide: true },
  { key: 'entryClock', label: 'Giriş Saati', width: '11%', center: true, sort: ['timeAsc', 'timeDes'] },
  { key: 'sessions', label: 'Session', width: '8%', center: true },
];

/** Eylem sütunu olmayan tabloda (pencerede) son sütun kenar boşluğunu da taşır: yerini Sonuç'un çubuğu verir. Masada kalan listesinde çubuk yoktur */
const widthOf = (col: (typeof COLS)[number], actions: boolean, left: boolean): string =>
  actions ? col.width : col.key === 'rr' ? (left ? '11%' : '17%') : col.key === 'sessions' ? (left ? '16%' : '10%') : col.width;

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

/** Satırların arasındaki ayraç: ortada yazı, iki yanında ince çizgi */
const Mark = ({ text }: { text: string }) => (
  <span className="flex items-center gap-4 text-label text-zinc-400 before:h-px before:flex-1 before:bg-zinc-700/70 after:h-px after:flex-1 after:bg-zinc-700/70">{text}</span>
);

/** İşlemde masada kalan ya da erken davranmanın kazandırdığı R; hangisi olduğu pencerenin adında yazar */
function LeftAmount({ t, side }: { t: Trade; side: LeftKey }) {
  const x = leftRows(t)?.find((r) => r.key === side);
  return x ? <b className={`font-semibold tabular-nums ${leftTone(x)}`}>{rnum(Math.abs(x.r), 1)}R</b> : <span className="text-zinc-600">—</span>;
}

const Quick = () => <span className="text-label font-medium text-amber-300">Hızlı</span>;

const TableRow = React.memo(function TableRow({ row, max, fresh, longDate, left, onOpen, onEdit, onDelete }: { row: RowInfo; max: number; fresh: boolean; /** Listede yıllı tarih var: tarih alanı bütün satırlarda geniş */ longDate: boolean } & Pick<TradeTableProps, 'left' | 'onOpen' | 'onEdit' | 'onDelete'>) {
  const t = row.trade;
  const [date, weekday] = dateParts(t.createdAt);
  const r = rOrNull(t);
  const reason = reasonOf(t);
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
      className="group cursor-pointer"
    >
      <td>
        <span className="flex items-baseline gap-2">
          {/* Tarih ve gün adı sabit genişlikte: gün adları ve gün toplamları alt alta aynı hizada */}
          <span className={`shrink-0 whitespace-nowrap ${longDate ? 'w-[5.6rem]' : 'w-[2.9rem]'} ${row.first ? 'text-zinc-200' : 'text-zinc-500'}`}>{date}</span>
          <span className="shrink-0 w-[1.85rem] text-zinc-500">{weekday}</span>
          {row.day && <span className={`text-label whitespace-nowrap ${longDate ? '@max-[1280px]:hidden' : '@max-[1180px]:hidden'} ${rTone(row.day.netR)}`}>Gün {formatR(row.day.netR)}</span>}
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
          {!left && <span className="flex-1 max-w-[150px]"><RBar r={r} max={max} /></span>}
        </span>
      </td>
      <td>
        <span lang="en" className={t.trend ? 'text-zinc-300' : 'text-zinc-600'}>{t.trend || '—'}</span>
      </td>
      <td className={WIDE}>
        <span lang="en" className={reason ? 'text-zinc-300' : 'text-zinc-600'}>{reason || '—'}</span>
      </td>
      <td className="col-center">
        <span className={`tabular-nums ${t.entryNy ? 'text-zinc-300' : 'text-zinc-600'}`}>{t.entryNy || (asksEntryClock(t) ? '—' : '')}</span>
      </td>
      {left ? (
        <td className="text-right"><LeftAmount t={t} side={left} /></td>
      ) : (
        <td className="col-center">
          <span lang="en" className={t.session ? 'text-zinc-300' : 'text-zinc-600'}>{t.session || '—'}</span>
        </td>
      )}
      {(onEdit || onDelete) && (
        <td>
          <Actions t={t} onEdit={onEdit} onDelete={onDelete} />
        </td>
      )}
    </tr>
  );
});

const PhoneRow = React.memo(function PhoneRow({ row, max, fresh, left, onOpen }: { row: RowInfo; max: number; fresh: boolean; left?: LeftKey; onOpen: (t: Trade) => void }) {
  const t = row.trade;
  const [date, weekday] = dateParts(t.createdAt);
  const r = rOrNull(t);
  return (
    <li data-id={t.id}>
      <button
        type="button"
        data-row=""
        data-fresh={fresh ? '' : undefined}
        onClick={() => onOpen(t)}
        onPointerDown={() => prefetchChart(t.screenshot)}
        className="trade-card w-full text-left grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 gap-y-1 card-x py-3.5 active:scale-100! active:bg-zinc-800/50 cursor-pointer"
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
        {left && <span className="col-span-2 text-label text-zinc-500">{LEFT_LABELS[left]} <LeftAmount t={t} side={left} /></span>}
        {row.day && (
          <span className="col-span-2 text-label text-zinc-500">
            Aynı Gün {row.day.n} İşlem, Toplam <span className={rTone(row.day.netR)}>{formatR(row.day.netR)}</span>
          </span>
        )}
      </button>
    </li>
  );
});

function SortHead({ col, width, label, sortBy, onSort }: { col: (typeof COLS)[number]; width: string; label: string; sortBy?: SortBy; onSort?: (s: SortBy) => void }) {
  // Sonuç sütununda sayılar sağa yaslı: başlık da onların sağ kenarında biter
  const text = col.key === 'rr' ? <span className="inline-block min-w-12 text-right">{label}</span> : label;
  const cls = col.center ? 'col-center' : col.wide ? WIDE : undefined;
  if (!onSort || !col.sort) return <th className={cls} style={{ width }}>{text}</th>;
  const [first, second] = col.sort;
  const on = sortBy === first || sortBy === second;
  const up = !!sortBy && /Asc$/.test(sortBy);
  return (
    <th className={cls} style={{ width }} aria-sort={on ? (up ? 'ascending' : 'descending') : undefined}>
      <button type="button" onClick={() => onSort(sortBy === first ? second : first)} className={`group/th relative cursor-pointer hover:text-zinc-200 ${on ? 'text-zinc-200' : ''}`}>
        {text}
        {/* Ok yazının dışında durur: ortalanan başlık tam ortada kalır */}
        <span className={`absolute left-full top-1/2 -translate-y-1/2 ml-1 ${on ? 'text-blue-400' : 'text-zinc-600 opacity-0 group-hover/th:opacity-100 transition-opacity'}`}>{on && up ? <ArrowUp size={13} /> : <ArrowDown size={13} />}</span>
      </button>
    </th>
  );
}

export const TradeTable = React.memo(function TradeTable({ trades, onOpen, onEdit, onDelete, sortBy, onSort, days, mark, freshId, left, titles }: TradeTableProps) {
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
  const max = useMemo(() => Math.min(8, Math.max(3, ...trades.map((t) => rOrNull(t) || 0))), [trades]);
  const longDate = useMemo(() => { const now = Date.now(); return trades.some((t) => showsYear(t.createdAt, now)); }, [trades]);

  if (phone) {
    return (
      <ul className="divide-y divide-zinc-800/80">
        {rows.map((row) => (
          <React.Fragment key={row.trade.id}>
            {row.trade.id === mark?.id && <li className="card-x py-2.5"><Mark text={mark.text} /></li>}
            <PhoneRow row={row} max={max} fresh={row.trade.id === freshId} left={left} onOpen={onOpen} />
          </React.Fragment>
        ))}
      </ul>
    );
  }
  const actions = !!(onEdit || onDelete);
  const span = COLS.length + (actions ? 1 : 0);
  return (
    <div className="@container">
    <table className="trade-table w-full text-sm">
      <thead>
        <tr>
          {COLS.map((c) => (left && c.key === 'sessions' ? (
            <th key="left" className="text-right!" style={{ width: widthOf(c, actions, true) }}>{LEFT_LABELS[left]}</th>
          ) : (
            <SortHead key={c.key} col={c} width={widthOf(c, actions, !!left)} label={(c.key !== 'reason' && titles?.[c.key]) || c.label} sortBy={sortBy} onSort={onSort} />
          )))}
          {actions && <th className="w-[84px]" aria-label="Eylemler" />}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <React.Fragment key={row.trade.id}>
            {/* Gizli sütun sayılırsa tablo boş bir sütun daha açar: dar tabloda ayraç bir sütun eksik uzar */}
            {row.trade.id === mark?.id && (
              <tr className="mark-row">
                <td colSpan={span} className={WIDE}><Mark text={mark.text} /></td>
                <td colSpan={span - 1} className="@min-[920px]:hidden"><Mark text={mark.text} /></td>
              </tr>
            )}
            <TableRow row={row} max={max} fresh={row.trade.id === freshId} longDate={longDate} left={left} onOpen={onOpen} onEdit={onEdit} onDelete={onDelete} />
          </React.Fragment>
        ))}
      </tbody>
    </table>
    </div>
  );
});
