import React, { useState, useMemo, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { Check, Download, GripVertical, Pencil, Plus, RotateCcw, Search, Trash2, Upload, X } from 'lucide-react';
import { Trade, DefinitionTitles } from '../types';
import { REQUIRABLE_FIELDS, DEFAULT_REQUIRED_FIELDS, REQUIRED_FIELDS_EVENT, loadRequiredFields, saveRequiredFields, toCurrentFields, type RequirableField } from '../lib/requiredFields';
import { splitSharedLevels } from '../lib/strategyLists';
import {
  DEFAULT_ASSETS,
  DEFAULT_TREND_TYPES,
  DEFAULT_PREMIUM_DISCOUNTS,
  DEFAULT_POI_TIMEFRAMES,
  DEFAULT_LEVELS,
  DEFAULT_TARGETS,
  FORM_LABEL_KEYS,
  DEFAULT_DEFINITION_TITLES,
  caseInsensitiveMatch,
  caseInsensitiveEquals } from '../constants/constants';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { useListMotion } from '../hooks/useListMotion';
import { useMedia } from '../hooks/useMedia';
import { usePaneMotion } from '../hooks/usePaneMotion';
import { saveBlob } from '../lib/download';
import { localDateKey } from '../utils/math';
import { offerUndo } from '../lib/undo';
import { Dialog, DialogHead } from './ui/Dialog';
import { SlideMark } from './ui/SlideMark';

interface DefinitionsManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  trades?: Trade[];
  assets: string[];
  trendTypes?: string[];
  premiumDiscounts?: string[];
  poiTimeframes?: string[];
  levels?: string[];
  targets?: string[];
  definitionTitles?: DefinitionTitles;
  persistAssets: (list: string[]) => void;
  persistTrendTypes?: (list: string[]) => void;
  persistPremiumDiscounts?: (list: string[]) => void;
  persistPoiTimeframes?: (list: string[]) => void;
  persistLevels?: (list: string[]) => void;
  persistTargets?: (list: string[]) => void;
  /** Bir öğe yeniden adlandırılınca işlemlerdeki değeri de günceller; güncellenen işlem sayısını döndürür. */
  onRenameDefinition?: (category: string, from: string, to: string) => number;
  persistDefinitionTitles?: (updated: DefinitionTitles) => void;
}

// Session'lar sabittir (ASIA, LON, NY). Formdan kalkan alanların (Seviye, Target, Confirmations, POI Timeframe) sekmesi yok;
// listeleri yedek / içe aktarma için tutulur
/** Bu sayıdan uzun listelerde arama kutusu görünür */
const SEARCH_MIN = 8;

type TabType = 'assets' | 'trendTypes' | 'formLabels' | 'requiredFields';


/** Sekme kimliği → DefinitionTitles anahtarı (yalnızca listesi olan sekmelerde kullanılır) */
const titleKeyFor = (tab: TabType) => tab as keyof DefinitionTitles;

const FORM_LABEL_HINTS: Record<string, string> = {
  direction: 'Long, Short',
  tradeDate: 'Tarih Seçici',
  entryClock: 'Saat Seçici',
  sessions: 'ASIA, LON, NY',
  rr: 'R Olarak Sonuç',
  chartLink: 'Grafik Bağlantısı',
  notesCard: 'Not Alanı',
};

