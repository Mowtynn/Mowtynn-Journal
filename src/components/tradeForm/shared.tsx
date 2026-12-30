import React, { useMemo } from "react";
import { Trade, DefinitionTitles, AccountCategory } from "../../types";
import { DEFAULT_DEFINITION_TITLES, cleanDefinitionTitleString, getTradeAccountKind } from "../../constants/constants";
import { trendOf } from '../../lib/market/stored';
import { toNyInput, trInput } from '../../lib/tradingTime';

/** İşlem formu: bölümlerin ortak sabitleri, türleri ve yardımcıları */

export type Num = number | "";
export type Direction = "LONG" | "SHORT" | "";
export type SetState<T> = React.Dispatch<React.SetStateAction<T>>;
type TitleFn = (key: keyof DefinitionTitles) => string;

/** Seçili değer Tanımlamalar'dan silinmiş olsa bile (düzenleme modunda) chip olarak görünsün */
export const withSelected = (list: string[], selected: string[]) => {
  const extra = selected.filter((x) => x && !list.includes(x));
  return extra.length > 0 ? [...list, ...extra] : list;
};

const numOr = (v: unknown): Num => (typeof v === "number" && Number.isFinite(v) ? v : "");
export { statusOfR } from '../../lib/tradeModel';

/**
 * Formun ilk değerleri doğrudan işlemden (ya da boş) kurulur. Eskiden form önce boş çizilip
 * ardından bir efekt ~30 alanı tek tek doldurup/sıfırlıyordu: açılışta fazladan bir tam çizim.
 */
export function buildInitial(t: Trade | null) {
  return {
    asset: t?.asset || "",
    // Yön yeni işlemde boş başlar (unutulup LONG kalmasın); kayıt için seçmek zorunlu
    type: (t?.type === "LONG" || t?.type === "SHORT" ? t.type : "") as Direction,
    accountKind: (t ? getTradeAccountKind(t) : null) as AccountCategory | null,
    trend: (t && trendOf(t)) || "",
    entryClock: t?.entryNy || "",
    rrValue: numOr(t?.rr),
    notes: t?.notes || "",
    screenshot: t?.screenshot || null,
    // Düzenlemede işlemin kayıtlı günü; yeni işlemde şu anki işlem günü
    tradeDate: t?.createdAt ? toNyInput(t.createdAt) : trInput(),
  };
}

/** Form başlıkları (Tanımlamalar > Form Başlıkları): başlık nesnesi değişmedikçe aynı fonksiyonlar */
export function useTitles(definitionTitles: DefinitionTitles) {
  return useMemo(() => {
    const T: TitleFn = (key) => cleanDefinitionTitleString(definitionTitles[key]) || cleanDefinitionTitleString(DEFAULT_DEFINITION_TITLES[key]) || "";
    /** Tanım listesi başlıkları (ör. definitionTitles.sessions || "Session") */
    const H = (key: keyof DefinitionTitles, fallback: string) => cleanDefinitionTitleString(definitionTitles[key]) || fallback;
    return { T, H };
  }, [definitionTitles]);
}
