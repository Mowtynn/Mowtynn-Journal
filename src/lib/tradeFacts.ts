import type { DefinitionTitles, Trade } from '../types';
import { cleanDefinitionTitleString, DEFAULT_DEFINITION_TITLES } from '../constants/constants';
import { formatR } from './format';
import { partsOf } from './ideas';
import { riskStop } from './market/query';
import { priceText } from './market/sources';
import { marketRecord, stopSource, trendOf } from './market/stored';
import { isGuess } from './stake';
import { asksEntryClock, tradeConfirmations } from './tradeModel';

/** Yazılan sonuç fiyatlarınkinden bu kadar (R) ayrılıyorsa ikisi de görünür */
const APART = 0.3;
/** Platformdaki giriş ve çıkışa, riskin ölçüldüğü stopa göre sonuç (R); stop bilinmiyorsa ya da girişin öteki yanındaysa null */
export function priceR({ fill: f, type }: Pick<Trade, 'fill' | 'type'>): number | null {
  const stop = riskStop(f);
  const risk = stop ? (f!.entry - stop) * (type === 'LONG' ? 1 : -1) : 0;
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
 * `idea`: girişin parçası olduğu, riski bölünmüş işlem (lib/ideas); istatistiklere onun sonucu girer.
 */
export function tradeFacts(t: Trade, titles: DefinitionTitles = DEFAULT_DEFINITION_TITLES, clock = t.entryNy, idea: Trade = t): TradeFact[] {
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
  const stop = riskStop(f);
  const byPrice = priceR(t);
  // Platform stopu yazmadıysa grafikte ve hesapta kullanılan stop kayıtlı sonuçtan bulunmuştur: öyle yazar
  const guessed = f && stopSource(t) === 'result' ? marketRecord(t)!.stop : null;
  // Emirdeki ilk stop ile kapanıştaki ayrıysa (stop yolda taşınmış) ikisi de adıyla yazar; R ilkinden ölçülür
  const last = f?.first?.stop && f.stop && f.stop !== f.first.stop ? f.stop : null;
  return [
    fact('trendTypes', trendOf(t) ?? ''),
    ...(t.entryNy || asksEntryClock(t) ? [fact('entryClock', clock)] : []),
    fact('sessions', t.session),
    ...(f ? [{ key: 'entry', label: 'Giriş', value: priceText(t.asset, f.entry) }, { key: 'exit', label: 'Çıkış', value: priceText(t.asset, f.exit) }] : []),
    ...(stop ? [{ key: 'stop', label: last ? 'İlk Stop' : 'Stop', value: priceText(t.asset, stop) }] : guessed ? [{ key: 'stop', label: 'Tahmini Stop', value: priceText(t.asset, guessed) }] : []),
    ...(last ? [{ key: 'lastStop', label: 'Kapanıştaki Stop', value: priceText(t.asset, last) }] : []),
    ...(isGuess(t) ? [{ key: 'guess', label: 'Sonuç', value: 'Tahmini, Stopu Bilinmiyor' }] : []),
    ...(byPrice !== null && Math.abs(byPrice - t.rr) >= APART ? [{ key: 'priceR', label: 'Fiyata Göre', value: formatR(byPrice, 1) }] : []),
    ...(partsOf(idea).length > 1 ? [{ key: 'split', label: 'Bölünmüş Risk', value: `${partsOf(idea).length} Giriş, İşlemin Sonucu ${formatR(idea.rr, 1)}` }] : []),
    ...old.filter((x) => x.value),
  ];
}
