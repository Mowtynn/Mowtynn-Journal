import { EASE, SPRING, MODAL_BACKDROP, MODAL_PANEL, POPOVER, PANE } from '../lib/motion';
import { smartUpper } from '../constants/constants';
import { nyWallDate } from '../lib/tradingTime';
import React, { useState, memo, useMemo, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Plus, 
  Trash2, 
  Edit3, 
  FileText, 
  ArrowLeft, 
  Calendar, 
  Save, 
  Pin, 
  X, 
  Search,
  Download,
  FileSpreadsheet,
  Layers,
  CalendarRange
} from 'lucide-react';
import toast from 'react-hot-toast';
import { JournalEntry, Note, Trade } from '../types';
import { caseInsensitiveMatch } from '../constants/constants';
import { exportNotesToExcel, exportNotesToCSV, exportWeeklyToExcel, exportWeeklyToCSV } from '../utils/exportTrades';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { localDateKey } from '../utils/math';
import { WeeklyReview } from './journal/WeeklyReview';
import { currentWeekStart, isAnswered, isWeeklyEntry, weekLabel, weeklyEntryScope } from '../lib/weeklyReview';

interface NotesViewProps {
  notes: Note[];
  onSaveNote: (note: Note, options?: { silent?: boolean }) => void;
  onDeleteNote: (id: string) => void;
  /** Haftalık değerlendirme: üst çubuktaki hesap kapsamının işlemleri ve kayıtları (her kapsamın değerlendirmesi ayrı) */
  trades?: Trade[];
  weeklyEntries?: JournalEntry[];
  weeklyScope?: string;
  weeklyScopeName?: string;
  onSaveWeekly?: (entry: JournalEntry) => void;
  /** Ana paneldeki hatırlatmadan: bu haftanın değerlendirmesini aç (nonce her istekte değişir) */
  weeklyRequest?: { week: string; nonce: number } | null;
  /** Bu haftanın değerlendirmesi bekliyorsa alt menüde işaret */
  weeklyDue?: boolean;
}

const NOTE_SECTIONS = [
  { id: 'notes', label: 'Notlar', short: 'Notlar', icon: FileText },
  { id: 'weekly', label: 'Haftalık Değerlendirme', short: 'Haftalık', icon: CalendarRange },
] as const;
type NoteSection = (typeof NOTE_SECTIONS)[number]['id'];
const SECTION_KEY = 'tj.notes.section';
const loadSection = (): NoteSection => {
  try {
    return localStorage.getItem(SECTION_KEY) === 'weekly' ? 'weekly' : 'notes';
  } catch {
    return 'notes';
  }
};

/** "23–29 Kas 2026" → bu yılın haftalarında yıl yazılmaz: "23–29 Kas" */
const shortWeekLabel = (weekStart: string) => {
  const label = weekLabel(weekStart);
  const year = ` ${new Date().getFullYear()}`;
  return label.endsWith(year) ? label.slice(0, -year.length) : label;
};

// Not ekranları (liste / okuma / düzenleme) arası geçiş: eski ekran önce yumuşakça çıkar, yenisi hafif yükselerek girer.
const noteViewMotion = PANE;

