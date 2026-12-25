import type { DefinitionTitles, Trade } from '../types';
import { cleanDefinitionTitleString, DEFAULT_DEFINITION_TITLES } from '../constants/constants';
import { marketOf } from './market/sources';
import { reasonOf } from './market/stored';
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
  const reason = reasonOf(t);
  const f = t.fill;
  return [
    fact('trendTypes', t.trend),
    // Fiyattan kendiliğinden bulunur; bulunamadıysa yeri boş durur, pencereden seçilir
    ...(reason || t.market ? [{ key: 'reason', label: 'Giriş Sebebi', value: reason || '' }] : []),
    ...(t.entryNy || asksEntryClock(t) ? [fact('entryClock', t.entryNy)] : []),
    fact('sessions', t.session),
    ...(f ? [{ key: 'prices', label: 'Giriş ve Çıkış', value: `${priceText(t.asset, f.entry)} → ${priceText(t.asset, f.exit)}` }] : []),
    ...(f?.stop ? [{ key: 'stop', label: 'Stop', value: priceText(t.asset, f.stop) }] : []),
    ...(t.onPlan === undefined ? [] : [{ key: 'onPlan', label: 'Plana Uygun', value: t.onPlan ? 'Evet' : 'Hayır' }]),
    ...old.filter((x) => x.value),
  ];
}
