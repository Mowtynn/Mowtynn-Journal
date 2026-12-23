import { MODAL_PANEL, EASE } from '../lib/motion';
import React, { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { gateStart, type GateStart } from '../lib/siteToken';

interface PasswordGateProps {
  children: React.ReactNode;
}

export const STORAGE_KEY = 'tj_access_token_v3';

/**
 * Depolama erişimi hiçbir zaman hata fırlatmaz. Tarayıcı depolamayı engellediğinde (gizli mod, çerez engeli)
 * ya da kota dolduğunda parola doğru olsa bile giriş takılmasın, uygulama açılışta çökmesin.
 */
const safeStore = (pick: () => Storage) => ({
  getItem: (k: string): string | null => { try { return pick().getItem(k); } catch { return null; } },
  setItem: (k: string, v: string): boolean => { try { pick().setItem(k, v); return true; } catch { return false; } },
  removeItem: (k: string): void => { try { pick().removeItem(k); } catch { /* yok say */ } },
});
const ls = safeStore(() => window.localStorage);
const ss = safeStore(() => window.sessionStorage);
/** Depolamaya yazılamadığında oturum boyunca bellekte tutulan anahtar */
let memoryToken = '';
export const getSiteToken = (): string => {
  if (typeof window === 'undefined') return '';
  return ls.getItem(STORAGE_KEY) || ss.getItem(STORAGE_KEY) || memoryToken;
};
const LOCKOUT_KEY = 'tj_app_lockout';
const ATTEMPTS_KEY = 'tj_app_attempts';
const MAX_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 60000; // 1 minute

/**
 * Açılış kararı sayfa yüklenirken verilir (kayıtlı jetonun içindeki bitiş zamanına göre):
 * - open: süresi dolmamış jeton → uygulama ilk karede açılır, sunucu doğrulaması arka planda sürer (uyuyan sunucu beklenmez)
 * - login: jeton yok ya da süresi dolmuş → giriş ekranı hemen açılır (süresi dolmuş jeton sunucuya sorulmadan atılır)
 * - verify: jeton biçimi tanınmıyor (eski sürüm) → ekran sunucunun kararını bekler
 */
const isBrowser = typeof window !== 'undefined';
const storedToken = isBrowser ? (ls.getItem(STORAGE_KEY) || ss.getItem(STORAGE_KEY)) : null;
const START: GateStart = isBrowser ? gateStart(storedToken, Date.now()) : 'login';
if (storedToken && START === 'login') {
  ls.removeItem(STORAGE_KEY);
  ss.removeItem(STORAGE_KEY);
}

/**
 * valid: sunucu onayladı · invalid: sunucu açıkça reddetti (süresi dolmuş / parola değişmiş) ·
 * unknown: sunucuya ulaşılamadı (çevrimdışı, zaman aşımı, 5xx, 429). Bilinmeyen durumda geçerli jeton
 * silinmez; aksi halde çevrimdışı açılan PWA ya da yoğun sunucu kullanıcıyı sistemden atıyordu.
 */
type TokenState = 'valid' | 'invalid' | 'unknown';
let initialAuthPromise: Promise<TokenState> | null = null;

if (storedToken && START !== 'login') {
  // Arka plan doğrulaması ekranı bekletmediği için uyuyan sunucunun açılmasını bekleyebilir; eski jetonda ekran beklediğinden kısa
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), START === 'open' ? 60000 : 8000);
  initialAuthPromise = fetch('/api/verify-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: storedToken }),
    signal: controller.signal,
  })
    .then(async (res): Promise<TokenState> => {
      if (!res.ok) return 'unknown';
      const data = await res.json();
      return data && data.success ? 'valid' : 'invalid';
    })
    .catch((): TokenState => 'unknown')
    .finally(() => clearTimeout(timer));
}

