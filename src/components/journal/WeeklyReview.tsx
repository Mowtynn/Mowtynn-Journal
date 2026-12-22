import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { formatR, rnum, rsigned } from "../../lib/format";
import { smartUpper } from '../../constants/constants';
import { ChevronLeft, ChevronRight, CalendarRange, ShieldCheck, ShieldAlert, Trophy, TrendingDown, Target, ListChecks } from "lucide-react";
import type { DefinitionTitles, FocusKept, JournalEntry, Trade, WeeklyAnswers } from "../../types";
import {
  addDays,
  buildWeeklyEntry,
  computeWeekReview,
  currentWeekStart,
  findWeeklyEntry,
  focusForWeek,
  isAnswered,
} from "../../lib/weeklyReview";
import { nyDateKey } from "../../lib/tradingTime";
import { weekObservations } from "../../lib/weekObservations";
import { useAutosave } from "../../hooks/useAutosave";
import { lazyWithPreload, named } from "../../lib/lazyWithPreload";
import { SaveStatus } from "../common/SaveStatus";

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
  return `${DAY_FULL[index]} · ${d} ${MONTHS[m - 1]}`;
};
const sameAnswers = (a: WeeklyAnswers, b: WeeklyAnswers) => a.good === b.good && a.avoid === b.avoid && a.focus === b.focus;

const QUESTIONS: { key: keyof WeeklyAnswers; label: string; placeholder: string }[] = [
  { key: "good", label: "Bu hafta neyi iyi yaptım?", placeholder: "Plana sadık kaldığım, iyi yönettiğim işlemler…" },
  { key: "avoid", label: "Neyi tekrar etmemeliyim?", placeholder: "Erken çıkışlar, plansız işlemler, FOMO…" },
  { key: "focus", label: "Gelecek haftanın tek odağı", placeholder: "Tek, ölçülebilir bir hedef (ör. günde en fazla 2 işlem)" },
];

