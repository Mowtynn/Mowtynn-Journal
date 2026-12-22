import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Check, Clock, Minus, Plus, X } from "lucide-react";
import { POPOVER } from "../../lib/motion";
import { formatClockTyping, parseClockTyping } from "../../lib/clockTyping";
import { useAnchoredPopup } from "../../hooks/useAnchoredPopup";

/**
 * Giriş saati: Türkiye saatiyle "HH:mm" alanı. İki yol var:
 * - Klavye: rakamlar doğrudan yazılır, iki nokta kendiliğinden gelir (1320 → 13:20). Yalnızca fare / klavye cihazlarında;
 *   telefonda alan salt okunur kalır ki ekran klavyesi ızgaranın üstünü kapatmasın.
 * - Izgara: tıklayınca saat (00–23) ve dakika (5'er) açılır; dakika ±1 ile ince ayarlanır. Saat seçmek dakikayı kendiliğinden seçmez: değer ancak dakika da seçilince kaydedilir
 * (saat değiştirilirse dakika yeniden seçilir). Değer boşsa "Saat Seç" görünür, çarpı ile temizlenir.
 * Pencerede seçilen saatin New York karşılığı da yazar (grafikteki saatle karşılaştırmak için).
 */
const pad = (n: number) => String(n).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

function parse(v: string): { h: number; m: number } | null {
  const m = /^(\d{2}):(\d{2})$/.exec(v || "");
  return m ? { h: Number(m[1]), m: Number(m[2]) } : null;
}

