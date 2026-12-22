import React, { useState, useCallback } from 'react';
import { Compass, ClipboardList, FlaskConical, Target } from 'lucide-react';
import { Trade } from '../types';
import { HourPairTab } from './strategy/HourPairTab';
import { SetupScorecardTab } from './strategy/SetupScorecardTab';
import { ModelCheckTab } from './strategy/ModelCheckTab';
import { EdgeSummaryCard } from './deepAnalysis/EdgeCockpit';
import { TradeHistoryModal } from './TradeHistoryModal';
import { RuleSimulatorTab } from './strategy/RuleSimulatorTab';
import { SameDayCard } from './strategy/SameDayCard';
import { SectionErrorBoundary } from './SectionErrorBoundary';
import { SubTabs, type SubTab } from './common/SubTabs';
import { EDGE_PROOF_MIN } from '../lib/sampleSize';


interface StrategyOptimizerHubProps {
  trades: Trade[];
  /** Özet satırlarından açılan işlem listesinde düzenleme */
  onEdit?: (trade: Trade) => void;
}

type LabTab = 'model_check' | 'setup_scorecard' | 'asia_lab' | 'rule_sim';

// Sade laboratuvar, iş akışı sırasıyla: önce ne çalıştığını gör (özet + karne), sonra saat tablosu,
// en son bir kuralı geçmişte dene. Eski "Edge Özeti" karnenin üstüne kısa özet olarak taşındı;
// "Psikoloji & Tilt" kaldırıldı: seri ve zirveden uzaklık karnede alan olarak seçilebilir,
// aynı gün çoklu işlem kartı Kural Simülatörü'nde (günlük kurallarla birlikte).
const SUBTABS: SubTab<LabTab>[] = [
  { id: 'model_check', label: 'Model Kontrolü', title: '100 işlem kararlarının verisi', icon: Target },
  { id: 'setup_scorecard', label: 'Kurulum Karnesi', title: 'Ne çalışıyor, ne sızdırıyor', icon: ClipboardList },
  { id: 'asia_lab', label: 'Saat & Veri', title: 'Giriş saati × parite, veri eksiği', icon: Compass },
  { id: 'rule_sim', label: 'Kural Simülatörü', title: 'Bir kuralı geçmişte dene', icon: FlaskConical },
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
        <Compass className="w-8 h-8 text-zinc-600 mx-auto mb-3" />
        <h4 className="text-sm font-bold text-zinc-200 font-sans">Strateji Geliştirme İçin Yeterli Veri Yok</h4>
        <p className="text-xs text-zinc-500 mt-1 max-w-md mx-auto font-sans">
          İşlem eklerken girdiğin İşlem Tipi, giriş saati ve Session burada Model Kontrolü'ne ve kurulum karnesine dönüştürülür.
        </p>
      </div>
    );
  }

  const total = trades.length;
  // Kanıt eşiğine kadar tek satırlık not
  const collecting = total < EDGE_PROOF_MIN;

  return (
    // Giriş animasyonu Detaylı Analiz'in görünüm sarmalayıcısında (.pane-content-in); burada ikinci bir animasyon yok
    <div className="space-y-3">
      <SubTabs items={SUBTABS} active={activeSubTab} onChange={setActiveSubTab} label="Strateji Lab bölümleri" indicatorId="activeLabTabIndicator" quiet />

      {/* Sekmelerin altında: sekme değişince menü yerinden oynamaz. Model Kontrolü kendi ilerlemesini (100 işlem) gösterir */}
      {collecting && activeSubTab !== 'model_check' && (
        <div className="flex items-center gap-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/60 px-3.5 py-2.5">
          <FlaskConical size={14} className="text-blue-400 shrink-0" />
          <p className="m-0 min-w-0 flex-1 text-label text-zinc-400">Kesin hüküm için en az {EDGE_PROOF_MIN} işlem gerekir; o zamana kadar sonuçlar yön gösterir, karar verdirmez.</p>
          <span className="shrink-0 text-label font-bold tabular-nums text-zinc-200">{total}/{EDGE_PROOF_MIN} işlem</span>
        </div>
      )}

      {/* Sekme içeriği anında değişir (çıkış animasyonu beklenmez); girişte kısa CSS geçişi */}
      <div key={activeSubTab} className="pane-content-in space-y-3">
        {/* Bir sekmede hata olursa yalnızca o sekme etkilenir; sekme değişince sıfırlanır */}
        <SectionErrorBoundary key={activeSubTab} sectionName={SUBTABS.find((t) => t.id === activeSubTab)?.label}>
          {activeSubTab === 'model_check' && <ModelCheckTab trades={trades} onShowTrades={showTrades} />}

          {activeSubTab === 'setup_scorecard' && (
            <div className="space-y-3">
              <EdgeSummaryCard trades={trades} onShowTrades={showTrades} />
              <SetupScorecardTab trades={trades} />
            </div>
          )}

          {activeSubTab === 'asia_lab' && <HourPairTab trades={trades} />}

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