const KEPT: { value: FocusKept; label: string; on: string }[] = [
  { value: "yes", label: "Uydum", on: "bg-emerald-500/15 border-emerald-500/40 text-emerald-200" },
  { value: "partly", label: "Kısmen", on: "bg-amber-500/15 border-amber-500/40 text-amber-200" },
  { value: "no", label: "Uymadım", on: "bg-rose-500/15 border-rose-500/40 text-rose-200" },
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
  // Haftanın işlemlerinden en çok üç olgusal cümle (USD yönü, gün yoğunluğu, kayıplar / en büyük katkı)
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
  // Kuruşluk kayan nokta farkı yön oku üretmesin
  const delta = Math.round((t.netR - p.netR) * 100) / 100;
  // Hafta sonu sütunları yalnızca o günlerde işlem varsa gösterilir
  const shownDays = review.days.filter((d) => d.index < 5 || d.n > 0);
  const maxAbs = Math.max(1, ...shownDays.map((d) => Math.abs(d.netR)));

  // İşlemsiz haftada sağ sütun boş kalırdı: sorular bütün genişliği yan yana kullanır
  const support = t.n > 0 || observations.length > 0;

  const card = "bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-3.5";
  const tile = "bg-zinc-950/60 border border-zinc-800/70 rounded-xl px-3 py-2 min-w-0";

  return (
    <div className="flex flex-col">
      {/* Başlık + hafta gezinme */}
      <div className="px-4 sm:px-5 py-3 border-b border-zinc-800/80 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-300 flex items-center justify-center shrink-0">
            <CalendarRange size={16} />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-zinc-100 leading-none tabular-nums">{review.label}</h2>
            <p className="text-label text-zinc-500 font-sans mt-1 sm:truncate">
              {scopeName}
              {isAnswered(entry?.weekly) ? " · yazıldı" : weekStart === thisWeek ? " · bu hafta" : ""}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" className="btn-icon" aria-label="Önceki hafta" onClick={() => onChangeWeek(addDays(weekStart, -7))}>
            <ChevronLeft size={16} />
          </button>
          {weekStart !== thisWeek && (
            <button
              type="button"
              onClick={() => onChangeWeek(thisWeek)}
              className="h-8 px-2.5 rounded-lg border border-zinc-700/70 bg-zinc-900 text-label font-bold text-zinc-300 hover:text-white hover:border-zinc-500 transition-ui cursor-pointer"
            >
              Bu hafta
            </button>
          )}
          <button
            type="button"
            className="btn-icon disabled:opacity-30 disabled:cursor-not-allowed"
            aria-label="Sonraki hafta"
            disabled={weekStart >= thisWeek}
            onClick={() => onChangeWeek(addDays(weekStart, 7))}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      <div className="p-3.5 sm:p-4 flex flex-col gap-3">
        {/* Otomatik özet: işlem sayısına ve günlere tıklayınca o işlemler açılır. İşlemsiz haftada boş kutular yerine tek satır */}
        {t.n === 0 ? (
          <p className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 px-3.5 py-2.5 text-xs text-zinc-400">
            {isFuture ? "Bu hafta henüz başlamadı." : `${weekStart === thisWeek ? "Bu hafta henüz işlem yok" : "Bu hafta işlem yok"}. Yine de haftayı değerlendirebilirsin.`}
            {p.n > 0 && (
              <span className="text-zinc-500 tabular-nums"> Önceki hafta {p.n} işlem, <span className={tone(p.netR)}>{fmtR(p.netR)}</span>.</span>
            )}
          </p>
        ) : (
          <section className={`${card} shrink-0`}>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              <div className={tile}>
                <p className="heading-3">Net R</p>
                <div className="flex items-baseline justify-between gap-2">
                  <p className={`text-lg font-bold tabular-nums leading-tight ${tone(t.netR)}`}>{fmtR(t.netR)}</p>
                  {p.n > 0 && (
                    <span className={`text-label font-bold tabular-nums whitespace-nowrap ${tone(delta)}`}>
                      {delta > 0 ? "▲" : delta < 0 ? "▼" : "="} {rnum(Math.abs(delta))}R
                    </span>
                  )}
                </div>
                <p className="text-label text-zinc-500 tabular-nums truncate">{p.n > 0 ? <><span className="sm:hidden">önceki</span><span className="max-sm:hidden">geçen hafta</span> {fmtR(p.netR)}</> : "geçen hafta işlem yok"}</p>
              </div>
              <button
                type="button"
                disabled={!t.n}
                onClick={() => openList(`${review.label} · ${t.n} işlem`, review.trades)}
                aria-label={t.n ? `Haftanın ${t.n} işlemini listele` : "Bu hafta işlem yok"}
                className={`${tile} text-left transition-colors enabled:cursor-pointer enabled:hover:border-zinc-600 enabled:hover:bg-zinc-900/70 group`}
              >
                <p className="heading-3 flex items-center justify-between gap-1">
                  İşlem
                  {t.n > 0 && <ListChecks size={13} className="text-zinc-500 group-hover:text-zinc-300 transition-colors" aria-hidden />}
                </p>
                <p className="text-lg font-bold tabular-nums leading-tight text-zinc-100">{t.n}</p>
                <p className="text-label text-zinc-500 tabular-nums truncate">
                  {t.wins}W · {t.losses}L{t.breakevens ? ` · ${t.breakevens}BE` : ""}
                </p>
              </button>
              <div className={tile}>
                <p className="heading-3">Kazanma oranı</p>
                <p className="text-lg font-bold tabular-nums leading-tight text-blue-300">{t.n ? `%${t.winRate.toFixed(0)}` : "—"}</p>
                <p className="text-label text-zinc-500 tabular-nums truncate">{p.n > 0 ? <><span className="sm:hidden">önceki</span><span className="max-sm:hidden">geçen hafta</span> %{p.winRate.toFixed(0)}</> : `${t.wins} / ${t.n} işlem`}</p>
              </div>
              <div className={tile}>
                <p className="heading-3">Beklenti</p>
                <p className={`text-lg font-bold tabular-nums leading-tight ${tone(t.expectancy)}`}>{t.n ? fmtR(t.expectancy) : "—"}</p>
                <p className="text-label text-zinc-500 truncate">işlem başına</p>
              </div>
            </div>

            <div className="mt-2 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${shownDays.length}, minmax(0, 1fr))` }}>
              {shownDays.map((d) => (
                <button
                  key={d.key}
                  type="button"
                  disabled={!d.n}
                  onClick={() => openList(`${dayTitle(d.key, d.index)} · ${d.n} işlem`, review.trades.filter((x) => nyDateKey(x.createdAt) === d.key))}
                  aria-label={d.n ? `${DAY_FULL[d.index]}: ${d.n} işlem, ${fmtR(d.netR)}. İşlemleri listele` : `${DAY_FULL[d.index]}: işlem yok`}
                  className="rounded-lg border border-zinc-800/70 bg-zinc-950/40 px-2 py-1.5 min-w-0 text-left transition-colors enabled:cursor-pointer enabled:hover:border-zinc-600 enabled:hover:bg-zinc-900/70"
                >
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="text-label font-bold text-zinc-400">{DAY_SHORT[d.index]}</span>
                    <span className="text-label text-zinc-500 tabular-nums">{d.n || ""}</span>
                  </div>
                  {/* Telefonda hücre ~34px: tek ondalık; geniş ekranda diğer ekranlarla aynı iki ondalık */}
                  <p className={`text-xs font-bold tabular-nums whitespace-nowrap ${d.n ? tone(d.netR) : "text-zinc-500 font-normal"}`}>
                    {d.n ? <><span className="sm:hidden">{rsigned(d.netR, 1)}</span><span className="hidden sm:inline">{fmtR(d.netR)}</span></> : "—"}
                  </p>
                  <div className="h-1 mt-1 rounded-full bg-zinc-800/80 overflow-hidden" aria-hidden>
                    {d.n > 0 && (
                      <div className={`h-full rounded-full ${d.netR >= 0 ? "bg-emerald-500/70" : "bg-rose-500/70"}`} style={{ width: `${Math.max(6, (Math.abs(d.netR) / maxAbs) * 100)}%` }} />
                    )}
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Solda sorular, sağda destek kartları. Gözlemler cevap yazmaya yardım eder: telefonda soruların üstünde durur */}
        <div className={`grid grid-cols-1 gap-3 items-start ${support ? "lg:grid-cols-5 lg:grid-rows-[auto_1fr]" : ""}`}>
          {observations.length > 0 && (
            <section className={`${card} lg:col-span-2 lg:col-start-4 lg:row-start-1`}>
              <h4 className="heading-3 mb-1.5">Otomatik gözlemler</h4>
              <ul className="flex flex-col gap-1">
                {observations.map((o) => (
                  <li key={o} className="flex items-start gap-2 text-xs leading-relaxed text-zinc-200">
                    <span aria-hidden className="mt-[7px] h-1 w-1 rounded-full bg-zinc-500 shrink-0" />
                    <span className="min-w-0 break-words">{o}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className={`${card} ${support ? "lg:col-span-3 lg:col-start-1 lg:row-start-1" : ""} ${observations.length > 0 ? "lg:row-span-2" : ""} flex flex-col gap-3`}>
            {prevFocus && !isFuture && (
              <div className="rounded-xl border border-blue-500/25 bg-blue-500/5 px-3 py-2.5 flex flex-col gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <Target size={14} className="text-blue-300 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-label font-bold text-blue-300">Bu haftanın odağı</p>
                    <p className="text-sm text-zinc-100 leading-snug break-words">{prevFocus}</p>
                  </div>
                </div>
                <div role="radiogroup" aria-label="Bu haftanın odağına uydun mu?" className="flex flex-wrap items-center gap-1.5 sm:pl-[22px]">
                  <span className="text-label text-zinc-400 mr-0.5">Uydun mu?</span>
                  {KEPT.map((k) => {
                    const on = entry?.focusKept === k.value;
                    return (
                      <button
                        key={k.value}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setKept(k.value)}
                        className={`h-7 px-2 sm:px-2.5 rounded-lg border text-label font-bold transition-colors cursor-pointer ${
                          on ? k.on : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
                        }`}
                      >
                        {k.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <div className={support ? "flex flex-col gap-3" : "grid grid-cols-1 lg:grid-cols-3 gap-3"}>
              {QUESTIONS.map((q) => (
                <label key={q.key} className="flex flex-col gap-1.5">
                  <span className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                    <span className="text-label font-bold text-zinc-300 uppercase tracking-wide">{smartUpper(q.label)}</span>
                    {q.key === "focus" && <span className={`text-label text-zinc-500 ${support ? "" : "lg:hidden"}`}>Gelecek hafta Ana Panel'de görünür</span>}
                  </span>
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
                    rows={!support ? 5 : q.key === "focus" ? 2 : 3}
                    maxLength={5000}
                    className="w-full min-h-[3rem] bg-zinc-950/80 border border-zinc-700/70 hover:border-zinc-500 focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 rounded-xl px-2.5 py-2 text-[13px] text-zinc-100 placeholder-zinc-500 focus:outline-none transition-ui resize-y leading-relaxed custom-scrollbar"
                  />
                </label>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 min-h-5">
              <SaveStatus status={autosave.status} savedAt={autosave.savedAt} idle="Yazdıkların kendiliğinden kaydedilir" />
              <span className="text-label text-zinc-500 hidden sm:inline">Ctrl + Enter ile hemen kaydet</span>
            </div>
          </section>

          {t.n > 0 && (
            <div className={`lg:col-span-2 lg:col-start-4 ${observations.length > 0 ? "lg:row-start-2" : "lg:row-start-1"} flex flex-col gap-3`}>
              {review.violations.length > 0 ? (
                <section className={`${card} flex flex-col gap-2`}>
                  <h4 className="heading-2">
                    <ShieldAlert size={12} /> Kurallarım
                    <span className="ml-auto text-label font-bold text-zinc-500 normal-case tracking-normal">Verinden çıkan ALMA kuralları</span>
                  </h4>
                  <ul className="flex flex-col gap-1.5">
                    {review.violations.map((v) => (
                      <li key={v.id}>
                        <button
                          type="button"
                          onClick={() => openList(`${v.title} · ${v.count} işlem`, review.trades.filter((x) => v.tradeIds.includes(x.id)))}
                          className="w-full flex items-center justify-between gap-2 rounded-xl border border-rose-500/25 bg-rose-500/5 hover:bg-rose-500/10 px-3 py-1.5 text-left cursor-pointer transition-colors"
                        >
                          <span className="flex items-center gap-1.5 text-xs font-semibold text-rose-200 min-w-0">
                            <ShieldAlert size={13} className="text-rose-300 shrink-0" />
                            <span className="truncate">{v.title}</span>
                          </span>
                          <span className="text-label font-bold tabular-nums text-zinc-400 shrink-0">
                            {v.count}× · <span className={tone(v.costR)}>{fmtR(v.costR)}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : review.avoidRules.length > 0 ? (
                <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 px-3.5 py-2.5 flex flex-col gap-1">
                  <span className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                    <ShieldCheck size={14} className="shrink-0" /> {review.avoidRules.length} ALMA kuralı var, bu hafta hiçbirine girmedin
                  </span>
                  <span className="text-label text-zinc-400 leading-snug">{review.avoidRules.join(" · ")}</span>
                </div>
              ) : (
                // Kural yokken tek satır: yer sorulara kalır
                <p
                  className="flex items-center gap-2 rounded-2xl border border-zinc-800/80 bg-zinc-900/40 px-3.5 py-2.5 text-xs text-zinc-500"
                  title="Bir kurulum grubu %95 güvenle kaybettirdiğinde verinden otomatik bir ALMA kuralı oluşur."
                >
                  <ShieldCheck size={14} className="shrink-0 text-zinc-500" />
                  <span>
                    Verinden çıkan ALMA kuralı henüz yok · {review.priorTrades} işlem incelendi
                  </span>
                </p>
              )}

              <section className={`${card} flex flex-col gap-2`}>
                <h4 className="heading-2">
                  <Trophy size={12} /> Kurulumlar
                  <span className="ml-auto text-label font-bold text-zinc-500 normal-case tracking-normal text-right">İşlem Tipi · Session</span>
                </h4>
                {[
                  { label: "En iyi", row: review.best, icon: <Trophy size={13} className="text-emerald-300 shrink-0" />, empty: "Kazandıran kurulum yok" },
                  { label: "En kötü", row: review.worst, icon: <TrendingDown size={13} className="text-rose-300 shrink-0" />, empty: "Kaybettiren kurulum yok" },
                ].map((x) => (
                  <div key={x.label} className="flex flex-col gap-1 rounded-xl border border-zinc-800/70 bg-zinc-950/40 px-3 py-2.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        {x.icon}
                        <span className="text-label font-bold uppercase tracking-wider text-zinc-500">{smartUpper(x.label)}</span>
                      </span>
                      {x.row && (
                        <span className="text-label font-bold tabular-nums shrink-0">
                          <span className={tone(x.row.netR)}>{fmtR(x.row.netR)}</span>
                          <span className="text-zinc-500"> · {x.row.n} işlem</span>
                        </span>
                      )}
                    </div>
                    <p className={`text-xs font-semibold leading-snug break-words ${x.row ? "text-zinc-200" : "text-zinc-500"}`}>{x.row ? x.row.label : x.empty}</p>
                  </div>
                ))}
              </section>
            </div>
          )}
        </div>
      </div>

      {listMounted && (
        <Suspense fallback={null}>
          <TradeHistoryModal
            isOpen={!!list}
            onClose={() => setList(null)}
            title={list?.title || ""}
            icon={<CalendarRange size={16} className="shrink-0" />}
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
