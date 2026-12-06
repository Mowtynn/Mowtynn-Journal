/**
 * Atatürk'ün sözü: sakin, soluk bir satır. Geniş ekranda üst başlığın ortasında (her sekmede sabit),
 * daha dar ekranlarda sekmelerin hemen altında. Etkileşim, animasyon ya da parlak renk yok.
 */
const QUOTE = 'Dinlenmemek üzere yürümeye karar verenler asla ve asla yorulmazlar.';

export function AtaturkQuote({ className = '' }: { className?: string }) {
  return (
    <figure lang="tr" className={`m-0 select-none text-label leading-snug text-zinc-500 ${className}`}>
      <blockquote className="inline italic text-zinc-400/80">“{QUOTE}”</blockquote>
      <figcaption className="inline whitespace-nowrap text-zinc-600 not-italic"> — Mustafa Kemal Atatürk</figcaption>
    </figure>
  );
}
