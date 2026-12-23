import React, { Suspense } from 'react';
import type { JournalEntry, Note, Trade } from '../../types';
import { lazyWithPreload } from '../../lib/lazyWithPreload';
import { PaneLoader } from '../common/PaneLoader';
import { Dialog, DialogHead } from '../ui/Dialog';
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
  signedIn: boolean;
}) {
  return (
    <Dialog open={open} onClose={onClose} label="Veri ve Yedekleme" width="sm:max-w-3xl">
      <DialogHead title="Veri ve Yedekleme" onClose={onClose} />
      <div className="dlg-body custom-scrollbar">
        <SectionErrorBoundary sectionName="Yedekleme">
          <Suspense fallback={<PaneLoader minHeight={320} />}>
            <BackupRescue {...backup} />
          </Suspense>
        </SectionErrorBoundary>
      </div>
    </Dialog>
  );
}
