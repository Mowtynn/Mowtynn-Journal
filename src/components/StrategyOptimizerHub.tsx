import { SPRING } from '../lib/motion';
import React, { useState, useCallback } from 'react';
import { motion } from 'motion/react';
import { Compass, ClipboardList, FlaskConical, Target } from 'lucide-react';
import { Trade } from '../types';
import { AsiaEdgeLab } from './AsiaEdgeLab';
import { SetupScorecardTab } from './strategy/SetupScorecardTab';
import { ModelCheckTab } from './strategy/ModelCheckTab';
import { EdgeSummaryCard } from './deepAnalysis/EdgeCockpit';
import { TradeHistoryModal } from './TradeHistoryModal';
import { RuleSimulatorTab } from './strategy/RuleSimulatorTab';
import { SameDayCard } from './strategy/PsychologyExtras';
import { SectionErrorBoundary } from './SectionErrorBoundary';
import { EDGE_PROOF_MIN } from '../lib/sampleSize';


interface StrategyOptimizerHubProps {
  trades: Trade[];
  onViewTrade?: (trade: Trade) => void;
  /** Özet satırlarından açılan işlem listesinde düzenleme */
  onEdit?: (trade: Trade) => void;
  /** Seviye listesi (Tanımlamalar): Model Kontrolü'nde seviyelerin sırası */
  levels?: string[];
}

type LabTab = 'model_check' | 'setup_scorecard' | 'asia_lab' | 'rule_sim';

// Sade laboratuvar, iş akışı sırasıyla: önce ne çalıştığını gör (özet + karne), sonra Asia'ya özgü tablo,
// en son bir kuralı geçmişte dene. Eski "Edge Özeti" karnenin üstüne kısa özet olarak taşındı;
// "Psikoloji & Tilt" kaldırıldı: seri ve zirveden uzaklık karnede alan olarak seçilebilir,
// aynı gün çoklu işlem kartı Kural Simülatörü'nde (günlük kurallarla birlikte).
const SUBTABS: Array<{ id: LabTab; label: string; desc: string; icon: React.ComponentType<{ size?: number; className?: string }> }> = [
  { id: 'model_check', label: 'Model Kontrolü', desc: '100 işlem kararlarının verisi', icon: Target },
  { id: 'setup_scorecard', label: 'Kurulum Karnesi', desc: 'Ne çalışıyor, ne sızdırıyor', icon: ClipboardList },
  { id: 'asia_lab', label: 'Saat & Veri', desc: 'Sweep saati × parite, kayan beklenti, veri eksiği', icon: Compass },
  { id: 'rule_sim', label: 'Kural Simülatörü', desc: 'Bir kuralı geçmişte dene', icon: FlaskConical },
];

// Model Kontrolü eklenince açılış sekmesi bir kez ona döner (yeni anahtar)
const TAB_KEY = 'tj.lab.tab2';
// Kaldırılan sekmelerden biri kayıtlıysa (edge_summary / psychology) varsayılana döner
const loadTab = (): LabTab => {
  try {
    const v = localStorage.getItem(TAB_KEY);
    if (v && SUBTABS.some((t) => t.id === v)) return v as LabTab;
  } catch {
    /* depolama kapalı olabilir */
  }
  return 'model_check';
};

