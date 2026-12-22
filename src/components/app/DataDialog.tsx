import React, { Suspense } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Database, X } from 'lucide-react';
import type { JournalEntry, Note, Trade } from '../../types';
import { MODAL_BACKDROP, MODAL_PANEL } from '../../lib/motion';
import { lazyWithPreload } from '../../lib/lazyWithPreload';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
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
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="data-dialog"
          {...MODAL_BACKDROP}
          className="fixed inset-0 modal-layer modal-dim z-[1500] overflow-y-auto p-3 sm:p-6 flex items-start justify-center"
          onClick={onClose}
        >
          <motion.div {...MODAL_PANEL} aria-label="Veri ve Yedekleme" className="w-full max-w-4xl my-auto bg-zinc-900 border border-zinc-700/50 rounded-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="heading-1 flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                  <Database size={16} />
                </div>
                Veri ve Yedekleme
              </h2>
              <button type="button" aria-label="Kapat" onClick={onClose} className="btn-icon">
                <X size={16} />
              </button>
            </div>
            <div className="p-4 sm:p-5">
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
