import React from 'react';
import { Check } from 'lucide-react';
import { caseInsensitiveEquals, smartUpper } from '../../constants/constants';

/* ------------------------------------------------------------------ */
/* Ortak filtre parçaları: projedeki tüm filtreler bu boyut, renk ve    */
/* yazı ölçüsünü kullanır (Filtreleme menüsü, işlem listesi, analiz).  */
/* ------------------------------------------------------------------ */

/** Filtre alanı başlığı */
export const FILTER_LABEL = 'text-label uppercase font-bold tracking-wider text-zinc-400';

/** Filtrelerdeki sayı / metin kutusu */
export const FILTER_INPUT =
  'w-full h-8 bg-zinc-950 border border-zinc-800 hover:border-zinc-600 focus:border-blue-500 focus:ring-1 focus:ring-blue-500/30 rounded-lg px-2.5 text-xs font-bold text-zinc-100 placeholder-zinc-500 focus:outline-none transition-ui [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';

/** Filtrelerdeki açılır seçim kutusu (native select) */
export const FILTER_SELECT =
  'h-8 sm:h-7 bg-zinc-950 border border-zinc-800 hover:border-zinc-600 focus:border-blue-500 rounded-lg px-2 text-label font-bold font-sans text-zinc-200 focus:outline-none transition-ui cursor-pointer';

/** Seçili renk: "Tümü" nötr, genel seçim marka mavisi; sonuç / yön için kazanç yeşili, kayıp kırmızısı (projedeki WIN / LOSS / BE renkleriyle aynı) */
type FilterTone = 'brand' | 'win' | 'loss' | 'neutral';
const TONE_ACTIVE: Record<FilterTone, string> = {
  brand: 'bg-blue-500/15 border-blue-500/40 text-blue-200',
  win: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200',
  loss: 'bg-rose-500/15 border-rose-500/40 text-rose-200',
  /** "Tümü" (filtre yok) seçimi: nötr */
  neutral: 'bg-zinc-800 border-zinc-600/70 text-zinc-100',
};
const CHIP_IDLE = 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:bg-zinc-800 hover:border-zinc-700 hover:text-zinc-100';

/** Tek filtre düğmesi (çoklu ya da tekli seçim) */
export const FilterChip = ({
  active,
  onClick,
  children,
  tone = 'brand',
  check = true,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  tone?: FilterTone;
  /** Seçiliyken tik işareti (çoklu seçimde açık, "Tümü" gibi tekli seçimde kapalı) */
  check?: boolean;
  /** Kısaltılmış etiketin tam adı */
  title?: string;
}) => (
  <button
    type="button"
    lang="en"
    title={title}
    aria-pressed={active}
    onClick={onClick}
    className={`h-9 sm:h-8 px-3 inline-flex items-center gap-1 rounded-lg border text-label font-bold font-sans uppercase tracking-wider whitespace-nowrap transition-ui cursor-pointer select-none ${
      active ? TONE_ACTIVE[tone] : CHIP_IDLE
    }`}
  >
    {active && check && <Check size={10} className="shrink-0" />}
    {/* Türkçe ve İngilizce karışık etiketler doğru büyük harfe çevrilir (Giriş → GİRİŞ, Session → SESSION) */}
    {typeof children === 'string' ? smartUpper(children) : children}
  </button>
);

/** Düğme satırı (sarılır) */
export const FilterChipRow = ({ children, scroll = false }: { children: React.ReactNode; scroll?: boolean }) => (
  <div className={`flex flex-wrap gap-1.5 ${scroll ? 'max-h-36 overflow-y-auto custom-scrollbar' : ''}`}>{children}</div>
);

const toggleIn = (list: string[], v: string) =>
  list.some((x) => caseInsensitiveEquals(x, v)) ? list.filter((x) => !caseInsensitiveEquals(x, v)) : [...list, v];

/** Çoklu seçim: boş seçim = "Tümü" */
export const PillMultiSelect = ({
  options,
  selectedValues,
  onChange,
  labelOf,
}: {
  options: string[];
  selectedValues: string[];
  onChange: (v: string[]) => void;
  /** Düğmede gösterilecek kısa ad (kayıtlı değer değişmez) */
  labelOf?: (v: string) => string;
}) => (
  <FilterChipRow scroll>
    <FilterChip tone="neutral" active={selectedValues.length === 0} check={false} onClick={() => onChange([])}>
      Tümü
    </FilterChip>
    {options.map((option) => (
      <FilterChip
        key={option}
        active={selectedValues.some((v) => caseInsensitiveEquals(v, option))}
        onClick={() => onChange(toggleIn(selectedValues, option))}
      >
        {labelOf ? labelOf(option) : option}
      </FilterChip>
    ))}
  </FilterChipRow>
);

/** İşlem sonucu (WIN / LOSS / BREAKEVEN), çoklu */
export const StatusMultiSelect = ({ selectedValues, onChange }: { selectedValues: string[]; onChange: (v: string[]) => void }) => (
  <FilterChipRow>
    <FilterChip tone="neutral" active={selectedValues.length === 0} check={false} onClick={() => onChange([])}>
      Tümü
    </FilterChip>
    {([['WIN', 'win'], ['LOSS', 'loss'], ['BREAKEVEN', 'brand']] as const).map(([v, tone]) => (
      <FilterChip key={v} tone={tone} active={selectedValues.some((x) => caseInsensitiveEquals(x, v))} onClick={() => onChange(toggleIn(selectedValues, v))}>
        {v}
      </FilterChip>
    ))}
  </FilterChipRow>
);

/** Yön (LONG / SHORT), çoklu */
export const TypeMultiSelect = ({ selectedValues, onChange }: { selectedValues: string[]; onChange: (v: string[]) => void }) => (
  <FilterChipRow>
    <FilterChip tone="neutral" active={selectedValues.length === 0} check={false} onClick={() => onChange([])}>
      Tümü
    </FilterChip>
    {([['LONG', 'win'], ['SHORT', 'loss']] as const).map(([v, tone]) => (
      <FilterChip key={v} tone={tone} active={selectedValues.includes(v)} onClick={() => onChange(toggleIn(selectedValues, v))}>
        {v}
      </FilterChip>
    ))}
  </FilterChipRow>
);


/**
 * Filtre penceresinin alanı: başlık + düğmeler hep açık (aç/kapa yok, seçenekler tek bakışta görünür).
 * Seçim varsa başlık maviye döner; "Tümü" düğmesi alanı temizler.
 */
export const FilterField = ({ title, active = false, hint, children }: { title: string; active?: boolean; hint?: string; children: React.ReactNode }) => (
  <fieldset className="m-0 p-0 border-0 min-w-0 flex flex-col gap-1.5">
    <legend className={`p-0 float-left w-full text-label uppercase font-bold tracking-wider ${active ? 'text-blue-300' : 'text-zinc-400'}`}>
      {smartUpper(title)}
    </legend>
    {children}
    {hint && <p className="text-label text-zinc-500 leading-snug">{hint}</p>}
  </fieldset>
);