export function PasswordGate({ children }: PasswordGateProps) {
  const [isAuthenticated, setIsAuthenticated] = useState(START === 'open');
  const [isChecking, setIsChecking] = useState(START === 'verify');
  // Açıkken sunucu jetonu reddederse giriş ekranında gösterilen açıklama
  const [notice, setNotice] = useState('');
  
  const [input, setInput] = useState('');
  const [error, setError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  
  const [attempts, setAttempts] = useState(0);
  const [lockoutTime, setLockoutTime] = useState(0);
  const [remainingTime, setRemainingTime] = useState(0);

  useEffect(() => {
    let alive = true;
    ls.removeItem('tj_app_access_granted');
    ss.removeItem('tj_app_access_granted');
    ls.removeItem('tj_access_token_v2');
    ss.removeItem('tj_access_token_v2');

    const storedLockout = parseInt(ls.getItem(LOCKOUT_KEY) || '0', 10);
    const storedAttempts = parseInt(ls.getItem(ATTEMPTS_KEY) || '0', 10);
    if (storedLockout > Date.now()) {
      setLockoutTime(storedLockout);
      setRemainingTime(Math.ceil((storedLockout - Date.now()) / 1000));
      setAttempts(MAX_ATTEMPTS);
    } else {
      setAttempts(storedAttempts);
      if (storedLockout > 0) {
        ls.removeItem(LOCKOUT_KEY);
        ls.setItem(ATTEMPTS_KEY, '0');
        setAttempts(0);
      }
    }

    if (initialAuthPromise) {
      initialAuthPromise.then((state) => {
        if (!alive) return;
        if (state === 'invalid') {
          // Sunucu jetonu açıkça reddetti (parola ya da anahtar değişti): uygulama kapanır, şifre yeniden istenir
          ls.removeItem(STORAGE_KEY);
          ss.removeItem(STORAGE_KEY);
          memoryToken = '';
          setNotice('Oturumun sona erdi. Devam etmek için şifreni yeniden gir.');
          setIsAuthenticated(false);
        } else {
          setIsAuthenticated(true);
        }
        setIsChecking(false);
      });
    } else {
      // Giriş gerekiyor: sunucu şimdiden uyandırılır, şifre gönderilince beklenmez
      fetch('/api/health').catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (lockoutTime > 0) {
      setRemainingTime(Math.max(1, Math.ceil((lockoutTime - Date.now()) / 1000)));
      interval = setInterval(() => {
        const remaining = Math.ceil((lockoutTime - Date.now()) / 1000);
        if (remaining <= 0) {
          setLockoutTime(0);
          setRemainingTime(0);
          setAttempts(0);
          ls.removeItem(LOCKOUT_KEY);
          ls.setItem(ATTEMPTS_KEY, '0');
          clearInterval(interval);
        } else {
          setRemainingTime(remaining);
        }
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [lockoutTime]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isProcessing || lockoutTime > Date.now()) return;

    setIsProcessing(true);
    
    try {
      const response = await fetch('/api/verify-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: input, remember: rememberMe })
      });
      
      const data = await response.json().catch(() => ({} as any));
      
      if (response.ok && data.success && typeof data.token === 'string') {
        memoryToken = data.token;
        if (rememberMe) {
          ls.setItem(STORAGE_KEY, data.token);
          ss.removeItem(STORAGE_KEY);
        } else {
          ss.setItem(STORAGE_KEY, data.token);
          ls.removeItem(STORAGE_KEY);
        }
        
        ls.removeItem(ATTEMPTS_KEY);
        ls.removeItem(LOCKOUT_KEY);
        setNotice('');
        setIsAuthenticated(true);
        setError(false);
      } else if (response.status !== 401) {
        // 429 (sunucu limiti), 500 (SITE_PASSWORD tanımsız) vb.: parola yanlış değil, deneme hakkı düşmez
        setErrorMessage(data.error || 'Sunucu yanıt vermiyor, tekrar dene.');
        setError(true);
        setTimeout(() => setError(false), 4000);
      } else {
        setErrorMessage('');
        const newAttempts = attempts + 1;
        setAttempts(newAttempts);
        ls.setItem(ATTEMPTS_KEY, newAttempts.toString());
        
        if (newAttempts >= MAX_ATTEMPTS) {
          const newLockout = Date.now() + LOCKOUT_DURATION_MS;
          setLockoutTime(newLockout);
          setRemainingTime(Math.ceil(LOCKOUT_DURATION_MS / 1000));
          ls.setItem(LOCKOUT_KEY, newLockout.toString());
        }
        
        setError(true);
        setInput('');
        setTimeout(() => setError(false), 2500);
      }
    } catch (err) {
      console.error("Verification request failed.", err);
      setErrorMessage('Sunucuya ulaşılamadı. Bağlantını kontrol et.');
      setError(true);
      setTimeout(() => setError(false), 4000);
    } finally {
      setIsProcessing(false);
    }
  };

  if (isChecking) {
    return (
      <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center">
        <Loader2 className="w-6 h-6 text-zinc-500 animate-spin mb-3" />
        <span className="text-zinc-500 text-sm">Giriş doğrulanıyor…</span>
      </div>
    );
  }

  if (isAuthenticated) {
    return <>{children}</>;
  }

  const isLockedOut = lockoutTime > Date.now();

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center p-4 text-zinc-100 font-sans selection:bg-blue-500/30 relative overflow-hidden">
      <motion.div 
        {...MODAL_PANEL}
        className="w-full max-w-sm relative z-10"
      >
        <h1 className="text-2xl font-semibold text-zinc-100">Trading Journal</h1>
        <p className="mt-1.5 mb-7 text-sm text-zinc-400">Devam etmek için erişim şifreni gir.</p>
        {notice && <p role="status" className="mb-5 text-sm text-zinc-400">{notice}</p>}
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div>
            <input
              type="password"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                // Enter her ortamda formu göndersin (bazı sanal klavyeler / otomasyonlar örtük gönderimi tetiklemiyor)
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={isLockedOut ? `Kilitli (${remainingTime} sn)` : 'Erişim şifresi'}
              aria-label="Erişim şifresi"
              autoFocus
              disabled={isLockedOut || isProcessing}
              className={`field h-12 disabled:opacity-60 ${error || isLockedOut ? 'border-rose-400/60!' : ''}`}
            />
            {/* Hata metni akış içinde: uzun mesaj alttaki düğmelerin üstüne binmez */}
            <AnimatePresence initial={false}>
              {error && !isLockedOut && (
                <motion.p
                  key="gate-error"
                  role="alert"
                  initial={{ opacity: 0, height: 0, marginTop: 0 }}
                  animate={{ opacity: 1, height: 'auto', marginTop: 8, transition: { duration: 0.2, ease: EASE } }}
                  exit={{ opacity: 0, height: 0, marginTop: 0, transition: { duration: 0.15, ease: EASE } }}
                  className="overflow-hidden text-sm text-rose-300"
                >
                  {errorMessage || `Hatalı şifre. Kalan hak: ${Math.max(0, MAX_ATTEMPTS - attempts)}`}
                </motion.p>
              )}
            </AnimatePresence>
          </div>
          <label className="flex items-center gap-3 py-1 text-sm text-zinc-300 cursor-pointer select-none">
            <input type="checkbox" checked={rememberMe} disabled={isLockedOut || isProcessing} onChange={(e) => setRememberMe(e.target.checked)} className="w-4.5 h-4.5 accent-blue-500 cursor-pointer" />
            Bu cihazda beni hatırla
          </label>
          <button type="submit" disabled={isLockedOut || isProcessing || !input} className="btn-primary h-12">{isProcessing ? 'Doğrulanıyor…' : 'Giriş yap'}</button>
        </form>
      </motion.div>
    </div>
  );
}
