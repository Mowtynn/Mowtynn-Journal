import React, { useState } from 'react';
import { Check, X } from 'lucide-react';
import type { Trade } from '../../types';
import { missedSteps, planOf } from '../../lib/market/steps';
import { rOrNull } from '../../lib/tradeModel';
import { nyWallDate } from '../../lib/tradingTime';
import { Collapse } from '../ui/Collapse';
import { rText, rTone } from '../../lib/tone';
import { Direction } from '../tradeList/TradeTable';

const DAY = new Intl.DateTimeFormat('tr-TR', { weekday: 'short', day: 'numeric', month: 'short' });

/**
 * Fiyattan cevaplanamayan işlemler plana uygun muydu? "Evet" haftayı tek dokunuşla bitirir; "Hayır" işlemleri açar, uymayanlara
 * dokunulur. Ana Panel ve Haftalık sayfası aynı bileşeni kullanır; Haftalık'ta bulunmuş cevaplar da buradan değiştirilir.
 */
export const PlanCheck = React.memo(function PlanCheck({
  when,
  trades,
  rest = false,
  editing = false,
  onMark,
  onCancel,
}: {
  /** "Bu Hafta", "Geçen Hafta" ya da haftanın adı */
  when: string;
  /** Sorulan işlemler, giriş sırasıyla */
  trades: Trade[];
  /** Haftanın diğer işlemlerinin cevabı belli: yalnızca kalanlar soruluyor */
  rest?: boolean;
  /** Verilmiş cevabı değiştirme: doğrudan listeyle açılır */
  editing?: boolean;
  onMark: (marks: Map<string, boolean>) => void;
  onCancel?: () => void;
}) {
  const [picking, setPicking] = useState(editing);
  const [off, setOff] = useState<ReadonlySet<string>>(() => new Set(trades.filter((t) => planOf(t) === false).map((t) => t.id)));
  const n = trades.length;
  // Bulunan cevapla aynı olan işaret yazılmaz: kayıt yenilenirse cevap da yenilenir
  const save = (isOff: (id: string) => boolean) => onMark(new Map(trades.filter((t) => planOf(t) !== !isOff(t.id)).map((t) => [t.id, !isOff(t.id)])));
  const toggle = (id: string) =>
    setOff((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const cancel = () => {
    setPicking(false);
    setOff(new Set());
    onCancel?.();
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-x-5 gap-y-3.5 max-sm:flex-col max-sm:items-stretch sm:min-h-10">
        <p className="min-w-0 text-sm">
          <span className="text-zinc-400">{when}{/\d$/.test(when) ? ',' : ''} {rest ? 'Kalan ' : ''}{n} İşlem</span>
          <b className="block text-base font-semibold text-zinc-100">{picking ? 'Uymayan İşlemlere Dokun' : n > 1 ? 'Hepsi Planına Uygun muydu?' : 'Planına Uygun muydu?'}</b>
        </p>
        <div className="flex gap-2.5 shrink-0 max-sm:[&>*]:flex-1 max-sm:[&>*]:h-11">
          {picking ? (
            <>
              <button type="button" onClick={cancel} className="btn-secondary">Vazgeç</button>
              <button type="button" onClick={() => save((id) => off.has(id))} className="btn-primary"><Check size={16} /> Kaydet</button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => (n > 1 ? setPicking(true) : save(() => true))} className="btn-secondary"><X size={16} /> Hayır</button>
              <button type="button" onClick={() => save(() => false)} className="btn-primary"><Check size={16} /> Evet</button>
            </>
          )}
        </div>
      </div>
      {/* Satırlar iki yana 0.75rem taşar: işaretli satırın zemini yazıya yapışmaz, yazı başlıkla aynı hizada kalır */}
      <Collapse open={picking} className="-mx-3">
        <ul className="pt-4 flex flex-col gap-0.5">
          {trades.map((t) => {
            const bad = off.has(t.id);
            const r = rOrNull(t);
            const missed = missedSteps(t).join(', ');
            return (
              <li key={t.id}>
                <button
                  type="button"
                  aria-pressed={bad}
                  onClick={() => toggle(t.id)}
                  className={`w-full min-h-12 py-2 px-3 rounded-lg grid grid-cols-[minmax(0,1fr)_3.25rem_4.25rem] sm:grid-cols-[7.5rem_minmax(0,1fr)_4rem_5rem] items-center gap-x-3 text-left text-sm cursor-pointer active:scale-100! ${bad ? 'bg-rose-500/12' : 'hover:bg-zinc-800/50'}`}
                >
                  <span className="max-sm:hidden text-zinc-400 tabular-nums">{DAY.format(nyWallDate(t.createdAt))}</span>
                  <span className="min-w-0">
                    <span className="flex items-baseline gap-2.5">
                      <b className="font-semibold text-zinc-100">{t.asset}</b><Direction type={t.type} />
                      {missed && <span className="max-sm:hidden truncate text-label text-zinc-500">{missed} Yok</span>}
                    </span>
                    <span className="sm:hidden block text-label text-zinc-500">{DAY.format(nyWallDate(t.createdAt))}{missed && `, ${missed} Yok`}</span>
                  </span>
                  <b className={`text-right font-semibold tabular-nums ${rTone(r)}`}>{rText(r)}</b>
                  <span className={`text-right font-medium ${bad ? 'text-rose-300' : 'text-zinc-500'}`}>{bad ? 'Uymadı' : 'Uydu'}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </Collapse>
    </div>
  );
});
