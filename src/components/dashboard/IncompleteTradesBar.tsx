import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { ClipboardList, X } from 'lucide-react';
import type { DefinitionTitles, Trade } from '../../types';
import { SETUP_FIELDS, setupFieldTitle, summarizeIncomplete } from '../../lib/tradeCompleteness';
import { loadRequiredFields, REQUIRED_FIELDS_EVENT } from '../../lib/requiredFields';
import { lazyWithPreload, named } from '../../lib/lazyWithPreload';

// İşlem listesi penceresi yalnızca "Tamamla"ya basılınca indirilir (ana paket büyümez)
const TradeHistoryModal = lazyWithPreload(() => named(import('../TradeHistoryModal'), 'TradeHistoryModal'));

const DISMISS_KEY = 'tj.incomplete.dismissed';
const loadDismissed = (): Set<string> => {
  try {
    const v = JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
};

/**
 * Boş alan hatırlatması: zorunlu kurulum alanı boş işlemler analizlerde eksik kalır. Tek satırda kaç işlemde hangi
 * alanın boş olduğu yazılır; "Tamamla" o işlemleri açar, düzenlenen işlem dolunca listeden düşer.
 * Gizlenirse o anki eksik işlemler için bir daha gösterilmez; yeni eksik işlem olursa yeniden görünür.
 */
export const IncompleteTradesBar = React.memo(function IncompleteTradesBar({
  trades,
  onEdit,
  onDelete,
  definitionTitles,
}: {
  trades: Trade[];
  onEdit: (trade: Trade) => void;
  onDelete?: (id: string) => void;
  definitionTitles?: DefinitionTitles;
}) {
  // Yalnızca zorunlu alanlar (Tanımlamalar > Zorunlu Alanlar): isteğe bağlı alan boş diye işlem eksik sayılmaz
  const [required, setRequired] = useState<string[]>(loadRequiredFields);
  useEffect(() => {
    const sync = () => setRequired(loadRequiredFields());
    window.addEventListener(REQUIRED_FIELDS_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(REQUIRED_FIELDS_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const fields = useMemo(() => SETUP_FIELDS.filter((f) => required.includes(f.field)), [required]);
  const summary = useMemo(() => summarizeIncomplete(trades, fields), [trades, fields]);
  const [dismissed, setDismissed] = useState(loadDismissed);
  const [open, setOpen] = useState(false);
  // Pencere ilk açılıştan sonra bağlı kalır: kapanış animasyonu kesilmez
  const [mounted, setMounted] = useState(false);

  const count = summary.trades.length;
  const visible = summary.trades.some((t) => !dismissed.has(t.id));
  if (!visible && !mounted) return null;

  const openList = () => {
    void TradeHistoryModal.preload();
    setMounted(true);
    setOpen(true);
  };
  const dismiss = () => {
    // Yalnızca şu an eksik olanlar saklanır: tamamlanan ya da silinen işlemler listeden kendiliğinden düşer
    const next = new Set(summary.trades.map((t) => t.id));
    setDismissed(next);
    try {
      localStorage.setItem(DISMISS_KEY, JSON.stringify([...next]));
    } catch {
      /* depolama kapalı olabilir: yalnızca bu oturumda gizlenir */
    }
  };

  return (
    <>
      {visible && (
        <div className="w-full flex items-center gap-3 rounded-2xl border border-zinc-800/80 bg-zinc-900/50 px-3.5 py-2.5 shadow-sm">
          <span className="p-1.5 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-300/90 shrink-0">
            <ClipboardList size={14} />
          </span>
          <button type="button" onClick={openList} className="flex-1 min-w-0 text-left cursor-pointer group">
            <span className="block text-xs font-bold text-zinc-100 sm:truncate group-hover:text-white transition-colors">
              {count} işlemde kurulum alanı boş
            </span>
            <span className="block text-label text-zinc-500 sm:truncate leading-snug tabular-nums">
              {/* Alan adı ile sayısı dar ekranda ayrı satırlara bölünmez */}
              {summary.byField.map((x, i) => (
                <React.Fragment key={x.field.field}>
                  {i > 0 && ' · '}
                  <span className="whitespace-nowrap">
                    {setupFieldTitle(x.field, definitionTitles)} {x.count}
                  </span>
                </React.Fragment>
              ))}
              <span className="hidden sm:inline"> · Doldurulunca analizler bu işlemleri de kullanır.</span>
            </span>
          </button>
          <button type="button" onClick={openList} className="text-label font-bold text-zinc-300 hover:text-zinc-100 transition-colors shrink-0 cursor-pointer">
            Tamamla →
          </button>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Bu işlemler için gizle"
            title="Bu işlemler için gizle; yeni eksik işlem olursa yeniden görünür"
            className="btn-icon w-7 h-7 shrink-0"
          >
            <X size={14} />
          </button>
        </div>
      )}
      {mounted && (
        <Suspense fallback={null}>
          <TradeHistoryModal
            isOpen={open && count > 0}
            onClose={() => setOpen(false)}
            title="Kurulum alanı boş işlemler"
            icon={<ClipboardList size={16} className="shrink-0" />}
            trades={summary.trades}
            definitionTitles={definitionTitles}
            onEdit={(t) => {
              setOpen(false);
              onEdit(t);
            }}
            onDelete={onDelete}
          />
        </Suspense>
      )}
    </>
  );
});
