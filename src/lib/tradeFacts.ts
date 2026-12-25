import type { DefinitionTitles, Trade } from '../types';
import { cleanDefinitionTitleString, DEFAULT_DEFINITION_TITLES } from '../constants/constants';
import { formatR } from './format';
import { priceText } from './market/sources';
import { reasonText, stepsOf } from './market/steps';
import { asksEntryClock, tradeConfirmations } from './tradeModel';

/** Yazılan sonuç fiyatlarınkinden bu kadar (R) ayrılıyorsa ikisi de görünür */
const APART = 0.3;
/** Platformdaki giriş, çıkış ve stopa göre sonuç (R); stop bilinmiyorsa ya da girişin öteki yanındaysa null */
export function priceR({ fill: f, type }: Pick<Trade, 'fill' | 'type'>): number | null {
  const risk = f?.stop ? (f.entry - f.stop) * (type === 'LONG' ? 1 : -1) : 0;
  return risk > 0 ? ((f!.exit - f!.entry) * (type === 'LONG' ? 1 : -1)) / risk : null;
}

export interface TradeFact {
  key: string;
  label: string;
  /** Girilmemişse boş */
  value: string;
}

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
  const byPrice = priceR(t);
  return [
    fact('trendTypes', t.trend),
    ...(t.entryNy || asksEntryClock(t) ? [fact('entryClock', t.entryNy)] : []),
    fact('sessions', t.session),
    ...(reason ? [{ key: 'reason', label: 'Giriş Sebebi', value: reason }] : []),
    ...(f ? [{ key: 'entry', label: 'Giriş', value: priceText(t.asset, f.entry) }, { key: 'exit', label: 'Çıkış', value: priceText(t.asset, f.exit) }] : []),
    ...(f?.stop ? [{ key: 'stop', label: 'Stop', value: priceText(t.asset, f.stop) }] : []),
    ...(byPrice !== null && Math.abs(byPrice - t.rr) >= APART ? [{ key: 'priceR', label: 'Fiyata Göre', value: formatR(byPrice, 1) }] : []),
    ...(t.onPlan === undefined ? [] : [{ key: 'onPlan', label: 'Plana Uygun', value: t.onPlan ? 'Evet' : 'Hayır' }]),
    ...old.filter((x) => x.value),
  ];
}
