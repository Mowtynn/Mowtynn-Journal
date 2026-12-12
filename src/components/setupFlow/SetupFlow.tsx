import type { ReactNode } from "react";
import { Check } from "lucide-react";

/**
 * Kurulum akışı — işlem ekleme formu ile işlem detayının ortak dili.
 *
 * Kurulum girdileri bir kurulumun gerçek zaman sırasıyla, dikey bir ray üzerinde adım adım dizilir:
 *   1. İşlem Tipi  →  2. Seviye (Asia'nın ötesindeki referans)  →  3. POI (sweep saati · session)  →  4. Target
 *   ardından isteğe bağlı ek bilgi: Confirmations
 * Adım tamamlanınca düğümü mavi bir onay işaretine döner ve ray bir sonraki adıma doğru ışır: formda neyin eksik kaldığı,
 * detayda kurulumun nasıl geliştiği tek bakışta okunur.
 */

/** Adım düğümü + ray. Düğüm, adımın ilk satırındaki başlıkla aynı hizada durur. */
export function FlowStep({
  n,
  done,
  last = false,
  dense = false,
  error = false,
  children,
}: {
  n: number;
  done: boolean;
  /** Zorunlu bir alan boş kaldı (kaydetme denendikten sonra): düğüm kırmızı */
  error?: boolean;
  last?: boolean;
  /** Detay görünümü: adımlar arası boşluk daha dar */
  dense?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[22px_minmax(0,1fr)] gap-x-3">
      <div className="flex flex-col items-center" aria-hidden>
        <span
          className={`-mt-[3px] w-[22px] h-[22px] shrink-0 rounded-full border flex items-center justify-center text-label font-bold tabular-nums leading-none transition-ui duration-300 ${
            done
              ? "bg-blue-500/20 border-blue-500/60 text-blue-200 shadow-[0_0_12px_rgba(59,130,246,0.28)]"
              : error
                ? "bg-rose-500/10 border-rose-500/60 text-rose-300 shadow-[0_0_12px_rgba(244,63,94,0.22)]"
                : "bg-zinc-950 border-zinc-700 text-zinc-500"
          }`}
        >
          {done ? <Check size={11} strokeWidth={3} /> : n}
        </span>
        {!last && (
          <span
            className={`w-px flex-1 mt-1 rounded-full transition-colors duration-300 ${
              done ? "bg-gradient-to-b from-blue-500/60 to-zinc-800/80" : "bg-zinc-800/80"
            }`}
          />
        )}
      </div>
      <div className={`min-w-0 ${last ? "" : dense ? "pb-3" : "pb-4"}`}>{children}</div>
    </div>
  );
}

/** Akışın ilerlemesi: adım başına kısa çizgi + "2/3" (tamamlanan adım sayısı) */
export function FlowProgress({ steps }: { steps: boolean[] }) {
  const done = steps.filter(Boolean).length;
  const all = done === steps.length;
  return (
    <span className="ml-auto flex items-center gap-2 select-none" title={`${done} / ${steps.length} adım tamamlandı`}>
      <span className="flex items-center gap-1" aria-hidden>
        {steps.map((s, i) => (
          <span
            key={i}
            className={`h-1 w-4 rounded-full transition-colors duration-300 ${s ? (all ? "bg-emerald-400/80" : "bg-blue-400/80") : "bg-zinc-800"}`}
          />
        ))}
      </span>
      <span className={`text-label font-bold tabular-nums ${all ? "text-emerald-300" : done ? "text-blue-300" : "text-zinc-500"}`}>
        {done}/{steps.length}
      </span>
    </span>
  );
}

/**
 * Kurulumun dört adımının tamamlanma durumu (form ve detay aynı kuralı kullanır):
 * 1. İşlem Tipi → 2. Seviye (Asia'nın ötesindeki referans) → 3. POI sweep saati (· session) → 4. Target (hedef likidite).
 * POI bölgesi girilmez, türetilir (İşlem Tipi · SMT Sweep etiketi). Confirmations ve Asia Range isteğe bağlı ek
 * bilgidir; adım sayılmaz (boş kalması kurulumu eksik göstermez).
 */
export function flowSteps(v: {
  level?: string | null;
  sweepTime?: string | null;
  trend?: string | null;
  target?: string | null;
}): boolean[] {
  return [!!v.trend, !!v.level, !!v.sweepTime, !!v.target];
}