export const StrategyOptimizerHub = React.memo(function StrategyOptimizerHub({
  trades,
  onEdit,
  levels,
}: StrategyOptimizerHubProps) {
  // Özet satırlarına tıklanınca ilgili işlemler geçmiş penceresinde açılır
  const [shownTrades, setShownTrades] = useState<{ title: string; trades: Trade[] } | null>(null);
  const showTrades = useCallback((title: string, list: Trade[]) => setShownTrades({ title, trades: list }), []);
  const [activeSubTab, setActiveSubTabState] = useState<LabTab>(loadTab);
  const setActiveSubTab = useCallback((id: LabTab) => {
    setActiveSubTabState(id);
    try {
      localStorage.setItem(TAB_KEY, id);
    } catch {
      /* depolama kapalı olabilir */
    }
  }, []);

  // Not: boş durum hook'lardan SONRA döndürülür (ilk işlem eklenince "Rendered more hooks" hatası olmasın)
  if (!trades || trades.length === 0) {
    return (
      <div className="bg-zinc-900/60 border border-zinc-800/80 rounded-2xl p-8 text-center text-zinc-400">
        <Compass className="w-10 h-10 text-zinc-600 mx-auto mb-3" />
        <h4 className="text-sm font-bold text-zinc-200 font-sans">Strateji Geliştirme İçin Yeterli Veri Yok</h4>
        <p className="text-xs text-zinc-500 mt-1 max-w-md mx-auto font-sans">
          İşlem eklerken girdiğin Seviye, POI Timeframe, POI Sweep Time, İşlem Tipi ve Confirmations burada Model Kontrolü'ne ve kurulum karnesine dönüştürülür.
        </p>
      </div>
    );
  }

  const total = trades.length;
  // Kanıt eşiğine kadar üstte tek bir ilerleme kartı: sonuçlar yön gösterir, karar verdirmez
  const collecting = total < EDGE_PROOF_MIN;

  return (
    // Giriş animasyonu Detaylı Analiz'in görünüm sarmalayıcısında (.pane-content-in); burada ikinci bir animasyon yok
    <div className="space-y-3">
      {collecting && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-zinc-800/80 bg-zinc-950/60 px-3.5 py-2.5">
          <FlaskConical size={14} className="text-blue-400 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-zinc-200">Veri toplanıyor</span>
              <span className="text-label font-bold tabular-nums text-zinc-400">
                {total}/{EDGE_PROOF_MIN} işlem
              </span>
            </div>
            <div className="mt-1.5 h-1 rounded-full bg-zinc-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-blue-500/60"
                style={{ width: `${Math.min(100, (total / EDGE_PROOF_MIN) * 100)}%` }}
              />
            </div>
            <p className="text-label text-zinc-500 mt-1.5">
              Kesin hüküm için en az {EDGE_PROOF_MIN} işlem gerekir. O zamana kadar buradaki sonuçlar yön gösterir, karar verdirmez.
            </p>
          </div>
        </div>
      )}

      {/* Laboratuvar sekmeleri: Detaylı Analiz sekme çubuğuyla aynı görünüm (kayan gösterge, ok tuşları) */}
      <div
        role="tablist"
        aria-label="Laboratuvar sekmeleri"
        className="grid grid-cols-2 sm:grid-cols-4 gap-1 bg-zinc-950/60 border border-zinc-800/80 p-1 rounded-2xl"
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
        {SUBTABS.map((tab, i) => {
          // Telefonda iki sütun: tek kalan son sekme iki sütuna yayılır
          const lastOdd = i === SUBTABS.length - 1 && SUBTABS.length % 2 === 1;
          const Icon = tab.icon;
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              tabIndex={isActive ? 0 : -1}
              title={tab.desc}
              onClick={() => setActiveSubTab(tab.id)}
              className={`relative min-w-0 px-2 py-2.5 text-xs font-bold rounded-xl ${lastOdd ? 'col-span-2 sm:col-span-1' : ''} transition-ui duration-150 cursor-pointer select-none ${
                isActive ? 'text-blue-400' : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60'
              }`}
            >
              {isActive && (
                <motion.div
                  layoutId="activeLabTabIndicator"
                  className="absolute inset-0 bg-blue-500/15 rounded-xl border border-blue-500/30 shadow-xs"
                  transition={SPRING.indicator}
                />
              )}
              <span className="relative z-10 flex items-center justify-center gap-1.5 min-w-0">
                <Icon size={14} className={`shrink-0 ${isActive ? 'text-blue-400' : 'text-zinc-500'}`} />
                <span className="truncate">{tab.label}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Sekme içeriği anında değişir (çıkış animasyonu beklenmez); girişte kısa CSS geçişi */}
      <div key={activeSubTab} className="pane-content-in space-y-3">
        {/* Bir sekmede hata olursa yalnızca o sekme etkilenir; sekme değişince sıfırlanır */}
        <SectionErrorBoundary key={activeSubTab} sectionName={SUBTABS.find((t) => t.id === activeSubTab)?.label}>
          {activeSubTab === 'model_check' && <ModelCheckTab trades={trades} levels={levels} onShowTrades={showTrades} />}

          {activeSubTab === 'setup_scorecard' && (
            <div className="space-y-3">
              <EdgeSummaryCard trades={trades} onShowTrades={showTrades} compact />
              <SetupScorecardTab trades={trades} />
            </div>
          )}

          {activeSubTab === 'asia_lab' && <AsiaEdgeLab trades={trades} />}

          {activeSubTab === 'rule_sim' && (
            <div className="space-y-3">
              <RuleSimulatorTab trades={trades} />
              <SameDayCard trades={trades} />
            </div>
          )}
        </SectionErrorBoundary>
      </div>

      <TradeHistoryModal
        isOpen={!!shownTrades}
        onClose={() => setShownTrades(null)}
        title={shownTrades?.title || ''}
        icon={<Compass size={16} className="shrink-0" />}
        trades={shownTrades?.trades || []}
        onEdit={onEdit ? (t) => { onEdit(t); setShownTrades(null); } : undefined}
      />
    </div>
  );
});

export default StrategyOptimizerHub;
