import React, { useEffect, useRef, useState, type RefObject } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Cloud, Database, Filter, LogIn, LogOut, Pencil, Settings, SlidersHorizontal, Type, User as UserIcon, X } from 'lucide-react';
import { AtaturkQuote } from './AtaturkQuote';
import { getReadingSize, setReadingSize, type ReadingSize } from '../../lib/readingSize';
import type { User } from 'firebase/auth';
import type { AccountCategory } from '../../types';
import { POPOVER } from '../../lib/motion';
import { AccountSwitcher } from '../AccountSwitcher';
import { PWAInstallButton } from '../PWAInstallButton';

/** Açık menü dışına tıklanınca / dokunulunca kapatır */
function useOutsideClose(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('touchstart', onDown, { passive: true, capture: true });
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('touchstart', onDown, true);
    };
  }, [open, ref, close]);
}

const MENU_PANEL =
  'origin-top-right absolute right-0 top-full mt-2 w-72 max-w-[calc(100vw-24px)] bg-zinc-900 border border-zinc-700/60 rounded-2xl shadow-2xl p-2.5 z-50 flex flex-col gap-1.5 text-xs';
const MENU_ITEM =
  'w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-zinc-800/80 text-zinc-200 transition-colors duration-150 text-left font-medium text-xs cursor-pointer';
const KBD = 'inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-[4px] border border-zinc-700 bg-zinc-950 text-label font-bold font-sans text-zinc-300 leading-none';
const iconButton = (open: boolean) =>
  `relative w-7 h-7 rounded-lg border transition-ui duration-150 flex items-center justify-center cursor-pointer shadow-xs ${
    open ? 'bg-zinc-800 border-zinc-600 ring-1 ring-blue-500/30 text-blue-400' : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700/50 hover:border-zinc-600 text-zinc-300'
  }`;

export interface AppHeaderProps {
  onHome: () => void;
  activeAccountCategory: AccountCategory;
  onAccountScopeChange: (category: AccountCategory) => void;
  accountCategoryCounts: Record<AccountCategory, number>;
  activeFilterCount: number;
  /** Ayarlar menüsü App'te tutulur: Escape önce bu menüyü kapatır */
  settingsOpen: boolean;
  onSettingsOpenChange: (open: boolean) => void;
  onOpenFilters: () => void;
  onOpenData: () => void;
  onOpenDefinitions: () => void;
  user: User | null;
  displayName: string | null;
  /** Başarılıysa true: düzenleme kutusu kapanır */
  onUpdateUsername: (name: string) => Promise<boolean>;
  onLogin: () => void;
  onLogout: () => void;
}

