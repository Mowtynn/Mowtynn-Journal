import React from 'react';
import type { Trade } from '../../types';
import { formatR } from '../../lib/format';
import { partsOf, type SplitDoubt } from '../../lib/ideas';
import type { Coverage } from '../../lib/market/insights';
import { isGuess } from '../../lib/stake';

/** Aynı yönde başka bir giriş açıkken açılmış girişin neden ayrı işlem sayıldığı */
const DOUBTS: Record<SplitDoubt, string> = { account: 'aynı hesapta olduğu bilinmeyen', stop: 'başlangıç stopu bilinmeyen', plan: 'stopu da hedefi de başka olan', lots: 'lotu bilinmeyen' };

/** Riski bölünmüş işlemler nasıl sayıldı, hangi girişler ayrı kaldı, hangi sonuçlar tahmin; hiçbiri yoksa boş */
function countedText(trades: readonly Trade[], doubts: Record<SplitDoubt, number>): string {
  const split = trades.map((t) => partsOf(t).length).filter((n) => n > 1);
  const apart = (Object.keys(DOUBTS) as SplitDoubt[]).filter((k) => doubts[k]);
  const n = apart.reduce((s, k) => s + doubts[k], 0);
  const guessed = trades.filter(isGuess).length;
  return [
    split.length && `Riski bölünmüş ${split.length} işlemin ${split.reduce((s, x) => s + x, 0)} girişi ayrı ayrı sayılmadı: işlemin sonucu, girişlerinin net toplamı bölü toplam başlangıç riski.`,
    n && `Aynı yönde başka bir giriş açıkken açılan ${n} giriş, aynı işlemin parçası olduğu doğrulanamadığı için ayrı işlem sayıldı: ${apart.map((k) => `${DOUBTS[k]} ${doubts[k]}`).join(', ')}.`,
    guessed && `${guessed} işlemin sonucu tahmini: stopu bilinmiyor, girişine yakın kapandığı için 0R sayıldı. Emirler sekmesinin görüntüsünü ekleyince kendiliğinden düzelir.`,
  ].filter(Boolean).join(' ');
}

/**
 * Sayıların kapsamı. Fiyat kartlarının kaç işlemi saydığı: dışarıda kalanlar başka türlü kazanmışsa kartlar bütünü anlatmaz. Kayıtlı R ile
 * fiyattan çıkan R ayrı ölçülerdir, ikisi de adıyla yazar: aralarındaki fark tek başına maliyet değildir. Riski bölünmüş işlemlerin nasıl
 * sayıldığı, doğrulanamayanlar ve tahmini sonuçlar da burada durur
 */
export function CoverageNote({ prices, trades, doubts }: { /** Fiyat kartı yoksa null */ prices: Coverage | null; trades: readonly Trade[]; doubts: Record<SplitDoubt, number> }) {
  const counted = countedText(trades, doubts);
  if (!prices && !counted) return null;
  return (
    <div className="-mt-1 text-center text-label text-zinc-500">
      {prices && <Prices {...prices} />}
      {counted && <p className={prices ? 'mt-0.5 max-sm:mt-1.5' : ''}>{counted}</p>}
    </div>
  );
}

function Prices({ known, all, knownR, outR, outLong, outShort, sure, priceR, sureR }: Coverage) {
  const out = all - known;
  const sides = outLong && outShort ? `${outLong} Long, ${outShort} Short` : `${out > 1 ? 'Hepsi ' : ''}${outLong ? 'Long' : 'Short'}`;
  const parts = [
    `${known}/${all} İşlem`,
    `Kayıtlı ${formatR(knownR)}`,
    sure === known ? `Fiyattan ${formatR(priceR)}` : sure ? `Stopu Yazan ${sure} İşlem: Kayıtlı ${formatR(sureR)}, Fiyattan ${formatR(priceR)}` : 'Stopu Yazan İşlem Yok',
    ...(out ? [`Kapsam Dışı ${out} İşlem, Kayıtlı ${formatR(outR)}, ${sides}`] : []),
  ];
  return (
    <>
      {/* Telefonda her parça kendi satırında */}
      <p className="text-zinc-400">{parts.map((x, k) => <React.Fragment key={k}>{k > 0 && <span className="max-sm:hidden"> · </span>}<span className="inline-block max-sm:block">{x}</span></React.Fragment>)}</p>
      <p className="mt-0.5 max-sm:mt-1.5">
        Kayıtlı R işlemde yazan sonuç, fiyattan R ise platformun giriş, çıkış ve stopundan.{sure < known && ' Stopu platformda yazmayan işlem R ölçen kartlara girmez.'} Az işlemde fark şans olabilir.
      </p>
    </>
  );
}
