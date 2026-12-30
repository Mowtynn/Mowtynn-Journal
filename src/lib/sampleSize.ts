/** Bir grubun (session, parite, haftanın günü …) sayısı bundan azsa sonucu soluk yazılır: karar verdirmez */
export const MIN_SAMPLE = 5;

/** Bundan az işlemde örnek sapma olduğundan küçük çıkabilir: güven aralığı en az 1R'lik sapmayla hesaplanır */
export const SMALL_SAMPLE = 30;

/** İlk değerlendirmenin yapılacağı işlem sayısı. Kanıt sınırı değildir: dolunca da yalnızca ortalamanın aralığı yazar */
export const SAMPLE_GOAL = 100;
