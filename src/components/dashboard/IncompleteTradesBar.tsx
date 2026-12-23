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
        <div className="card flex items-center gap-3.5 pl-5 pr-2.5 py-2.5 min-h-14">
          <ClipboardList size={18} className="text-amber-300 shrink-0" aria-hidden />
          <button type="button" onClick={openList} className="flex-1 min-w-0 text-left cursor-pointer">
            <span className="block text-sm text-zinc-100">{count} işlemde kurulum alanı boş</span>
            <span className="block text-label text-zinc-500 tabular-nums">
              {summary.byField.map((x, i) => (
                <React.Fragment key={x.field.field}>
                  {i > 0 && ', '}
                  <span className="whitespace-nowrap">
                    {setupFieldTitle(x.field, definitionTitles)} {x.count}
                  </span>
                </React.Fragment>
              ))}
            </span>
          </button>
          <button type="button" onClick={openList} className="btn-secondary h-9">Tamamla</button>
          <button type="button" onClick={dismiss} aria-label="Bu işlemler için gizle" title="Bu işlemler için gizle; yeni eksik işlem olursa yeniden görünür" className="btn-icon">
            <X size={16} />
          </button>
        </div>
      )}
      {mounted && (
        <Suspense fallback={null}>
          <TradeHistoryModal
            isOpen={open && count > 0}
            onClose={() => setOpen(false)}
            title="Kurulum alanı boş işlemler"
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
