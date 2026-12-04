import { useEffect, useRef, useState, Suspense, startTransition, type ReactNode } from 'react';
import { PaneLoader } from '../common/Deferred';

const paneFallback = <PaneLoader minHeight={420} />;

/**
 * Sekme paneli: İLK AÇILDIĞINDA kurulur ve sonra bellekte kalır; yalnızca gizlenir / gösterilir (giriş animasyonu CSS'te: .tab-pane).
 * İlk açılışta önce "Yükleniyor" işareti çizilir (tıklama anında tepki), ağır içerik bir sonraki karede kesintiye
 * uğratılabilir bir güncellemeyle kurulur; böylece sekme düğmesi takılmaz.
 * Gizliyken alt ağaç dondurulur: son aktif çizimin elemanı yeniden kullanıldığından React gizli sekmeyi Firestore anlık
 * güncellemelerinde / pencere açılışında yeniden çizmez. Sekme açılınca güncel veriyle çizilir.
 */
export function TabPane({ active, warm = false, className = '', children }: { active: boolean; warm?: boolean; className?: string; children: ReactNode }) {
  // Açılıştaki sekme beklemeden çizilir; diğerleri tarayıcı boşta kalınca (warm) arka planda, gizli olarak kurulur.
  // Böylece sekmeye ilk geçişte "Yükleniyor" görünmez, içerik hazır bekler.
  const [ready, setReady] = useState(active);
  useEffect(() => {
    if (ready || !(active || warm)) return;
    let t = 0;
    let raf = 0;
    if (active) {
      // Tıklanan sekme: önce "Yükleniyor" çizilsin (anında tepki), içerik bir sonraki karede
      raf = requestAnimationFrame(() => {
        t = window.setTimeout(() => startTransition(() => setReady(true)), 0);
      });
    } else {
      // Arka planda hazırlık: kare beklemez (sayfa arka plandayken de ilerler)
      t = window.setTimeout(() => startTransition(() => setReady(true)), 0);
    }
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [active, warm, ready]);
  const frozen = useRef<ReactNode>(null);
  // Aktifken her çizim güncel içeriği alır; arka planda ilk kurulumda bir kez alınır, sonra sekme açılana kadar dondurulur
  if (ready && (active || frozen.current === null)) frozen.current = children;
  return (
    <div hidden={!active} className="tab-pane">
      {ready ? (
        <Suspense fallback={active ? paneFallback : null}>
          {/* Düzen sınıfları (gap vb.) içerik sarmalayıcısına uygulanır; dış kap yalnızca göster/gizle yapar */}
          <div className={`pane-content-in ${className}`}>{frozen.current}</div>
        </Suspense>
      ) : active ? (
        paneFallback
      ) : null}
    </div>
  );
}

/** İlk yüklemede (bulut verisi gelirken) sekmelerin yerinde duran iskelet */
export function PanesSkeleton() {
  return (
    <div className="w-full space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="h-[110px] bg-zinc-800/50 rounded-2xl animate-pulse" />
        <div className="h-[110px] bg-zinc-800/50 rounded-2xl animate-pulse" />
        <div className="h-[110px] bg-zinc-800/50 rounded-2xl animate-pulse" />
        <div className="h-[110px] bg-zinc-800/50 rounded-2xl animate-pulse" />
      </div>
      <div className="h-[60px] bg-zinc-800/50 rounded-2xl animate-pulse w-full" />
      <div className="h-[380px] bg-zinc-900 rounded-2xl border border-zinc-800 animate-pulse w-full" />
    </div>
  );
}
