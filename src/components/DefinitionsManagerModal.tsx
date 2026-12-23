import { saveBlob } from '../lib/download';
import { SPRING, MODAL_BACKDROP, MODAL_PANEL } from '../lib/motion';
import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import toast from 'react-hot-toast';
import { AlertCircle, Check, Download, GripVertical, Pencil, Plus, RotateCcw, Search, Trash2, Upload, X } from 'lucide-react';
import { Trade, DefinitionTitles } from '../types';
import { REQUIRABLE_FIELDS, DEFAULT_REQUIRED_FIELDS, REQUIRED_FIELDS_EVENT, loadRequiredFields, saveRequiredFields, toCurrentFields, type RequirableField } from '../lib/requiredFields';
import { splitSharedLevels } from '../lib/strategyLists';
import {
  DEFAULT_SESSIONS,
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
import { useAfterPaint } from '../hooks/useAfterPaint';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { localDateKey } from '../utils/math';

interface DefinitionsManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  trades?: Trade[];
  sessions: string[];
  assets: string[];
  trendTypes?: string[];
  premiumDiscounts?: string[];
  poiTimeframes?: string[];
  levels?: string[];
  targets?: string[];
  definitionTitles?: DefinitionTitles;
  persistSessions: (list: string[]) => void;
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

// Formdan kalkan alanların (Seviye, Target, Confirmations, POI Timeframe) sekmesi yok; listeleri yedek / içe aktarma için tutulur
/** Bu sayıdan uzun listelerde arama kutusu görünür */
const SEARCH_MIN = 8;

type TabType = 'assets' | 'sessions' | 'trendTypes' | 'formLabels' | 'requiredFields';

/** Sekme kimliği → DefinitionTitles anahtarı (yalnızca listesi olan sekmelerde kullanılır) */
const titleKeyFor = (tab: TabType) => tab as keyof DefinitionTitles;

const FORM_LABEL_HINTS: Record<string, string> = {
  direction: 'Long / Short seçimi',
  tradeDate: 'Tarih seçici',
  entryClock: 'Türkiye saatiyle giriş',
  rr: 'R olarak sonuç',
  chartLink: 'Grafik bağlantısı',
  notesCard: 'Not alanı',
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
      <button type="button" onClick={() => update(DEFAULT_REQUIRED_FIELDS)} className="self-start text-sm text-zinc-400 hover:text-zinc-100 cursor-pointer">Önerilen Ayara Dön</button>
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
      toast.success('Başlık güncellendi.');
    }
    setDrafts((d) => {
      const { [key]: _omit, ...rest } = d;
      return rest;
    });
  };

  const resetAll = () => {
    if (!persistDefinitionTitles) return;
    const next: any = { ...DEFAULT_DEFINITION_TITLES, ...definitionTitles };
    FORM_LABEL_KEYS.forEach((k) => { next[k] = (DEFAULT_DEFINITION_TITLES as any)[k]; });
    persistDefinitionTitles(next);
    setDrafts({});
    toast.success('Form başlıkları varsayılana döndü.');
  };

  return (
    <div className="flex flex-col gap-4 min-h-0 flex-1">
      <div className="flex items-start justify-between gap-6">
        <p className="text-sm text-zinc-400">Formdaki alan adları. Enter'a basınca ya da alandan çıkınca kaydedilir.</p>
        <button type="button" onClick={resetAll} className="text-sm text-zinc-400 hover:text-zinc-100 cursor-pointer shrink-0 whitespace-nowrap">Varsayılana Dön</button>
      </div>
      <div className="flex-1 overflow-y-auto divide-y divide-zinc-800 border-y border-zinc-800 pr-1 custom-scrollbar min-h-0">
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
  sessions,
  assets,
  trendTypes = DEFAULT_TREND_TYPES,
  premiumDiscounts = DEFAULT_PREMIUM_DISCOUNTS,
  poiTimeframes = DEFAULT_POI_TIMEFRAMES,
  levels = DEFAULT_LEVELS,
  targets = DEFAULT_TARGETS,
  definitionTitles = DEFAULT_DEFINITION_TITLES,
  persistSessions,
  persistAssets,
  persistTrendTypes = () => {},
  persistPremiumDiscounts = () => {},
  persistPoiTimeframes = () => {},
  persistLevels = () => {},
  persistTargets = () => {},
  onRenameDefinition,
  persistDefinitionTitles,
}) => {
  useBodyScrollLock(isOpen);
  const ready = useAfterPaint(isOpen); // kullanım sayıları açılış animasyonundan sonra hesaplanır
  const [activeTab, setActiveTab] = useState<TabType>('assets');
  const [searchQuery, setSearchQuery] = useState('');
  const [newItemText, setNewItemText] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  // Zorunlu Alanlar sekmesinin sayacı: seçili zorunlu alan sayısı (sekmenin kendi listesi yok; panel değişince güncellenir)
  const [requiredCount, setRequiredCount] = useState(() => loadRequiredFields().length);
  useEffect(() => {
    if (!isOpen) return;
    const sync = () => setRequiredCount(loadRequiredFields().length);
    sync();
    window.addEventListener(REQUIRED_FIELDS_EVENT, sync);
    return () => window.removeEventListener(REQUIRED_FIELDS_EVENT, sync);
  }, [isOpen]);
  const [deleteConfirmItem, setDeleteConfirmItem] = useState<{ item: string; count: number } | null>(null);
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [customTitleInput, setCustomTitleInput] = useState('');
  // Escape en içteki işi bırakır (ad düzenleme, onay), en son pencereyi kapatır
  useEscapeLayer(isOpen, onClose);
  useEscapeLayer(isOpen && isEditingTitle, () => setIsEditingTitle(false));
  useEscapeLayer(isOpen && editingIndex !== null, () => setEditingIndex(null));
  useEscapeLayer(isOpen && !!deleteConfirmItem, () => setDeleteConfirmItem(null));
  useEscapeLayer(isOpen && showResetConfirm, () => setShowResetConfirm(false));

  // Compute trade usage counts per active category
  const usageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!ready || !trades || trades.length === 0) return counts;

    trades.forEach(t => {
      if (t.asset) counts[`assets:${t.asset}`] = (counts[`assets:${t.asset}`] || 0) + 1;
      if (t.session) counts[`sessions:${t.session}`] = (counts[`sessions:${t.session}`] || 0) + 1;
      if (t.trend) counts[`trendTypes:${t.trend}`] = (counts[`trendTypes:${t.trend}`] || 0) + 1;
    });
    return counts;
  }, [trades, ready]);

  const tabs: { id: TabType; label: string; list: string[]; persist: (list: string[]) => void; defaultList: string[]; special?: boolean }[] = [
    { id: 'assets', label: definitionTitles.assets || DEFAULT_DEFINITION_TITLES.assets, list: assets, persist: persistAssets, defaultList: DEFAULT_ASSETS },
    { id: 'trendTypes', label: definitionTitles.trendTypes || DEFAULT_DEFINITION_TITLES.trendTypes || 'İşlem Tipi', list: trendTypes, persist: persistTrendTypes, defaultList: DEFAULT_TREND_TYPES },
    { id: 'sessions', label: definitionTitles.sessions || DEFAULT_DEFINITION_TITLES.sessions, list: sessions, persist: persistSessions, defaultList: DEFAULT_SESSIONS },
    // Listesi olmayan form alanlarının başlıkları
    { id: 'formLabels', label: 'Alan Adları', list: [...FORM_LABEL_KEYS], persist: () => {}, defaultList: [], special: true },
    { id: 'requiredFields', label: 'Zorunlu Alanlar', list: [], persist: () => {}, defaultList: [], special: true },
  ];

  const currentTabObj = tabs.find(t => t.id === activeTab) || tabs[0];
  // Sürüklerken sıra yalnızca ekranda değişir; bırakınca bir kez kaydedilir (her adım buluta yazılmaz)
  const [dragList, setDragList] = useState<string[] | null>(null);
  const activeList = dragList ?? currentTabObj.list;
  const currentPersist = currentTabObj.persist;
  const isSpecialTab = !!currentTabObj.special;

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
      toast.success('Başlık güncellendi.');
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
      toast.error(`"${val}" zaten listede.`);
      return;
    }
    currentPersist([...activeList, val]);
    setNewItemText('');
    toast.success(`${val} eklendi.`);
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
      toast.error(`"${val}" zaten listede.`);
      return;
    }
    const updated = [...activeList];
    updated[originalIndex] = val;

    currentPersist(updated);
    const migrated = onRenameDefinition ? onRenameDefinition(activeTab, previous, val) : 0;
    toast.success(migrated > 0 ? `Tanım güncellendi, ${migrated} işlemde de yeni ad kullanılıyor.` : 'Tanım güncellendi.');
    setEditingIndex(null);
    setEditingText('');
  };

  const handleDeleteItem = (itemToDelete: string) => {
    const usageKey = `${activeTab}:${itemToDelete}`;
    const count = usageCounts[usageKey] || 0;
    setDeleteConfirmItem({ item: itemToDelete, count });
  };

  const handleResetDefaults = () => {
    currentPersist(currentTabObj.defaultList);
    if (persistDefinitionTitles) {
      const updatedTitles: DefinitionTitles = {
        ...DEFAULT_DEFINITION_TITLES,
        ...(definitionTitles || {}),
        [titleKeyFor(activeTab)]: DEFAULT_DEFINITION_TITLES[titleKeyFor(activeTab)],
      };
      persistDefinitionTitles(updatedTitles);
    }
    setShowResetConfirm(false);
    toast.success(`${currentTabObj.label} varsayılana döndü.`);
  };

  const [draggedItemIndex, setDraggedItemIndex] = useState<number | null>(null);

  const handleDragStart = (e: React.DragEvent, index: number) => {
    if (searchQuery.trim()) return; // Arama sırasında sürükleme kapalı
    setDraggedItemIndex(index);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragEnter = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (searchQuery.trim()) return;
    if (draggedItemIndex === null || draggedItemIndex === targetIndex) return;

    const newList = [...activeList];
    const itemToMove = newList[draggedItemIndex];
    newList.splice(draggedItemIndex, 1);
    newList.splice(targetIndex, 0, itemToMove);

    setDragList(newList);
    setDraggedItemIndex(targetIndex);
  };

  const handleDragEnd = () => {
    if (dragList) currentPersist(dragList);
    setDragList(null);
    setDraggedItemIndex(null);
  };

  // Export all definitions as JSON
  const handleExportJSON = () => {
    const data = {
      definitionTitles: definitionTitles || DEFAULT_DEFINITION_TITLES,
      sessions,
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
    void saveBlob(blob, `Trading_Journal_Definitions_${localDateKey()}.json`);
    toast.success('Tanımlar indirildi.');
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
        apply(data.sessions, persistSessions);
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
          toast.error('Bu dosyada tanım yok.');
        } else {
          toast.success('Tanımlar yüklendi.');
        }
      } catch (err) {
        toast.error('Dosya okunamadı. Daha önce buradan indirdiğin tanım dosyasını seç.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };


  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="definitions-modal-backdrop"
          {...MODAL_BACKDROP}
          className="fixed inset-0 modal-layer modal-dim z-[2500] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          onClick={onClose}
        >
          <motion.div
            key="definitions-modal-content"
            {...MODAL_PANEL}
            className="relative w-full max-w-3xl h-[600px] max-h-[calc(100dvh-var(--nav-h)-1.5rem)] min-h-[420px] bg-zinc-900 border border-zinc-700/70 rounded-2xl shadow-2xl overflow-hidden flex flex-col my-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 className="text-lg font-semibold text-zinc-100">Tanımlamalar</h2>
              <div className="flex items-center gap-1 shrink-0 -mr-2">
                <button type="button" aria-label="Tanımları İndir" title="Tanımları Dosyaya İndir" onClick={handleExportJSON} className="btn-icon"><Download size={16} /></button>
                <label className="btn-icon" title="Tanımları Dosyadan Yükle">
                  <Upload size={16} />
                  <input aria-label="Tanımları Dosyadan Yükle" type="file" accept=".json" onChange={handleImportJSON} className="hidden" />
                </label>
                <button type="button" aria-label="Kapat" onClick={(e) => { e.stopPropagation(); onClose(); }} className="btn-icon"><X size={19} /></button>
              </div>
            </div>

            <div className="flex flex-col md:flex-row flex-1 min-h-0 overflow-hidden">
              <div className="flex md:flex-col gap-1 p-3 md:w-52 shrink-0 border-b md:border-b-0 md:border-r border-zinc-800 max-md:overflow-x-auto [scrollbar-width:none]">
                {tabs.map(tab => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      lang="en"
                      key={tab.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => {
                        setActiveTab(tab.id);
                        setSearchQuery('');
                        setNewItemText('');
                        setEditingIndex(null);
                        setIsEditingTitle(false);
                      }}
                      className={`relative h-10 px-4 text-sm font-medium rounded-xl flex items-center justify-between gap-4 cursor-pointer shrink-0 whitespace-nowrap ${isActive ? 'text-zinc-50' : 'text-zinc-400 hover:text-zinc-200'}`}
                    >
                      {isActive && <motion.span layoutId="activeDefTabIndicator" className="seg-mark rounded-xl" transition={SPRING.indicator} aria-hidden />}
                      <span className="relative z-10">{tab.label}</span>
                      <span className="relative z-10 text-label text-zinc-500 max-md:hidden">{tab.id === 'requiredFields' ? requiredCount : tab.list.length}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex-1 flex flex-col min-h-0 min-w-0 p-5 sm:p-6">
                {isSpecialTab && activeTab === 'requiredFields' ? (
                  <RequiredFieldsPanel />
                ) : isSpecialTab ? (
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
                        <h3 className="flex items-center gap-1 min-w-0 text-base font-semibold text-zinc-100">
                          <span className="truncate">{currentTabObj.label}</span>
                          <button type="button" aria-label="Liste Adını Değiştir" title="Adı Değiştir" onClick={() => { setCustomTitleInput(currentTabObj.label); setIsEditingTitle(true); }} className="btn-icon w-8 h-8"><Pencil size={14} /></button>
                        </h3>
                      )}
                      {!isEditingTitle && (
                        <button type="button" onClick={() => setShowResetConfirm(true)} className="inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-zinc-100 cursor-pointer whitespace-nowrap">
                          <RotateCcw size={14} /> Varsayılana Dön
                        </button>
                      )}
                    </div>

                    {/* Ekleme; arama yalnızca liste uzunsa */}
                    <div className="flex flex-col sm:flex-row items-stretch gap-3 mb-2">
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <input
                          type="text"
                          placeholder={`Yeni ${currentTabObj.label}`}
                          aria-label={`Yeni ${currentTabObj.label}`}
                          value={newItemText}
                          onChange={e => setNewItemText(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter') handleAddItem(); }}
                          className="field flex-1 min-w-0"
                        />
                        <button type="button" onClick={handleAddItem} disabled={!newItemText.trim()} className="btn-secondary h-11 shrink-0"><Plus size={16} /> Ekle</button>
                      </div>
                      {activeList.length > SEARCH_MIN && (
                        <div className="relative sm:w-44 shrink-0">
                          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
                          <input type="search" placeholder="Ara" aria-label={`${currentTabObj.label} Ara`} value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="field pl-9" />
                        </div>
                      )}
                    </div>

                    <div className="flex-1 overflow-y-auto divide-y divide-zinc-800 -mr-2 pr-2 custom-scrollbar min-h-0">
                      {filteredList.length === 0 ? (
                        <p className="py-8 text-sm text-zinc-500">{searchQuery.trim() ? 'Aramayla eşleşen tanım yok.' : 'Liste boş. Yukarıdan ekleyebilirsin.'}</p>
                      ) : (
                        filteredList.map((item) => {
                          const originalIndex = activeList.indexOf(item);
                          const isEditing = editingIndex === originalIndex;
                          const count = usageCounts[`${activeTab}:${item}`] || 0;
                          return (
                            <div
                              key={item}
                              draggable={!searchQuery.trim() && !isEditing}
                              onDragStart={(e) => handleDragStart(e, originalIndex)}
                              onDragEnter={(e) => handleDragEnter(e, originalIndex)}
                              onDragEnd={handleDragEnd}
                              onDragOver={(e) => e.preventDefault()}
                              className={`flex items-center gap-3 min-h-13 group ${draggedItemIndex === originalIndex ? 'opacity-40' : ''}`}
                            >
                              {isEditing ? (
                                <>
                                  <input
                                    type="text"
                                    value={editingText}
                                    onChange={e => setEditingText(e.target.value)}
                                    onKeyDown={e => {
                                      if (e.key === 'Enter') handleSaveEdit(originalIndex);
                                    }}
                                    aria-label={`${item} Yeni Adı`}
                                    autoFocus
                                    className="field h-10 flex-1 min-w-0"
                                  />
                                  <button type="button" aria-label="Onayla" onClick={() => handleSaveEdit(originalIndex)} className="btn-icon text-blue-300"><Check size={18} /></button>
                                  <button type="button" aria-label="Vazgeç" onClick={() => setEditingIndex(null)} className="btn-icon"><X size={17} /></button>
                                </>
                              ) : (
                                <>
                                  <GripVertical size={16} className="text-zinc-700 group-hover:text-zinc-500 cursor-grab shrink-0" aria-hidden />
                                  <span lang="en" className="flex-1 min-w-0 text-sm font-medium text-zinc-100 truncate">{item}</span>
                                  <span className="text-label text-zinc-500 tabular-nums whitespace-nowrap">{count > 0 ? `${count} işlem` : ''}</span>
                                  <span className="flex items-center shrink-0">
                                    <button type="button" aria-label="Düzenle" onClick={() => { setEditingIndex(originalIndex); setEditingText(item); }} className="btn-icon"><Pencil size={15} /></button>
                                    <button type="button" aria-label="Sil" onClick={() => handleDeleteItem(item)} className="btn-icon"><Trash2 size={15} /></button>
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

            {/* Custom Delete Confirmation Modal */}
            <AnimatePresence>
              {deleteConfirmItem && (
                <motion.div
                  key="delete-confirm-backdrop"
                  {...MODAL_BACKDROP}
                  className="will-change-[opacity] absolute inset-0 z-[10000] bg-zinc-950/85 flex items-center justify-center p-4"
                  onClick={() => setDeleteConfirmItem(null)}
                >
                  <motion.div
                    key="delete-confirm-content"
                    {...MODAL_PANEL}
                    className="confirm-panel"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="confirm-icon">
                      <Trash2 size={20} />
                    </div>
                    <div>
                      <h4 className="confirm-title">
                        Tanımı Sil
                      </h4>
                      <p className="confirm-text">
                        <b className="font-semibold text-zinc-200">{deleteConfirmItem.item}</b> listeden silinsin mi?
                      </p>
                      {deleteConfirmItem.count > 0 && (
                        <p className="-mt-3 mb-6 text-sm text-amber-200 text-center">
                          {deleteConfirmItem.count} işlemde kullanılıyor. Silersen yalnızca seçim listesinden kalkar, işlemlerdeki değer kalır.
                        </p>
                      )}
                    </div>

                    {(
                      <div className="confirm-actions">
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmItem(null)}
                          className="btn-cancel"
                        >
                          Vazgeç
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const updated = activeList.filter(item => item !== deleteConfirmItem.item);
                            currentPersist(updated);
                            toast.success(`"${deleteConfirmItem.item}" silindi.`);
                            setDeleteConfirmItem(null);
                          }}
                          className="btn-danger"
                        >
                          Sil
                        </button>
                      </div>
                    )}
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Custom Reset Confirmation Modal Overlay */}
            <AnimatePresence>
              {showResetConfirm && (
                <motion.div
                  key="reset-confirm-backdrop"
                  {...MODAL_BACKDROP}
                  className="will-change-[opacity] absolute inset-0 z-[10000] bg-zinc-950/85 flex items-center justify-center p-4"
                  onClick={() => setShowResetConfirm(false)}
                >
                  <motion.div
                    key="reset-confirm-content"
                    {...MODAL_PANEL}
                    className="confirm-panel"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="confirm-icon-warn">
                      <AlertCircle size={20} />
                    </div>
                    <div>
                      <h4 className="confirm-title">Varsayılana Dön</h4>
                      <p className="confirm-text">
                        <b className="font-semibold text-zinc-200">{currentTabObj.label}</b> listesindeki kendi eklediklerin silinir, varsayılan liste gelir.
                      </p>
                    </div>
                    <div className="confirm-actions">
                      <button
                        type="button"
                        onClick={() => setShowResetConfirm(false)}
                        className="btn-cancel"
                      >
                        Vazgeç
                      </button>
                      <button
                        type="button"
                        onClick={handleResetDefaults}
                        className="btn-danger"
                      >
                        Varsayılana Dön
                      </button>
                    </div>
                  </motion.div>
                </motion.div>
              )}
            </AnimatePresence>

          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};

export default DefinitionsManagerModal;
