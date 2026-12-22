/**
 * Yükleniyor işareti (klasik tema: koyu kart, mavi vurgu).
 * Kısa yüklemelerde hiç görünmez: ~120 ms gecikmeyle yumuşakça belirir, böylece anlık geçişlerde yanıp sönmez.
 */
export function PaneLoader({ minHeight = 320, label = 'Yükleniyor', compact = false }: { minHeight?: number; label?: string; compact?: boolean }) {
  return (
    <div className="pane-loader" style={{ minHeight }} role="status" aria-live="polite" aria-busy="true">
      <div className="pane-loader-badge">
        <span className="pane-loader-ring" aria-hidden="true" />
        <span className="pane-loader-label">
          {label}
          <span className="pane-loader-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span>
        </span>
      </div>
      {!compact && (
        <div className="pane-loader-rows" aria-hidden="true">
          <span style={{ width: '92%' }} />
          <span style={{ width: '74%' }} />
          <span style={{ width: '83%' }} />
        </div>
      )}
    </div>
  );
}
