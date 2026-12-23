/** Atatürk'ün sözü: sakin tek satır. Geniş ekranda sekmelerle aynı sırada sağda, daha dar ekranda altında; telefonda iki dengeli satır. */
const QUOTE = 'Dinlenmemek üzere yürümeye karar verenler asla ve asla yorulmazlar.';

export function AtaturkQuote({ className = '' }: { className?: string }) {
  return (
    <figure lang="tr" className={`m-0 select-none text-sm text-balance md:whitespace-nowrap ${className}`}>
      <blockquote className="inline text-zinc-300">“{QUOTE}”</blockquote>
      <figcaption className="inline whitespace-nowrap text-zinc-500"> Mustafa Kemal Atatürk</figcaption>
    </figure>
  );
}
