import { Toaster } from 'react-hot-toast';
import { usePhone } from '../../hooks/useMedia';

/** Bildirimler: masaüstünde sağ altta; telefonda üst çubuğun altında (alt çubuğu ve yeni kaydedilen satırı örtmez) */
export function AppToaster() {
  const phone = usePhone();
  return (
    <Toaster
      position={phone ? 'top-center' : 'bottom-right'}
      containerStyle={{ zIndex: 999999, top: 'calc(var(--nav-h) + 10px)', bottom: 'max(16px, env(safe-area-inset-bottom))', right: 'max(16px, env(safe-area-inset-right))' }}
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
          padding: '0.8rem 1.1rem',
          maxWidth: '400px',
        },
        success: { iconTheme: { primary: '#45BA8E', secondary: '#0B0C10' } },
        error: { iconTheme: { primary: '#E28080', secondary: '#0B0C10' } },
      }}
    />
  );
}
