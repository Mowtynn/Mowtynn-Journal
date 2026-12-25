import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { Check, Cloud, Database, Download, Filter, LogIn, LogOut, Pencil, Settings, SlidersHorizontal, User as UserIcon, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AccountCategory } from '../../types';
import { AccountSwitcher } from '../AccountSwitcher';
import { Popover } from '../ui/Popover';
import { useEscapeLayer } from '../../hooks/useEscapeLayer';
import { usePhone } from '../../hooks/useMedia';
import { useOutsideClose } from '../../hooks/useOutsideClose';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { InstallGuide } from './InstallGuide';

const MENU_PANEL = 'menu absolute right-0 top-full mt-2.5 w-72 max-w-[calc(100vw-24px)] z-50';
const KBD = 'inline-flex items-center justify-center min-w-6 h-6 px-2 rounded-md bg-zinc-800 text-label text-zinc-300 leading-none';
const iconButton = (open: boolean) => `btn-icon relative ${open ? 'bg-zinc-800 text-zinc-100' : ''}`;

/** Hesap fotoğrafı; yoksa ya da yüklenemezse (çevrimdışı) adın baş harfleri. Bağlantı gelince fotoğraf yeniden denenir */
function Avatar({ url, name }: { url: string | null; name: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const retry = () => setFailed(false);
    retry();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [url]);
  if (!url || failed) {
    return <span className="w-full h-full rounded-full grid place-items-center bg-zinc-800 text-label font-medium text-zinc-200">{name.slice(0, 2).toLocaleUpperCase('tr-TR')}</span>;
  }
  return <img decoding="async" src={url} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="w-full h-full rounded-full object-cover" />;
}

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

