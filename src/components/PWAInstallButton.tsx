import { MODAL_BACKDROP, MODAL_PANEL } from '../lib/motion';
import { smartUpper } from '../constants/constants';
import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Download, Smartphone, Share, PlusSquare, X, CheckCircle2 } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';

interface PWAInstallButtonProps {
  className?: string;
  variant?: 'compact' | 'full';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  className = '',
  variant = 'compact',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  useBodyScrollLock(showIOSGuide);

  // If already running as an installed PWA, hide the button
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop flow
  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`flex items-center gap-1.5 h-8 px-3 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-400 hover:text-blue-300 text-label font-bold font-sans uppercase tracking-wider transition-ui cursor-pointer ${className}`}
      >
        <Download size={13} className="text-blue-400" />
        <span>{variant === 'full' ? 'Uygulamayı Yükle' : 'Yükle'}</span>
      </button>
    );
  }

  // iOS Safari flow (beforeinstallprompt is not supported by WebKit)
  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`flex items-center gap-1.5 h-8 px-3 rounded-xl bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-400 hover:text-blue-300 text-label font-bold font-sans uppercase tracking-wider transition-ui cursor-pointer ${className}`}
        >
          <Smartphone size={13} className="text-blue-400" />
          <span>{variant === 'full' ? 'iOS Uygulama Yükle' : 'iOS Yükle'}</span>
        </button>

        <AnimatePresence>
          {showIOSGuide && (
            <motion.div
              key="ios-pwa-modal-backdrop"
              {...MODAL_BACKDROP}
              className="fixed inset-0 modal-layer modal-dim z-[100000] flex items-center justify-center p-4 select-none"
              onClick={() => setShowIOSGuide(false)}
            >
              <motion.div
                key="ios-pwa-modal-content"
                {...MODAL_PANEL}
                className="w-full max-w-sm rounded-2xl bg-zinc-900 border border-zinc-700/80 p-5 shadow-2xl space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center">
                      <Smartphone size={16} />
                    </div>
                    <div>
                      <h3 className="text-xs font-bold text-zinc-100 uppercase tracking-wide font-sans">
                        {smartUpper("iPhone / iPad Kurulumu")}
                      </h3>
                      <p className="text-label text-zinc-400 font-sans">Ana ekrandan tam ekran açılır</p>
                    </div>
                  </div>
                  <button aria-label="Kapat"
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    className="btn-icon"
                  >
                    <X size={16} />
                  </button>
                </div>

                <div className="space-y-2.5 text-xs text-zinc-300 font-sans">
                  <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-zinc-950/60 border border-zinc-800/80">
                    <div className="w-6 h-6 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
                      <Share size={12} />
                    </div>
                    <p className="text-xs leading-relaxed">
                      1. Safari tarayıcısının altındaki <strong className="text-blue-400">Paylaş</strong> butonuna dokun.
                    </p>
                  </div>

                  <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-zinc-950/60 border border-zinc-800/80">
                    <div className="w-6 h-6 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
                      <PlusSquare size={12} />
                    </div>
                    <p className="text-xs leading-relaxed">
                      2. Açılan menüyü aşağı kaydırıp <strong className="text-blue-400">"Ana Ekrana Ekle"</strong> seçeneğini seç.
                    </p>
                  </div>

                  <div className="flex items-start gap-2.5 p-2.5 rounded-xl bg-zinc-950/60 border border-zinc-800/80">
                    <div className="w-6 h-6 rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
                      <CheckCircle2 size={12} />
                    </div>
                    <p className="text-xs leading-relaxed">
                      3. Sağ üstteki <strong className="text-blue-400">"Ekle"</strong> butonuna dokun. Artık ana ekranında uygulama gibi çalışır.
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="btn-primary w-full"
                >
                  Tamam
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </>
    );
  }

  return null;
};
