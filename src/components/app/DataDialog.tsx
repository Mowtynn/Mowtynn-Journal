import React, { Suspense } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import type { JournalEntry, Note, Trade } from '../../types';
import { MODAL_BACKDROP, MODAL_PANEL } from '../../lib/motion';
import { lazyWithPreload } from '../../lib/lazyWithPreload';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { useEscapeLayer } from '../../hooks/useEscapeLayer';
import { PaneLoader } from '../common/PaneLoader';
import { SectionErrorBoundary } from '../SectionErrorBoundary';

const BackupRescue = lazyWithPreload(() => import('../BackupRescue'));
/** Boşta önden indirme için (pencere ilk açılışta beklemeden gelir) */
export const preloadDataDialog = BackupRescue.preload;

type BackupRescueProps = React.ComponentProps<typeof BackupRescue>;

/** Veri & Yedekleme penceresi (ayarlar menüsünden açılır) */
export function DataDialog({
  open,
  onClose,
  ...backup
}: {
  open: boolean;
  onClose: () => void;
  trades: Trade[];
  notes: Note[];
  journals: JournalEntry[];
  settings: BackupRescueProps['settings'];
  onImportTrades: BackupRescueProps['onImportTrades'];
  onClearAll: BackupRescueProps['onClearAll'];
  onEditTrade: BackupRescueProps['onEditTrade'];
}) {
  useBodyScrollLock(open);
  useEscapeLayer(open, onClose);
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="data-dialog"
          {...MODAL_BACKDROP}
          className="fixed inset-0 modal-layer modal-dim z-[1500] overflow-y-auto p-3 sm:p-6 flex items-start justify-center"
          onClick={onClose}
        >
          <motion.div {...MODAL_PANEL} aria-label="Veri ve Yedekleme" className="w-full max-w-3xl my-auto bg-zinc-900 border border-zinc-700/70 rounded-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="text-lg font-semibold text-zinc-100">Veri ve Yedekleme</h2>
              <button type="button" aria-label="Kapat" onClick={onClose} className="btn-icon -mr-2"><X size={19} /></button>
            </div>
            <div className="p-5 sm:p-7">
              <SectionErrorBoundary sectionName="Yedekleme">
                <Suspense fallback={<PaneLoader minHeight={320} />}>
                  <BackupRescue {...backup} />
                </Suspense>
              </SectionErrorBoundary>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
