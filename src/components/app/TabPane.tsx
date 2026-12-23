import { useEffect, useRef, useState, Suspense, startTransition, type ReactNode } from 'react';
import { PaneLoader } from '../common/PaneLoader';
import { TabActive } from '../../lib/tabActive';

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
  // İlk görünüşte çubuklar dolar; sekmeye her dönüşte yeniden dolmaz (index.css: .bar-grow)
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!active || !ready || seen) return;
    const t = window.setTimeout(() => setSeen(true), 1200);
    return () => window.clearTimeout(t);
  }, [active, ready, seen]);
  const frozen = useRef<ReactNode>(null);
  // Aktifken her çizim güncel içeriği alır; arka planda ilk kurulumda bir kez alınır, sonra sekme açılana kadar dondurulur
  if (ready && (active || frozen.current === null)) frozen.current = children;
  return (
    <div hidden={!active} data-seen={seen ? '' : undefined} className="tab-pane">
      {ready ? (
        <Suspense fallback={active ? paneFallback : null}>
          {/* Düzen sınıfları (gap vb.) içerik sarmalayıcısına uygulanır; dış kap yalnızca göster/gizle yapar */}
          <TabActive.Provider value={active}>
            <div className={`pane-content-in ${className}`}>{frozen.current}</div>
          </TabActive.Provider>
        </Suspense>
      ) : active ? (
        paneFallback
      ) : null}
    </div>
  );
}

/**
 * İlk yüklemede (bulut verisi gelirken) Ana Panel'in yerinde duran iskelet: gerçek kartlarla aynı ölçüler, veri gelince
 * sayfa kaymaz. Yanıp sönmez; kısa yüklemelerde hiç görünmesin diye gecikmeyle belirir.
 */
export function PanesSkeleton() {
  return (
    <div className="pane-skeleton stack" role="status" aria-label="Yükleniyor">
      <div className="card h-[360px] sm:h-[330px] lg:h-[286px]" />
      <div className="card h-[460px]" />
    </div>
  );
}
