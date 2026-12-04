import React, { Suspense } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import type { JournalEntry, Note, Trade } from '../../types';
import { MODAL_BACKDROP, MODAL_PANEL } from '../../lib/motion';
import { lazyWithPreload } from '../../lib/lazyWithPreload';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { PaneLoader } from '../common/Deferred';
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
          role="dialog"
          aria-modal="true"
          aria-label="Veri ve Yedekleme"
        >
          <motion.div {...MODAL_PANEL} className="relative w-full max-w-5xl my-auto" onClick={(e) => e.stopPropagation()}>
            <button type="button" aria-label="Kapat" onClick={onClose} className="btn-icon absolute top-3 right-3 z-10 w-8 h-8">
              <X size={16} />
            </button>
            <SectionErrorBoundary sectionName="Yedekleme">
              <Suspense fallback={<PaneLoader minHeight={320} />}>
                <BackupRescue {...backup} />
              </Suspense>
            </SectionErrorBoundary>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
