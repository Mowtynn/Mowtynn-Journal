import { memo, useMemo, useState } from 'react';
import { CalendarRange, FileText } from 'lucide-react';
import type { DefinitionTitles, JournalEntry, Note, Trade } from '../types';
import { NotesWorkspace } from './notes/NotesWorkspace';
import { WeeklyPage } from './weekly/WeeklyPage';
import { SubTabs, type SubTab } from './common/SubTabs';
import { usePaneMotion } from '../hooks/usePaneMotion';
import { TabActive, useTabActive } from '../lib/tabActive';
import { isWeeklyEntry, weeklyEntryScope } from '../lib/weeklyReview';

type NoteSection = 'notes' | 'weekly';
const SECTIONS: SubTab<NoteSection>[] = [
  { id: 'notes', label: 'Notlar', icon: FileText, controls: 'notes-section' },
  { id: 'weekly', label: 'Haftalık Değerlendirme', short: 'Haftalık', icon: CalendarRange, controls: 'weekly-section' },
];
const SECTION_KEY = 'tj.notes.section';
const loadSection = (): NoteSection => {
  try {
    return localStorage.getItem(SECTION_KEY) === 'weekly' ? 'weekly' : 'notes';
  } catch {
    return 'notes';
  }
};

interface NotesViewProps {
  notes: Note[];
  onSaveNote: (note: Note, options?: { silent?: boolean }) => void;
  onDeleteNote: (id: string) => void;
  /** Haftalık: üst çubuktaki hesap kapsamının işlemleri ve eski yazılı haftaları (her kapsam ayrı) */
  trades: Trade[];
  weeklyEntries: JournalEntry[];
  weeklyScope: string;
  weeklyScopeName: string;
  /** Haftanın sorusu cevap bekliyorsa alt sekmede işaret */
  weeklyDue: boolean;
  onMarkPlan: (marks: Map<string, boolean>) => void;
  onEditTrade: (trade: Trade) => void;
  onDeleteTrade: (id: string) => void;
  definitionTitles?: DefinitionTitles;
}

const NotesView = memo(function NotesView({ notes, onSaveNote, onDeleteNote, trades, weeklyEntries, weeklyScope, weeklyScopeName, weeklyDue, onMarkPlan, onEditTrade, onDeleteTrade, definitionTitles }: NotesViewProps) {
  const [section, setSectionState] = useState<NoteSection>(loadSection);
  // Açılan bölüm bağlı kalır: geri dönüşte açık not, arama ve seçili hafta yerinde durur
  const [visited, setVisited] = useState<ReadonlySet<NoteSection>>(() => new Set([loadSection()]));
  const setSection = (next: NoteSection) => {
    setSectionState(next);
    setVisited((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
    try {
      localStorage.setItem(SECTION_KEY, next);
    } catch {
      /* depolama kapalı olabilir */
    }
  };
  const tabActive = useTabActive();
  const paneRef = usePaneMotion(SECTIONS.findIndex((s) => s.id === section));
  // Başka bir hesap kapsamının yazıları bu kapsamda gösterilmez
  const scopedWeekly = useMemo(() => weeklyEntries.filter((e) => isWeeklyEntry(e) && weeklyEntryScope(e) === weeklyScope), [weeklyEntries, weeklyScope]);

  return (
    <div className="stack">
      <SubTabs items={SECTIONS.map((x) => (x.id === 'weekly' && weeklyDue ? { ...x, dot: 'Cevap Bekliyor' } : x))} active={section} onChange={setSection} label="Notlar Bölümleri" />
      <div ref={paneRef}>
        {visited.has('notes') && (
          <div id="notes-section" role="tabpanel" hidden={section !== 'notes'}>
            <TabActive.Provider value={tabActive && section === 'notes'}>
              <NotesWorkspace notes={notes} onSaveNote={onSaveNote} onDeleteNote={onDeleteNote} />
            </TabActive.Provider>
          </div>
        )}
        {visited.has('weekly') && (
          <div id="weekly-section" role="tabpanel" hidden={section !== 'weekly'}>
            <WeeklyPage key={weeklyScope} trades={trades} entries={scopedWeekly} scopeName={weeklyScopeName} onMark={onMarkPlan} onEditTrade={onEditTrade} onDeleteTrade={onDeleteTrade} definitionTitles={definitionTitles} />
          </div>
        )}
      </div>
    </div>
  );
});

export default NotesView;
