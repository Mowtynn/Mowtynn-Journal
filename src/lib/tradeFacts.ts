import type { DefinitionTitles, Trade } from '../types';
import { cleanDefinitionTitleString, DEFAULT_DEFINITION_TITLES } from '../constants/constants';
import { asksEntryClock, tradeConfirmations } from './tradeModel';

export interface TradeFact {
  key: string;
  label: string;
  /** Girilmemişse boş */
  value: string;
}

/**
 * İşlemin girdileri, formdaki sırayla (detay penceresi ve indirilen görsel). Formdan kalkan alanlar yalnızca değeri olan eski
 * işlemlerde bulunur.
 */
export function tradeFacts(t: Trade, titles: DefinitionTitles = DEFAULT_DEFINITION_TITLES): TradeFact[] {
  const fact = (key: keyof DefinitionTitles, value?: string): TradeFact => ({
    key,
    label: cleanDefinitionTitleString(titles[key]) || DEFAULT_DEFINITION_TITLES[key] || '',
    value: value || '',
  });
  const old = [
    fact('levels', t.level),
    fact('sweepTime', t.sweepTime),
    fact('target', t.target),
    fact('premiumDiscounts', tradeConfirmations(t).join(', ')),
    fact('asiaRange', t.asiaRange),
  ];
  return [
    fact('trendTypes', t.trend),
    ...(t.entryNy || asksEntryClock(t) ? [fact('entryClock', t.entryNy)] : []),
    fact('sessions', t.session),
    ...(t.onPlan === undefined ? [] : [{ key: 'onPlan', label: 'Plana Uygun', value: t.onPlan ? 'Evet' : 'Hayır' }]),
    ...old.filter((x) => x.value),
  ];
}
