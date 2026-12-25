# Trading Journal

React + Vite + Express + Firebase işlem günlüğü: işlem kaydı (elle ya da ekran görüntüsünden), kendiliğinden çizilen işlem grafiği, R bazlı performans, takvim, notlar, haftalık değerlendirme, payout'lar ve challenge simülatörü.

## Yerel çalıştırma
1. `npm install`
2. `.env.example` dosyasını `.env.local` (veya `.env`) olarak kopyala; `SITE_PASSWORD` doldur. Sunucu bu dosyayı otomatik yükler.
3. `npm run dev` (http://localhost:3000)

## Testler
- `npm test`: hesaplar, tarih ve saat, filtreler, veri modeli, bulut eşitleme kuralları, dışa aktarma ve derlenmiş sunucunun duman testi. Node 22+ gerekir; ek paket yok (`node:test` + `tsx`).
- `npm run lint`: sıkı tip denetimi + testler. Bir hesaplama formülü değişirse burada kırmızıya döner.

## Yayına alma
1. Firebase kuralları ve indeksler (kurallar değiştiğinde, proje klasöründe): `firebase deploy --only firestore:rules,firestore:indexes`
2. Firebase Storage kullanılmaz (ücretsiz planda açılamıyor): işlem grafikleri link olarak tutulur; eski yedeklerdeki gömülü görseller sıkıştırılıp Firestore'daki `images` koleksiyonuna yazılır.
3. Render: repo'yu bağla, `render.yaml` otomatik algılanır. Ortam değişkenleri: `SITE_PASSWORD` (zorunlu), `TOKEN_SECRET` (isteğe bağlı). Başka değişken gerekmez.
4. Firebase Console > Authentication > Settings > Authorized domains listesine yayın alan adını ekle (Google ile giriş için).
5. Kontrol: `npm run lint && npm run build` (lint testleri de çalıştırır), ardından `/api/health` 200 dönmeli.

## Notlar
- `firebase-applet-config.json` içindeki web apiKey gizli değildir; koruma Firestore kurallarıdır.
- Fiyatlar (işlem grafiği ve fiyat analizleri) sunucuda, Yahoo Finance'in herkese açık grafik ucundan alınır; anahtar gerekmez. Kaynak yanıt vermezse uygulamanın geri kalanı etkilenmez, eksik kayıt sonra tamamlanır.
- `public/okuyucu/eng.traineddata.gz`: ekran görüntüsü okuyucusunun dil dosyası (tessdata_fast, Apache-2.0). Öteki iki dosyası derlemede paketten kopyalanır.
- Sunucu sırları (SITE_PASSWORD, TOKEN_SECRET) asla repoya girmez (`.env*` gitignore'da).

## Veri ve senkron davranışı
- Giriş yapılmamışken (misafir) veriler yalnızca bu tarayıcıda durur; ilk girişte o hesaba aktarılır.
- Cihazdaki veri, sahibi olan hesapla işaretlenir. Çıkış yapmadan başka hesapla girilirse eski hesabın verisi yeni hesaba aktarılmaz, cihazdan temizlenir.
- Çıkışta buluta henüz ulaşmamış değişiklikler için kısa süre beklenir; çevrimdışıysa aynı hesapla tekrar girince gönderilir.
- Yeni sürüm yayınlandığında açık sekme eksik kod parçasıyla karşılaşırsa kendini bir kez yeniler.
