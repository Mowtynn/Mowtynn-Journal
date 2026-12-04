import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { FileText, Pin, Plus, Search, Undo2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Note } from '../../types';
import { caseInsensitiveMatch } from '../../constants/constants';
import { notePreview, noteStamp } from '../../lib/noteText';
import { exportNotesToCSV, exportNotesToExcel } from '../../utils/exportTrades';
import { localDateKey } from '../../utils/math';
import { POPOVER_UP } from '../../lib/motion';
import { ExportMenu } from '../common/ExportMenu';
import { NoteEditor } from './NoteEditor';

const SELECTED_KEY = 'tj.notes.selected';
const loadSelected = (): string | null => {
  try {
    return localStorage.getItem(SELECTED_KEY);
  } catch {
    return null;
  }
};

const byPinnedThenRecent = (a: Note, b: Note) => Number(!!b.isPinned) - Number(!!a.isPinned) || b.updatedAt - a.updatedAt;

/**
 * Notlar: masaüstünde solda liste, sağda açık not (geri dönmeden nottan nota geçilir); telefonda liste → not.
 * Son açılan not hatırlanır. Silinen not birkaç saniye "Geri al" ile geri getirilebilir.
 */
export function NotesWorkspace({
  notes,
  onSaveNote,
  onDeleteNote,
}: {
  notes: Note[];
  onSaveNote: (note: Note, options?: { silent?: boolean }) => void;
  onDeleteNote: (id: string, options?: { silent?: boolean }) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(loadSelected);
  // Henüz kaydedilmemiş yeni not (yazılınca kaydedilir ve listeye girer; boş bırakılırsa iz bırakmaz)
  const [draft, setDraft] = useState<Note | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [undo, setUndo] = useState<Note | null>(null);

  const savedIds = useMemo(() => new Set(notes.map((n) => n.id)), [notes]);
  const sorted = useMemo(() => [...notes].sort(byPinnedThenRecent), [notes]);
  const filtered = useMemo(
    () => (query.trim() ? sorted.filter((n) => caseInsensitiveMatch(n.title, query) || caseInsensitiveMatch(n.content, query)) : sorted),
    [sorted, query],
  );
  const draftLive = draft && !savedIds.has(draft.id) ? draft : null;
  const current = (selectedId && (notes.find((n) => n.id === selectedId) || (draftLive?.id === selectedId ? draftLive : null))) || null;
  // Masaüstünde her zaman bir not açık: seçili yoksa listenin ilki
  const shown = current ?? sorted[0] ?? null;

  useEffect(() => {
    if (draft && savedIds.has(draft.id)) setDraft(null);
  }, [draft, savedIds]);
  useEffect(() => {
    try {
      if (selectedId) localStorage.setItem(SELECTED_KEY, selectedId);
    } catch {
      /* depolama kapalı */
    }
  }, [selectedId]);
  useEffect(() => {
    if (!undo) return;
    const t = window.setTimeout(() => setUndo(null), 7000);
    return () => window.clearTimeout(t);
  }, [undo]);

  const open = (id: string) => {
    if (draftLive && draftLive.id !== id) setDraft(null);
    setSelectedId(id);
    setMobileOpen(true);
  };

  const create = () => {
    const now = Date.now();
    const n: Note = { id: `note-${now}-${Math.random().toString(36).slice(2, 6)}`, title: '', content: '', createdAt: now, updatedAt: now };
    setDraft(n);
    setSelectedId(n.id);
    setMobileOpen(true);
    setQuery('');
  };

  const remove = (snapshot: Note, wasSaved: boolean) => {
    const rest = sorted.filter((n) => n.id !== snapshot.id);
    const idx = sorted.findIndex((n) => n.id === snapshot.id);
    setSelectedId(rest[Math.min(Math.max(idx, 0), rest.length - 1)]?.id ?? null);
    if (draft?.id === snapshot.id) setDraft(null);
    setMobileOpen(false);
    if (!wasSaved) return;
    onDeleteNote(snapshot.id, { silent: true });
    setUndo(snapshot);
  };

  const restore = () => {
    if (!undo) return;
    onSaveNote({ ...undo, updatedAt: Date.now() }, { silent: true });
    setSelectedId(undo.id);
    setUndo(null);
  };

  const exportList = (kind: 'excel' | 'csv') => {
    const list = filtered;
    if (!list.length) return;
    const name = `Notlar_${localDateKey()}_[${list.length}_not]`;
    try {
      if (kind === 'excel') {
        void toast.promise(exportNotesToExcel(list, name), {
          loading: 'Excel hazırlanıyor…',
          success: `Excel dosyası indirildi (${list.length} not).`,
          error: (e) => e?.message || 'Excel dosyası oluşturulamadı.',
        });
      } else {
        exportNotesToCSV(list, name);
        toast.success(`CSV dosyası indirildi (${list.length} not).`);
      }
    } catch (e: any) {
      toast.error(e?.message || 'Dosya oluşturulamadı.');
    }
  };

  const pinned = filtered.filter((n) => n.isPinned);
  const others = filtered.filter((n) => !n.isPinned);
  const groups = pinned.length && others.length ? [{ label: 'Sabitlenenler', list: pinned }, { label: 'Diğer notlar', list: others }] : [{ label: '', list: filtered }];

  if (notes.length === 0 && !draftLive) {
    return (
      <div className="rounded-2xl border border-zinc-800/80 bg-zinc-950/60 shadow-sm px-6 py-14 flex flex-col items-center text-center">
        <div className="w-11 h-11 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 flex items-center justify-center mb-4">
          <FileText size={20} />
        </div>
        <h3 className="text-sm font-bold text-zinc-100">Henüz not yok</h3>
        <p className="mt-1.5 text-xs text-zinc-400 max-w-sm leading-relaxed">
          Konseptlerini, izleme listeni ya da günlük gözlemlerini yaz. Yazdıkların kendiliğinden kaydedilir; tarihli satırlar tek adımda eklenir.
        </p>
        <button
          type="button"
          onClick={create}
          className="mt-5 h-9 px-4 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-ui"
        >
          <Plus size={14} /> Yeni not
        </button>
        <UndoBar note={undo} onUndo={restore} onClose={() => setUndo(null)} />
      </div>
    );
  }

  const item = (n: Note, isDraft = false) => {
    const active = shown?.id === n.id;
    return (
      <button
        key={n.id}
        type="button"
        onClick={() => open(n.id)}
        aria-current={active ? 'true' : undefined}
        className={`w-full text-left rounded-xl px-3 py-2.5 border transition-colors cursor-pointer ${
          active ? 'bg-blue-500/10 border-blue-500/30' : 'border-transparent hover:bg-zinc-900/80'
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          {n.isPinned && <Pin size={11} className="text-blue-400 fill-current shrink-0" aria-label="Sabitli" />}
          <span className={`text-sm font-semibold truncate ${isDraft ? 'text-zinc-400 italic' : 'text-zinc-100'}`}>{isDraft ? 'Yeni not' : n.title || 'İsimsiz Not'}</span>
          {!isDraft && <span className="ml-auto pl-2 text-label text-zinc-500 tabular-nums shrink-0">{noteStamp(n.updatedAt)}</span>}
        </span>
        <span className="block mt-0.5 text-xs text-zinc-500 truncate">{isDraft ? 'Yazmaya başla' : notePreview(n.content) || 'Boş not'}</span>
      </button>
    );
  };

  return (
    <div className="grid gap-3 lg:grid-cols-[18.5rem_minmax(0,1fr)] items-start">
      {/* Liste */}
      <aside
        aria-label="Not listesi"
        className={`${mobileOpen ? 'hidden' : 'flex'} lg:flex flex-col rounded-2xl border border-zinc-800/80 bg-zinc-950/60 shadow-sm overflow-hidden lg:sticky lg:top-[calc(var(--nav-h,52px)+0.75rem)] lg:max-h-[calc(100dvh-var(--nav-h,52px)-1.5rem)]`}
      >
        <div className="p-2.5 flex items-center gap-2 border-b border-zinc-800/60">
          <div className="relative flex-1 min-w-0">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Notlarda ara"
              aria-label="Notlarda ara"
              className="w-full h-8 bg-zinc-900 border border-zinc-800 focus:border-zinc-600 rounded-xl pl-8 pr-7 text-xs text-zinc-200 placeholder:text-zinc-500 outline-none transition-colors [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button type="button" aria-label="Aramayı temizle" onClick={() => setQuery('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-zinc-500 hover:text-zinc-200 cursor-pointer">
                <X size={12} />
              </button>
            )}
          </div>
          <ExportMenu
            label="Notları dışa aktar"
            summary={query.trim() ? `Aramaya uyan ${filtered.length} not` : `${filtered.length} not`}
            onExport={exportList}
            disabled={!filtered.length}
          />
          <button
            type="button"
            onClick={create}
            aria-label="Yeni not"
            title="Yeni not"
            className="h-8 px-2.5 rounded-xl bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-200 text-xs font-bold flex items-center gap-1 cursor-pointer transition-ui shrink-0"
          >
            <Plus size={14} />
            <span className="max-[420px]:hidden">Yeni</span>
          </button>
        </div>
        <div className="flex-1 overflow-y-auto custom-scrollbar p-1.5">
          {draftLive && item(draftLive, true)}
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-zinc-500">“{query.trim()}” ile eşleşen not yok.</p>
          ) : (
            groups.map((g) => (
              <div key={g.label || 'all'} className="space-y-0.5">
                {g.label && <p className="heading-3 px-3 pt-2.5 pb-1">{g.label}</p>}
                {g.list.map((n) => item(n))}
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Açık not */}
      <div className={`${mobileOpen ? 'block' : 'hidden'} lg:block min-w-0`}>
        {shown && (
          <NoteEditor
            key={shown.id}
            note={shown}
            saved={savedIds.has(shown.id)}
            onSave={(n) => onSaveNote(n, { silent: true })}
            onDelete={remove}
            onBack={() => setMobileOpen(false)}
          />
        )}
      </div>

      <UndoBar note={undo} onUndo={restore} onClose={() => setUndo(null)} />
    </div>
  );
}

/** Silinen not için kısa süreli geri alma çubuğu */
function UndoBar({ note, onUndo, onClose }: { note: Note | null; onUndo: () => void; onClose: () => void }) {
  return (
    <AnimatePresence>
      {note && (
        <motion.div
          key="note-undo"
          {...POPOVER_UP}
          role="status"
          className="fixed z-[60] left-1/2 -translate-x-1/2 bottom-[max(16px,env(safe-area-inset-bottom))] flex items-center gap-3 rounded-xl border border-zinc-700/80 bg-zinc-900 shadow-2xl pl-3.5 pr-1.5 py-1.5 max-w-[calc(100vw-24px)]"
        >
          <span className="text-xs text-zinc-300 truncate">
            <span className="font-semibold text-zinc-100">{note.title || 'Not'}</span> silindi
          </span>
          <button
            type="button"
            onClick={onUndo}
            className="h-8 px-3 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Undo2 size={13} /> Geri al
          </button>
          <button type="button" aria-label="Kapat" onClick={onClose} className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-200 cursor-pointer shrink-0">
            <X size={13} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
