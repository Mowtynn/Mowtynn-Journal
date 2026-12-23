/** Bir grubun (session, parite, plana uyan işlemler…) sayısı bundan azsa sonucu soluk yazılır: karar verdirmez */
export const MIN_SAMPLE = 5;

/** "Kanıtlandı" demek için gereken en az işlem: güven aralığı az işlemde (ör. 8) yanıltıcı biçimde sıfırın üstünde kalabilir */
export const EDGE_PROOF_MIN = 30;
