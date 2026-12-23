import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { formatR, rsigned } from "../../lib/format";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { DefinitionTitles, FocusKept, JournalEntry, Trade, WeeklyAnswers } from "../../types";
import {
  addDays,
  buildWeeklyEntry,
  computeWeekReview,
  currentWeekStart,
  findWeeklyEntry,
  focusForWeek,
  isAnswered } from "../../lib/weeklyReview";
import { nyDateKey } from "../../lib/tradingTime";
import { weekObservations } from "../../lib/weekObservations";
import { useAutosave } from "../../hooks/useAutosave";
import { lazyWithPreload, named } from "../../lib/lazyWithPreload";
import { SaveStatus } from "../common/SaveStatus";
import { Segmented } from "../ui/Segmented";

/**
 * Haftalık değerlendirme (Notlar › Haftalık Değerlendirme). Üstte işlemlerden hesaplanan özet (NY haftası), altta
 * üç kısa soru. Cevaplar yazarken kendiliğinden kaydedilir (hafta / sekme değişince yazılan kaybolmaz). Kayıt sabit
 * kimliklidir (weekly-<pazartesi>); istatistik saklanmaz. Bileşen haftaya göre anahtarlanır: her hafta kendi taslağıdır.
 */

// İşlem listesi penceresi yalnızca bir güne / haftanın işlemlerine tıklanınca indirilir
const TradeHistoryModal = lazyWithPreload(() => named(import("../TradeHistoryModal"), "TradeHistoryModal"));

const DAY_SHORT = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const DAY_FULL = ["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"];
const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const EMPTY: WeeklyAnswers = { good: "", avoid: "", focus: "" };

const fmtR = (v: number, d = 2) => formatR(v, d);
const tone = (v: number) => (v > 0 ? "text-emerald-400" : v < 0 ? "text-rose-400" : "text-zinc-300");
const dayTitle = (key: string, index: number) => {
  const [, m, d] = key.split("-").map(Number);
  return `${DAY_FULL[index]}, ${d} ${MONTHS[m - 1]}`;
};
const sameAnswers = (a: WeeklyAnswers, b: WeeklyAnswers) => a.good === b.good && a.avoid === b.avoid && a.focus === b.focus;

const QUESTIONS: { key: keyof WeeklyAnswers; label: string; placeholder: string }[] = [
  { key: "good", label: "Bu hafta neyi iyi yaptım?", placeholder: "Plana sadık kaldığım, iyi yönettiğim işlemler…" },
  { key: "avoid", label: "Neyi tekrar etmemeliyim?", placeholder: "Erken çıkışlar, plansız işlemler, FOMO…" },
  { key: "focus", label: "Gelecek haftanın tek odağı", placeholder: "Tek, ölçülebilir bir hedef (ör. günde en fazla 2 işlem)" },
];

const KEPT: { value: FocusKept; label: string; tone?: "win" | "loss" }[] = [
  { value: "yes", label: "Uydum", tone: "win" },
  { value: "partly", label: "Kısmen" },
  { value: "no", label: "Uymadım", tone: "loss" },
];

