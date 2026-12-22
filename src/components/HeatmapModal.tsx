import { MODAL_BACKDROP, MODAL_PANEL } from '../lib/motion';
import React, { useMemo, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Calendar as CalendarIcon, Crown, Skull, X } from 'lucide-react';
import { Trade } from '../types';
import { getTradeNyWeekday } from '../lib/tradingTime';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { MIN_SAMPLE } from '../lib/sampleSize';
import { smartUpper } from '../constants/constants';
import { formatR } from '../lib/format';

/** Seansı girilmemiş işlemlerin sütunu (Kurulum Karnesi / Edge Özeti ile aynı ad) */
const UNSPECIFIED_SESSION = 'Belirtilmemiş';

/** Telefonda satır başlığı kısa: hücrelere yer kalır */
const DAY_SHORT: Record<string, string> = { Pazartesi: 'Pzt', Salı: 'Sal', Çarşamba: 'Çar', Perşembe: 'Per', Cuma: 'Cum', Cumartesi: 'Cmt', Pazar: 'Paz' };
const RANGES = [
  { id: '7', label: '7G' },
  { id: '30', label: '1A' },
  { id: '90', label: '3A' },
  { id: '180', label: '6A' },
  { id: 'all', label: 'Tümü' },
] as const;

interface HeatmapModalProps {
  isOpen: boolean;
  onClose: () => void;
  trades: Trade[];
}