const NotesView = memo(function NotesView({
  notes,
  onSaveNote,
  onDeleteNote,
  trades = [],
  weeklyEntries = [],
  weeklyScope = '',
  weeklyScopeName = 'Tüm hesaplar',
  onSaveWeekly,
  weeklyRequest,
  weeklyDue = false,
}: NotesViewProps) {
  const [section, setSectionState] = useState<NoteSection>(loadSection);
  const setSection = (next: NoteSection) => {
    setSectionState(next);
    try {
      localStorage.setItem(SECTION_KEY, next);
    } catch {
      /* depolama kapalı olabilir */
    }
  };
  // Haftalık bölümde açık hafta (NY Pazartesi'si)
  const [weeklyWeek, setWeeklyWeek] = useState<string>(() => currentWeekStart());
  React.useEffect(() => {
    if (!weeklyRequest) return;
    setSection('weekly');
    setWeeklyWeek(weeklyRequest.week);
  }, [weeklyRequest?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  // Başka bir hesap kapsamının değerlendirmesi bu kapsamda gösterilmez
  const scopedWeekly = useMemo(
    () => weeklyEntries.filter((e) => isWeeklyEntry(e) && weeklyEntryScope(e) === weeklyScope),
    [weeklyEntries, weeklyScope],
  );

  const [activeNote, setActiveNote] = useState<Note | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'PINNED'>('ALL');
  const [noteToDelete, setNoteToDelete] = useState<Note | null>(null);
  useBodyScrollLock(!!noteToDelete);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [exportFormatTab, setExportFormatTab] = useState<'excel' | 'csv'>('excel');
  const exportRef = React.useRef<HTMLDivElement>(null);
  const filterWrapRef = useRef<HTMLDivElement>(null);
  const allBtnRef = useRef<HTMLButtonElement>(null);
  const pinnedBtnRef = useRef<HTMLButtonElement>(null);
  const [filterIndicator, setFilterIndicator] = useState<{ left: number; width: number } | null>(null);

  // "Tümü / Sabitlenenler" göstergesi: layoutId yerine ölçülen konumla (ekran değişiminde alttan kayma hatası olmaz)
  useLayoutEffect(() => {
    const btn = activeFilter === 'ALL' ? allBtnRef.current : pinnedBtnRef.current;
    if (!btn) return;
    const left = btn.offsetLeft, width = btn.offsetWidth;
    setFilterIndicator(prev => (prev && prev.left === left && prev.width === width ? prev : { left, width }));
  });

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(event.target as Node)) {
        setIsExportOpen(false);
      }
    };
    if (isExportOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isExportOpen]);

  React.useEffect(() => {
    if (activeNote) {
      const updated = notes.find(n => n.id === activeNote.id);
      if (updated) {
        setActiveNote(updated);
      }
    }
  }, [notes]);

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isEditing) {
          setIsEditing(false);
        } else if (activeNote) {
          setActiveNote(null);
        }
      }
    };
    if (isEditing || activeNote) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isEditing, activeNote]);

  const filteredNotes = useMemo(() => {
    let result = notes;
    if (activeFilter === 'PINNED') {
      result = result.filter(n => n.isPinned);
    }
    if (searchTerm.trim()) {
      result = result.filter(n => 
        caseInsensitiveMatch(n.title, searchTerm) || 
        caseInsensitiveMatch(n.content, searchTerm)
      );
    }
    // Sort pinned notes first, then by updatedAt
    return [...result].sort((a, b) => {
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;
      return b.updatedAt - a.updatedAt;
    });
  }, [notes, searchTerm, activeFilter]);

  const pinnedCount = useMemo(() => notes.filter(n => n.isPinned).length, [notes]);

  const handleTogglePin = (note: Note, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const nextPinned = !note.isPinned;
    onSaveNote({ ...note, isPinned: nextPinned, updatedAt: Date.now() }, { silent: true });
    toast.success(nextPinned ? "Not başa sabitlendi." : "Not sabitlemesi kaldırıldı.");
  };

  const handleAddNew = () => {
    setActiveNote(null);
    setEditTitle('');
    setEditContent('');
    setIsEditing(true);
  };

  const executeSave = () => {
    if (!editTitle.trim() && !editContent.trim()) {
      setIsEditing(false);
      return;
    }

    const noteId = activeNote ? activeNote.id : '';
    const now = Date.now();
    
    const newNote: Note = {
      id: noteId,
      title: editTitle.trim() || 'İsimsiz Not',
      content: editContent,
      createdAt: activeNote ? activeNote.createdAt : now,
      updatedAt: now,
      isPinned: activeNote ? activeNote.isPinned : false,
    };

    onSaveNote(newNote);
    setIsEditing(false);
    setActiveNote(null);
  };

  const executeDelete = (id: string, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    onDeleteNote(id);
    if (activeNote?.id === id) {
      setActiveNote(null);
      setIsEditing(false);
    }
  };

  const handleOpenNote = (note: Note) => {
    setActiveNote(note);
    setEditTitle(note.title || '');
    setEditContent(note.content || '');
    setIsEditing(false);
  };

  const formatDateStr = (ms: number) => {
    return nyWallDate(ms).toLocaleDateString('tr-TR', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  return (
    <div className="w-full max-w-6xl mx-auto space-y-3">
      {/* Notlar alt menüsü: Detaylı Analiz'deki alt menüyle aynı görünüm (kayan gösterge, ok tuşları) */}
      <div
        role="tablist"
        aria-label="Notlar bölümleri"
        className="grid grid-cols-2 gap-1 bg-zinc-900/90 border border-zinc-800/80 p-1 rounded-2xl shadow-sm"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
          const els = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
          const idx = els.findIndex((el) => el === document.activeElement);
          if (idx < 0) return;
          e.preventDefault();
          const next = e.key === 'Home' ? 0 : e.key === 'End' ? els.length - 1 : (idx + (e.key === 'ArrowRight' ? 1 : -1) + els.length) % els.length;
          els[next].focus();
          els[next].click();
        }}
      >
        {NOTE_SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const active = section === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => setSection(sec.id)}
              className={`relative min-w-0 px-2 py-2 text-xs font-bold rounded-xl transition-ui duration-150 cursor-pointer select-none ${
                active ? 'text-blue-400' : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
              }`}
            >
              {active && (
                <motion.div
                  layoutId="activeNotesSectionIndicator"
                  className="absolute inset-0 bg-blue-500/15 rounded-xl border border-blue-500/30 shadow-xs"
                  transition={SPRING.indicator}
                />
              )}
              <span className="relative z-10 flex items-center justify-center gap-1.5 min-w-0">
                <Icon size={14} className={`shrink-0 ${active ? 'text-blue-400' : 'text-zinc-500'}`} />
                <span className="truncate sm:hidden">{sec.short}</span>
                <span className="truncate hidden sm:inline">{sec.label}</span>
                {sec.id === 'weekly' && weeklyDue && (
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0" title="Bu haftanın değerlendirmesi bekliyor" aria-label="bekliyor" />
                )}
              </span>
            </button>
          );
        })}
      </div>

      {section === 'weekly' ? (
        <div key="weekly-section" className="pane-content-in">
          <WeeklySection
            trades={trades}
            entries={scopedWeekly}
            scope={weeklyScope}
            scopeName={weeklyScopeName}
            week={weeklyWeek}
            onChangeWeek={setWeeklyWeek}
            onSave={(e) => onSaveWeekly?.(e)}
          />
        </div>
      ) : (
      <AnimatePresence mode="wait" initial={false}>
        {isEditing ? (
          // EDIT / CREATE MODE
          <motion.div 
            key="note-edit"
            variants={noteViewMotion}
            initial="initial"
            animate="animate"
            exit="exit"
            className="w-full flex flex-col space-y-4"
          >
            <div className="bg-zinc-950/60 border border-zinc-800/80  rounded-2xl p-4 sm:p-5 relative overflow-hidden shadow-sm">
              <div className="flex items-center gap-3">
                <button aria-label="Geri" 
                  onClick={() => setIsEditing(false)}
                  className="p-2 bg-zinc-900 border border-zinc-800 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 transition-ui cursor-pointer shrink-0"
                >
                  <ArrowLeft size={16} />
                </button>
                <div className="flex-1 min-w-0">
                  <input 
                    type="text" 
                    placeholder="Not Başlığı (Örn: Fair Value Gap Stratejisi)"
                    className="w-full bg-transparent text-base sm:text-lg font-bold text-zinc-100 outline-none placeholder:text-zinc-600 font-sans tracking-tight"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    autoFocus={!activeNote}
                  />
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {activeNote && (
                    <button aria-label="Sil"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setNoteToDelete(activeNote);
                      }}
                      className="p-2 text-rose-400 bg-rose-500/10 rounded-xl hover:bg-rose-500/20 border border-rose-500/20 transition-ui cursor-pointer"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                  <button 
                    onClick={executeSave}
                    disabled={!editTitle.trim() && !editContent.trim()}
                    className="flex items-center gap-2 bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 px-4 py-2 rounded-xl text-xs font-bold font-sans uppercase tracking-wider transition-ui cursor-pointer shadow-xs border border-blue-500/30 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Save size={14} />
                    Kaydet
                  </button>
                </div>
              </div>
            </div>

            <div className="relative rounded-2xl border border-zinc-800/80 bg-zinc-950/60 overflow-hidden focus-within:border-zinc-700 transition-ui flex flex-col min-h-[460px] shadow-sm">
              <textarea
                placeholder="Konsept detayları, grafik analizleri, kurallar veya strateji notlarını buraya yazabilirsin..."
                className="w-full flex-1 bg-transparent text-zinc-200 p-5 outline-none resize-none placeholder:text-zinc-600 leading-relaxed font-sans text-sm min-h-[380px]"
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
              />
              <div className="p-3 px-5 text-label text-zinc-500 font-sans font-bold tracking-wider uppercase bg-zinc-900/50 border-t border-zinc-800/80 flex items-center justify-between">
                <span>{editContent.length} karakter • {editContent.trim() ? editContent.trim().split(/\s+/).length : 0} kelime</span>
                <span>{activeNote ? `Son Güncelleme: ${formatDateStr(activeNote.updatedAt)}` : 'Yeni Not'}</span>
              </div>
            </div>
          </motion.div>
        ) : activeNote ? (
          // READ / DETAIL MODE
          <motion.div 
            key="note-read"
            variants={noteViewMotion}
            initial="initial"
            animate="animate"
            exit="exit"
            className="w-full flex flex-col space-y-4"
          >
            <div className="bg-zinc-950/60 border border-zinc-800/80  rounded-2xl p-4 sm:p-5 relative overflow-hidden shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <button aria-label="Geri" 
                    onClick={() => setActiveNote(null)}
                    className="p-2 bg-zinc-900 border border-zinc-800 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 transition-ui cursor-pointer shrink-0"
                  >
                    <ArrowLeft size={16} />
                  </button>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-base sm:text-lg font-bold text-zinc-100 tracking-tight truncate font-sans">
                        {activeNote.title}
                      </h2>
                      {activeNote.isPinned && (
                        <span className="whitespace-nowrap px-2 py-0.5 rounded-full text-label font-sans font-bold toggle-item-brand border border-blue-500/30 flex items-center gap-1 shrink-0">
                          <Pin size={10} className="fill-current" />
                          SABİTLENDİ
                        </span>
                      )}
                    </div>
                    <p className="text-label text-zinc-400 font-sans mt-0.5 flex items-center gap-1.5">
                      <Calendar size={11} className="text-zinc-500" />
                      Son Güncelleme: {formatDateStr(activeNote.updatedAt)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button aria-label="Sabitle" 
                    onClick={(e) => handleTogglePin(activeNote, e)}
                    className={`p-2 rounded-xl transition-ui cursor-pointer border ${
                      activeNote.isPinned 
                        ? 'text-blue-400 bg-blue-500/15 border-blue-500/30' 
                        : 'text-zinc-400 hover:text-zinc-200 bg-zinc-900 border-zinc-800 hover:bg-zinc-800'
                    }`}
                  >
                    <Pin size={15} className={activeNote.isPinned ? "fill-current" : ""} />
                  </button>
                  <button aria-label="Sil" 
                    onClick={() => {
                      setNoteToDelete(activeNote);
                    }}
                    className="p-2 text-rose-400 bg-rose-500/10 rounded-xl hover:bg-rose-500/20 border border-rose-500/20 transition-ui cursor-pointer"
                  >
                    <Trash2 size={15} />
                  </button>
                  <button 
                    onClick={() => setIsEditing(true)}
                    className="flex items-center gap-2 bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 px-4 py-2 rounded-xl text-xs font-bold font-sans uppercase tracking-wider transition-ui cursor-pointer shadow-xs border border-blue-500/30"
                  >
                    <Edit3 size={14} />
                    Düzenle
                  </button>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-zinc-800/80 bg-zinc-950/60 p-5 min-h-[460px] overflow-y-auto shadow-sm">
              <div className="text-zinc-200 text-sm sm:text-base leading-relaxed whitespace-pre-wrap font-sans break-words select-text">
                {activeNote.content || <span className="italic text-zinc-500">Bu notta henüz bir içerik bulunmuyor.</span>}
              </div>
            </div>
          </motion.div>
        ) : (
          // LIST / GRID MODE
          <motion.div 
            key="note-list"
            variants={noteViewMotion}
            initial="initial"
            animate="animate"
            exit="exit"
            className="w-full space-y-4"
          >
            {/* Header bar */}
            <div className="bg-zinc-950/60 border border-zinc-800/80 rounded-2xl p-4 sm:p-5 relative z-20 shadow-sm">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center shrink-0">
                    <FileText size={18} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-bold uppercase tracking-wide text-zinc-100">
                        Konsept & Notlar
                      </h2>
                      <span className="whitespace-nowrap px-2 py-0.5 rounded-md text-label font-sans font-bold toggle-item-brand border border-blue-500/20">
                        {notes.length} NOT
                      </span>
                    </div>
                    <p className="text-label text-zinc-400 mt-0.5 font-sans">
                      Kişisel analizler, işlem konseptleri ve strateji kayıtları.
                    </p>
                  </div>
                </div>
                
                <div className="flex flex-wrap items-center gap-2.5">
                  {/* FILTER PILLS */}
                  <div ref={filterWrapRef} className="flex items-center bg-zinc-900 border border-zinc-800 rounded-xl p-0.5 relative">
                    {filterIndicator && (
                      <motion.div
                        aria-hidden
                        initial={false}
                        animate={{ left: filterIndicator.left, width: filterIndicator.width }}
                        transition={SPRING.indicator}
                        className={`absolute top-0.5 bottom-0.5 rounded-lg shadow-xs border pointer-events-none ${
                          activeFilter === 'ALL' ? 'bg-zinc-800 border-transparent' : 'bg-blue-500/20 border-blue-500/30'
                        }`}
                        style={{ transition: 'background-color 200ms, border-color 200ms' }}
                      />
                    )}
                    <button
                      ref={allBtnRef}
                      type="button"
                      onClick={() => setActiveFilter('ALL')}
                      className={`relative px-3 py-1 text-label font-sans font-bold uppercase rounded-lg transition-colors cursor-pointer select-none ${
                        activeFilter === 'ALL'
                          ? 'text-zinc-100'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <span className="relative z-10">Tümü ({notes.length})</span>
                    </button>
                    <button
                      ref={pinnedBtnRef}
                      type="button"
                      onClick={() => setActiveFilter('PINNED')}
                      className={`relative px-3 py-1 text-label font-sans font-bold uppercase rounded-lg transition-colors cursor-pointer flex items-center gap-1 select-none ${
                        activeFilter === 'PINNED'
                          ? 'text-blue-300'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <span className="relative z-10 flex items-center gap-1">
                        <Pin size={10} className={activeFilter === 'PINNED' ? 'fill-current' : ''} />
                        Sabitlenenler ({pinnedCount})
                      </span>
                    </button>
                  </div>

                  {/* SEARCH INPUT */}
                  <div className="relative w-full sm:w-56">
                    <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                    <input
                      type="text"
                      placeholder="Notlarda ara..."
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="w-full h-8 bg-zinc-900 border border-zinc-800 focus:border-zinc-700 rounded-xl pl-7 pr-7 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none transition font-sans"
                    />
                    {searchTerm && (
                      <button aria-label="Kapat" 
                        onClick={() => setSearchTerm('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300 cursor-pointer"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>

                  {/* EXPORT DROP-DOWN FOR NOTES */}
                  <div className="relative" ref={exportRef}>
                    <button
                      type="button"
                      onClick={() => setIsExportOpen(!isExportOpen)}
                      className={`h-8 w-8 rounded-xl border flex items-center justify-center transition-ui cursor-pointer ${
                        isExportOpen
                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                          : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
                      }`}
                      aria-label="Notları Dışa Aktar (Excel / CSV)"
                    >
                      <Download size={13} />
                    </button>

                    <AnimatePresence>
                      {isExportOpen && (
                        <motion.div
                          key="notes-export-dropdown"
                          {...POPOVER}
                          className="origin-top-right absolute top-10 right-0 z-50 w-[270px] bg-zinc-900 border border-zinc-700/80 rounded-2xl shadow-2xl p-2 overflow-hidden"
                        >
                          {/* Format Tabs */}
                          <div className="flex items-center gap-1 p-1 bg-zinc-950 rounded-xl border border-zinc-800/80 mb-2">
                            <button
                              type="button"
                              onClick={() => setExportFormatTab('excel')}
                              className={`flex-1 py-1 text-label font-bold rounded-lg transition-ui flex items-center justify-center gap-1.5 cursor-pointer border ${
                                exportFormatTab === 'excel'
                                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-xs'
                                  : 'text-zinc-400 hover:text-zinc-200 border-transparent hover:bg-zinc-800/40'
                              }`}
                            >
                              <FileSpreadsheet size={11} className={exportFormatTab === 'excel' ? 'text-emerald-400' : 'text-zinc-500'} />
                              <span>EXCEL</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setExportFormatTab('csv')}
                              className={`flex-1 py-1 text-label font-bold rounded-lg transition-ui flex items-center justify-center gap-1.5 cursor-pointer border ${
                                exportFormatTab === 'csv'
                                  ? 'bg-blue-500/20 text-blue-300 border-blue-500/40 shadow-xs'
                                  : 'text-zinc-400 hover:text-zinc-200 border-transparent hover:bg-zinc-800/40'
                              }`}
                            >
                              <FileText size={11} className={exportFormatTab === 'csv' ? 'text-blue-400' : 'text-zinc-500'} />
                              <span>CSV</span>
                            </button>
                          </div>

                          <div className="px-2 py-1 text-label font-black tracking-widest text-zinc-500 uppercase border-b border-zinc-800/60 mb-1 flex items-center justify-between">
                            <span>{exportFormatTab === 'excel' ? 'EXCEL (.XLSX) DIŞA AKTAR' : 'CSV (.CSV) İNDİR'}</span>
                            <span className="text-zinc-500 font-sans text-label font-normal">
                              {exportFormatTab === 'excel' ? 'Tüm Detaylar' : 'UTF-8 BOM'}
                            </span>
                          </div>

                          <div className="space-y-1">
                            <button
                              type="button"
                              onClick={() => {
                                try {
                                  const dateStr = localDateKey();
                                  const targetList = filteredNotes;
                                  if (targetList.length === 0) {
                                    toast.error('Dışa aktarılacak not bulunamadı.');
                                    return;
                                  }
                                  if (exportFormatTab === 'excel') {
                                    void toast.promise(exportNotesToExcel(targetList, `Notlar_Filtrelenmis_${dateStr}_[${targetList.length}_not]`), {
                                      loading: 'Excel hazırlanıyor…',
                                      success: `Excel tablosu (.xlsx) indirildi (${targetList.length} not).`,
                                      error: (e) => e?.message || 'Excel dosyası oluşturulamadı.',
                                    });
                                  } else {
                                    exportNotesToCSV(targetList, `Notlar_Filtrelenmis_${dateStr}_[${targetList.length}_not]`);
                                    toast.success(`CSV dosyası (.csv) indirildi (${targetList.length} not).`);
                                  }
                                  setIsExportOpen(false);
                                } catch (e: any) {
                                  toast.error(e?.message || 'Hata oluştu.');
                                }
                              }}
                              className="w-full px-2.5 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800/80 hover:text-emerald-300 font-medium rounded-xl transition-colors flex items-center justify-between cursor-pointer group"
                            >
                              <div className="flex items-center gap-2">
                                <FileSpreadsheet size={12} className={exportFormatTab === 'excel' ? 'text-emerald-400' : 'text-blue-400'} />
                                <span>Filtrelenmiş Notlar</span>
                              </div>
                              <span className="text-label font-bold font-sans px-2 py-0.5 rounded-lg bg-zinc-800 text-zinc-300 border border-zinc-700">
                                {filteredNotes.length} Not
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                try {
                                  const dateStr = localDateKey();
                                  const targetList = notes;
                                  if (targetList.length === 0) {
                                    toast.error('Dışa aktarılacak not bulunamadı.');
                                    return;
                                  }
                                  if (exportFormatTab === 'excel') {
                                    void toast.promise(exportNotesToExcel(targetList, `Notlar_Tum_${dateStr}_[${targetList.length}_not]`), {
                                      loading: 'Excel hazırlanıyor…',
                                      success: `Excel tablosu (.xlsx) indirildi (${targetList.length} not).`,
                                      error: (e) => e?.message || 'Excel dosyası oluşturulamadı.',
                                    });
                                  } else {
                                    exportNotesToCSV(targetList, `Notlar_Tum_${dateStr}_[${targetList.length}_not]`);
                                    toast.success(`CSV dosyası (.csv) indirildi (${targetList.length} not).`);
                                  }
                                  setIsExportOpen(false);
                                } catch (e: any) {
                                  toast.error(e?.message || 'Hata oluştu.');
                                }
                              }}
                              className="w-full px-2.5 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800/80 hover:text-emerald-300 font-medium rounded-xl transition-colors flex items-center justify-between cursor-pointer group"
                            >
                              <div className="flex items-center gap-2">
                                <Layers size={12} className="text-zinc-400 group-hover:text-emerald-400 transition-colors" />
                                <span>Tüm Notlarım</span>
                              </div>
                              <span className="text-label font-bold font-sans px-2 py-0.5 rounded-lg bg-zinc-800 text-zinc-300 border border-zinc-700">
                                {notes.length} Not
                              </span>
                            </button>

                            {pinnedCount > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  try {
                                    const dateStr = localDateKey();
                                    const targetList = notes.filter(n => n.isPinned);
                                    if (targetList.length === 0) {
                                      toast.error('Sabitlenmiş not bulunamadı.');
                                      return;
                                    }
                                    if (exportFormatTab === 'excel') {
                                      void toast.promise(exportNotesToExcel(targetList, `Notlar_Sabitlenenler_${dateStr}_[${targetList.length}_not]`), {
                                        loading: 'Excel hazırlanıyor…',
                                        success: `Excel tablosu (.xlsx) indirildi (${targetList.length} sabitli not).`,
                                        error: (e) => e?.message || 'Excel dosyası oluşturulamadı.',
                                      });
                                    } else {
                                      exportNotesToCSV(targetList, `Notlar_Sabitlenenler_${dateStr}_[${targetList.length}_not]`);
                                      toast.success(`CSV dosyası (.csv) indirildi (${targetList.length} sabitli not).`);
                                    }
                                    setIsExportOpen(false);
                                  } catch (e: any) {
                                    toast.error(e?.message || 'Hata oluştu.');
                                  }
                                }}
                                className="w-full px-2.5 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800/80 hover:text-blue-300 font-medium rounded-xl transition-colors flex items-center justify-between cursor-pointer group"
                              >
                                <div className="flex items-center gap-2">
                                  <Pin size={12} className="text-blue-400 fill-current" />
                                  <span>Sadece Sabitlenenler</span>
                                </div>
                                <span className="text-label font-bold font-sans px-2 py-0.5 rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20">
                                  {pinnedCount} Not
                                </span>
                              </button>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  <button 
                    onClick={handleAddNew}
                    className="bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 px-3.5 py-1.5 h-8 rounded-xl text-xs font-bold font-sans uppercase tracking-wider flex items-center gap-1.5 transition-ui cursor-pointer shadow-xs border border-blue-500/30 shrink-0"
                  >
                    <Plus size={14} />
                    Yeni Not
                  </button>
                </div>
              </div>
            </div>

            {notes.length === 0 ? (
              <div className="bg-zinc-950/60 border border-zinc-800/80 rounded-2xl p-12 text-center flex flex-col items-center shadow-sm relative overflow-hidden">
                <div className="w-12 h-12 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-500 mb-3 shadow-inner">
                  <FileText size={24} />
                </div>
                <h3 className="text-xs font-bold text-zinc-200 mb-1 uppercase tracking-wider font-sans">{smartUpper("Henüz Not Eklenmedi")}</h3>
                <p className="text-zinc-500 text-xs max-w-sm mb-5 font-sans leading-relaxed">
                  Öğrendiğin işlem stratejilerini, analiz kurallarını ve konseptleri buraya kaydedebilirsin.
                </p>
                <button 
                  onClick={handleAddNew}
                  className="bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 px-4 py-2 rounded-xl border border-blue-500/30 text-xs font-bold font-sans uppercase tracking-wider flex items-center gap-1.5 transition-ui cursor-pointer shadow-xs"
                >
                  <Plus size={14} />
                  İlk Notu Yaz
                </button>
              </div>
            ) : filteredNotes.length === 0 ? (
              <div className="text-center py-12 bg-zinc-950/60 border border-zinc-800/80 rounded-2xl">
                <p className="text-xs font-sans font-bold text-zinc-500">Aranan kriterde not bulunamadı.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {filteredNotes.map((note, noteIdx) => (
                  <motion.div
                    key={note.id}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, ease: EASE, delay: Math.min(noteIdx, 8) * 0.03 }}
                    onClick={() => handleOpenNote(note)}
                    className={`group relative bg-zinc-950/60 border ${
                      note.isPinned 
                        ? 'border-blue-500/30 bg-blue-500/[0.02]' 
                        : 'border-zinc-800/80'
                    } hover:border-zinc-700 hover:bg-zinc-900/60 hover:-translate-y-0.5 rounded-2xl p-4.5 cursor-pointer overflow-hidden flex flex-col transition-ui duration-150 ease-out shadow-xs min-h-[160px]`}
                  >
                    <div className="flex justify-between items-start mb-2 w-full min-w-0 pr-14">
                      <h3 className="text-sm font-bold text-zinc-100 tracking-tight font-sans break-words w-full line-clamp-2">
                        {note.title}
                      </h3>
                      
                      <div className="absolute top-3.5 right-3.5 flex items-center gap-1 bg-zinc-900 p-0.5 rounded-lg border border-zinc-800">
                        <button aria-label="Sabitle" 
                          onClick={(e) => handleTogglePin(note, e)}
                          className={`p-1.5 rounded-md transition-ui cursor-pointer ${
                            note.isPinned 
                              ? 'text-blue-400 bg-blue-500/15' 
                              : 'text-zinc-500 hover:text-blue-400 hover:bg-zinc-800'
                          }`}
                        >
                          <Pin size={12} className={note.isPinned ? "fill-current" : ""} />
                        </button>
                        <button aria-label="Sil" 
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setNoteToDelete(note);
                          }}
                          className="p-1.5 text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-md transition-ui cursor-pointer"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                    
                    <p className="text-zinc-400 text-xs leading-relaxed whitespace-pre-wrap flex-1 font-sans break-words line-clamp-3 overflow-hidden mb-3">
                      {note.content || <span className="italic text-zinc-600">Boş içerik...</span>}
                    </p>

                    <div className="mt-auto pt-2.5 border-t border-zinc-800/80 flex items-center justify-between text-label font-sans text-zinc-500">
                      <span className="flex items-center gap-1 text-zinc-400">
                        <Calendar size={10} className="text-zinc-500" />
                        {formatDateStr(note.updatedAt)}
                      </span>
                      
                      <span className="opacity-0 group-hover:opacity-100 transition-ui text-blue-400 font-bold flex items-center gap-0.5 font-sans">
                        Oku →
                      </span>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {createPortal(
        <AnimatePresence>
          {noteToDelete && (
            <motion.div
              key="note-delete-modal-backdrop"
              {...MODAL_BACKDROP}
              className="fixed inset-0 modal-layer modal-dim z-[4500]  flex items-center justify-center p-4"
              onClick={() => setNoteToDelete(null)}
            >
              <motion.div
                key="note-delete-modal-content"
                {...MODAL_PANEL}
                onClick={(e) => e.stopPropagation()}
                className="confirm-panel"
              >
                <div className="confirm-icon">
                  <Trash2 size={20} />
                </div>
                
                <h3 className="confirm-title">
                  {smartUpper("Notu Sil")}
                </h3>
                
                <p className="confirm-text">
                  <strong className="text-zinc-200">"{noteToDelete.title}"</strong> başlıklı notu silmek istediğine emin misin? Bu işlem geri alınamaz.
                </p>
                
                <div className="confirm-actions">
                  <button
                    type="button"
                    onClick={() => setNoteToDelete(null)}
                    className="btn-cancel"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (noteToDelete) {
                        executeDelete(noteToDelete.id);
                        setNoteToDelete(null);
                      }
                    }}
                    className="btn-danger"
                  >
                    <Trash2 size={13} />
                    <span>Evet, Sil</span>
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </div>
  );
});

/** Haftalık Değerlendirme bölümü: yazılan haftalar (hızlı geçiş + dışa aktarma) ve haftanın paneli */
const WeeklySection = memo(function WeeklySection({
  trades,
  entries,
  scope,
  scopeName,
  week,
  onChangeWeek,
  onSave,
}: {
  trades: Trade[];
  entries: JournalEntry[];
  scope: string;
  scopeName: string;
  week: string;
  onChangeWeek: (week: string) => void;
  onSave: (entry: JournalEntry) => void;
}) {
  // Bu kapsamda cevabı yazılmış haftalar, en yeni önce
  const written = useMemo(
    () => entries.filter((e) => isAnswered(e.weekly)).sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [entries],
  );
  return (
    <div className="space-y-3">
      {written.length > 0 && (
        <div className="relative z-20 flex items-center gap-2 bg-zinc-950/60 border border-zinc-800/80 rounded-2xl px-3 py-2 shadow-sm">
          <span className="heading-3 text-zinc-500 shrink-0 max-sm:hidden">{smartUpper('Yazılan haftalar')}</span>
          <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {written.map((e) => {
              const active = e.date === week;
              const focus = e.weekly?.focus?.trim();
              return (
                <button
                  key={e.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChangeWeek(e.date)}
                  title={focus ? `Odak: ${focus}` : undefined}
                  className={`h-7 px-2.5 shrink-0 rounded-lg border text-label font-bold tabular-nums whitespace-nowrap transition-ui cursor-pointer ${
                    active ? 'bg-blue-500/15 border-blue-500/40 text-blue-200' : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700'
                  }`}
                >
                  {shortWeekLabel(e.date)}
                </button>
              );
            })}
          </div>
          <WeeklyExportMenu entries={written} />
        </div>
      )}
      <div className="bg-zinc-950/60 border border-zinc-800/80 rounded-2xl overflow-hidden shadow-sm">
        <WeeklyReview trades={trades} entries={entries} weekStart={week} onChangeWeek={onChangeWeek} onSave={onSave} scope={scope} scopeName={scopeName} />
      </div>
    </div>
  );
});

/** Yazılan haftalık değerlendirmeleri Excel / CSV olarak indirir */
function WeeklyExportMenu({ entries }: { entries: JournalEntry[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  const run = (kind: 'excel' | 'csv') => {
    const name = `Haftalik_Degerlendirmeler_${localDateKey()}_[${entries.length}_hafta]`;
    try {
      if (kind === 'excel') {
        void toast.promise(exportWeeklyToExcel(entries, name), {
          loading: 'Excel hazırlanıyor…',
          success: `Excel tablosu (.xlsx) indirildi (${entries.length} hafta).`,
          error: (e) => e?.message || 'Excel dosyası oluşturulamadı.',
        });
      } else {
        exportWeeklyToCSV(entries, name);
        toast.success(`CSV dosyası (.csv) indirildi (${entries.length} hafta).`);
      }
      setOpen(false);
    } catch (e: any) {
      toast.error(e?.message || 'Hata oluştu.');
    }
  };
  const item = 'w-full px-2.5 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800/80 font-medium rounded-lg transition-colors flex items-center gap-2 cursor-pointer';
  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        aria-label="Haftalık değerlendirmeleri dışa aktar"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`h-7 w-7 rounded-lg border flex items-center justify-center transition-ui cursor-pointer ${
          open ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300' : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800'
        }`}
      >
        <Download size={12} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            key="weekly-export-menu"
            {...POPOVER}
            className="origin-top-right absolute top-9 right-0 z-50 w-52 bg-zinc-900 border border-zinc-700/80 rounded-xl shadow-2xl p-1.5"
          >
            <div className="px-2.5 pt-1 pb-1.5 text-label font-bold uppercase tracking-wider text-zinc-500">{entries.length} hafta</div>
            <button type="button" onClick={() => run('excel')} className={item}>
              <FileSpreadsheet size={12} className="text-emerald-400 shrink-0" /> Excel (.xlsx)
            </button>
            <button type="button" onClick={() => run('csv')} className={item}>
              <FileText size={12} className="text-blue-400 shrink-0" /> CSV (.csv)
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default NotesView;
