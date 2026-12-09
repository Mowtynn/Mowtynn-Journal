import React from "react";
import { TrendingUp, Timer, Crosshair, Layers, Scale, Globe, Target, Flag } from "lucide-react";
import { SweepTimePicker } from "./SweepTimePicker";
import { SetState, withSelected, Titles, SlideBg } from './shared';
import { keepCase } from '../../constants/constants';
import { FlowStep, FlowProgress, flowSteps } from '../setupFlow/SetupFlow';

/* Kurulum kartındaki alan başlıkları ve tek seçimli düğme gruplarının ortak görünümü */
const LABEL = "text-label font-bold text-zinc-300 uppercase tracking-wide mb-2 flex items-center gap-1.5 font-sans";
const SEGMENT = "w-full grid grid-flow-col auto-cols-fr bg-zinc-950/80 border border-zinc-800/90 rounded-xl p-1 gap-1 shadow-inner";
const segBtn = (on: boolean, onText = "text-blue-300") =>
  `relative min-w-0 h-full flex items-center justify-center px-1.5 rounded-lg text-xs font-sans font-bold tracking-wide uppercase transition-ui duration-150 select-none border border-transparent cursor-pointer ${
    on ? onText : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60"
  }`;
const SEG_ON = "bg-blue-500/20 border-blue-500/40 shadow-xs";
/*
 * Seçim çipleri (Seviye, POI Timeframe, Confirmations): kısa, yan yana dizilen düğmeler. Girdiler İngilizce ve büyük harf
 * (İngilizce harf kuralıyla).
 */
const PILL = "h-8 px-3 rounded-lg border text-xs font-sans font-semibold tracking-wide whitespace-nowrap transition-ui duration-150 cursor-pointer select-none";
const PILL_ON = "bg-blue-500/20 text-blue-200 border-blue-500/50 shadow-xs";
const PILL_OFF = "bg-zinc-950/60 text-zinc-300 border-zinc-800 hover:text-zinc-100 hover:border-zinc-700 hover:bg-zinc-800/50";

/** Tek seçimli çip grubu (aynı çipe tekrar basınca seçim kalkar) */
function PillGroup({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((opt) => {
        const on = value === opt;
        return (
          <button lang="en" key={opt} type="button" role="radio" aria-checked={on} data-selected={on} onClick={() => onChange(on ? "" : opt)} className={`${PILL} ${keepCase(opt) ? "" : "uppercase"} ${on ? PILL_ON : PILL_OFF}`}>
            {opt}
          </button>
        );
      })}
    </div>
  );
}

/* ================= 2. SÜTUN: KURULUM AKIŞI =================
 * Sıra: 1. İşlem Tipi → 2. Seviye (alınan likidite) → 3. POI (Tynn bölgesi, sweep saati · session) → 4. Target (hedef likidite;
 * seçenekleri Seviye listesi: karşı Asia ucu, CRT ucu, PDH/PDL …).
 * Altında Confirmations (SMT, cTrend …). Session her zaman görünür:
 * POI Sweep saatinden otomatik seçilir, tıklanarak değiştirilebilir.
 */