export const EntryTimePicker = React.memo(function EntryTimePicker({
  value,
  onChange,
  nyValue = null,
}: {
  value: string;
  onChange: (v: string) => void;
  /** Seçili saatin New York karşılığı (işlemin tarihine göre) */
  nyValue?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const pos = useAnchoredPopup({ open, close, anchorRef: boxRef, popupRef: popRef, width: 300, estimate: 380 });
  const cur = parse(value);
  // Seçim taslağı: saat seçilince dakika boş kalır; dakika seçilince değer kaydedilir
  const [draft, setDraft] = useState<{ h: number | null; m: number | null }>({ h: cur?.h ?? null, m: cur?.m ?? null });
  useEffect(() => {
    if (open) setDraft({ h: cur?.h ?? null, m: cur?.m ?? null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Yazılmakta olan metin (null: yazım yok, kayıtlı değer görünür)
  const [typing, setTyping] = useState<string | null>(null);
  const [canType] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(pointer: fine)").matches);
  const typed = typing === null ? null : parseClockTyping(typing);
  const badTyping = typing !== null && typing.replace(/\D/g, "").length >= 4 && !typed;

  const onType = (raw: string) => {
    const text = formatClockTyping(raw);
    setTyping(text);
    // Dört rakam tamamlanınca değer hemen kaydedilir; ızgaradaki seçim de onunla ilerler
    const full = text.replace(/\D/g, "").length === 4 ? parseClockTyping(text) : null;
    if (full) set(full.h, full.m);
    else if (text === "") onChange("");
  };
  /** Alandan çıkınca / Enter: "905" gibi üç rakam da tamamlanır (09:05); eksik ya da geçersiz yazım kayıtlı değere döner */
  const commitTyping = () => {
    if (typing === null) return;
    if (typed) set(typed.h, typed.m);
    setTyping(null);
  };

  const set = (h: number, m: number) => {
    setDraft({ h, m });
    onChange(`${pad(h)}:${pad(m)}`);
  };
  const pickHour = (h: number) => setDraft({ h, m: null });
  const pickMinute = (m: number) => {
    if (draft.h === null) return;
    set(draft.h, m);
  };
  const nudge = (d: number) => {
    if (draft.h === null) return;
    const base = draft.h * 60 + (draft.m ?? 0);
    const t = (base + (draft.m === null ? 0 : d) + 1440) % 1440;
    set(Math.floor(t / 60), t % 60);
  };
  const waitingMinute = draft.h !== null && draft.m === null;

  const cell = (active: boolean) =>
    `h-9 rounded-lg text-xs font-sans font-bold tabular-nums transition-ui border cursor-pointer ${
      active
        ? "bg-blue-500/20 text-blue-200 border-blue-500/50 shadow-xs"
        : "bg-zinc-950/70 text-zinc-300 border-zinc-800 hover:text-white hover:border-zinc-600 hover:bg-zinc-800/60"
    }`;

  return (
    <div className="relative">
      <div
        ref={boxRef}
        className={`h-10 bg-zinc-950/80 border rounded-xl pl-3 pr-1 flex items-center gap-1 transition-ui ${
          badTyping ? "border-rose-500/70" : open ? "border-blue-500/60 ring-1 ring-blue-500/25" : cur ? "border-blue-500/40" : "border-zinc-700/70 hover:border-zinc-500"
        }`}
      >
        <input
          ref={inputRef}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-label="Giriş saati"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-invalid={badTyping || undefined}
          readOnly={!canType}
          placeholder="Saat Seç"
          title={canType ? "Yazabilirsin: 1320 → 13:20" : undefined}
          value={typing ?? value}
          onClick={(e) => {
            setOpen(true);
            // Alan zaten odaktayken tıklanınca da değer seçilir: yazılan rakamlar eskisinin yerine geçer
            if (canType && typing === null) e.currentTarget.select();
          }}
          onChange={(e) => onType(e.target.value)}
          onFocus={(e) => canType && e.currentTarget.select()}
          onBlur={commitTyping}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
              // Enter formu göndermez: yazılan saati tamamlar
              e.preventDefault();
              commitTyping();
              setOpen(false);
            } else if (e.key === "ArrowDown" && !open) {
              e.preventDefault();
              setOpen(true);
            } else if (e.key === "Tab") setOpen(false);
          }}
          className="min-h-0! flex-1 min-w-0 h-full bg-transparent p-0 text-sm font-bold tabular-nums tracking-wide text-blue-200 placeholder:text-zinc-500 placeholder:text-xs placeholder:font-semibold focus:outline-none cursor-pointer"
        />
        {cur && (
          <button
            type="button"
            tabIndex={-1}
            onClick={() => { setTyping(null); onChange(""); }}
            aria-label="Giriş saatini temizle"
            className="h-8 w-7 shrink-0 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-ui cursor-pointer"
          >
            <X size={13} />
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          aria-label={open ? "Saat ızgarasını kapat" : "Saat ızgarasını aç"}
          onClick={() => setOpen((o) => !o)}
          className="h-8 w-8 shrink-0 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-ui cursor-pointer"
        >
          <Clock size={14} className={cur ? "text-blue-400" : undefined} />
        </button>
      </div>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                key="entry-time-popup"
                {...POPOVER}
                ref={popRef}
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                role="dialog"
                aria-label="Giriş saati seç"
                style={{ position: "fixed", ...pos, zIndex: 99999 }}
                className="bg-zinc-900 border border-zinc-700/80 rounded-2xl p-3 shadow-2xl space-y-3"
              >
                {/* Seçili değer + dakika ince ayarı */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-xl font-bold tabular-nums text-zinc-100">
                      {draft.h === null ? "--" : pad(draft.h)}:<span className={waitingMinute ? "text-blue-300" : ""}>{draft.m === null ? "--" : pad(draft.m)}</span>
                    </span>
                    {waitingMinute ? (
                      <span className="text-label font-bold text-zinc-500">dakikayı seç</span>
                    ) : cur && nyValue ? (
                      <span className="text-label font-bold text-zinc-500 tabular-nums">NY {nyValue}</span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" disabled={draft.h === null} onClick={() => nudge(-1)} aria-label="1 dakika geri" className="disabled:opacity-40 disabled:cursor-default h-9 w-9 flex items-center justify-center rounded-lg border border-zinc-700/70 bg-zinc-950 text-zinc-300 hover:text-white hover:border-zinc-500 cursor-pointer transition-ui">
                      <Minus size={14} />
                    </button>
                    <button type="button" disabled={draft.h === null} onClick={() => nudge(1)} aria-label="1 dakika ileri" className="disabled:opacity-40 disabled:cursor-default h-9 w-9 flex items-center justify-center rounded-lg border border-zinc-700/70 bg-zinc-950 text-zinc-300 hover:text-white hover:border-zinc-500 cursor-pointer transition-ui">
                      <Plus size={14} />
                    </button>
                    <button type="button" onClick={close} aria-label="Tamam" title="Tamam" className="h-9 w-9 flex items-center justify-center rounded-lg border border-blue-500/50 bg-blue-500/25 hover:bg-blue-500/40 text-blue-100 cursor-pointer transition-ui">
                      <Check size={15} strokeWidth={2.5} />
                    </button>
                  </div>
                </div>

                <div>
                  <div className="text-label uppercase font-bold text-zinc-400 tracking-wide mb-1.5">Saat</div>
                  <div className="grid grid-cols-6 gap-1">
                    {HOURS.map((h) => (
                      <button key={h} type="button" data-selected={draft.h === h} onClick={() => pickHour(h)} className={cell(draft.h === h)}>
                        {pad(h)}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className={`text-label uppercase font-bold tracking-wide mb-1.5 transition-ui ${waitingMinute ? "text-blue-300" : "text-zinc-400"}`}>Dakika{draft.h === null && <span className="normal-case font-medium text-zinc-500"> · önce saati seç</span>}</div>
                  <div className={`grid grid-cols-6 gap-1 transition-opacity duration-200 ${draft.h === null ? "opacity-40 pointer-events-none" : ""}`}>
                    {MINUTES.map((m) => (
                      <button key={m} type="button" data-selected={draft.m === m} disabled={draft.h === null} onClick={() => pickMinute(m)} className={cell(draft.m === m)}>
                        {pad(m)}
                      </button>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
});
