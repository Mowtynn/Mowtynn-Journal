import React, { useState, memo, useMemo } from 'react';
import { FileText, CalendarRange } from 'lucide-react';
import toast from 'react-hot-toast';
import { DefinitionTitles, JournalEntry, Note, Trade } from '../types';
import { exportWeeklyToExcel, exportWeeklyToCSV } from '../utils/exportTrades';
import { localDateKey } from '../utils/math';
import { WeeklyReview } from './journal/WeeklyReview';
import { WeeklyHistory } from './journal/WeeklyHistory';
import { NotesWorkspace } from './notes/NotesWorkspace';
import { ExportMenu } from './common/ExportMenu';
import { SubTabs, type SubTab } from './common/SubTabs';
import { currentWeekStart, isAnswered, isWeeklyEntry, weeklyEntryScope } from '../lib/weeklyReview';

interface NotesViewProps {
  notes: Note[];
  onSaveNote: (note: Note, options?: { silent?: boolean }) => void;
  onDeleteNote: (id: string, options?: { silent?: boolean }) => void;
  /** Haftalık değerlendirme: üst çubuktaki hesap kapsamının işlemleri ve kayıtları (her kapsamın değerlendirmesi ayrı) */
  trades?: Trade[];
  weeklyEntries?: JournalEntry[];
  weeklyScope?: string;
  weeklyScopeName?: string;
  onSaveWeekly?: (entry: JournalEntry, options?: { silent?: boolean }) => void;
  /** Ana paneldeki hatırlatmadan / odak satırından: o haftanın değerlendirmesini aç (nonce her istekte değişir) */
  weeklyRequest?: { week: string; nonce: number } | null;
  /** Bu haftanın değerlendirmesi bekliyorsa alt menüde işaret */
  weeklyDue?: boolean;
  /** Haftanın işlem listesinden düzenleme / silme */
  onEditTrade?: (trade: Trade) => void;
  onDeleteTrade?: (id: string) => void;
  definitionTitles?: DefinitionTitles;
}

type NoteSection = 'notes' | 'weekly';
const NOTE_SECTIONS: SubTab<NoteSection>[] = [
  { id: 'notes', label: 'Notlar', icon: FileText },
  { id: 'weekly', label: 'Haftalık Değerlendirme', short: 'Haftalık', icon: CalendarRange },
];
const SECTION_KEY = 'tj.notes.section';
const loadSection = (): NoteSection => {
  try {
    return localStorage.getItem(SECTION_KEY) === 'weekly' ? 'weekly' : 'notes';
  } catch {
    return 'notes';
  }
};

type WeeklyView = 'review' | 'history';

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
  onEditTrade,
  onDeleteTrade,
  definitionTitles,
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
  // Haftalık bölümde açık hafta (NY Pazartesi'si) ve görünüm (değerlendirme / geçmiş)
  const [weeklyWeek, setWeeklyWeek] = useState<string>(() => currentWeekStart());
  const [weeklyView, setWeeklyView] = useState<WeeklyView>('review');
  React.useEffect(() => {
    if (!weeklyRequest) return;
    setSection('weekly');
    setWeeklyView('review');
    setWeeklyWeek(weeklyRequest.week);
  }, [weeklyRequest?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  // Başka bir hesap kapsamının değerlendirmesi bu kapsamda gösterilmez
  const scopedWeekly = useMemo(
    () => weeklyEntries.filter((e) => isWeeklyEntry(e) && weeklyEntryScope(e) === weeklyScope),
    [weeklyEntries, weeklyScope],
  );

  return (
    <div className="w-full max-w-6xl mx-auto space-y-3">
      <SubTabs
        items={NOTE_SECTIONS.map((x) => (x.id === 'weekly' && weeklyDue ? { ...x, dot: 'Bu haftanın değerlendirmesi bekliyor' } : x))}
        active={section}
        onChange={setSection}
        label="Notlar bölümleri"
        indicatorId="activeNotesSectionIndicator"
      />

      {section === 'weekly' ? (
        <div key="weekly-section" className="pane-content-in">
          <WeeklySection
            trades={trades}
            entries={scopedWeekly}
            scope={weeklyScope}
            scopeName={weeklyScopeName}
            week={weeklyWeek}
            onChangeWeek={setWeeklyWeek}
            view={weeklyView}
            onChangeView={setWeeklyView}
            onSave={(e) => onSaveWeekly?.(e, { silent: true })}
            onEditTrade={onEditTrade}
            onDeleteTrade={onDeleteTrade}
            definitionTitles={definitionTitles}
          />
        </div>
      ) : (
        <div key="notes-section" className="pane-content-in">
          <NotesWorkspace notes={notes} onSaveNote={onSaveNote} onDeleteNote={onDeleteNote} />
        </div>
      )}
    </div>
  );
});