export const SetupChips = React.memo(function SetupChips({
  titles,
  trendTypes,
  selectedTrend,
  setSelectedTrend,
  sweepTime,
  setSweepTime,
  session = "",
  sessions = [],
  onSessionChange,
  poiTimeframes,
  poiTimeframe,
  setPoiTimeframe,
  premiumDiscounts,
  selectedConfirmations,
  setSelectedConfirmations,
  levels = [],
  level = "",
  setLevel,
  target = "",
  setTarget,
  required = [],
  flagMissing = false,
  className = "",
}: {
  titles: Titles;
  trendTypes: string[];
  selectedTrend: string;
  setSelectedTrend: SetState<string>;
  sweepTime: string;
  setSweepTime: SetState<string>;
  /** Geçerli session (otomatik ya da kullanıcının seçtiği) */
  session?: string;
  /** Seçilebilir session listesi */
  sessions?: string[];
  /** Session seçildiğinde (boş değer seçimi kaldırır) */
  onSessionChange?: (v: string) => void;
  poiTimeframes: string[];
  poiTimeframe: string;
  setPoiTimeframe: SetState<string>;
  premiumDiscounts: string[];
  selectedConfirmations: string[];
  setSelectedConfirmations: SetState<string[]>;
  /** Seviye seçenekleri (Tanımlamalar) */
  levels?: string[];
  level?: string;
  setLevel: SetState<string>;
  /** Hedef likidite (seçenekler Seviye listesinden) */
  target?: string;
  setTarget: SetState<string>;
  /** Zorunlu alanlar (Tanımlamalar > Zorunlu Alanlar): başlıkta * ile işaretlenir */
  required?: readonly string[];
  /** Kaydetme denendi ve zorunlu alan eksik: boş zorunlu alanlar kırmızı görünür */
  flagMissing?: boolean;
  className?: string;
}) {
  const { L, H } = titles;
  const tfOptions = withSelected(poiTimeframes, poiTimeframe ? [poiTimeframe] : []);
  const trendOptions = trendTypes.length > 0 ? trendTypes : ["Continuation", "Reversal"];
  const levelOptions = withSelected(levels, level ? [level] : []);
  const targetOptions = withSelected(levels, target ? [target] : []);
  const steps = flowSteps({ level, sweepTime, poiTimeframe, trend: selectedTrend, target });
  // Session seçenekleri: tanımlı liste + (eski kayıtta listede olmayan) mevcut değer
  const sessionOptions = withSelected(sessions, session ? [session] : []);
  // Zorunlu alan işareti ve (kaydetme denendikten sonra) eksik vurgusu
  const isReq = (id: string) => required.includes(id);
  const miss = {
    level: flagMissing && isReq("level") && !level,
    target: flagMissing && isReq("target") && !target,
    trend: flagMissing && isReq("trend") && !selectedTrend,
    sweepTime: flagMissing && isReq("sweepTime") && !sweepTime,
    poiTimeframe: flagMissing && isReq("poiTimeframe") && !poiTimeframe,
    premiumDiscount: flagMissing && isReq("premiumDiscount") && selectedConfirmations.length === 0,
  };
  const lbl = (err: boolean) => (err ? LABEL.replace("text-zinc-300", "text-rose-300") : LABEL);
  const star = (id: string) =>
    isReq(id) ? <span aria-label="zorunlu" title="Zorunlu alan" className="-ml-0.5 text-rose-400/80">*</span> : null;
  // Session seçeneği çoksa (4+) saat seçicinin yanına sığmaz: alt alta tam genişlikte dizilir
  const stackPoi = sessionOptions.length > 3;

  return (
    <div className={`tf-card ${className} bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-4 flex flex-col gap-4 shadow-sm`}>
      <div className="flex items-center gap-2 pb-2.5 border-b border-zinc-800/60">
        <Crosshair size={14} className="text-blue-400" />
        <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider font-sans">{L("setupCard")}</span>
        <FlowProgress steps={steps} />
      </div>

      <div className="flex flex-col">
        {/* 1. İŞLEM TİPİ: Continuation · Reversal */}
        <FlowStep n={1} done={steps[0]} error={miss.trend}>
          <label lang="en" className={lbl(miss.trend)}>
            <TrendingUp size={13} className="text-blue-400" />
            {H("trendTypes", "İŞLEM TİPİ")}
            {star("trend")}
          </label>
          <div role="radiogroup" className={`${SEGMENT} h-10`}>
            {trendOptions.map((tr) => {
              const on = selectedTrend === tr;
              return (
                <button lang="en" key={tr} type="button" role="radio" aria-checked={on} data-selected={on} aria-label={tr} onClick={() => setSelectedTrend(on ? "" : tr)} className={segBtn(on)}>
                  {on && <SlideBg id="trendSlide" className={SEG_ON} />}
                  <span className="relative z-10 truncate">{tr}</span>
                </button>
              );
            })}
          </div>
        </FlowStep>

        {/* 2. SEVİYE: alınan likidite (tek seçim) */}
        <FlowStep n={2} done={steps[1]} error={miss.level}>
          <span lang="en" className={lbl(miss.level)}>
            <Target size={13} className="text-blue-400 shrink-0" />
            {H("levels", "SEVİYE")}
            {star("level")}
          </span>
          {levelOptions.length === 0 ? (
            <div className="h-9 flex items-center px-3 rounded-xl border border-dashed border-zinc-800 text-label text-zinc-500">
              Tanımlamalar'dan seviye ekle
            </div>
          ) : (
            <PillGroup label="Seviye" options={levelOptions} value={level} onChange={setLevel} />
          )}
        </FlowStep>

        {/* 3. POI: Tynn'in oluştuğu bölge (timeframe), altında SWEEP TIME (NY) · SESSION.
            Session her zaman görünür: sweep saati seçilince ona uyan session sessizce seçilir; tıklanarak değiştirilebilir. */}
        <FlowStep n={3} done={steps[2]} error={miss.sweepTime || miss.poiTimeframe}>
          <div className="flex flex-col gap-3.5">
            <div className="min-w-0">
              <span lang="en" className={lbl(miss.poiTimeframe)}>
                <Layers size={13} className="text-blue-400 shrink-0" />
                {H("poiTimeframes", "POI TIMEFRAME")}
                {star("poiTimeframe")}
              </span>
              <PillGroup label="POI Timeframe" options={tfOptions} value={poiTimeframe} onChange={setPoiTimeframe} />
            </div>

            <div className={`grid grid-cols-1 ${stackPoi ? "" : "sm:grid-cols-2"} gap-x-4 gap-y-3.5`}>
              <div className="min-w-0">
                <span lang="en" className={lbl(miss.sweepTime)}>
                  <Timer size={13} className="text-blue-400 shrink-0" />
                  <span className="truncate">{L("sweepTime")}</span>
                  {star("sweepTime")}
                </span>
                <SweepTimePicker value={sweepTime} onChange={setSweepTime} />
              </div>

              <div className="min-w-0">
                <span lang="en" className={LABEL}>
                  <Globe size={13} className="text-blue-400 shrink-0" />
                  <span className="truncate">{H("sessions", "SESSION")}</span>
                </span>
                {sessionOptions.length === 0 ? (
                  <div className="h-10 flex items-center px-3 rounded-xl border border-dashed border-zinc-800 text-label text-zinc-500">
                    Tanımlamalar'dan session ekle
                  </div>
                ) : (
                <div role="radiogroup" aria-label="Session" className={`${SEGMENT} h-10`}>
                  {sessionOptions.map((opt) => {
                    const on = session === opt;
                    return (
                      <button
                        lang="en"
                        key={opt}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        data-selected={on}
                        onClick={() => onSessionChange?.(on ? "" : opt)}
                        className={segBtn(on)}
                      >
                        {on && <SlideBg id="sessionSlide" className={SEG_ON} />}
                        <span className="relative z-10 truncate">{opt}</span>
                      </button>
                    );
                  })}
                </div>
                )}
              </div>
            </div>
          </div>
        </FlowStep>

        {/* 4. TARGET: hedeflenen likidite (tek seçim; seçenekler Seviye listesinden) */}
        <FlowStep n={4} done={steps[3]} error={miss.target} last>
          <span lang="en" className={lbl(miss.target)}>
            <Flag size={13} className="text-blue-400 shrink-0" />
            {L("target")}
            {star("target")}
          </span>
          {targetOptions.length === 0 ? (
            <div className="h-9 flex items-center px-3 rounded-xl border border-dashed border-zinc-800 text-label text-zinc-500">
              Tanımlamalar'dan seviye ekle
            </div>
          ) : (
            <PillGroup label="Target" options={targetOptions} value={target} onChange={setTarget} />
          )}
        </FlowStep>
      </div>

      {/* CONFIRMATIONS (çoklu): SMT, cTrend … — kurulumu niteleyen etiketler */}
      <div className="min-w-0 pt-3.5 border-t border-zinc-800/60">
        <span lang="en" className={lbl(miss.premiumDiscount)}>
          <Scale size={13} className="text-blue-400 shrink-0" />
          {H("premiumDiscounts", "CONFIRMATIONS")}
          {star("premiumDiscount")}
          {selectedConfirmations.length > 1 && (
            <span className="ml-auto text-zinc-500 normal-case tracking-normal font-semibold tabular-nums">{selectedConfirmations.length} seçili</span>
          )}
        </span>
        <div className="flex flex-wrap gap-1.5">
          {withSelected(premiumDiscounts, selectedConfirmations).map((zone) => {
            const on = selectedConfirmations.includes(zone);
            return (
              <button
                lang="en"
                key={zone}
                type="button"
                data-selected={on}
                aria-pressed={on}
                onClick={() => setSelectedConfirmations(on ? selectedConfirmations.filter((x) => x !== zone) : [...selectedConfirmations, zone])}
                className={`${PILL} ${keepCase(zone) ? "" : "uppercase"} ${on ? PILL_ON : PILL_OFF}`}
              >
                {zone}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
});
