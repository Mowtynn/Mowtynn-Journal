import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { X } from 'lucide-react';
import { MODAL_BACKDROP, MODAL_PANEL } from '../../lib/motion';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

const STEPS = ["Safari'de alttaki Paylaş düğmesine dokun.", "Listeyi kaydırıp Ana Ekrana Ekle'yi seç.", "Sağ üstteki Ekle'ye dokun."];

/** iPhone'da uygulama olarak yükleme: tarayıcı tek dokunuşla yüklemeye izin vermediği için üç adımlık kısa anlatım */
export function InstallGuide({ open, onClose }: { open: boolean; onClose: () => void }) {
  useBodyScrollLock(open);
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="ios-guide-backdrop"
          {...MODAL_BACKDROP}
          className="fixed inset-0 modal-layer modal-dim z-[100000] flex items-center justify-center p-4 select-none"
          onClick={onClose}
        >
          <motion.div
            key="ios-guide-panel"
            {...MODAL_PANEL}
            role="dialog"
            aria-label="Ana ekrana ekle"
            className="relative w-full max-w-sm rounded-2xl bg-zinc-900 border border-zinc-700/70 p-7 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button aria-label="Kapat" type="button" onClick={onClose} className="btn-icon absolute top-4 right-4"><X size={18} /></button>
            <h3 className="text-lg font-semibold text-zinc-100">Ana ekrana ekle</h3>
            <p className="mt-1.5 text-sm text-zinc-400">Uygulama gibi, tam ekran açılır.</p>
            <ol className="mt-6 space-y-4 text-sm text-zinc-200">
              {STEPS.map((s, i) => (
                <li key={s} className="flex gap-3.5"><span className="w-3 shrink-0 text-zinc-500 tabular-nums">{i + 1}</span>{s}</li>
              ))}
            </ol>
            <button type="button" onClick={onClose} className="btn-primary w-full mt-7">Tamam</button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
