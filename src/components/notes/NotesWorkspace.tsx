import { useEffect, useMemo, useState } from 'react';
import { FileText, Pin, Plus, Search, X } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Note } from '../../types';
import { caseInsensitiveMatch } from '../../constants/constants';
import { notePreview, noteStamp } from '../../lib/noteText';
import { exportNotesToCSV, exportNotesToExcel } from '../../utils/exportTrades';
import { localDateKey } from '../../utils/math';
import { ExportMenu } from '../common/ExportMenu';
import { UndoBar } from '../common/UndoBar';
import { EmptyState } from '../ui/EmptyState';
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
  const groups = pinned.length && others.length ? [{ label: 'Sabitlenenler', list: pinned }, { label: 'Diğer Notlar', list: others }] : [{ label: '', list: filtered }];

  if (notes.length === 0 && !draftLive) {
    return (
      <div className="card">
        <EmptyState icon={<FileText size={22} />} title="Henüz Not Yok" action={<button type="button" onClick={create} className="btn-primary"><Plus size={17} /> Yeni Not</button>}>
          Konseptlerini, izleme listeni ya da günlük gözlemlerini yaz. Yazdıkların kendiliğinden kaydedilir.
        </EmptyState>
        <NoteUndoBar note={undo} onUndo={restore} onClose={() => setUndo(null)} />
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
        className={`w-full text-left rounded-xl px-4 py-3 cursor-pointer ${active ? 'bg-zinc-800' : 'hover:bg-zinc-800/50'}`}
      >
        <span className="flex items-baseline gap-2 min-w-0">
          <span className={`text-sm font-medium truncate ${isDraft ? 'text-zinc-400' : 'text-zinc-100'}`}>{isDraft ? 'Yeni Not' : n.title || 'İsimsiz Not'}</span>
          {n.isPinned && <Pin size={12} className="self-center text-blue-300 fill-current shrink-0" aria-label="Sabitli" />}
          {!isDraft && <span className="ml-auto pl-2 text-label text-zinc-500 tabular-nums shrink-0">{noteStamp(n.updatedAt)}</span>}
        </span>
        <span className="block mt-0.5 text-label text-zinc-500 truncate">{isDraft ? 'Yazmaya başla' : notePreview(n.content) || 'Boş Not'}</span>
      </button>
    );
  };

  return (
    <div className="grid gap-4 sm:gap-5 lg:grid-cols-[20rem_minmax(0,1fr)] items-start">
      {/* Liste */}
      <aside
        aria-label="Not Listesi"
        className={`${mobileOpen ? 'hidden' : 'flex'} lg:flex flex-col card overflow-hidden lg:sticky lg:top-[calc(var(--nav-h,52px)+1rem)] lg:max-h-[calc(100dvh-var(--nav-h,52px)-2rem)]`}
      >
        <div className="p-3 flex items-center gap-1 border-b border-zinc-800">
          <div className="relative flex-1 min-w-0">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Notlarda Ara" aria-label="Notlarda Ara" className="field h-10 pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden" />
            {query && (
              <button type="button" aria-label="Aramayı Temizle" onClick={() => setQuery('')} className="btn-icon w-7 h-7 rounded-md absolute right-1.5 top-1/2 -translate-y-1/2"><X size={14} /></button>
            )}
          </div>
          <ExportMenu
            label="Notları Dışa Aktar"
            summary={query.trim() ? `Aramaya uyan ${filtered.length} not` : `${filtered.length} not`}
            onExport={exportList}
            disabled={!filtered.length}
          />
          <button type="button" onClick={create} aria-label="Yeni Not" title="Yeni Not" className="btn-primary w-10 px-0 shrink-0"><Plus size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto custom-scrollbar p-2">
          {draftLive && item(draftLive, true)}
          {filtered.length === 0 ? (
            <p className="px-4 py-6 text-sm text-zinc-500">“{query.trim()}” ile eşleşen not yok.</p>
          ) : (
            groups.map((g) => (
              <div key={g.label || 'all'} className="space-y-0.5">
                {g.label && <p className="px-4 pt-3 pb-1 text-label text-zinc-500">{g.label}</p>}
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

      <NoteUndoBar note={undo} onUndo={restore} onClose={() => setUndo(null)} />
    </div>
  );
}

/** Silinen not için kısa süreli geri alma çubuğu (işlemlerle aynı çubuk) */
function NoteUndoBar({ note, onUndo, onClose }: { note: Note | null; onUndo: () => void; onClose: () => void }) {
  return (
    <UndoBar open={!!note} token={note?.id} onUndo={onUndo} onClose={onClose}>
      <span className="font-semibold text-zinc-100">{note?.title || 'Not'}</span> silindi
    </UndoBar>
  );
}
