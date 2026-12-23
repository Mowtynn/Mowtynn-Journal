import { ToastBar, Toaster } from 'react-hot-toast';
import { usePhone } from '../../hooks/useMedia';

/**
 * Bildirimler: masaüstünde sağ altta; telefonda üst çubuğun altında (alt çubuğu ve yeni kaydedilen satırı örtmez). Hareketi
 * uygulamanın kalanıyla aynıdır: kısa bir kaymayla gelir, solarak gider (index.css: toastIn / toastOut).
 */
export function AppToaster() {
  const phone = usePhone();
  return (
    <Toaster
      position={phone ? 'top-center' : 'bottom-right'}
      gutter={8}
      containerStyle={{ zIndex: 999999, top: 'calc(var(--nav-h) + 10px)', bottom: 'max(16px, env(safe-area-inset-bottom))', left: 10, right: phone ? 10 : 'max(16px, env(safe-area-inset-right))' }}
      toastOptions={{
        style: {
          background: 'var(--color-zinc-800)',
          color: 'var(--color-zinc-100)',
          border: '1px solid var(--color-zinc-700)',
          borderRadius: '0.875rem',
          fontSize: '0.85rem',
          fontFamily: 'var(--font-sans)',
          fontWeight: 500,
          boxShadow: 'var(--shadow-xl)',
          padding: '0.7rem 1rem',
          maxWidth: '400px',
        },
        success: { iconTheme: { primary: '#45BA8E', secondary: '#0B0C10' } },
        error: { iconTheme: { primary: '#E28080', secondary: '#0B0C10' } },
      }}
    >
      {(t) => (
        <ToastBar
          toast={t}
          style={{ ...t.style, ['--toast-y' as string]: phone ? '-14px' : '14px', animation: t.visible ? 'toastIn 280ms cubic-bezier(0.22, 1, 0.36, 1)' : 'toastOut 180ms ease-in forwards' }}
        />
      )}
    </Toaster>
  );
}
