/**
 * Atatürk'ün sözü: sakin tek satır. Geniş ekranda sekmelerle aynı sırada sağda, daha dar ekranda sekmelerin
 * hemen altında. Telefonda (sığmadığı için) iki dengeli satıra iner; yazı küçültülmez.
 * Okunabilirlik: gövde boyutuna yakın, italik değil, söz zinc-300 / imza zinc-400. Etkileşim ya da animasyon yok.
 */
const QUOTE = 'Dinlenmemek üzere yürümeye karar verenler asla ve asla yorulmazlar.';

export function AtaturkQuote({ className = '' }: { className?: string }) {
  return (
    <figure
      lang="tr"
      className={`m-0 select-none text-[0.8125rem] leading-relaxed tracking-[0.005em] text-balance md:whitespace-nowrap ${className}`}
    >
      <blockquote className="inline font-medium text-zinc-300">“{QUOTE}”</blockquote>
      <figcaption className="inline whitespace-nowrap text-zinc-400"> — Mustafa Kemal Atatürk</figcaption>
    </figure>
  );
}
