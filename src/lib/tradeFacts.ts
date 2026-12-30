import type { DefinitionTitles, Trade } from '../types';
import { cleanDefinitionTitleString, DEFAULT_DEFINITION_TITLES } from '../constants/constants';
import { formatR } from './format';
import { priceText } from './market/sources';
import { marketRecord, stopSource, trendOf } from './market/stored';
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
 * işlemlerde bulunur. İşlem Tipi seçilmediyse fiyattan bulunandır. `clock`: aynı dakikada açılmış başka işlem varsa saniyesiyle giriş saati.
 */
export function tradeFacts(t: Trade, titles: DefinitionTitles = DEFAULT_DEFINITION_TITLES, clock = t.entryNy): TradeFact[] {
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
  const f = t.fill;
  const byPrice = priceR(t);
  // Platform stopu yazmadıysa grafikte ve hesapta kullanılan stop kayıtlı sonuçtan bulunmuştur: öyle yazar
  const guessed = f && stopSource(t) === 'result' ? marketRecord(t)!.stop : null;
  return [
    fact('trendTypes', trendOf(t) ?? ''),
    ...(t.entryNy || asksEntryClock(t) ? [fact('entryClock', clock)] : []),
    fact('sessions', t.session),
    ...(f ? [{ key: 'entry', label: 'Giriş', value: priceText(t.asset, f.entry) }, { key: 'exit', label: 'Çıkış', value: priceText(t.asset, f.exit) }] : []),
    ...(f?.stop ? [{ key: 'stop', label: 'Stop', value: priceText(t.asset, f.stop) }] : guessed ? [{ key: 'stop', label: 'Tahmini Stop', value: priceText(t.asset, guessed) }] : []),
    ...(byPrice !== null && Math.abs(byPrice - t.rr) >= APART ? [{ key: 'priceR', label: 'Fiyata Göre', value: formatR(byPrice, 1) }] : []),
    ...(t.onPlan === undefined ? [] : [{ key: 'onPlan', label: 'Plana Uygun', value: t.onPlan ? 'Evet' : 'Hayır' }]),
    ...old.filter((x) => x.value),
  ];
}
