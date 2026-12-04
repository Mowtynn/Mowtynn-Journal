import React, { useMemo } from 'react';
import { Check, ExternalLink } from 'lucide-react';
import { parseNote, splitLinks } from '../../lib/noteText';

/** Satır içi metin: adresler tıklanabilir link olur (yeni sekmede açılır) */
function Inline({ text }: { text: string }) {
  const parts = useMemo(() => splitLinks(text), [text]);
  return (
    <>
      {parts.map((p, i) =>
        p.kind === 'link' ? (
          <a
            key={i}
            href={p.href}
            target="_blank"
            rel="noopener noreferrer"
            title={p.href}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-baseline gap-1 text-blue-300 hover:text-blue-200 underline decoration-blue-500/40 underline-offset-2 hover:decoration-blue-300 break-all"
          >
            {p.label}
            <ExternalLink size={11} className="shrink-0 self-center opacity-70" aria-hidden />
          </a>
        ) : (
          <React.Fragment key={i}>{p.text}</React.Fragment>
        ),
      )}
    </>
  );
}

/**
 * Notun okuma görünümü. Tarihli satırlar ("4 Ara: …") aynı hizada bir günlük gibi dizilir; maddeler, işaret kutuları
 * ve başlıklar biçimlenir. Bir satıra tıklayınca o satırın sonundan yazmaya geçilir (metin seçiliyse geçilmez).
 */
export function NoteBody({
  content,
  onToggle,
  onEditAt,
}: {
  content: string;
  onToggle: (lineIndex: number) => void;
  onEditAt: (lineIndex: number | null) => void;
}) {
  const lines = useMemo(() => parseNote(content), [content]);
  return (
    <div
      role="document"
      tabIndex={0}
      aria-label="Not içeriği. Düzenlemek için tıkla ya da Enter'a bas."
      onClick={(e) => {
        if (window.getSelection()?.toString()) return;
        const el = (e.target as HTMLElement).closest<HTMLElement>('[data-line]');
        onEditAt(el ? Number(el.dataset.line) : null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target === e.currentTarget) {
          e.preventDefault();
          onEditAt(null);
        }
      }}
      className="note-body cursor-text rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 text-[15px] leading-7 text-zinc-200 break-words"
    >
      {lines.map((l) => {
        switch (l.kind) {
          case 'blank':
            return <div key={l.index} data-line={l.index} className="h-3.5" aria-hidden />;
          case 'heading':
            return (
              <h4 key={l.index} data-line={l.index} className="text-base font-bold text-zinc-50 tracking-tight mt-2 first:mt-0">
                <Inline text={l.text} />
              </h4>
            );
          case 'check':
            return (
              <div key={l.index} data-line={l.index} className="flex items-start gap-2.5">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={l.checked}
                  aria-label={l.text || 'Madde'}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggle(l.index);
                  }}
                  className={`mt-[5px] w-[18px] h-[18px] shrink-0 rounded-[5px] border flex items-center justify-center transition-colors cursor-pointer ${
                    l.checked ? 'bg-blue-500/25 border-blue-400/60 text-blue-200' : 'bg-zinc-900 border-zinc-600 hover:border-zinc-400'
                  }`}
                >
                  {l.checked && <Check size={12} strokeWidth={3} />}
                </button>
                <span className={l.checked ? 'text-zinc-500 line-through decoration-zinc-600' : ''}>
                  <Inline text={l.text} />
                </span>
              </div>
            );
          case 'bullet':
            return (
              <div key={l.index} data-line={l.index} className="flex items-start gap-2.5">
                <span className="mt-[11px] w-1.5 h-1.5 shrink-0 rounded-full bg-zinc-500" aria-hidden />
                <span>
                  <Inline text={l.text} />
                </span>
              </div>
            );
          case 'dated':
            return (
              // Tarih sütunu sabit genişlikte: günlük satırları alt alta hizalı okunur (uzun tarih yalnızca kendi satırını iter)
              <div key={l.index} data-line={l.index} className="flex items-baseline gap-3">
                <span className="min-w-[4.5rem] shrink-0 text-xs font-bold tabular-nums text-blue-300/90 whitespace-nowrap">{l.date}</span>
                <span className="min-w-0">
                  <Inline text={l.text} />
                </span>
              </div>
            );
          default:
            return (
              <p key={l.index} data-line={l.index} className="whitespace-pre-wrap">
                <Inline text={l.text} />
              </p>
            );
        }
      })}
    </div>
  );
}