/** Üst çubuk: marka, hesap kapsamı (PROP / HESAPSIZ), ayarlar ve profil menüleri */
export const AppHeader = React.memo(function AppHeader({
  onHome,
  activeAccountCategory,
  onAccountScopeChange,
  accountCategoryCounts,
  activeFilterCount,
  settingsOpen,
  onSettingsOpenChange,
  onOpenFilters,
  onOpenData,
  onOpenDefinitions,
  user,
  displayName,
  onUpdateUsername,
  onLogin,
  onLogout,
}: AppHeaderProps) {
  // Çubuk yüksekliği: pencere katmanları bunun altından başlar, çubuk hep görünür kalır (index.css: --nav-h)
  const headerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const root = document.documentElement;
    const sync = () => root.style.setProperty('--nav-h', `${Math.round(el.getBoundingClientRect().height)}px`);
    sync();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', sync);
      return () => window.removeEventListener('resize', sync);
    }
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const settingsRef = useRef<HTMLDivElement>(null);
  const closeSettings = React.useCallback(() => onSettingsOpenChange(false), [onSettingsOpenChange]);
  useOutsideClose(settingsOpen, settingsRef, closeSettings);

  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const closeProfile = React.useCallback(() => setProfileOpen(false), []);
  useOutsideClose(profileOpen, profileRef, closeProfile);

  const [editingName, setEditingName] = useState(false);
  const [tempName, setTempName] = useState('');
  const submitName = async () => {
    if (await onUpdateUsername(tempName)) setEditingName(false);
  };

  const [reading, setReading] = useState<ReadingSize>(getReadingSize);
  const chooseReading = (size: ReadingSize) => {
    setReading(size);
    setReadingSize(size);
  };

  const settingsItem = (action: () => void) => () => {
    onSettingsOpenChange(false);
    action();
  };

  return (
    <header ref={headerRef} className="border-b border-border-subtle bg-bg-base sticky top-0 z-40">
      <div className="max-w-6xl mx-auto px-3 sm:px-4 py-1.5 sm:py-2 flex flex-row items-center justify-between gap-2 relative">
        <div className="flex items-center gap-3 z-10">
          {/* Marka: ana panele döner / sayfanın başına kayar */}
          <div className="flex items-center gap-2 cursor-pointer group select-none transition-transform duration-150 ease-out active:scale-[0.98]" onClick={onHome}>
            <div className="max-[400px]:hidden h-7 w-7 rounded-lg bg-blue-500/10 border border-blue-500/25 flex items-center justify-center font-bold text-blue-400 text-xs select-none transition-ui duration-200 ease-out group-hover:bg-blue-500/15 group-hover:scale-105">
              TJ
            </div>
            <div className="flex items-baseline gap-2">
              <h1 className="page-title !text-sm !tracking-wide !whitespace-nowrap">TRADING JOURNAL</h1>
              <span className="hidden sm:inline text-label font-medium tracking-normal text-zinc-400 italic whitespace-nowrap">by Mowtynn</span>
            </div>
          </div>
        </div>

        {/* Geniş ekranda başlığın ortasında; dar ekranda sekmelerin altında (App) */}
        <AtaturkQuote className="hidden xl:block flex-1 min-w-0 px-6 text-center text-balance" />

        <div className="flex items-center justify-end min-w-0 select-none gap-1.5 ml-auto z-10">
          <PWAInstallButton className="hidden sm:flex" />

          {/* Hesap türü (PROP / HESAPSIZ) */}
          <AccountSwitcher activeCategory={activeAccountCategory} onSelect={onAccountScopeChange} counts={accountCategoryCounts} />

          {/* Ayarlar menüsü */}
          <div ref={settingsRef} className="relative">
            <button
              type="button"
              id="header-settings-button"
              aria-label="Ayarlar"
              aria-expanded={settingsOpen}
              onClick={() => onSettingsOpenChange(!settingsOpen)}
              className={iconButton(settingsOpen)}
            >
              <Settings size={13} className={`transition-transform duration-200 ${settingsOpen ? 'rotate-45 text-blue-400' : ''}`} />
              {activeFilterCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[14px] h-[14px] px-1 rounded-full text-label font-sans font-black bg-blue-500 text-black shadow-xs flex items-center justify-center leading-none">
                  {activeFilterCount}
                </span>
              )}
            </button>

            <AnimatePresence>
              {settingsOpen && (
                <motion.div key="settings-dropdown-panel" {...POPOVER} className={MENU_PANEL}>
                  <button
                    type="button"
                    onClick={settingsItem(onOpenFilters)}
                    className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-zinc-800/80 text-zinc-200 transition-colors duration-150 text-left group cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="p-1 rounded-lg bg-blue-500/10 text-blue-400">
                        <Filter size={13} />
                      </div>
                      <span className="font-medium text-xs">Filtreleme Menüsü</span>
                    </div>
                    {activeFilterCount > 0 ? (
                      <span className="px-1.5 py-0.5 rounded-full text-label font-sans font-bold bg-blue-500/20 text-blue-400 border border-blue-500/30">
                        {activeFilterCount} aktif
                      </span>
                    ) : (
                      <span className="text-label text-zinc-500 font-sans">Tümü</span>
                    )}
                  </button>

                  <button type="button" onClick={settingsItem(onOpenData)} className={MENU_ITEM}>
                    <div className="p-1 rounded-lg bg-blue-500/10 text-blue-400">
                      <Database size={13} />
                    </div>
                    <span>Veri & Yedekleme</span>
                  </button>

                  <button type="button" onClick={settingsItem(onOpenDefinitions)} className={MENU_ITEM}>
                    <div className="p-1 rounded-lg bg-blue-500/10 text-blue-400">
                      <SlidersHorizontal size={13} />
                    </div>
                    <span>Tanımlamaları Yönet</span>
                  </button>

                  {/* Okuma boyutu: bu cihazda saklanır; menü açık kalır (farkı hemen görmek için) */}
                  <div className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl text-zinc-200">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-1 rounded-lg bg-blue-500/10 text-blue-400">
                        <Type size={13} />
                      </div>
                      <span id="reading-size-label" className="font-medium text-xs truncate">Okuma boyutu</span>
                    </div>
                    <div role="radiogroup" aria-labelledby="reading-size-label" className="flex items-center gap-0.5 p-0.5 rounded-[9px] border border-zinc-800 bg-zinc-950/60 shrink-0">
                      {(['normal', 'rahat'] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          role="radio"
                          aria-checked={reading === v}
                          onClick={() => chooseReading(v)}
                          className={`px-2 py-0.5 rounded-[7px] text-label font-bold transition-ui duration-150 cursor-pointer ${reading === v ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}
                        >
                          {v === 'normal' ? 'Normal' : 'Rahat'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <p className="hidden sm:flex flex-wrap items-center gap-x-1.5 gap-y-1 px-3 pb-1 text-label text-zinc-500">
                    <span>Kısayollar:</span>
                    <span><kbd className={KBD}>N</kbd> yeni işlem</span>
                    <span><kbd className={KBD}>/</kbd> ara</span>
                    <span><kbd className={KBD}>1</kbd>–<kbd className={KBD}>4</kbd> sekme</span>
                  </p>

                  <div className="pt-1 border-t border-zinc-800/80">
                    <PWAInstallButton variant="full" className="w-full justify-center h-7.5" />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Profil menüsü */}
          <div ref={profileRef} className="relative">
            <button
              type="button"
              aria-label="Hesap"
              aria-expanded={profileOpen}
              onClick={() => setProfileOpen((o) => !o)}
              className={`${iconButton(profileOpen)} overflow-hidden shrink-0`}
            >
              {user ? (
                user.photoURL ? (
                  <img decoding="async" src={user.photoURL} alt="Profil" referrerPolicy="no-referrer" className="w-full h-full object-cover select-none" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-zinc-800 text-zinc-300 font-bold text-label select-none uppercase">
                    {displayName ? displayName.slice(0, 2) : user.email ? user.email.slice(0, 2) : 'U'}
                  </div>
                )
              ) : (
                <UserIcon size={13} className="text-zinc-400" />
              )}
            </button>

            <AnimatePresence>
              {profileOpen && (
                <motion.div key="profile-dropdown-panel" {...POPOVER} className={MENU_PANEL}>
                  {/* Bulut veritabanı ve hesap durumu */}
                  {user ? (
                    editingName ? (
                      <div className="w-full px-3 py-2.5 rounded-xl bg-zinc-950/40 border border-zinc-800/80 text-zinc-200">
                        <div className="flex items-center gap-2 mb-2">
                          <div className="p-1 rounded bg-emerald-500/10 text-emerald-400">
                            <Cloud size={12} />
                          </div>
                          <span className="font-semibold text-xs text-zinc-200">Kullanıcı Adı Düzenle</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={tempName}
                            onChange={(e) => setTempName(e.target.value)}
                            placeholder="Kullanıcı adı..."
                            className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-xs text-white focus:outline-hidden focus:ring-1 focus:ring-emerald-500/50"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void submitName();
                              else if (e.key === 'Escape') setEditingName(false);
                            }}
                            autoFocus
                          />
                          <button
                            aria-label="Onayla"
                            onClick={() => void submitName()}
                            className="p-1 rounded-md bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 transition border border-emerald-500/20 cursor-pointer"
                          >
                            <Check size={12} />
                          </button>
                          <button
                            aria-label="Vazgeç"
                            onClick={() => setEditingName(false)}
                            className="p-1 rounded-md bg-zinc-800 text-zinc-400 hover:bg-zinc-700 transition border border-zinc-700 cursor-pointer"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-zinc-950/40 border border-zinc-800/80 text-zinc-200">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="p-1 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                            <Cloud size={13} />
                          </div>
                          <div className="flex flex-col min-w-0">
                            <span className="font-semibold text-xs text-zinc-200">Bulut Veritabanı</span>
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-label text-zinc-400 font-sans truncate max-w-[110px]">{displayName || user.email || 'Bağlı Hesap'}</span>
                              <button
                                aria-label="Düzenle"
                                type="button"
                                onClick={() => {
                                  setTempName(displayName || '');
                                  setEditingName(true);
                                }}
                                className="p-0.5 rounded text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 shrink-0 transition cursor-pointer"
                              >
                                <Pencil size={10} />
                              </button>
                            </div>
                          </div>
                        </div>
                        <span className="flex items-center gap-1 text-label font-sans font-bold px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          Aktif
                        </span>
                      </div>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        onLogin();
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-zinc-800/80 text-zinc-200 transition-colors duration-150 text-left group cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-1 rounded-lg bg-zinc-800 text-zinc-400 border border-zinc-700/50 shrink-0 group-hover:border-zinc-600 transition-colors">
                          <Cloud size={13} />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="font-medium text-xs text-zinc-200">Bulut Veritabanı</span>
                          <span className="text-label text-zinc-400 font-sans truncate">Çevrimdışı (Yerel Mod)</span>
                        </div>
                      </div>
                      <span className="text-label font-sans font-medium px-2 py-0.5 rounded-lg bg-zinc-800 text-zinc-400 border border-zinc-700/50 shrink-0 group-hover:border-zinc-600 transition-colors">
                        Giriş Yap
                      </span>
                    </button>
                  )}

                  <div className="h-px bg-zinc-700/40 my-0.5" />

                  {user ? (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        onLogout();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-rose-500/10 text-rose-400 hover:text-rose-300 transition-colors duration-150 text-left font-medium text-xs cursor-pointer"
                    >
                      <div className="p-1 rounded-lg bg-rose-500/10 text-rose-400">
                        <LogOut size={13} />
                      </div>
                      <span>Oturumu Kapat</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        onLogin();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-blue-600/20 text-blue-400 hover:text-blue-300 transition-colors duration-150 text-left font-medium text-xs cursor-pointer"
                    >
                      <div className="p-1 rounded-lg bg-blue-500/10 text-blue-400">
                        <LogIn size={13} />
                      </div>
                      <span>Giriş Yap / Kaydol</span>
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </header>
  );
});
