import type { EdgeStats } from './edgeStats';
import { rnum } from './format';
import { MIN_SAMPLE } from './sampleSize';

/**
 * İşlem başının notu: %95 aralığı; gösterilemiyorsa neden. Yalnızca kazançlar ya da kayıplar seçiliyken (`byResult`) ortalama beklenti
 * değildir. Dar sütunda tek satıra sığar
 */
export function rangeNote({ n, wins, expLo, expHi }: Pick<EdgeStats, 'n' | 'wins' | 'expLo' | 'expHi'>, byResult: boolean): string | undefined {
  if (byResult) return 'Sonuç Filtreli, Beklenti Değil';
  if (n < MIN_SAMPLE) return undefined;
  return expLo === null || expHi === null ? `${wins ? 'Kayıp' : 'Kazanç'} Yok, Aralık Hesaplanmaz` : `%95: ${rnum(expLo)} ile ${rnum(expHi)}R Arası`;
}
