import type { DefinitionTitles, Trade } from '../types';
import { cleanDefinitionTitleString, DEFAULT_DEFINITION_TITLES } from '../constants/constants';
import { marketOf } from './market/sources';
import { reasonText, stepsOf } from './market/steps';
import { asksEntryClock, tradeConfirmations } from './tradeModel';

export interface TradeFact {
  key: string;
  label: string;
  /** Girilmemişse boş */
  value: string;
}

/** Fiyat, paritenin yazıldığı basamakla: 1.20500, 4120.50 */
const priceText = (asset: string, v: number): string => v.toFixed(marketOf(asset)?.source.digits ?? 5);

/**
 * İşlemin girdileri, formdaki sırayla (detay penceresi ve indirilen görsel). Formdan kalkan alanlar yalnızca değeri olan eski
 * işlemlerde bulunur. Fiyat kaydı olan işlemde giriş sebebi Kural Kontrolü'nde yazar.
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
  const reason = stepsOf(t) ? '' : reasonText(t);
  const f = t.fill;
  return [
    fact('trendTypes', t.trend),
    ...(t.entryNy || asksEntryClock(t) ? [fact('entryClock', t.entryNy)] : []),
    fact('sessions', t.session),
    ...(reason ? [{ key: 'reason', label: 'Giriş Sebebi', value: reason }] : []),
    ...(f ? [{ key: 'entry', label: 'Giriş', value: priceText(t.asset, f.entry) }, { key: 'exit', label: 'Çıkış', value: priceText(t.asset, f.exit) }] : []),
    ...(f?.stop ? [{ key: 'stop', label: 'Stop', value: priceText(t.asset, f.stop) }] : []),
    ...(t.onPlan === undefined ? [] : [{ key: 'onPlan', label: 'Plana Uygun', value: t.onPlan ? 'Evet' : 'Hayır' }]),
    ...old.filter((x) => x.value),
  ];
}
