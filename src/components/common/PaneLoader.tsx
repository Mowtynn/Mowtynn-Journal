/** Yükleniyor işareti: ~120 ms gecikmeyle belirir, anlık geçişlerde hiç görünmez */
export function PaneLoader({ minHeight = 320, label = 'Yükleniyor' }: { minHeight?: number; label?: string }) {
  return (
    <div className="pane-loader" style={{ minHeight }} role="status" aria-live="polite" aria-busy="true">
      <span className="pane-loader-ring" aria-hidden="true" />
      {label}
    </div>
  );
}
