import { MODAL_BACKDROP, MODAL_PANEL } from '../lib/motion';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Info, X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

export interface MetricDetail {
  id: string;
  title: string;
  value: string | number;
  description: string;
  formula?: string;
  details?: string[];
  type?: 'positive' | 'negative' | 'neutral' | 'info';
  icon?: any;
}

interface MetricDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  metric: MetricDetail | null;
}

export function MetricDetailModal({
  isOpen,
  onClose,
  metric,
}: MetricDetailModalProps) {
  useBodyScrollLock(isOpen);
  const [displayedMetric, setDisplayedMetric] = useState<MetricDetail | null>(metric);

  useEffect(() => {
    if (metric) {
      setDisplayedMetric(metric);
    }
  }, [metric]);

  const currentMetric = metric || displayedMetric;
  const IconWrapper = currentMetric?.icon || Info;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  const getColorClass = () => {
    if (!currentMetric) return '';
    switch (currentMetric.type) {
      case 'positive': return 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25';
      case 'negative': return 'text-rose-400 bg-rose-500/10 border-rose-500/25';
      case 'info': return 'text-blue-400 bg-blue-500/10 border-blue-500/25';
      default: return 'text-zinc-400 bg-zinc-800/50 border-zinc-700/50';
    }
  };

  if (!currentMetric && !isOpen) return null;

  return createPortal(
    <AnimatePresence
      onExitComplete={() => {
        if (!isOpen) {
          setDisplayedMetric(null);
        }
      }}
    >
      {isOpen && currentMetric && (
        <motion.div
          key="metric-detail-backdrop"
          {...MODAL_BACKDROP}
          onClick={onClose}
           className="fixed inset-0 modal-layer modal-dim  z-[1500] flex items-center justify-center p-4"
        >
          <motion.div
            key="metric-detail-content"
            {...MODAL_PANEL}
            onClick={(e) => e.stopPropagation()}
            id="metric-detail-popup"
            aria-label={currentMetric.title}
            className="bg-zinc-900 border border-zinc-700/50 rounded-2xl w-full max-w-lg max-h-[85vh] min-h-0 relative overflow-hidden flex flex-col shadow-2xl"
          >
            <div className="modal-header gap-3">
              <h2 className="heading-1 flex items-center gap-3 min-w-0">
                <div className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${getColorClass()}`}>
                  <IconWrapper size={16} />
                </div>
                <span className="truncate">{currentMetric.title}</span>
              </h2>
              <button aria-label="Kapat" type="button" onClick={onClose} className="btn-icon">
                <X size={16} />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 min-h-0 custom-scrollbar p-5 flex flex-col gap-5">
              <p className={`text-3xl font-bold tabular-nums ${currentMetric.type === 'positive' ? 'text-emerald-400' : currentMetric.type === 'negative' ? 'text-rose-400' : 'text-zinc-100'}`}>
                {currentMetric.value}
              </p>

              <p className="text-sm text-zinc-200 leading-relaxed">{currentMetric.description}</p>

              {currentMetric.formula && (
                <section>
                  <h3 className="heading-3 mb-1.5">Nasıl hesaplanır</h3>
                  <p className="text-xs text-blue-200 leading-relaxed bg-zinc-950/60 border border-zinc-800/80 rounded-xl px-3.5 py-2.5">{currentMetric.formula}</p>
                </section>
              )}

              {currentMetric.details && currentMetric.details.length > 0 && (
                <section>
                  <h3 className="heading-3 mb-1.5">Nasıl yorumlanır</h3>
                  <ul className="flex flex-col gap-1.5">
                    {currentMetric.details.map((detail, index) => (
                      <li key={index} className="flex gap-2.5 text-xs text-zinc-300 leading-relaxed">
                        <span className="w-1.5 h-1.5 rounded-full bg-zinc-600 mt-[7px] shrink-0" aria-hidden />
                        {detail}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