export const HeatmapModal: React.FC<HeatmapModalProps> = ({ isOpen, onClose, trades }) => {
  useBodyScrollLock(isOpen);
  const [timeFilter, setTimeFilter] = useState<'7' | '30' | '90' | '180' | 'all'>('all');

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const filteredTrades = useMemo(() => {
    if (timeFilter === 'all') return trades;
    const now = Date.now();
    const cutoff = now - parseInt(timeFilter) * 24 * 60 * 60 * 1000;
    return trades.filter(t => t.createdAt >= cutoff);
  }, [trades, timeFilter]);

  const heatmapData = useMemo(() => {
    if (!filteredTrades || filteredTrades.length === 0) return { matrix: {}, sessions: [], days: [], bestCellKey: null, worstCellKey: null };

    // BE işlemler de dahil: kazanma oranı ana paneldeki tanımla aynı (kazanç / tüm işlemler)
    const closedTrades = filteredTrades.filter(t => t.status === "WIN" || t.status === "LOSS" || t.status === "BREAKEVEN");

    const days = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
    const sessionSet = new Set<string>();

    let hasUnspecified = false;
    closedTrades.forEach(t => {
      if (t.session && t.session.trim() !== '') {
        sessionSet.add(t.session);
      } else hasUnspecified = true;
    });

    // Seansı girilmemiş işlemler ayrı sütunda (eskiden seanslı işlem varsa bunlar ısı haritasından düşüyordu)
    const sessions = Array.from(sessionSet).sort();
    if (hasUnspecified || sessions.length === 0) sessions.push(UNSPECIFIED_SESSION);

    // Initialize matrix
    const matrix: { [day: string]: { [session: string]: { r: number, count: number, winCount: number } } } = {};
    days.forEach(d => {
      matrix[d] = {};
      sessions.forEach(s => {
        matrix[d][s] = { r: 0, count: 0, winCount: 0 };
      });
    });

    closedTrades.forEach(t => {
      if (t.createdAt) {
        // Gün, analizlerin geri kalanı gibi New York takvimine göre
        let dayIndex = getTradeNyWeekday(t); // 0 = Sunday, 1 = Monday
        dayIndex = dayIndex === 0 ? 6 : dayIndex - 1; // Convert to 0 = Monday
        const dayName = days[dayIndex];
        const s = (t.session && t.session.trim() !== '') ? t.session : UNSPECIFIED_SESSION;

        if (matrix[dayName] && matrix[dayName][s]) {
          matrix[dayName][s].count += 1;
          if (t.status === 'WIN') matrix[dayName][s].winCount += 1;
          matrix[dayName][s].r += (t.rr || 0);
        }
      }
    });

    let bestCellKey: string | null = null;
    let worstCellKey: string | null = null;
    let maxR = -Infinity;
    let minR = Infinity;

    days.forEach(d => {
      sessions.forEach(s => {
        const cell = matrix[d]?.[s];
        // En iyi / en kötü yalnızca yeterli örneklemli hücrelerden (1 işlemlik +3R hücre "en iyi" olmasın).
        // Kazanma oranı eşiği yok: R tabanlı sistemde düşük WR'li hücre de en kârlı olabilir.
        if (cell && cell.count >= MIN_SAMPLE) {
          if (cell.r > maxR && cell.r > 0) {
            maxR = cell.r;
            bestCellKey = `${d}-${s}`;
          }
          // En kötü: en düşük R
          if (cell.r < minR && cell.r < 0) {
            minR = cell.r;
            worstCellKey = `${d}-${s}`;
          }
        }
      });
    });

    return { matrix, sessions, days, bestCellKey, worstCellKey };
  }, [filteredTrades]);

  const { matrix, sessions, days, bestCellKey, worstCellKey } = heatmapData;

  // Hafta sonu yalnızca işlem varsa satır olur (piyasa kapalı; boş iki satır pencereyi uzatıyordu)
  const shownDays = days.filter((d, i) => i < 5 || sessions.some((x) => (matrix[d]?.[x]?.count || 0) > 0));

  // Renk yoğunluğu hücrenin net R'sine göre. Tonlar kısık: hücredeki yazı her yoğunlukta okunur kalır
  const cellTone = (r: number, count: number) => {
    if (count === 0) return 'bg-zinc-950/40 border-zinc-800/60';
    const step = Math.abs(r) >= 4 ? 3 : Math.abs(r) >= 2 ? 2 : Math.abs(r) >= 1 ? 1 : 0;
    if (r > 1e-9) return ['bg-emerald-500/10 border-emerald-500/25', 'bg-emerald-500/20 border-emerald-500/35', 'bg-emerald-500/32 border-emerald-500/50', 'bg-emerald-500/45 border-emerald-500/70'][step];
    if (r < -1e-9) return ['bg-rose-500/10 border-rose-500/25', 'bg-rose-500/20 border-rose-500/35', 'bg-rose-500/32 border-rose-500/50', 'bg-rose-500/45 border-rose-500/70'][step];
    return 'bg-zinc-800 border-zinc-700'; // başabaş
  };

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="heatmap-modal-backdrop"
          {...MODAL_BACKDROP}
          className="fixed inset-0 modal-layer modal-dim z-[1500] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          onClick={onClose}
        >
          <motion.div
            key="heatmap-modal-content"
            {...MODAL_PANEL}
            aria-label="İşlem Isı Haritası"
            className="relative w-full max-w-4xl max-h-[calc(100dvh-var(--nav-h)-1.5rem)] bg-zinc-900 border border-zinc-700/50 rounded-2xl shadow-2xl overflow-hidden flex flex-col my-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="modal-header flex-wrap gap-x-3 gap-y-3">
              <h2 className="heading-1 flex items-center gap-3 mr-auto">
                <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                  <CalendarIcon size={16} />
                </div>
                İşlem Isı Haritası
              </h2>
              {/* Aralık seçimi: telefonda başlığın altında tam genişlik */}
              <div role="group" aria-label="Zaman aralığı" className="max-sm:order-3 max-sm:w-full grid grid-cols-5 bg-zinc-900 border border-zinc-700/50 rounded-xl p-0.5">
                {RANGES.map(f => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={timeFilter === f.id}
                    onClick={() => setTimeFilter(f.id)}
                    className={`h-8 px-3 rounded-lg text-label font-semibold transition-ui border cursor-pointer ${
                      timeFilter === f.id ? 'bg-blue-500/20 text-blue-200 border-blue-500/30' : 'text-zinc-400 hover:text-zinc-200 border-transparent'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <button aria-label="Kapat" type="button" onClick={onClose} className="btn-icon">
                <X size={16} />
              </button>
            </div>

            {/* Satır: gün, sütun: session. Hücrede net R, altında kazanma oranı ve işlem sayısı (üzerine gelmek gerekmez) */}
            <div className="flex-1 min-h-0 overflow-auto custom-scrollbar p-4 sm:p-5">
              {sessions.length === 0 ? (
                <p className="py-16 text-center text-xs text-zinc-500">Bu aralıkta işlem yok.</p>
              ) : (
                <div className="grid gap-1.5 sm:gap-2" style={{ gridTemplateColumns: `max-content repeat(${sessions.length}, minmax(0, 1fr))` }}>
                  <span />
                  {sessions.map(session => (
                    <div key={session} lang="en" className="text-label uppercase font-bold text-zinc-400 text-center truncate tracking-wide pb-1">
                      {smartUpper(session)}
                    </div>
                  ))}
                  {shownDays.map(day => (
                    <React.Fragment key={day}>
                      <div className="text-xs font-medium text-zinc-300 flex items-center pr-2 sm:pr-4">
                        <span className="sm:hidden">{DAY_SHORT[day]}</span>
                        <span className="hidden sm:inline">{day}</span>
                      </div>
                      {sessions.map(session => {
                        const key = `${day}-${session}`;
                        const cell = matrix[day]?.[session];
                        const n = cell?.count || 0;
                        const wr = n > 0 ? Math.round((cell.winCount / n) * 100) : 0;
                        const mark = key === bestCellKey ? 'best' : key === worstCellKey ? 'worst' : null;
                        return (
                          <div
                            key={key}
                            title={n > 0 ? `${day} · ${session}: ${n} işlem, ${formatR(cell.r)}, %${wr} kazanma` : undefined}
                            className={`relative h-[54px] rounded-xl border flex flex-col items-center justify-center leading-tight ${cellTone(cell?.r || 0, n)} ${n > 0 && n < MIN_SAMPLE ? 'border-dashed' : ''}`}
                          >
                            {n > 0 && (
                              <>
                                <span className="text-sm font-bold tabular-nums text-zinc-50">{formatR(cell.r)}</span>
                                <span className="text-label text-zinc-300 tabular-nums whitespace-nowrap">
                                  %{wr}
                                  <span className="max-sm:hidden"> WR</span> · {n}
                                  <span className="max-sm:hidden"> işlem</span>
                                </span>
                                {mark === 'best' && <Crown aria-label="En iyi hücre" className="absolute top-1.5 right-2 text-amber-400" size={13} fill="currentColor" />}
                                {mark === 'worst' && <Skull aria-label="En kötü hücre" className="absolute top-1.5 right-2 text-rose-300" size={13} />}
                              </>
                            )}
                          </div>
                        );
                      })}
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 text-label text-zinc-400 shrink-0">
              <span>Renk net R'nin büyüklüğü. Kesikli çerçeve: {MIN_SAMPLE} işlemden az, en iyi / en kötü seçimine girmez.</span>
              <span className="flex items-center gap-1.5 shrink-0" aria-hidden>
                Zarar
                {['bg-rose-500/45', 'bg-rose-500/20', 'bg-zinc-800', 'bg-emerald-500/20', 'bg-emerald-500/45'].map((c) => (
                  <span key={c} className={`w-4 h-3.5 rounded ${c}`} />
                ))}
                Kâr
              </span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
