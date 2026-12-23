import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, CornerDownLeft, Pin, Trash2 } from 'lucide-react';
import type { Note } from '../../types';
import { titleCase } from '../../constants/constants';
import { useAutosave } from '../../hooks/useAutosave';
import { appendDatedLine, noteDateLabel, noteStamp, toggleCheckLine } from '../../lib/noteText';
import { SaveStatus } from '../common/SaveStatus';
import { NoteBody } from './NoteBody';

const UNTITLED = 'İsimsiz Not';

/**
 * Tek notun sayfası. Yazdıkça kendiliğinden kaydedilir (Kaydet düğmesi yok; Geri / Esc / başka nota geçmek yazılanı
 * kaybettirmez). Okurken linkler, maddeler ve işaret kutuları biçimli görünür; metne tıklayınca o satırdan yazmaya
 * geçilir. Alttaki satıra yazıp Enter'a basınca başına bugünün tarihi eklenerek nota işlenir.
 */
export function NoteEditor({
  note,
  saved,
  onSave,
  onDelete,
  onBack,
}: {
  note: Note;
  /** Not daha önce kaydedildi mi (hiç yazılmamış boş yeni not kaydedilmez) */
  saved: boolean;
  onSave: (note: Note) => void;
  onDelete: (snapshot: Note, wasSaved: boolean) => void;
  /** Telefonda listeye dönüş */
  onBack: () => void;
}) {
  const [title, setTitle] = useState(note.title);
  const [content, setContent] = useState(note.content);
  const [editing, setEditing] = useState(false);
  // Yazmaya geçiş isteği (imleç konumu uygulanır); yazma kipi zaten açıkken de çalışsın diye sayaç
  const [focusTick, setFocusTick] = useState(0);
  const [line, setLine] = useState('');
  const autosave = useAutosave(800);

  // En güncel değerler (zamanlanmış kayıt ve doğrudan kayıtlar her zaman ikisini birlikte yazar)
  const latest = useRef({ title: note.title, content: note.content });
  // Son gönderilen kayıt: kendi kaydımızın geri gelen yankısı dışarıdan gelen değişiklik sanılmasın
  const sent = useRef<{ title: string; content: string } | null>(null);
  const noteRef = useRef(note);
  noteRef.current = note;
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const textRef = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null);

  const isNewEmpty = !saved && !note.title && !note.content;
  const showTextarea = editing || !content.trim();

  const write = (t: string, c: string, extra?: Partial<Note>) => {
    if (!savedRef.current && !t.trim() && !c.trim()) return;
    const finalTitle = t.trim() || UNTITLED;
    sent.current = { title: finalTitle, content: c };
    onSave({ ...noteRef.current, ...extra, title: finalTitle, content: c, updatedAt: Date.now() });
  };

  /** Yazarken: son değişiklikten kısa süre sonra kaydedilir */
  const change = (next: { title?: string; content?: string }) => {
    latest.current = { ...latest.current, ...next };
    if (next.title !== undefined) setTitle(next.title);
    if (next.content !== undefined) setContent(next.content);
    const { title: t, content: c } = latest.current;
    autosave.schedule(() => write(t, c));
  };

  /** Tek dokunuşluk değişiklikler (işaret kutusu, hızlı satır, sabitleme): hemen kaydedilir */
  const saveNow = (next: { title?: string; content?: string }, extra?: Partial<Note>) => {
    latest.current = { ...latest.current, ...next };
    if (next.title !== undefined) setTitle(next.title);
    if (next.content !== undefined) setContent(next.content);
    write(latest.current.title, latest.current.content, extra);
    autosave.markSaved();
  };

  // Başka cihazdan / sekmeden gelen değişiklik: yerelde bekleyen yazı yoksa alınır
  useEffect(() => {
    const s = sent.current;
    if (s && titleCase(s.title) === note.title && s.content === note.content) return;
    if (autosave.isPending()) return;
    latest.current = { title: note.title, content: note.content };
    setTitle(note.title);
    setContent(note.content);
  }, [note.title, note.content]); // eslint-disable-line react-hooks/exhaustive-deps

  // Metin kutusu içeriği kadar uzar (sayfa kayar, kutu kaymaz); yazmaya geçince imleç tıklanan satırın sonunda
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [content, showTextarea]);
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el || caret.current === null) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [focusTick]);

  const editAt = (lineIndex: number | null) => {
    const c = latest.current.content;
    const lines = c.split('\n');
    caret.current = lineIndex !== null && lineIndex < lines.length ? lines.slice(0, lineIndex + 1).join('\n').length : c.length;
    setEditing(true);
    setFocusTick((n) => n + 1);
  };

  const finishEditing = () => {
    autosave.flush();
    setEditing(false);
  };

  const addLine = () => {
    const text = line.trim();
    if (!text) return;
    saveNow({ content: appendDatedLine(latest.current.content, noteDateLabel(Date.now()), text) });
    setLine('');
  };

  const today = noteDateLabel(Date.now());
  const pinned = !!note.isPinned;

  return (
    <section className="card flex flex-col min-h-[20rem]">
      <header className="px-5 sm:px-8 pt-6 pb-4 flex items-start gap-3">
        <button type="button" onClick={onBack} aria-label="Notlara dön" className="btn-icon lg:hidden -ml-2"><ArrowLeft size={18} /></button>
        <div className="flex-1 min-w-0">
          <input
            value={title}
            onChange={(e) => change({ title: e.target.value })}
            onBlur={() => {
              autosave.flush();
              if (latest.current.title.trim()) setTitle(titleCase(latest.current.title.trim()));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                editAt(null);
              }
            }}
            autoFocus={isNewEmpty}
            placeholder="Başlık"
            aria-label="Not başlığı"
            maxLength={200}
            className="w-full bg-transparent text-xl font-semibold text-zinc-50 outline-none placeholder:text-zinc-600 min-h-0!"
          />
          <div className="mt-0.5 h-5">
            <SaveStatus status={autosave.status} savedAt={autosave.savedAt} idle={saved ? `Son düzenleme ${noteStamp(note.updatedAt)}` : 'Yazdıkların kendiliğinden kaydedilir'} />
          </div>
        </div>
        <div className="flex items-center shrink-0 -mr-2">
          <button
            type="button"
            aria-pressed={pinned}
            aria-label={pinned ? 'Sabitlemeyi kaldır' : 'Başa sabitle'}
            title={pinned ? 'Sabitlemeyi kaldır' : 'Başa sabitle'}
            disabled={!saved && !title.trim() && !content.trim()}
            onClick={() => saveNow({}, { isPinned: pinned ? undefined : true })}
            className={`btn-icon ${pinned ? 'text-blue-300!' : ''}`}
          >
            <Pin size={16} className={pinned ? 'fill-current' : ''} />
          </button>
          <button
            type="button"
            aria-label="Notu sil"
            title="Notu sil"
            onClick={() => {
              autosave.cancel();
              onDelete({ ...noteRef.current, title: latest.current.title.trim() || UNTITLED, content: latest.current.content }, savedRef.current);
            }}
            className="btn-icon hover:text-rose-300!"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </header>

      <div className="flex-1 px-5 sm:px-8 pb-8">
        <div className="max-w-[72ch]">
          {showTextarea ? (
            <>
              <textarea
                ref={textRef}
                value={content}
                onChange={(e) => change({ content: e.target.value })}
                onFocus={() => setEditing(true)}
                onBlur={() => {
                  // Pencere değişince (TradingView'a geçiş) yazma kipinde kalınır; yalnızca sayfa içinde başka yere geçince biter
                  if (!document.hasFocus()) return;
                  if (latest.current.content.trim()) finishEditing();
                  else autosave.flush();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' || ((e.ctrlKey || e.metaKey) && e.key === 'Enter')) {
                    e.preventDefault();
                    e.currentTarget.blur();
                    if (!document.hasFocus()) finishEditing();
                  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                    e.preventDefault();
                    autosave.flush();
                  }
                }}
                rows={6}
                placeholder={'Yazmaya başla…\n\n- madde   [ ] işaret kutusu   # başlık   linkler tıklanabilir olur'}
                aria-label="Not içeriği"
                className="w-full resize-none overflow-hidden bg-transparent text-base leading-7 text-zinc-100 placeholder:text-zinc-500 outline-none min-h-[10rem]"
              />
              {editing && content.trim() && (
                <p className="mt-1 text-label text-zinc-500 hidden sm:block">Esc ile bitir. Madde için -, işaret kutusu için [ ], başlık için #</p>
              )}
            </>
          ) : (
            <NoteBody content={content} onToggle={(i) => saveNow({ content: toggleCheckLine(latest.current.content, i) })} onEditAt={editAt} />
          )}

          {/* Bugüne satır: günlüğün bir sonraki satırı gibi; tarih kendiliğinden eklenir, notun tarih sırası korunur */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addLine();
            }}
            className="mt-6 flex items-center gap-4 border-t border-zinc-800 pt-3"
          >
            <span className="min-w-[4.5rem] shrink-0 text-sm font-medium tabular-nums text-blue-300">{today}</span>
            <input
              value={line}
              onChange={(e) => setLine(e.target.value)}
              placeholder="Bugüne satır ekle"
              aria-label={`${today} tarihli satır ekle`}
              enterKeyHint="done"
              maxLength={2000}
              className="flex-1 min-w-0 h-9 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 outline-none"
            />
            <button
              type="submit"
              aria-label="Satırı ekle"
              title="Ekle (Enter)"
              disabled={!line.trim()}
              className="btn-icon"
            >
              <CornerDownLeft size={16} />
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
