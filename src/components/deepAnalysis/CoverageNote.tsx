import React from 'react';
import { formatR } from '../../lib/format';
import type { Coverage } from '../../lib/market/insights';

/**
 * Fiyat kartlarının kaç işlemi saydığı; dışarıda kalanlar başka türlü kazanmışsa kartlar bütünü anlatmaz. Kayıtlı R ile fiyattan çıkan R
 * ayrı ölçülerdir, ikisi de adıyla yazar: aralarındaki fark tek başına maliyet değildir
 */
export function CoverageNote({ known, all, knownR, outR, outLong, outShort, sure, priceR, sureR }: Coverage) {
  const out = all - known;
  const sides = outLong && outShort ? `${outLong} Long, ${outShort} Short` : `${out > 1 ? 'Hepsi ' : ''}${outLong ? 'Long' : 'Short'}`;
  const parts = [
    `${known}/${all} İşlem`,
    `Kayıtlı ${formatR(knownR)}`,
    sure === known ? `Fiyattan ${formatR(priceR)}` : sure ? `Stopu Yazan ${sure} İşlem: Kayıtlı ${formatR(sureR)}, Fiyattan ${formatR(priceR)}` : 'Stopu Yazan İşlem Yok',
    ...(out ? [`Kapsam Dışı ${out} İşlem, Kayıtlı ${formatR(outR)}, ${sides}`] : []),
  ];
  return (
    <div className="-mt-1 text-center text-label text-zinc-500">
      {/* Telefonda her parça kendi satırında */}
      <p className="text-zinc-400">{parts.map((x, k) => <React.Fragment key={k}>{k > 0 && <span className="max-sm:hidden"> · </span>}<span className="inline-block max-sm:block">{x}</span></React.Fragment>)}</p>
      <p className="mt-0.5 max-sm:mt-1.5">
        Kayıtlı R işlemde yazan sonuç, fiyattan R ise platformun giriş, çıkış ve stopundan.{sure < known && ' Stopu platformda yazmayan işlem R ölçen kartlara girmez.'} Az işlemde fark şans olabilir.
      </p>
    </div>
  );
}