/** Haftalık Değerlendirme bölümü: haftanın değerlendirmesi ya da geçmiş haftalar; yazılan haftalar dışa aktarılabilir */
const WeeklySection = memo(function WeeklySection({
  trades,
  entries,
  scope,
  scopeName,
  week,
  onChangeWeek,
  view,
  onChangeView,
  onSave,
  onEditTrade,
  onDeleteTrade,
  definitionTitles,
}: {
  trades: Trade[];
  entries: JournalEntry[];
  scope: string;
  scopeName: string;
  week: string;
  onChangeWeek: (week: string) => void;
  view: WeeklyView;
  onChangeView: (view: WeeklyView) => void;
  onSave: (entry: JournalEntry) => void;
  onEditTrade?: (trade: Trade) => void;
  onDeleteTrade?: (id: string) => void;
  definitionTitles?: DefinitionTitles;
}) {
  // Bu kapsamda yazılmış haftalar (cevap ya da odağa uyum işareti), en yeni önce
  const written = useMemo(
    () => entries.filter((e) => isAnswered(e.weekly) || !!e.focusKept).sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    [entries],
  );
  const exportWeeks = (kind: 'excel' | 'csv') => {
    const name = `Haftalik_Degerlendirmeler_${localDateKey()}_[${written.length}_hafta]`;
    try {
      if (kind === 'excel') {
        void toast.promise(exportWeeklyToExcel(written, name), {
          loading: 'Excel hazırlanıyor…',
          success: `Excel dosyası indirildi (${written.length} hafta).`,
          error: (e) => e?.message || 'Excel dosyası oluşturulamadı.',
        });
      } else {
        exportWeeklyToCSV(written, name);
        toast.success(`CSV dosyası indirildi (${written.length} hafta).`);
      }
    } catch (e: any) {
      toast.error(e?.message || 'Dosya oluşturulamadı.');
    }
  };
  const views: { id: WeeklyView; label: string; count?: number }[] = [
    { id: 'review', label: 'Değerlendirme' },
    { id: 'history', label: 'Geçmiş haftalar', count: written.length },
  ];
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <div role="tablist" aria-label="Haftalık görünüm" className="flex items-center gap-0.5 bg-zinc-900 border border-zinc-800 rounded-xl p-0.5">
          {views.map((v) => {
            const on = view === v.id;
            return (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => onChangeView(v.id)}
                className={`h-7 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 ${
                  on ? 'bg-zinc-800 text-zinc-100 shadow-xs' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {v.label}
                {v.count !== undefined && v.count > 0 && <span className="text-label tabular-nums text-zinc-500">{v.count}</span>}
              </button>
            );
          })}
        </div>
        <div className="ml-auto">
          <ExportMenu label="Haftalık değerlendirmeleri dışa aktar" summary={`${written.length} hafta`} onExport={exportWeeks} disabled={!written.length} />
        </div>
      </div>
      {view === 'history' ? (
        <WeeklyHistory
          trades={trades}
          entries={written}
          allEntries={entries}
          scope={scope}
          onOpen={(w) => {
            onChangeWeek(w);
            onChangeView('review');
          }}
        />
      ) : (
        <div className="bg-zinc-950/60 border border-zinc-800/80 rounded-2xl overflow-hidden">
          <WeeklyReview
            key={`${scope}|${week}`}
            trades={trades}
            entries={entries}
            weekStart={week}
            onChangeWeek={onChangeWeek}
            onSave={onSave}
            scope={scope}
            scopeName={scopeName}
            onEditTrade={onEditTrade}
            onDeleteTrade={onDeleteTrade}
            definitionTitles={definitionTitles}
          />
        </div>
      )}
    </div>
  );
});

export default NotesView;