/** Üst çubuk: marka, hesap kapsamı (Prop / Demo), ayarlar ve profil menüleri */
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
  // Çubuk yüksekliği: pencere katmanları bunun altından başlar, çubuk hep görünür kalır (index.css: --nav-h). Yuvarlanmaz:
  // %125 / %150 ekran ölçeğinde çubukla karartma arasında karartılmamış ince bir çizgi kalırdı
  const headerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const root = document.documentElement;
    const sync = () => root.style.setProperty('--nav-h', `${el.getBoundingClientRect().height}px`);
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
  useEscapeLayer(settingsOpen, closeSettings);

  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const closeProfile = React.useCallback(() => setProfileOpen(false), []);
  useOutsideClose(profileOpen, profileRef, closeProfile);
  useEscapeLayer(profileOpen, closeProfile);

  // Telefonda bildirim, menünün açıldığı yerde durur: menü açılınca kalkar
  const phone = usePhone();
  const menuOpen = settingsOpen || profileOpen;
  useEffect(() => {
    if (phone && menuOpen) toast.dismiss();
  }, [phone, menuOpen]);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [installGuide, setInstallGuide] = useState(false);
  const closeInstallGuide = React.useCallback(() => setInstallGuide(false), []);

  const [editingName, setEditingName] = useState(false);
  const [tempName, setTempName] = useState('');
  // Ad düzenlenirken Escape önce düzenlemeyi bırakır, menü açık kalır; menü kapanınca yarım kalan düzenleme de biter
  useEscapeLayer(profileOpen && editingName, () => setEditingName(false));
  useEffect(() => {
    if (!profileOpen) setEditingName(false);
  }, [profileOpen]);
  const submitName = async () => {
    if (await onUpdateUsername(tempName)) setEditingName(false);
  };

  const settingsItem = (action: () => void) => () => {
    onSettingsOpenChange(false);
    action();
  };

  const cloudName = displayName || user?.email || 'Bağlı Hesap';
  return (
    <header ref={headerRef} className="app-header sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950">
      <div className="shell h-14 sm:h-16 flex items-center justify-between gap-3">
        {/* Marka: ana panele döner / sayfanın başına kayar */}
        <button type="button" onClick={onHome} aria-label="Trading Journal, Ana Panel" className="flex items-center gap-3 min-w-0 cursor-pointer">
          <span className="grid place-items-center w-9 h-9 shrink-0 rounded-xl text-sm font-semibold" style={{ color: '#F1F5FD', background: 'linear-gradient(145deg, #5482E6, #2E55AD)' }} aria-hidden>
            TJ
          </span>
          <span className="hidden md:flex items-baseline gap-2 whitespace-nowrap">
            <span className="text-base font-semibold text-zinc-100">Trading Journal</span>
            <span className="text-sm text-zinc-500">by Mowtynn</span>
          </span>
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <AccountSwitcher activeCategory={activeAccountCategory} onSelect={onAccountScopeChange} counts={accountCategoryCounts} />

          <div ref={settingsRef} className="relative">
            <button type="button" id="header-settings-button" aria-label="Ayarlar" aria-expanded={settingsOpen} onClick={() => onSettingsOpenChange(!settingsOpen)} className={iconButton(settingsOpen)}>
              <Settings size={18} />
              {activeFilterCount > 0 && <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-300 ring-2 ring-zinc-950" aria-label={`${activeFilterCount} Filtre Açık`} />}
            </button>
            <Popover open={settingsOpen} className={MENU_PANEL}>
              <button type="button" onClick={settingsItem(onOpenFilters)} className="menu-item">
                <Filter size={17} className="text-zinc-400 shrink-0" />
                <span className="flex-1">Filtreler</span>
                {activeFilterCount > 0 && <span className="text-label text-amber-300">{activeFilterCount} Açık</span>}
              </button>
              <button type="button" onClick={settingsItem(onOpenData)} className="menu-item">
                <Database size={17} className="text-zinc-400 shrink-0" />
                Veri ve Yedekleme
              </button>
              <button type="button" onClick={settingsItem(onOpenDefinitions)} className="menu-item">
                <SlidersHorizontal size={17} className="text-zinc-400 shrink-0" />
                Tanımlamalar
              </button>
              {/* Yalnızca yüklenebilir tarayıcıda; yüklüyse görünmez */}
              {!isInstalled && (isInstallable || isIOS) && (
                <button type="button" onClick={settingsItem(isInstallable ? install : () => setInstallGuide(true))} className="menu-item">
                  <Download size={17} className="text-zinc-400 shrink-0" />
                  Uygulama Olarak Yükle
                </button>
              )}
              <div className="hidden sm:flex items-center gap-4 mt-1.5 px-3 pt-3 pb-2 border-t border-zinc-800 text-label text-zinc-500">
                <span className="flex items-center gap-1.5"><kbd className={KBD}>N</kbd> Yeni İşlem</span>
                <span className="flex items-center gap-1.5"><kbd className={KBD}>/</kbd> Ara</span>
                <span className="flex items-center gap-1.5"><kbd className={KBD}>1–4</kbd> Sekme</span>
              </div>
            </Popover>
          </div>

          {/* Fotoğraf kartların sağ kenarında biter; oturum yokken simge kendi boşluğu kadar sağa alınır */}
          <div ref={profileRef} className={`relative ${user ? '' : '-mr-2'}`}>
            <button type="button" aria-label="Hesap" aria-expanded={profileOpen} onClick={() => setProfileOpen((o) => !o)} className={`${iconButton(profileOpen)} rounded-full`}>
              {user ? <Avatar url={user.photoURL} name={cloudName} /> : <UserIcon size={18} />}
            </button>
            <Popover open={profileOpen} className={`${MENU_PANEL} ${user ? '' : 'mr-2'}`}>
              {!user ? (
                <>
                  <p className="px-3 pt-2 pb-3 text-sm text-zinc-400">Kayıtların yalnızca bu cihazda. Giriş yapınca bulutla eşitlenir.</p>
                  <button type="button" onClick={() => { setProfileOpen(false); onLogin(); }} className="menu-item">
                    <LogIn size={17} className="text-blue-300 shrink-0" /> Giriş Yap ya da Kaydol
                  </button>
                </>
              ) : (
                <>
                  {editingName ? (
                    <div className="flex items-center gap-1.5 p-1.5">
                      <input
                        type="text"
                        value={tempName}
                        onChange={(e) => setTempName(e.target.value)}
                        placeholder="Kullanıcı Adı"
                        aria-label="Kullanıcı Adı"
                        className="field h-10"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void submitName();
                        }}
                        autoFocus
                      />
                      <button type="button" aria-label="Onayla" onClick={() => void submitName()} className="btn-icon text-emerald-300"><Check size={17} /></button>
                      <button type="button" aria-label="Vazgeç" onClick={() => setEditingName(false)} className="btn-icon"><X size={17} /></button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3 px-3 py-2.5">
                      <Cloud size={18} className="text-emerald-400 shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm text-zinc-100 truncate">{cloudName}</span>
                        <span className="block text-label text-zinc-500">Bulutla Eşit</span>
                      </span>
                      <button aria-label="Adı Düzenle" type="button" onClick={() => { setTempName(displayName || ''); setEditingName(true); }} className="btn-icon w-8 h-8"><Pencil size={14} /></button>
                    </div>
                  )}
                  <div className="mt-1 pt-1 border-t border-zinc-800">
                    <button type="button" onClick={() => { setProfileOpen(false); onLogout(); }} className="menu-item text-rose-300">
                      <LogOut size={17} className="shrink-0" /> Oturumu Kapat
                    </button>
                  </div>
                </>
              )}
            </Popover>
          </div>
        </div>
      </div>
      <InstallGuide open={installGuide} onClose={closeInstallGuide} />
    </header>
  );
});
