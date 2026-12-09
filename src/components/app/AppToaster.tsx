import { Toaster } from 'react-hot-toast';

const base = { background: '#131720', color: '#C5CBD6' };

/** Bildirimler: sağ altta; telefonda / PWA'da ana ekran çubuğunun ve yan çentiğin altında kalmaz */
export function AppToaster() {
  return (
    <Toaster
      position="bottom-right"
      containerStyle={{ zIndex: 999999, bottom: 'max(16px, env(safe-area-inset-bottom))', right: 'max(16px, env(safe-area-inset-right))' }}
      toastOptions={{
        style: {
          ...base,
          border: '1px solid #2A2F3A',
          borderRadius: '12px',
          fontSize: '14px',
          fontFamily: 'var(--font-sans)',
          fontWeight: 500,
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.6)',
          padding: '12px 18px',
          maxWidth: '380px',
        },
        success: { style: { ...base, borderLeft: '4px solid #2FA376' }, iconTheme: { primary: '#2FA376', secondary: '#131720' } },
        error: { style: { ...base, borderLeft: '4px solid #D65A5A' }, iconTheme: { primary: '#D65A5A', secondary: '#131720' } },
        loading: { style: { ...base, borderLeft: '4px solid #3b82f6' } },
      }}
    />
  );
}
