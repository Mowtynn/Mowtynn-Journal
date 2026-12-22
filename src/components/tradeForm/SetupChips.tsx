import React from "react";
import { TrendingUp, Clock, Crosshair, Globe } from "lucide-react";
import { EntryTimePicker } from "./EntryTimePicker";
import { SetState, withSelected, Titles, SlideBg } from './shared';
import { FlowStep, FlowProgress, flowSteps } from '../setupFlow/SetupFlow';

/* Kurulum kartındaki alan başlıkları ve tek seçimli düğme gruplarının ortak görünümü */
const LABEL = "text-label font-bold text-zinc-300 uppercase tracking-wide mb-2 flex items-center gap-1.5 font-sans";
const SEGMENT = "w-full grid grid-flow-col auto-cols-fr bg-zinc-950/80 border border-zinc-800/90 rounded-xl p-1 gap-1 shadow-inner";
const segBtn = (on: boolean, onText = "text-blue-300") =>
  `relative min-w-0 h-full flex items-center justify-center px-1 rounded-lg text-xs font-sans font-bold uppercase transition-ui duration-150 select-none border border-transparent cursor-pointer ${
    on ? onText : "text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/60"
  }`;
const SEG_ON = "bg-blue-500/20 border-blue-500/40 shadow-xs";

/* ================= KURULUM =================
 * 1. İşlem Tipi → 2. Giriş saati (Türkiye) · Session. Session her zaman görünür: giriş saatinin New York karşılığından
 * otomatik seçilir, tıklanarak değiştirilebilir.
 */
export const SetupChips = React.memo(function SetupChips({
  titles,
  trendTypes,
  selectedTrend,
  setSelectedTrend,
  entryClock,
  setEntryClock,
  nyClock = null,
  createdAt,
  session = "",
  sessions = [],
  onSessionChange,
  required = [],
  flagMissing = false,
  className = "",
}: {
  titles: Titles;
  trendTypes: string[];
  selectedTrend: string;
  setSelectedTrend: SetState<string>;
  /** Giriş saati, Türkiye saatiyle "HH:mm" */
  entryClock: string;
  setEntryClock: SetState<string>;
  /** Giriş saatinin New York karşılığı */
  nyClock?: string | null;
  /** İşlemin tarihi: giriş saati sorulmadan önceki kayıtlarda saat istenmez */
  createdAt?: number;
  /** Geçerli session (otomatik ya da kullanıcının seçtiği) */
  session?: string;
  /** Seçilebilir session listesi */
  sessions?: string[];
  /** Session seçildiğinde (boş değer seçimi kaldırır) */
  onSessionChange?: (v: string) => void;
  /** Zorunlu alanlar (Tanımlamalar > Zorunlu Alanlar): başlıkta * ile işaretlenir */
  required?: readonly string[];
  /** Kaydetme denendi ve zorunlu alan eksik: boş zorunlu alanlar kırmızı görünür */
  flagMissing?: boolean;
  className?: string;
}) {
  const { L, H } = titles;
  const trendOptions = trendTypes.length > 0 ? trendTypes : ["Continuation", "Reversal"];
  const steps = flowSteps({ trend: selectedTrend, entryClock, session, createdAt });
  // Session seçenekleri: tanımlı liste + (listede olmayan) otomatik ya da eski kayıttan gelen değer
  const sessionOptions = withSelected(sessions, session ? [session] : []);
  // Zorunlu alan işareti ve (kaydetme denendikten sonra) eksik vurgusu
  const isReq = (id: string) => required.includes(id);
  const miss = {
    trend: flagMissing && isReq("trend") && !selectedTrend,
    entryClock: flagMissing && isReq("entryClock") && !entryClock,
  };
  const lbl = (err: boolean) => (err ? LABEL.replace("text-zinc-300", "text-rose-300") : LABEL);
  const star = (id: string) =>
    isReq(id) ? <span aria-label="zorunlu" title="Zorunlu alan" className="-ml-0.5 text-rose-300">*</span> : null;
  // Session seçeneği çoksa (4+) saat seçicinin yanına sığmaz: alt alta tam genişlikte dizilir
  const stackTime = sessionOptions.length > 3;

  return (
    <div className={`tf-card ${className} bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-4 flex flex-col gap-4 shadow-sm`}>
      <div className="flex items-center gap-2 pb-2.5 border-b border-zinc-800/60">
        <Crosshair size={14} className="text-blue-400" />
        <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider font-sans">{L("setupCard")}</span>
        <FlowProgress steps={steps} />
      </div>

      <div className="flex flex-col flex-1">
        {/* 1. İŞLEM TİPİ: Continuation · Reversal. `grow`: kart uzarsa boşluk adımların arasına gider, altta şerit kalmaz */}
        <FlowStep n={1} done={steps[0]} error={miss.trend} grow>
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

        {/* 2. GİRİŞ SAATİ (Türkiye) · SESSION: saat seçilince ona uyan session sessizce seçilir; tıklanarak değiştirilebilir */}
        <FlowStep n={2} done={steps[1]} error={miss.entryClock} last>
          <div className={`grid grid-cols-1 ${stackTime ? "" : "sm:grid-cols-[132px_minmax(0,1fr)]"} gap-x-4 gap-y-3.5`}>
            <div className="min-w-0">
              <span className={lbl(miss.entryClock)}>
                <Clock size={13} className="text-blue-400 shrink-0" />
                <span className="truncate">{L("entryClock")}</span>
                {star("entryClock")}
                <span className="text-zinc-500 font-semibold">TSİ</span>
              </span>
              <EntryTimePicker value={entryClock} onChange={setEntryClock} nyValue={nyClock} />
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
        </FlowStep>
      </div>
    </div>
  );
});