/** Zorunlu alanlar: tam kayıtta boş bırakılamayacak alanlar (Hızlı kayıt muaf) */
const RequiredFieldsPanel: React.FC = () => {
  const [req, setReq] = useState<RequirableField[]>(loadRequiredFields);
  const update = (next: RequirableField[]) => {
    setReq(next);
    saveRequiredFields(next);
  };
  return (
    <div className="flex flex-col gap-5 min-h-0">
      <p className="text-sm text-zinc-400">
        Seçili alanlar boşken işlem kaydedilmez. Hızlı kayıt bunun dışındadır, ayrıntısını sonra tamamlarsın. Parite, yön, sonuç ve hesap her zaman zorunludur.
      </p>
      <div className="divide-y divide-zinc-800 border-y border-zinc-800 overflow-y-auto custom-scrollbar">
        {REQUIRABLE_FIELDS.map((f) => {
          const on = req.includes(f.id);
          return (
            <button key={f.id} type="button" role="switch" aria-checked={on} onClick={() => update(on ? req.filter((x) => x !== f.id) : [...req, f.id])} className="w-full min-h-13 flex items-center justify-between gap-4 text-sm text-zinc-200 cursor-pointer hover:text-zinc-50 active:scale-100!">
              {f.label}
              <span className={`relative w-10 h-6 rounded-full transition-colors ${on ? 'bg-blue-500' : 'bg-zinc-700'}`} aria-hidden>
                <span className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-zinc-50 transition-transform ${on ? 'translate-x-4' : ''}`} />
              </span>
            </button>
          );
        })}
      </div>
      {(req.length !== DEFAULT_REQUIRED_FIELDS.length || !DEFAULT_REQUIRED_FIELDS.every((x) => req.includes(x))) && (
        <button type="button" onClick={() => { const before = req; update(DEFAULT_REQUIRED_FIELDS); offerUndo('Önerilen Ayara Dönüldü', () => update(before)); }} className="btn-secondary self-start"><RotateCcw size={14} /> Önerilen Ayara Dön</button>
      )}
    </div>
  );
};

const FormLabelsPanel: React.FC<{
  definitionTitles: DefinitionTitles;
  persistDefinitionTitles?: (updated: DefinitionTitles) => void;
}> = ({ definitionTitles, persistDefinitionTitles }) => {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // Escape önce yazılmakta olan adı geri alır, pencere açık kalır
  useEscapeLayer(Object.keys(drafts).length > 0, () => setDrafts({}));
  const current = (key: string) => (definitionTitles as any)[key] || (DEFAULT_DEFINITION_TITLES as any)[key] || '';

  const save = (key: string) => {
    const draft = drafts[key];
    if (draft === undefined) return;
    const val = draft.trim() || (DEFAULT_DEFINITION_TITLES as any)[key];
    if (val !== current(key) && persistDefinitionTitles) {
      persistDefinitionTitles({ ...DEFAULT_DEFINITION_TITLES, ...definitionTitles, [key]: val });
      toast.success('Başlık Güncellendi');
    }
    setDrafts((d) => {
      const { [key]: _omit, ...rest } = d;
      return rest;
    });
  };

  const resetAll = () => {
    if (!persistDefinitionTitles) return;
    const before = definitionTitles;
    const next: any = { ...DEFAULT_DEFINITION_TITLES, ...definitionTitles };
    FORM_LABEL_KEYS.forEach((k) => { next[k] = (DEFAULT_DEFINITION_TITLES as any)[k]; });
    persistDefinitionTitles(next);
    setDrafts({});
    offerUndo('Alan Adları Varsayılana Döndü', () => persistDefinitionTitles({ ...DEFAULT_DEFINITION_TITLES, ...before }));
  };

  return (
    <div className="flex flex-col gap-4 min-h-0 flex-1">
      <div className="flex items-center justify-between gap-4 min-h-10">
        <p className="text-sm text-zinc-400">Formdaki alan adları. Alandan çıkınca kaydedilir.</p>
        <button type="button" onClick={resetAll} aria-label="Varsayılana Dön" className="btn-icon w-auto px-2.5 gap-2 text-sm -mr-2.5"><RotateCcw size={14} /> <span className="max-sm:hidden">Varsayılana Dön</span></button>
      </div>
      <div className="flex-1 overflow-y-auto divide-y divide-zinc-800 border-y border-zinc-800 custom-scrollbar min-h-0">
        {FORM_LABEL_KEYS.map((key) => (
          <label key={key} className="flex items-center justify-between gap-4 py-2.5">
            <span className="text-sm text-zinc-400 truncate">{FORM_LABEL_HINTS[key]}</span>
            <input
              type="text"
              value={drafts[key] ?? current(key)}
              onChange={(e) => setDrafts((d) => ({ ...d, [key]: e.target.value }))}
              onBlur={() => save(key)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
              maxLength={40}
              className="field h-10 w-44 sm:w-56 shrink-0"
            />
          </label>
        ))}
      </div>
    </div>
  );
};

export const DefinitionsManagerModal: React.FC<DefinitionsManagerModalProps> = ({
  isOpen,
  onClose,
  trades = [],
  assets,
  trendTypes = DEFAULT_TREND_TYPES,
  premiumDiscounts = DEFAULT_PREMIUM_DISCOUNTS,
  poiTimeframes = DEFAULT_POI_TIMEFRAMES,
  levels = DEFAULT_LEVELS,
  targets = DEFAULT_TARGETS,
  definitionTitles = DEFAULT_DEFINITION_TITLES,
  persistAssets,
  persistTrendTypes = () => {},
  persistPremiumDiscounts = () => {},
  persistPoiTimeframes = () => {},
  persistLevels = () => {},
  persistTargets = () => {},
  onRenameDefinition,
  persistDefinitionTitles,
}) => {
  const [activeTab, setActiveTab] = useState<TabType>('assets');
  const [searchQuery, setSearchQuery] = useState('');
  const [newItemText, setNewItemText] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  // Zorunlu Alanlar sekmesinin sayacı: seçili zorunlu alan sayısı (sekmenin kendi listesi yok; panel değişince güncellenir)
  const [requiredCount, setRequiredCount] = useState(() => loadRequiredFields().length);
  useEffect(() => {
    if (!isOpen) return;
    const sync = () => setRequiredCount(loadRequiredFields().length);
    sync();
    window.addEventListener(REQUIRED_FIELDS_EVENT, sync);
    return () => window.removeEventListener(REQUIRED_FIELDS_EVENT, sync);
  }, [isOpen]);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [customTitleInput, setCustomTitleInput] = useState('');
  // Escape önce ad düzenlemeyi bırakır, sonra pencereyi kapatır
  useEscapeLayer(isOpen && isEditingTitle, () => setIsEditingTitle(false));
  useEscapeLayer(isOpen && editingIndex !== null, () => setEditingIndex(null));

  // Compute trade usage counts per active category
  const usageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!trades || trades.length === 0) return counts;

    trades.forEach(t => {
      if (t.asset) counts[`assets:${t.asset}`] = (counts[`assets:${t.asset}`] || 0) + 1;
      if (t.trend) counts[`trendTypes:${t.trend}`] = (counts[`trendTypes:${t.trend}`] || 0) + 1;
    });
    return counts;
  }, [trades]);

  const tabs: { id: TabType; label: string; /** Telefonda, dört sekme yan yana sığsın diye */ short?: string; list: string[]; persist: (list: string[]) => void; defaultList: string[] }[] = [
    { id: 'assets', label: definitionTitles.assets || DEFAULT_DEFINITION_TITLES.assets, list: assets, persist: persistAssets, defaultList: DEFAULT_ASSETS },
    { id: 'trendTypes', label: definitionTitles.trendTypes || DEFAULT_DEFINITION_TITLES.trendTypes || 'İşlem Tipi', list: trendTypes, persist: persistTrendTypes, defaultList: DEFAULT_TREND_TYPES },
    // Listesi olmayan form alanlarının başlıkları
    { id: 'formLabels', label: 'Alan Adları', list: [...FORM_LABEL_KEYS], persist: () => {}, defaultList: [] },
    { id: 'requiredFields', label: 'Zorunlu Alanlar', short: 'Zorunlu', list: [], persist: () => {}, defaultList: [] },
  ];

  const currentTabObj = tabs.find(t => t.id === activeTab) || tabs[0];
  // Telefonda sekmeler yan yana: içerik de yandan gelir; bilgisayarda alt alta, yerinde belirir
  const paneRef = usePaneMotion(tabs.findIndex((t) => t.id === activeTab), { slide: useMedia('(max-width: 767px)') ? undefined : 0 });
  // Sürüklerken sıra yalnızca ekranda değişir; bırakınca bir kez kaydedilir (her adım buluta yazılmaz)
  const [dragList, setDragList] = useState<string[] | null>(null);
  const activeList = dragList ?? currentTabObj.list;
  const currentPersist = currentTabObj.persist;

  const handleSaveCategoryTitle = () => {
    const trimmed = customTitleInput.trim();
    if (!trimmed) {
      setIsEditingTitle(false);
      return;
    }
    if (persistDefinitionTitles) {
      const updatedTitles: DefinitionTitles = {
        ...DEFAULT_DEFINITION_TITLES,
        ...(definitionTitles || {}),
        [titleKeyFor(activeTab)]: trimmed,
      };
      persistDefinitionTitles(updatedTitles);
      toast.success('Başlık Güncellendi');
    }
    setIsEditingTitle(false);
  };

  // Filtered List
  const filteredList = useMemo(() => {
    if (!searchQuery.trim()) return activeList;
    return activeList.filter(item => caseInsensitiveMatch(item, searchQuery));
  }, [activeList, searchQuery]);

  const handleAddItem = () => {
    const val = newItemText.trim();
    if (!val) return;
    if (activeList.some(i => caseInsensitiveEquals(i, val))) {
      toast.error(`"${val}" Zaten Listede`);
      return;
    }
    currentPersist([...activeList, val]);
    setNewItemText('');
    toast.success(`${val} Eklendi`);
  };

  const handleSaveEdit = (originalIndex: number) => {
    const val = editingText.trim();
    const previous = activeList[originalIndex];
    if (!val || val === previous) {
      setEditingIndex(null);
      setEditingText('');
      return;
    }
    if (activeList.some((i, idx) => idx !== originalIndex && caseInsensitiveEquals(i, val))) {
      toast.error(`"${val}" Zaten Listede`);
      return;
    }
    const updated = [...activeList];
    updated[originalIndex] = val;

    currentPersist(updated);
    const migrated = onRenameDefinition ? onRenameDefinition(activeTab, previous, val) : 0;
    toast.success(migrated > 0 ? `Tanım Güncellendi, ${migrated} İşlemde de Yeni Ad Kullanılıyor` : 'Tanım Güncellendi');
    setEditingIndex(null);
    setEditingText('');
  };

  const handleDeleteItem = (item: string) => {
    const before = activeList;
    const persist = currentPersist;
    persist(before.filter((x) => x !== item));
    const count = usageCounts[`${activeTab}:${item}`] || 0;
    offerUndo(<><span className="font-semibold text-zinc-100">{item}</span> Silindi{count > 0 ? `, ${count} İşlemdeki Değer Kalır` : ''}</>, () => persist(before));
  };

  const handleResetDefaults = () => {
    const before = activeList;
    const titles = definitionTitles;
    const persist = currentPersist;
    persist(currentTabObj.defaultList);
    persistDefinitionTitles?.({ ...DEFAULT_DEFINITION_TITLES, ...titles, [titleKeyFor(activeTab)]: DEFAULT_DEFINITION_TITLES[titleKeyFor(activeTab)] });
    offerUndo(`${currentTabObj.label} Varsayılana Döndü`, () => {
      persist(before);
      persistDefinitionTitles?.({ ...DEFAULT_DEFINITION_TITLES, ...titles });
    });
  };

  // Sıralama: tutamaçtan sürükleyerek (fare ve parmak). Sıra sürüklerken yalnızca ekranda değişir, bırakınca bir kez kaydedilir.
  // Dinleyiciler pencerede durur: satır yer değiştirince tutamacın kendisi olayları kaçırır
  const [dragging, setDragging] = useState<string | null>(null);
  const startDrag = (e: React.PointerEvent<HTMLElement>, item: string, from: number) => {
    if (e.button || dragging) return;
    e.preventDefault();
    const base = currentTabObj.list;
    const persist = currentPersist;
    const y = e.clientY;
    const h = e.currentTarget.closest('[data-id]')?.getBoundingClientRect().height || 52;
    let next = base;
    let at = from;
    setDragging(item);
    const move = (ev: PointerEvent) => {
      const to = Math.max(0, Math.min(base.length - 1, from + Math.round((ev.clientY - y) / h)));
      if (to === at) return;
      at = to;
      next = base.filter((x) => x !== item);
      next.splice(to, 0, item);
      setDragList(next);
    };
    const end = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      setDragging(null);
      setDragList(null);
      if (ev.type === 'pointerup' && at !== from) persist(next);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };
  const listRef = useRef<HTMLDivElement>(null);
  useListMotion(listRef, filteredList);

  // Export all definitions as JSON
  const handleExportJSON = () => {
    const data = {
      definitionTitles: definitionTitles || DEFAULT_DEFINITION_TITLES,
      assets,
      trendTypes,
      premiumDiscounts,
      poiTimeframes,
      levels,
      targets,
      requiredFields: loadRequiredFields(),
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    void saveBlob(blob, `Tanimlar_${localDateKey()}.json`);
    toast.success('Tanımlar İndirildi');
  };

  // Import JSON definitions
  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = JSON.parse(event.target?.result as string);
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('format');
        const list = (v: unknown): string[] | null => {
          if (!Array.isArray(v)) return null;
          const out: string[] = [];
          v.forEach((x) => {
            if (typeof x !== 'string') return;
            const t = x.trim();
            if (t && !out.some((o) => caseInsensitiveEquals(o, t))) out.push(t);
          });
          return out;
        };
        let applied = 0;
        const apply = (v: unknown, fn: (l: string[]) => void) => {
          const l = list(v);
          if (l) { fn(l); applied++; }
        };
        if (data.definitionTitles && typeof data.definitionTitles === 'object' && persistDefinitionTitles) {
          persistDefinitionTitles({ ...DEFAULT_DEFINITION_TITLES, ...data.definitionTitles });
          applied++;
        }
        apply(data.assets, persistAssets);
        apply(data.trendTypes, persistTrendTypes);
        apply(data.premiumDiscounts, persistPremiumDiscounts);
        apply(data.poiTimeframes, persistPoiTimeframes);
        // Eski dosya: Seviye ve Target tek listeyi paylaşıyordu; ikiye ayrılarak yüklenir
        const shared = !Array.isArray(data.targets) && Array.isArray(data.levels) ? splitSharedLevels(data.levels) : null;
        apply(shared ? shared.levels : data.levels, persistLevels);
        apply(shared ? shared.targets : data.targets, persistTargets);
        if (Array.isArray(data.requiredFields)) {
          saveRequiredFields(toCurrentFields(data.requiredFields.filter((x: unknown): x is string => typeof x === 'string')));
          applied++;
        }
        if (applied === 0) {
          toast.error('Bu Dosyada Tanım Yok');
        } else {
          toast.success('Tanımlar Yüklendi');
        }
      } catch (err) {
        toast.error('Dosya okunamadı. Daha önce buradan indirdiğin tanım dosyasını seç.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };


  return (
    <Dialog open={isOpen} onClose={onClose} label="Tanımlamalar" width="sm:max-w-3xl" layer={2500} panelClass="h-full sm:h-[600px]">
      <DialogHead title="Tanımlamalar" onClose={onClose}>
        <button type="button" aria-label="Tanımları İndir" onClick={handleExportJSON} className="btn-icon"><Download size={17} /></button>
        <label className="btn-icon">
          <Upload size={17} />
          <input aria-label="Tanımları Dosyadan Yükle" type="file" accept=".json" onChange={handleImportJSON} className="hidden" />
        </label>
      </DialogHead>

      <div className="flex flex-col md:flex-row flex-1 min-h-0">
        <div className="relative flex md:flex-col gap-1 px-(--card-x) md:px-3 py-3 md:w-56 shrink-0 border-b md:border-b-0 md:border-r border-zinc-800">
          <SlideMark at={activeTab} className="rounded-xl" />
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                aria-label={tab.label}
                data-on={isActive ? '' : undefined}
                onClick={() => {
                  setActiveTab(tab.id);
                  setSearchQuery('');
                  setNewItemText('');
                  setEditingIndex(null);
                  setIsEditingTitle(false);
                }}
                className={`relative h-10 px-3.5 max-md:px-2 max-md:grow text-sm font-medium rounded-xl flex items-center justify-between max-md:justify-center gap-4 cursor-pointer whitespace-nowrap ${isActive ? 'text-zinc-50' : 'text-zinc-400 hover:text-zinc-200'}`}
              >
                <span className={tab.short ? 'max-sm:hidden' : ''}>{tab.label}</span>
                {tab.short && <span className="sm:hidden">{tab.short}</span>}
                <span className="text-label text-zinc-500 tabular-nums max-md:hidden">{tab.id === 'requiredFields' ? requiredCount : tab.list.length}</span>
              </button>
            );
          })}
        </div>

        <div ref={paneRef} className="flex-1 flex min-h-0 min-w-0">
        <div key={activeTab} className="flex-1 flex flex-col min-h-0 min-w-0 px-(--card-x) py-4 sm:py-5">
          {activeTab === 'requiredFields' ? (
            <RequiredFieldsPanel />
          ) : activeTab === 'formLabels' ? (
            <FormLabelsPanel definitionTitles={definitionTitles} persistDefinitionTitles={persistDefinitionTitles} />
          ) : (
            <>
              <div className="flex items-center justify-between gap-4 mb-4 min-h-10">
                {isEditingTitle ? (
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <input
                      type="text"
                      value={customTitleInput}
                      onChange={(e) => setCustomTitleInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveCategoryTitle();
                      }}
                      aria-label="Liste Adı"
                      className="field h-10 flex-1 min-w-0"
                      autoFocus
                    />
                    <button type="button" onClick={handleSaveCategoryTitle} aria-label="Adı Kaydet" className="btn-icon text-blue-300"><Check size={18} /></button>
                    <button type="button" onClick={() => setIsEditingTitle(false)} aria-label="Vazgeç" className="btn-icon"><X size={17} /></button>
                  </div>
                ) : (
                  <>
                    <h3 className="flex items-center gap-1 min-w-0 text-base font-semibold text-zinc-100">
                      <span className="truncate">{currentTabObj.label}</span>
                      <button type="button" aria-label="Liste Adını Değiştir" onClick={() => { setCustomTitleInput(currentTabObj.label); setIsEditingTitle(true); }} className="btn-icon"><Pencil size={14} /></button>
                    </h3>
                    <button type="button" onClick={handleResetDefaults} aria-label="Varsayılana Dön" className="btn-icon w-auto px-2.5 gap-2 text-sm -mr-2.5"><RotateCcw size={14} /> <span className="max-sm:hidden">Varsayılana Dön</span></button>
                  </>
                )}
              </div>

              {/* Ekleme; arama yalnızca liste uzunsa */}
              <div className="flex flex-col sm:flex-row items-stretch gap-3 mb-2">
                <form
                  className="flex items-center gap-3 flex-1 min-w-0"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleAddItem();
                  }}
                >
                  <input type="text" placeholder={`Yeni ${currentTabObj.label}`} aria-label={`Yeni ${currentTabObj.label}`} value={newItemText} onChange={(e) => setNewItemText(e.target.value)} className="field flex-1 min-w-0" />
                  <button type="submit" disabled={!newItemText.trim()} className="btn-secondary h-11 shrink-0"><Plus size={16} /> Ekle</button>
                </form>
                {activeList.length > SEARCH_MIN && (
                  <div className="relative sm:w-44 shrink-0">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                    <input type="search" placeholder="Ara" aria-label={`${currentTabObj.label} Ara`} value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="field pl-9" />
                  </div>
                )}
              </div>

              {/* Simgelerin sağ taşması kabın iç boşluğunda kalır: kap yana kaymaz */}
              <div ref={listRef} className="flex-1 overflow-y-auto divide-y divide-zinc-800 custom-scrollbar min-h-0 -mr-2 pr-2">
                {filteredList.length === 0 ? (
                  <p className="py-8 text-sm text-zinc-500">{searchQuery.trim() ? 'Aramayla Eşleşen Tanım Yok' : 'Liste boş. Yukarıdan ekleyebilirsin.'}</p>
                ) : (
                  filteredList.map((item) => {
                    const originalIndex = activeList.indexOf(item);
                    const isEditing = editingIndex === originalIndex;
                    const count = usageCounts[`${activeTab}:${item}`] || 0;
                    return (
                      <div key={item} data-id={item} className={`flex items-center gap-3 h-13 ${dragging === item ? 'bg-zinc-800/60' : ''}`}>
                        {isEditing ? (
                          <>
                            <input
                              type="text"
                              value={editingText}
                              onChange={(e) => setEditingText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveEdit(originalIndex);
                              }}
                              aria-label={`${item} Yeni Adı`}
                              autoFocus
                              className="field h-10 flex-1 min-w-0"
                            />
                            <span className="flex items-center shrink-0">
                              <button type="button" aria-label="Onayla" onClick={() => handleSaveEdit(originalIndex)} className="btn-icon text-blue-300"><Check size={18} /></button>
                              <button type="button" aria-label="Vazgeç" onClick={() => setEditingIndex(null)} className="btn-icon"><X size={17} /></button>
                            </span>
                          </>
                        ) : (
                          <>
                            {!searchQuery.trim() && activeList.length > 1 && (
                              <span
                                data-no-drag
                                role="presentation"
                                onPointerDown={(e) => startDrag(e, item, originalIndex)}
                                className={`self-stretch flex items-center pr-1.5 -mr-1.5 touch-none shrink-0 text-zinc-600 hover:text-zinc-400 ${dragging === item ? 'cursor-grabbing text-zinc-300!' : 'cursor-grab'}`}
                              >
                                <GripVertical size={16} aria-hidden />
                              </span>
                            )}
                            <span lang="en" className="flex-1 min-w-0 text-sm font-medium text-zinc-100 truncate">{item}</span>
                            <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap">{count > 0 ? `${count} İşlem` : ''}</span>
                            <span className="flex items-center shrink-0 -mr-2">
                              <button type="button" aria-label="Düzenle" onClick={() => { setEditingIndex(originalIndex); setEditingText(item); }} className="btn-icon"><Pencil size={15} /></button>
                              <button type="button" aria-label="Sil" onClick={() => handleDeleteItem(item)} className="btn-icon hover:text-rose-300!"><Trash2 size={15} /></button>
                            </span>
                          </>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
        </div>
      </div>
    </Dialog>
  );
};

export default DefinitionsManagerModal;
