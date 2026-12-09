/**
 * Atatürk'ün sözü: sakin, soluk bir satır. Geniş ekranda üst başlığın ortasında (her sekmede sabit),
 * daha dar ekranlarda sekmelerin hemen altında. Etkileşim, animasyon ya da parlak renk yok.
 * Okunabilirlik: 12px (okuma boyutuyla büyür), italik değil, söz zinc-300 / imza zinc-500.
 */
const QUOTE = 'Dinlenmemek üzere yürümeye karar verenler asla ve asla yorulmazlar.';

export function AtaturkQuote({ className = '' }: { className?: string }) {
  return (
    <figure lang="tr" className={`m-0 select-none text-xs leading-relaxed tracking-[0.01em] ${className}`}>
      <blockquote className="inline font-medium text-zinc-300">“{QUOTE}”</blockquote>
      <figcaption className="inline whitespace-nowrap text-zinc-500"> — Mustafa Kemal Atatürk</figcaption>
    </figure>
  );
}
