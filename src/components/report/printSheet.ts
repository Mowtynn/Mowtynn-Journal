/**
 * Gerçek PDF: rapor, gizli bir çerçevede uygulamanın stilleriyle açılır ve tarayıcının yazdırma penceresi gelir
 * ("PDF olarak kaydet"). Metin seçilebilir kalır, uzun tablo sayfalara bölünür. Çerçeve kullanıldığı için açılır pencere
 * engelleyicisine takılmaz ve ana ekrana eklenmiş uygulamada da çalışır.
 */
const PRINT_CSS = `
  @page { size: A4 portrait; margin: 14mm; }
  /* Sayfa kenarını tarayıcı koyu temanın kendi rengiyle (#121212) boyar: rapor da aynı renkte ki çerçeve görünmesin */
  html, body, #print-report-root { background: #121212 !important; margin: 0; }
  body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  #print-report-root { width: auto !important; overflow: visible !important; }
  /* Kenar boşluğunu sayfa verir: her sayfa aynı hizadan başlar */
  .report-sheet { padding: 0 !important; }
  .report-sheet td { padding-block: 0.36rem !important; }
  tr { break-inside: avoid; }
  thead { display: table-header-group; }
`;

const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** Yazdırma penceresini açar; pencere kapanınca (ya da en geç 1 dakikada) çerçeveyi kaldırır */
export async function printSheet(node: HTMLElement, title: string): Promise<void> {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  // A4 dikey sayfanın 96 dpi genişliği
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;opacity:0;pointer-events:none;';
  document.body.appendChild(frame);
  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    window.setTimeout(() => frame.remove(), 500);
  };
  try {
    const doc = frame.contentDocument;
    const win = frame.contentWindow;
    if (!doc || !win) throw new Error('frame');
    const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map((n) => n.outerHTML).join('\n');
    doc.open();
    doc.write(
      `<!doctype html><html lang="tr" class="${esc(document.documentElement.className)}"><head><meta charset="utf-8"><title>${esc(title)}, Trading Journal</title><base href="${esc(window.location.origin)}/">${styles}<style>${PRINT_CSS}</style></head><body class="${esc(document.body.className)}">${node.outerHTML}</body></html>`,
    );
    doc.close();
    // Stil dosyaları ve yazı tipleri yüklenmeden basılırsa rapor stilsiz çıkar: hepsi beklenir (en fazla 4 sn)
    const links = Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));
    const loaded = Promise.all(
      links.map((l) => (l.sheet ? undefined : new Promise<void>((r) => { l.addEventListener('load', () => r(), { once: true }); l.addEventListener('error', () => r(), { once: true }); }))),
    ).then(() => doc.fonts?.ready);
    await Promise.race([loaded, wait(4000)]);
    await wait(120);
    win.addEventListener('afterprint', remove, { once: true });
    win.focus();
    win.print();
    // afterprint göndermeyen tarayıcılar için
    window.setTimeout(remove, 60000);
  } catch (err) {
    remove();
    throw err;
  }
}