export const WeeklyReview = React.memo(function WeeklyReview({
  trades,
  entries,
  weekStart,
  onChangeWeek,
  onSave,
  scope = "",
  scopeName = "Tüm hesaplar",
  onEditTrade,
  onDeleteTrade,
  definitionTitles,
}: {
  /** Üst çubuktaki hesap kapsamının anahtarı ve adı: her kapsamın değerlendirmesi ayrı tutulur */
  scope?: string;
  scopeName?: string;
  trades: Trade[];
  entries: JournalEntry[];
  weekStart: string;
  onChangeWeek: (weekStart: string) => void;
  /** Sessiz kayıt (otomatik kayıt bildirim göstermez) */
  onSave: (entry: JournalEntry) => void;
  onEditTrade?: (trade: Trade) => void;
  onDeleteTrade?: (id: string) => void;
  definitionTitles?: DefinitionTitles;
}) {
  const review = useMemo(() => computeWeekReview(trades, weekStart), [trades, weekStart]);
  // Haftanın işlemlerinden en çok iki olgusal cümle (günlerin dağılımı, kayıplar / en büyük katkı)
  const observations = useMemo(() => weekObservations(review.trades), [review.trades]);
  const entry = findWeeklyEntry(entries, weekStart, scope);
  const prevFocus = focusForWeek(entries, weekStart, scope);
  const thisWeek = currentWeekStart();
  const isFuture = weekStart > thisWeek;

  /* ---------- Cevaplar: yazarken kaydedilir ---------- */
  const autosave = useAutosave(1000);
  const [answers, setAnswers] = useState<WeeklyAnswers>(entry?.weekly ?? EMPTY);
  const latest = useRef(answers);
  const sent = useRef<WeeklyAnswers | null>(null);
  const entryRef = useRef(entry);
  entryRef.current = entry;

  const write = (a: WeeklyAnswers, focusKept?: FocusKept | null) => {
    sent.current = a;
    onSave(buildWeeklyEntry(weekStart, a, entryRef.current, scope, scope ? scopeName : "", focusKept));
  };
  const change = (key: keyof WeeklyAnswers, value: string) => {
    const next = { ...latest.current, [key]: value };
    latest.current = next;
    setAnswers(next);
    autosave.schedule(() => write(next));
  };
  const setKept = (value: FocusKept) => {
    write(latest.current, entryRef.current?.focusKept === value ? null : value);
    autosave.markSaved();
  };

  // Başka cihazdan gelen kayıt: yerelde bekleyen yazı yoksa alınır (kendi kaydımızın yankısı yok sayılır)
  useEffect(() => {
    const incoming = entry?.weekly ?? EMPTY;
    if (sent.current && sameAnswers(sent.current, incoming)) return;
    if (autosave.isPending()) return;
    latest.current = incoming;
    setAnswers(incoming);
  }, [entry?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- Gün / hafta işlemleri ---------- */
  const [list, setList] = useState<{ title: string; trades: Trade[] } | null>(null);
  const [listMounted, setListMounted] = useState(false);
  const openList = (title: string, items: Trade[]) => {
    if (!items.length) return;
    void TradeHistoryModal.preload();
    setListMounted(true);
    setList({ title, trades: items });
  };

  const t = review.totals;
  const p = review.previous;
  // Hafta sonu sütunları yalnızca o günlerde işlem varsa gösterilir
  const shownDays = review.days.filter((d) => d.index < 5 || d.n > 0);
  const maxAbs = Math.max(1, ...shownDays.map((d) => Math.abs(d.netR)));

  return (
    <div className="flex flex-col">
      {/* Hafta ve gezinme */}
      <div className="px-5 sm:px-7 py-4 border-b border-zinc-800 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-zinc-100 tabular-nums">{review.label}</h2>
          <p className="text-label text-zinc-500">
            {scopeName}
            {isAnswered(entry?.weekly) ? ", yazıldı" : weekStart === thisWeek ? ", bu hafta" : ""}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0 -mr-2">
          {weekStart !== thisWeek && (
            <button type="button" onClick={() => onChangeWeek(thisWeek)} className="btn-icon w-auto px-3 text-sm">Bu hafta</button>
          )}
          <button type="button" className="btn-icon" aria-label="Önceki hafta" onClick={() => onChangeWeek(addDays(weekStart, -7))}><ChevronLeft size={19} /></button>
          <button type="button" className="btn-icon" aria-label="Sonraki hafta" disabled={weekStart >= thisWeek} onClick={() => onChangeWeek(addDays(weekStart, 7))}><ChevronRight size={19} /></button>
        </div>
      </div>

      <div className="p-5 sm:p-7 flex flex-col gap-7">
        {/* Haftanın sonucu: işlem sayısına ve günlere tıklayınca o işlemler açılır */}
        {t.n === 0 ? (
          <p className="text-sm text-zinc-400">
            {isFuture ? "Bu hafta henüz başlamadı." : `${weekStart === thisWeek ? "Bu hafta henüz işlem yok" : "Bu hafta işlem yok"}. Yine de haftayı değerlendirebilirsin.`}
            {p.n > 0 && <span className="text-zinc-500 tabular-nums"> Önceki hafta {p.n} işlem, <span className={tone(p.netR)}>{fmtR(p.netR)}</span>.</span>}
          </p>
        ) : (
          <section aria-label="Haftanın sonucu" className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] gap-x-10 gap-y-6 items-center">
            <div className="flex items-end justify-between gap-6">
              <div>
                <p className={`text-3xl font-semibold tabular-nums ${tone(t.netR)}`}>{fmtR(t.netR)}</p>
                <p className="mt-1 text-label text-zinc-500 tabular-nums">{p.n > 0 ? <>önceki hafta {fmtR(p.netR)}</> : "önceki hafta işlem yok"}</p>
              </div>
              <div className="text-right">
                <button type="button" onClick={() => openList(`${review.label}, ${t.n} işlem`, review.trades)} aria-label={`Haftanın ${t.n} işlemini listele`} className="text-base font-medium text-zinc-100 underline decoration-zinc-700 underline-offset-4 hover:decoration-blue-400 cursor-pointer">
                  {t.n} işlem
                </button>
                <p className="mt-1 text-label text-zinc-500 tabular-nums whitespace-nowrap">%{t.winRate.toFixed(0)} kazanma, işlem başı {fmtR(t.expectancy)}</p>
              </div>
            </div>
            <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${shownDays.length}, minmax(0, 1fr))` }}>
              {shownDays.map((d) => (
                <button
                  key={d.key}
                  type="button"
                  disabled={!d.n}
                  onClick={() => openList(`${dayTitle(d.key, d.index)}, ${d.n} işlem`, review.trades.filter((x) => nyDateKey(x.createdAt) === d.key))}
                  aria-label={d.n ? `${DAY_FULL[d.index]}: ${d.n} işlem, ${fmtR(d.netR)}. İşlemleri listele` : `${DAY_FULL[d.index]}: işlem yok`}
                  className="rounded-xl px-1 py-2 min-w-0 text-center enabled:cursor-pointer enabled:hover:bg-zinc-800/60 disabled:cursor-default"
                >
                  {/* Sıfır çizgisi ortada: kazanç yukarı, kayıp aşağı */}
                  <span className="relative block h-12 mb-2" aria-hidden>
                    <span className="absolute inset-x-2 top-1/2 h-px bg-zinc-800" />
                    {d.n > 0 && (
                      <span
                        className={`absolute left-1/2 -translate-x-1/2 w-5 rounded-sm ${d.netR >= 0 ? "bottom-1/2 bg-emerald-400/80" : "top-1/2 bg-rose-400/80"}`}
                        style={{ height: `${Math.max(3, (Math.abs(d.netR) / maxAbs) * 24)}px` }}
                      />
                    )}
                  </span>
                  <span className={`block text-sm font-medium tabular-nums whitespace-nowrap ${d.n ? tone(d.netR) : "text-zinc-600"}`}>
                    {d.n ? <><span className="sm:hidden">{rsigned(d.netR, 1)}</span><span className="hidden sm:inline">{fmtR(d.netR)}</span></> : "—"}
                  </span>
                  <span className="block text-label text-zinc-500">{DAY_SHORT[d.index]}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {observations.length > 0 && (
          <ul className="flex flex-col gap-1.5 text-sm text-zinc-300 border-l-2 border-zinc-700 pl-4">
            {observations.map((o) => <li key={o} className="break-words">{o}</li>)}
          </ul>
        )}

        {prevFocus && !isFuture && (
          <section className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 py-5 border-y border-zinc-800">
            <div className="min-w-0 flex-1 basis-64">
              <p className="text-label text-zinc-500">Bu haftanın odağı</p>
              <p className="mt-0.5 text-base font-medium text-zinc-100 break-words">{prevFocus}</p>
            </div>
            <Segmented<FocusKept> label="Bu haftanın odağına uydun mu?" value={entry?.focusKept ?? ""} onChange={setKept} options={KEPT} className="max-sm:w-full" itemClassName="sm:px-4" />
          </section>
        )}

        {/* Üç soru yan yana: haftayı bir bakışta yaz ve çık */}
        <section aria-label="Sorular" className="flex flex-col gap-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {QUESTIONS.map((q) => (
              <label key={q.key} className="flex flex-col gap-2">
                <span className="text-sm text-zinc-300">{q.label}</span>
                <textarea
                  value={answers[q.key]}
                  onChange={(e) => change(q.key, e.target.value)}
                  onBlur={() => autosave.flush()}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && (e.key === "Enter" || e.key.toLowerCase() === "s")) {
                      e.preventDefault();
                      autosave.flush();
                    }
                  }}
                  placeholder={q.placeholder}
                  rows={4}
                  maxLength={5000}
                  className="field h-auto min-h-28 py-3 resize-y leading-relaxed custom-scrollbar"
                />
              </label>
            ))}
          </div>
          <div className="flex items-center justify-between gap-4 min-h-5">
            <SaveStatus status={autosave.status} savedAt={autosave.savedAt} idle="Yazdıkların kendiliğinden kaydedilir" />
            <span className="text-label text-zinc-500 max-sm:hidden">Odak, gelecek hafta Ana Panel'de durur</span>
          </div>
        </section>
      </div>

      {listMounted && (
        <Suspense fallback={null}>
          <TradeHistoryModal
            isOpen={!!list}
            onClose={() => setList(null)}
            title={list?.title || ""}
            trades={list?.trades || []}
            onEdit={
              onEditTrade
                ? (trade) => {
                    setList(null);
                    onEditTrade(trade);
                  }
                : undefined
            }
            onDelete={onDeleteTrade}
            definitionTitles={definitionTitles}
          />
        </Suspense>
      )}
    </div>
  );
});
