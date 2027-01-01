# Değişiklik Özeti

## Hata düzeltmeleri
- firestore.rules: herkes herkesin verisine erişebiliyordu -> sahibine özel kurallar. Yayın: `firebase deploy --only firestore:rules`
- server.ts: /api/proxy-image ve /api/resolve-tv SSRF'e açıktı -> IP/host/yönlendirme doğrulaması, sadece image, 15 MB sınırı; sabit zamanlı parola karşılaştırması; verify-token rate limit; PORT env desteği
- AddTradeForm: düzenlemede tarih/saat değişikliği kaydedilmiyordu
- strategyAnalytics: saat/gün analizi NY saatine çevrildi; saat formatı tekilleştirildi; Monte Carlo gerçek R dağılımından ve sabit tohumla; Asia range kovaları parite medyanına göre
- App.tsx: silinen işlemlerin eski cihazdan geri yüklenmesi engellendi
- exportTrades: TP Target, Premium/Discount, NY saati, bias, spread, çıkış nedeni, potansiyel R, R bazlı PF/beklenti
- AICoPilotModal: yeni alanlar + NY saati gönderiliyor

## Yeni
- src/components/AsiaEdgeLab.tsx + src/lib/asiaAnalytics.ts + src/lib/tradingTime.ts
- Strateji laboratuvarında "Asia Edge Lab" sekmesi
- İşlem formunda opsiyonel: 1H/4H bias, çıkış nedeni, spread

## Doğrulama
Ağ kapalıydı; tam build çalıştırılmadı. Önce: `npm install && npm run lint && npm run build`

## 2. tur: tasarım + yayına hazırlık
- index.css: ince overlay scrollbar'lar (hover'da belirir), sürekli scrollbar kaldırıldı, klavye odak halkası geri geldi (önceden tüm odak çerçeveleri kapalıydı), azaltılmış hareket desteği, tabular rakamlar, 9–11px yazılar biraz büyütüldü, dokunmatikte daha büyük form alanları, çift font yüklemesi kaldırıldı
- package.json: eksik `html2canvas` eklendi (build'i kırıyordu), kullanılmayan `canvas` (native) ve `glob` kaldırıldı, engines eklendi
- server.ts: `node dist/server.cjs` artık NODE_ENV olmasa da dev (Vite) modunda açılmıyor; hash'li dosyalar immutable, diğerleri 1 saat cache
- storage.rules: sadece kendi klasörüne, sadece image, 5 MB sınırı
- render.yaml, README.md (yayın adımları), index.html (color-scheme, theme-color)
- Silindi: kök dizindeki tek seferlik .py scriptleri, bun.lock (çift lock dosyası)

## 3. tur: sadeleştirme, akıcılık, konfor
- İşlem ekleme: 1H/4H Bias ve Spread alanları kaldırıldı. Bunlara bağlı analiz kartları (Bias Uyumu, parite spread çipleri, kapsama satırları, kombinasyon boyutu), detay satırları, dışa aktarma sütunları ve AI Co-Pilot alanları da çıkarıldı. Eski işlemlerdeki mevcut bias/spread değerleri düzenleme sırasında silinmez (veri korunur).
- Detaylı Analiz: üst metrikler anında çizilir, ağır panel ilk boyamadan sonra kesintiye uğramayan bir geçişle bağlanır (sabit yükseklikli iskelet, sayfa zıplamaz). `calculateAdvancedMetrics` aynı işlem dizisi için önbelleğe alındı. Hesaplama formülleri değişmedi.
- Strateji & Edge Laboratuvarı: sekme şeridi artık kaydırılmıyor; sağ/sol butonlarla kayıyor, seçilen sekme otomatik görünür alana getiriliyor. KPI şeridi kaydırma yerine satıra sarılıyor.
- Pencere açılınca arka planın kayması: `scrollbar-gutter: stable` + scroll kilidinde (desteklemeyen tarayıcılar için) padding telafisi; kilidi olmayan 6 bileşendeki pencereye kilit eklendi; modal overlay'e `overscroll-contain`.
- CSS: buton/input varsayılan geçişleri `@layer base` içine alındı (Tailwind sınıfları ezilmiyor) ve `transform` geçişi kaldırıldı (motion animasyonlarıyla çakışıp gecikme yaratıyordu); tablo satırlarındaki `content-visibility` kaldırıldı (sütun genişliği zıplaması).
- Firebase kuralları (firestore.rules, storage.rules, indexes) değiştirilmedi.

## Doğrulama notu (5. tur)
Ağ kapalı olduğu için `npm install` / `npm run build` bu ortamda çalıştırılamadı. TypeScript ile sözdizimi ve tanımsız isim taraması yapıldı (yeni hata yok). Yayından önce: `npm install && npm run lint && npm run build`.

## 4. tur: site genelinde hata ve anormallik taraması
- server.ts: `trust proxy` eklendi (Render arkasında tüm kullanıcılar tek IP görünüyordu; parola rate limit'i herkes için ortak sayılıyordu). Global 10 MB JSON sınırı `/api/voice-to-*` rotalarının 50 MB sınırını 413 ile kesiyordu, düzeltildi. Var olmayan `/api/*` ve eksik dosya istekleri artık HTML yerine 404 döner. Merkezi hata yakalayıcı (yığın izi sızmaz), `SIGTERM` ile düzgün kapanış, başlangıç hatalarında temiz çıkış, `x-powered-by` kapatıldı.
- vite.config.ts (PWA): `/api` istekleri service worker fallback'inden hariç tutuldu, eski önbellekler temizleniyor, yeni sürüm hemen devralıyor; geliştirme modunda SW kapatıldı.
- index.html: `viewport-fit=cover` (çentikli telefonlarda safe-area boşlukları çalışsın).
- Erişilebilirlik: Strateji Laboratuvarı'nda tüm kontrollerin klavye odak çerçevesini kapatan sınıflar kaldırıldı; `target="_blank"` bağlantısına `rel="noopener noreferrer"` eklendi.
- Firebase kuralları yine değiştirilmedi.

## 5. tur: Ekonomik Takvim kaldırıldı + akıcılık ve arayüz
**Kaldırılan:** Ekonomik Takvim sekmesi tamamen silindi — `EconomicCalendar.tsx`, App.tsx'teki sekme/tip/render dalı, `vite.config.ts` içindeki `/api/economic-calendar` ucu, `index.html`'deki `tradingview-widget.com` preconnect'i ve AI Co-Pilot'ta artık olmayan özelliğe yapılan atıf.

**Geç yükleme yok:** Projede `React.lazy`, `Suspense`, dinamik `import()` veya arka plan ön yüklemesi yok. Tüm kod ve kütüphaneler (xlsx, jspdf, html2canvas, html-to-image dahil) statik import'tur; font CSS'i de normal (bloklayan) stylesheet olarak yüklenir.

**Akıcılık:**
- Sekmeler keep-alive: bir sekme ilk ziyarette kurulur, sonra bellekte kalır ve yalnızca gizlenir/gösterilir. Sekme geçişi ağır ekranı (Detaylı Analiz vb.) yeniden kurmaz. Giriş animasyonu CSS'tedir (`.tab-pane`, 200 ms, bitince transform kalmaz).
- vite.config.ts `manualChunks`: `id.includes('react')` kontrolü lucide-react, react-markdown, react-virtuoso, react-hot-toast gibi paketleri de `vendor-react` içine çekiyordu; yalnızca çekirdek paketlerle sınırlandı.
- Hareket sistemi: Tailwind geçişleri varsayılan 160 ms ve `cubic-bezier(0.16, 1, 0.3, 1)`. Motion süreleri 0.1 / 0.15 / 0.2 s, `easeOut` yerine aynı eğri.
- 177 `transition-all`, yeni `transition-ui` sınıfına çevrildi (yalnızca renk, gölge, opaklık, transform; width/height/margin canlandırılmaz). 4 ilerleme çubuğu `transition-[width]`. `duration-*` / `ease-*` yine ezebilir.
- Kalıcı `will-change` / `translate3d` / `backface-visibility` katman zorlamaları kaldırıldı (sekme sarmalayıcıları, 40 yerde kullanılan `ValueTransition`, dialog seçicileri, `.gpu-layer`). Pencerelerin giriş/çıkış animasyonlarındaki geçici `willChange` korundu.
- Buton basılma efekti bağımsız `scale` özelliğiyle yumuşak geçer (motion ile çakışmaz).
- Kaydırma çubuğu: her elemanda `:hover/:focus-within` yerine yalnızca kaydırılabilir alanlarda. Yumuşak kaydırma yalnızca "hareketi azalt" tercihi yoksa.

**Arayüz:**
- Yazı: `text-rendering: auto`, kerning/optik boyut açık, başlıklarda `text-wrap: balance`; tekrar eden font blokları birleştirildi.
- Toast bildirimleri tema renklerine hizalandı (kart rengi, kart kenarlığı, ana metin rengi, daha yumuşak gölge).
- Sekme çubuğuna `tablist`/`tab`/`aria-selected` rolleri eklendi (ekran okuyucu ve klavye).
- `MotionConfig reducedMotion="user"`: işletim sisteminde "hareketi azalt" açıksa motion animasyonları da yumuşar.
- Kullanılmayan `tabEnter` keyframe'i silindi.

**Firebase:** `firestore.rules`, `storage.rules`, `firestore.indexes.json`, `firebase.json`, `.firebaserc` ve config dosyaları bayt bayt aynı (karşılaştırıldı).

**Doğrulama notu:** Ağ kapalı olduğundan `npm install` / `npm run build` bu ortamda çalıştırılamadı. Tüm `src` + `server.ts` + `vite.config.ts` için TypeScript sözdizimi taraması ve tanımsız-isim karşılaştırması yapıldı. Yayından önce: `npm install && npm run lint && npm run build`, ardından `/api/health` 200 dönmeli.

## 6. tur: sıfır geç yükleme / sıfır gecikmeli render
- Sekmeler artık açılışta hep birlikte kurulur (`visitedTabs` kaldırıldı); sekme geçişi yalnızca göster/gizle.
- Detaylı Analiz: ağır panel iki kare bekletilmeden ilk çizimde gelir; `HeavyPanelSkeleton`, `useDeferredValue`, `startTransition` silindi.
- İşlem listesi filtreleri ve metrik modu (R/PnL) geçişi anında uygulanır (ertelenmiş değer yok).
- `content-visibility: auto` (`.cv-auto`, `.cv-card`) kaldırıldı; ekran dışı içerik geç çizilmez.
- Kullanılmayan `TabPanel.tsx` silindi.
- Arayüz: sekme çubuğunda ok tuşları / Home / End ile gezinme, yatay çubuk gizli, belirgin odak halkası; kartlarda yumuşak kenarlık vurgusu.
- Doğrulama: ağdan npm paketleri indirilemedi (kayıt sunucusu erişimi reddetti), bu yüzden derleme çalıştırılamadı; yalnızca TypeScript sözdizimi taraması yapıldı. Yayından önce: `npm install && npm run lint && npm run build`.

## 7. tur: gizli sekmeleri dondurma
- `TabPane`: gizli sekmenin alt ağacı son aktif render'da dondurulur; Firestore güncellemeleri ve modal açılışları sırasında gizli 4 sekme boşuna yeniden render edilmez. Sekme açıldığında güncel veriyle çizilir. Animasyonlara dokunulmadı.
- `scroll-padding-top`: yapışkan üst çubuğun altında kalan öğeler için.
- Not: bu tur da derleme çalıştırılamadı (npm kayıt sunucusu erişimi reddedildi).

## 8. tur: yükleme paralelliği
- vite.config.ts: xlsx/jspdf/html2canvas/html-to-image ve react-markdown ailesi ayrı `vendor-export` / `vendor-markdown` parçalarına ayrıldı (hepsi statik import; paralel indirilir, uygulama kodu değişince önbellekten gelir). `reportCompressedSize` kapatıldı (build hızlanır).
- index.html: ilk boyamada beyaz parlama olmaması için koyu arka plan, kullanılmayan `s3.tradingview.com` preconnect'i silindi.
- Derleme bu ortamda yine çalıştırılamadı; ilk build'de parça çıktısına bakın.

## 9. tur: tablo hizası, animasyon, işlem formu, navigasyon, senkron
**Ana panel işlem geçmişi:** satır ve sütunlar tam ortalandı (`.trade-table`: tüm hücreler yatay + dikey ortalı, eşit dikey boşluk; son sütundaki 6 px'lik kayma giderildi). Satırlardaki `contain: layout` (`cv-auto`) kaldırıldı. Boş durum hücresi 7 yerine 8 sütunu kapsıyor.

**Animasyon hataları:**
- İşlem listesi sayfa değiştirirken `AnimatePresence` (sync) eski ve yeni `<tbody>`'yi aynı anda DOM'da tutuyordu (satırlar çift görünüp zıplıyordu) -> düz `<tbody key=sayfa>` + kısa CSS belirme.
- Tablo sarmalayıcısındaki `transform-gpu` kaldırıldı (bulanık yazı, yapışkan başlık ve katman sorunları).
- Sayfalama metni/butonları kırpılmış sayfa (`effectivePage`) ile çalışıyor.

**İşlem ekleme:** "Çıkış nedeni" projeden tamamen kaldırıldı (form, tip, detay penceresi, Asia Edge Lab kartı, dışa aktarma sütunu, AI Co-Pilot verisi, eksik veri listesi). Eski kayıtlardaki alan bir sonraki düzenlemede buluttan da silinir. Tüm form butonlarına ortak seçme/geçiş animasyonu: renk-kenar-gölge geçişi, basınca küçülme, seçilince tek seferlik "pop + halka" (`data-selected`). İşlem durumu, Setup kalitesi ve Trend yapısı grupları büyütüldü (daha yüksek, geniş dolgu, sütun oranı 5/6/3).

**Navigasyon:** üst çubukta logo solda, butonlar sağda (masaüstünde de); çubuk daha ince/dar. Sekme şeridi içeriğine göre daralır.

**Detaylı Analiz > işlem geçmişi indirme menüsü:** tablonun yapışkan başlığı (z-20) başlık çubuğunun (z-10) üstüne biniyor, menü altta kalıp tıklanamıyordu -> başlık z-30, menü z-60.

**Senkron:** `handleDeleteTrade` ve `handleDeleteTradesByPlatform` silinecek kaydı `setTrades` güncelleyicisinin içinde yakalıyordu; güncelleyici gecikmeli çalışınca `deleteDoc` hiç çağrılmıyor ve silinen işlem bulutta kalıp geri geliyordu. Artık mevcut listeden okunuyor; bulut hatasında kullanıcı bilgilendirilip kayıt geri yükleniyor. İşlem kaydetme bulutta başarısız olursa da uyarı gösteriliyor.

**Doğrulama:** ağ kapalı, `npm install` / `npm run build` çalıştırılamadı. `tsc` ile sözdizimi + kullanılmayan/tanımsız isim taraması yapıldı: yeni hata yok. Yayından önce: `npm install && npm run lint && npm run build`.

## 6. tur: tablo hizası, sertifika animasyonları, akıcılık
- TradeList: sütun başlıklarındaki sıralama oku artık akış dışında (absolute) duruyor; başlık yazısı hücrenin tam ortasında. Tarih hücresinde masaüstünde görünmeyen boş kutu (auto-margin yüzünden içeriği sağa itiyordu) kaldırıldı. Tarih, Parite, Yön, RR, Sonuç, Kâr/Zarar, Platform ve İşlem içerikleri başlıklarla aynı eksende.
- CertificatesView: yeni eklenen kayıt yay (spring) animasyonuyla girer + 2 kez genişleyip sönen renkli halka (Fon: mavi, Payout: yeşil); kayıt hangi sayfaya düştüyse o sayfa otomatik açılır; sayfa değişince kartlar kademeli girer.
- Tıklama animasyonları: Yeni Ekle / Kaydet / Sil butonlarında basma geri bildirimi, görsel alanında tıklanan noktadan dalga efekti, önizleme tıklanan küçük resmin konumundan büyüyerek açılır, sayı kartları değişince yumuşak geçiş yapar.
- Akıcılık: sertifika kartları React.memo + sabit callback'ler; animasyonlar yalnızca transform/opacity. Tüm <img> etiketlerine decoding="async" (base64 ekran görüntüleri ana iş parçacığını bloklamaz). lazy/Suspense kullanılmıyor.
- Firebase kuralları değiştirilmedi. Ağ kapalı olduğundan build çalıştırılamadı; yayından önce: `npm install && npm run lint && npm run build`.

## 7. tur: veri senkronu ve tek hareket sistemi
**Veri**
- Başka cihazda silinen not / günlük / sertifika, bu cihazın snapshot'ında yeniden buluta yazılıp geri geliyordu (işlemlerde bu daha önce düzeltilmişti). Üçü de artık işlemlerle aynı kuralı kullanıyor: yerel kayıtlar yalnızca ilk sunucu snapshot'ında yüklenir, sonrasında bulut tek doğru kaynak. Tek ortak `watchCollection` yardımcısı kullanılıyor (setState içindeki yan etkili setDoc çağrıları kalktı).
- Kaydı buluta yazılırken (görsel yükleme dahil) gelen bir snapshot yeni kaydı listeden silip tekrar getirmesin diye "yazımı süren kayıtlar" korunuyor (işlem, not, günlük, sertifika).
- Sertifika görseli yüklenirken kayıt silinirse artık buluta geri yazılmıyor.
- Kaydet/sil fonksiyonları listelere bağımlı olmaktan çıktı (ref ile güncel listeyi okuyor); kimlikleri sabit, Notlar/Günlük/Sertifikalar ekranları veri değişince gereksiz yeniden çizilmiyor.
- localStorage yazımı tek noktaya indi (useLocalStorageState). Sekme gizlenirken/kapanırken bekleyen yazma anında tamamlanır; tekrarlı JSON.stringify ve setState içindeki yan etkiler kaldırıldı. Hafıza dolarsa tek tip uyarı gösterilir.
- Günlük ekranındaki "Günün İşlemleri" artık Dashboard ve İşlem Listesi ile aynı işlem kümesini (aktif hesap + genel filtreler) kullanıyor; eskiden tüm işlemleri gösterip sayılar uyuşmuyordu. W/L sayacında BE artık "L" sayılmıyor.

**Hareket**
- `src/lib/motion.ts`: tek EASE eğrisi, süre ve spring ayarları. 26 dosyadaki dağınık eğri/yay/süre değerleri buraya bağlandı (0.16/0.26/0.28/0.34 gibi yakın süreler standartlara çekildi, easeInOut/easeOut → EASE).
- index.css: Tailwind `ease-out` sınıfı da aynı eğriyi kullanıyor (CSS ve motion artık aynı hissi veriyor).
- Firebase kuralları değiştirilmedi. Ağ kapalı olduğundan build çalıştırılamadı: `npm install && npm run lint && npm run build`.

## 10. tur: pencere sistemi, navigasyon çubuğu, AI Co-Pilot
**Navigasyon çubuğu pencere açılınca kayboluyordu (kök neden):** scroll kilidi `<html>` ile birlikte `<body>`'ye de `overflow: hidden` veriyordu; `body` ayrıca `overflow-x: hidden` taşıdığı için kilit anında kendi kaydırma kabı oluyor ve `position: sticky` üst çubuk, sayfa aşağı kaydırılmışken görünümden çıkıyordu. Ayrıca modal arka planı (%80 koyu) neredeyse siyah olan çubuğu zaten görünmez yapıyordu.
- `useBodyScrollLock`: yalnızca `<html>` kilitlenir. `index.css`: `body { overflow-x: clip }` (desteklemeyen tarayıcıda `hidden` yedeği).
- Tüm pencere katmanları `.modal-layer` ile navigasyon çubuğunun ALTINDAN başlar (`--nav-h`, App.tsx'te ResizeObserver ile ölçülür); çubuk açık pencerede de net ve yerinde görünür. Tek karartma rengi: `.modal-dim`. Ortalanmış pencereler çubuğun altındaki alana sığacak şekilde sınırlandı.

**Tek açılış / kapanış animasyonu:** `lib/motion.ts` → `MODAL_BACKDROP`, `MODAL_PANEL`, `POPOVER`, `PANE`. 21 arka plan ve 24 panel, 5 dışa aktarma/hesap menüsü, tarih-saat seçici açılır penceresi aynı hareketi kullanır (açılış 0.28 s expo-out, kapanış 0.18 s, aynı yoldan geri).
- **Kapanış animasyonu görünmeyen pencereler (kök neden):** App.tsx'te `{isPlatformMenuOpen && <DefinitionsManagerModal/>}`, `{isAuthModalOpen && <AuthModal/>}`, `{isCopilotOpen && <AICoPilotModal/>}` kalıbı bileşeni anında söküyordu, çıkış animasyonu hiç oynamıyordu. Yeni `useExitMount` kancası bileşeni çıkış bitene kadar bağlı tutar.
- Tarih-saat seçici açılır penceresine (iki sürüm) açılış/kapanış animasyonu eklendi (önceden anında kapanıyordu).
- Denetim penceresi (AuditReport) de aynı sisteme bağlandı; kalıcı `will-change` sınıfları ve modal arka planındaki `backdrop-blur` kaldırıldı.

**AI Co-Pilot yenilendi:**
- Proje tasarım diline uyumlu başlık/panel (`bg-bg-modal`, `border-border-card`, `shadow-modal`); başlıkta aktif filtreye göre "N / M işlem analiz ediliyor" bilgisi.
- Sekme şeridinde kayan gösterge (spring), sekme içerik geçişi `PANE` ile (önceden 0.12 s `linear`).
- Yeni mesajlar yay animasyonuyla girer (eskiler tekrar animasyonlanmaz), "Analiz ediliyor" için üç noktalı yazıyor göstergesi, yazı alanı içeriğe göre büyür.
- Otomatik kaydırma: 4 ayrı zamanlayıcı yerine tek `scrollTo` (sekme açılışında anında, yeni mesajda yumuşak).
- Tanımsız olan `copilot-scrollbar` / `hide-scrollbar` sınıfları tanımlandı.
- Hazır analizler güncel projeye göre: "Silver Bullet" yerine "Asia Range" (performans özeti + girdi analizi + edge önerileri) ve "Haftalık Oyun Planı" eklendi; kaldırılan Spread özelliğine yapılan atıf silindi.
- Yüzen AI butonu pencere açılınca nazikçe gizlenir, kapanınca geri gelir (hover/tap geri bildirimi).

**Doğrulama notu:** ağ kapalı olduğundan `npm install` / `npm run build` çalıştırılamadı. Tüm `src` için TypeScript sözdizimi taraması (JSX etiket dengesi dahil) ve eksik import taraması yapıldı: hata yok. Yayından önce: `npm install && npm run lint && npm run build`.

## 11. tur: News Day, Strateji, Asia Range FVG, güvenlik, yedekleme
- İşlem formu: News Day/Bank Holiday (Var/Yok, varsayılan Yok), altında Strateji ve Asia Range FVG. Tüm form başlıkları Tanımlamalar > Form Başlıkları'ndan, tüm listeler kendi sekmelerinden düzenlenir.
- Yeni alanlar: Trade.newsDay (boolean), strategy, asiaRangeFvg. Asia Edge Lab, Strateji Laboratuvarı, Excel, detay penceresi, AI Co-Pilot ve yedeğe dahil.
- Tanımlamalar: yeniden adlandırma işlemlerdeki değeri de günceller; başlık anahtarı hatası (Liquidity Sweep) düzeltildi.
- Yedek: içe aktarma eksik alanları (premiumDiscount, accountCategory, newsDay...) silmiyor; başarısız yükleme/sıfırlamada yanlış "başarılı" bildirimi kaldırıldı; sıfırlama tüm yerel anahtarları temizler.
- Güvenlik: site jetonu artık süreli HMAC imzalı (eski sha256(parola) jetonu geçersiz, bir kez yeniden giriş gerekir); parola limiti yalnızca başarısız denemeleri sayar, jeton doğrulama ayrı limit; /api/resolve-tv ve /api/proxy-image jeton ister; ağ hatasında oturum düşmez. İsteğe bağlı TOKEN_SECRET.
- trading_definitions_revision artık kullanıcı listelerini sıfırlamıyor.
- Derleme bu ortamda çalıştırılamadı (ağ kapalı): `npm install && npm run lint && npm run build`.

## 12. tur: form sadeleştirme ve akıcılık
- İşlem formu: Strateji/Asia FVG altındaki çizgi kaldırıldı; buton, yazı ve boşluklar bir kademe küçültüldü (pencere içi kaydırma gerekmez). Asia Range FVG varsayılanı Var / Yok (eski varsayılanı değiştirmemiş kullanıcılar otomatik taşınır).
- Performans: ana sayfa panelleri `useMemo` ile yalıtıldı; pencere aç/kapa artık dashboard, tablo ve grafikleri yeniden çizmez.
- Performans: `useAfterPaint` ile filtre ve tanımlama pencerelerindeki ağır hesaplar açılış animasyonunun ilk karesinden sonraya ertelendi.

## 13. tur: animasyon bütünlüğü ve senkron
- Pencere taraması: 19 bileşendeki tüm pencereler AnimatePresence + MODAL_* ile açılıp kapanıyor. Eksik 3 yer tamamlandı: Rapor "görüntü hazırlanıyor" katmanı, Verileri Sıfırla onay kutusu, Ayarlar menüsü (ortak POPOVER hareketi).
- Senkron: bulut ayar yankıları (kendi yazdığımız değişiklik) aynıysa state güncellenmez; kapatma fonksiyonları kararlı (useCallback), pencereler gereksiz yeniden çizilmez.

## 14. tur: AI Co-Pilot çökmesi
- AICoPilotModal: `inputPrompt` durumu, onu kullanan useEffect'ten SONRA tanımlıydı (TDZ). Pencere açılırken "Cannot access 'b' before initialization" hatası veriyordu. Tanım effect'ten önceye alındı.
- Tüm proje için tanımlanmadan kullanım taraması yapıldı (hook bağımlılıkları, useMemo/useState gövdeleri): başka örnek bulunmadı.

## 15. tur: açılış çökmesi (React #31)
- App.tsx: 12. turda ana paneller `mainPanes` değişkenine alınırken üçlü ifadenin içinde `{mainPanes}` yazılmıştı. JavaScript bunu `{ mainPanes: ... }` nesnesi olarak okudu; React nesne çizemediği için şifreden hemen sonra uygulama çöktü. `mainPanes` doğrudan döndürülecek şekilde düzeltildi.
- Aynı kalıp (koşullu dalda tek başına `{ifade}`) tüm .tsx dosyalarında tarandı; başka örnek yok.

## 16. tur: gerçek derleme ve tarayıcı testiyle yenileme
Bu tur, proje kullanıcının bilgisayarında `npm install`, `npm run lint`, `npm run build` ve tarayıcıda uçtan uca test edilerek yapıldı.

**Hatalar**
- Sunucu `.env` / `.env.local` dosyasını okumuyordu: yerelde şifre hiç tanımlanmıyor, giriş "parola yapılandırılmamış" diyordu. Artık yükleniyor (Render paneli değişkenlerini ezmez).
- Yerelde canlı yenileme (HMR) sabit 443 portuna bağlanmaya çalışıp her açılışta düşüyordu. Port artık yalnızca `HMR_CLIENT_PORT` verilirse değişir.
- `npm run lint` 4 tip hatası veriyordu (kullanılmayan değişken, sertifika sayaç tipi, Form Başlıkları başlık anahtarı). Lint temiz.
- Şifre ekranı: hata yazısı alttaki butonların üstüne biniyordu; Enter bazı ortamlarda formu göndermiyordu.
- İşlem formu: kısa ekranlarda kaydet/iptal butonları pencerenin dışına taşıyordu. Form açıkken bulut senkronu platform listesini güncellerse girilen her şey sıfırlanıyordu.
- Türkçe tarayıcıda İngilizce terimler "MİTİGATİON", "EQUİLİBRİUM" gibi yazılıyordu (CSS büyük harf + tr dili). Değerler artık İngilizce kuralıyla, Türkçe başlıklar Türkçe kuralıyla büyütülüyor (`smartUpper`).
- Tarih: günlük/haftalık istatistikler UTC'ye göre gruplanıyordu; Türkiye'de 00:00–03:00 arası işlemler takvimde bir gün, Detaylı Analiz'de bir önceki gün görünüyordu. Hepsi yerel güne hizalandı (`localDateKey`). Yedek ve dışa aktarma dosya adlarındaki tarih de yerel.

**İşlem ekleme akışı**
- Kaydedilmemiş değişiklik koruması: Esc, X, İptal veya arka plan tıklaması önce onay çubuğu gösterir ("Düzenlemeye dön" / "Kaydetmeden çık").
- Ctrl/Cmd + Enter her alandan kaydeder; ipucu alt çubukta.
- Yeni işlemde imleç pariteye gelir (yalnızca fare/klavye cihazlarında). Parite listesi ok tuşları + Enter ile seçilir.
- "Son kurulumu kopyala": son işlemin parite, platform ve strateji seçimlerini uygular (sonuç, pip, not ve News Day kopyalanmaz).
- Parite boşsa alan kırmızı vurgulanır ve odaklanır.

**Tasarım**
- 1366×768 ekranda form kaydırmasız sığıyor: grafik linki notlar sütununa taşındı, MAE/MFE/Asia Range tek satır, Setup Kalitesi + Trend Yapısı yan yana, orta sütun genişletildi, teknik matris yeniden eşleştirildi.
- Dashboard kartları 640 piksel üstünde iki sütun.
- Onay çubuğu ile aksiyon butonları beklemesiz çapraz geçiş yapar.
- 102 ikon butonuna erişilebilir ad ve üzerine gelince ipucu eklendi.

**Test edilenler (tarayıcıda):** şifre (yanlış/doğru, Enter, Beni Hatırla), işlem ekle/düzenle/kaydet, tüm sekmeler, 15 strateji alt sekmesi, Tanımlamalar'ın 18 sekmesi, yeniden adlandırmanın işlemlere yansıması, AI Co-Pilot ve sekmeleri, filtre, ayarlar ve hesap menüleri, işlem detayı, not/günlük/sertifika, yedek al → sıfırla → yedekten yükle döngüsü. Konsol hatası: 0.

## Tur: sadeleştirme + prop hesapları
- Ölü kod temizliği: Liquidity Sweep / Konsept alanları ve listeleri, eski `entry`/`htfBias`/`spreadPips` alanları (eski kayıtlar açılışta normalize edilir), `/api/tts`, `/api/stock-prices`, `/api/proxy-image`, kullanılmayan export'lar (FUNDED/CHALLENGE/DEMO_PLATFORMS, isFundedPlatform, getAuthHeaders, calculateExpectancy, DUR), eski localStorage anahtarları.
- News Day: varsayılan seçimsiz; tam kayıtta Var/Yok zorunlu (hızlı kayıtta değil).
- Prop hesapları (Ayarlar > Prop Hesaplarım): challenge/funded, bakiye, günlük/max DD (statik/trailing), kâr hedefi, risk %, başlangıç tarihi. Ana panelde özet şerit. Patladı/Geçti/Arşivle, "aynı ayarlarla yeni hesap". Yedek + bulut senkronu.
- İşlem formu: RİSK ($) alanı; R = |PnL| ÷ risk otomatik (R elle yazılırsa elle değer korunur). Hesap seçilince risk = bakiye × risk %.
- Hızlı kayıt: "Son kurulumu kopyala"nın solunda. Yalnızca temel bilgiler + sonuç; `quickEntry` işaretiyle kaydedilir, tam formla kaydedilince kalkar.
- Sistem Bütünlüğü: hatalı + eksik kayıt listesi, "Tamamla" ile işlemi düzenlemede açar; eksik yoksa onay mesajı.
- AI Co-Pilot: kişilikler, sohbet, görsel, sesli okuma, Sağlık & Disiplin sekmesi kaldırıldı. Yalnızca Hızlı Analizler (14 şablon, alanlara uygun) + Kaydedilenler. Sunucu istemi dengeli, örneklem büyüklüğü zorunlu, uydurma skor/korelasyon yok.
- Metrik düzeltmeleri: beklenti = net R ÷ işlem (BE dahil) ana panel ve Derin Analiz'de; Derin Analiz nakit toplamı BE PnL'ini atlıyordu; seri (runs) testi BE'yi kayıp sayıyordu; ısı haritası BE'yi atlıyor ve yerel günü kullanıyordu (NY günü + BE dahil); AdvancedMetrics kombinasyonları çift sayıyordu; Strateji Optimizer'dan konfluans/skor/sahte öneri kartları kaldırıldı, içgörüler n ≥ 10 ister.
- Raporlar: Denetim raporunda uydurma model/"tick stream" metinleri ve rastgele checksum kaldırıldı, PDF artık çok sayfalı; yazdırma raporunda rastgele "güvenlik kodu" yerine tarih/işlem sayısı; metrik/işlem geçmişi pencerelerinde sabit yükseklikler mobilde taşmayacak şekilde düzeltildi.
- Doğrulama: `npm run lint` temiz, `npm run build` başarılı; tarayıcıda hesap oluşturma, hızlı kayıt, otomatik R, News Day zorunluluğu, Tamamla akışı, arşive alma ve Co-Pilot test edildi.

## Parça 1/4: Temizlik
- AI Co-Pilot tamamen kaldırıldı: pencere, açma düğmesi, kayıtlı analizler, sesle işlem/not/günlük ekleme, mikrofon izni penceresi. Sunucudan /api/copilot ve /api/voice-to-* uçları, Gemini istemcisi ve anahtar okuma kodu silindi. @google/genai, react-markdown ve @tailwindcss/typography paketleri kaldırıldı; GEMINI_* ortam değişkenlerine artık gerek yok (render.yaml, .env.example, README güncellendi).
- React tip paketleri (@types/react, @types/react-dom) package.json'a açıkça eklendi (önceden kaldırılan paket üzerinden dolaylı geliyordu).
- Sertifikalar sekmesi ve verisi kaldırıldı (bileşen, state, bulut senkronu, yedek/içe aktarma, tip). Firestore kuralında eski sertifika kayıtları yalnızca okunup silinebilir.
- "Verileri sıfırla": buluttaki işlemler, notlar, günlükler, eski sertifikalar, ayar belgesi (tanımlamalar, prop hesapları) ve Firebase Storage'daki tüm görseller silinir; tarayıcıda site şifresi oturumu ve Firebase girişi dışındaki her şey temizlenir; tanımlamalar varsayılana döner. Profil adı ve giriş korunur. Bulutta bir adım başarısız olursa yerel veriye dokunulmaz.
- Açılışta kaldırılan özelliklerin eski localStorage anahtarları temizlenir.

## Parça 2/4: Prop sekmesi
- "Prop Hesaplarım" ayarlar menüsünden kalktı; Sertifikalar'ın eski yerinde "Prop" ana sekmesi. Ana paneldeki dolar gösteren hesap şeridi kaldırıldı (dolar yalnızca Prop sekmesinde).
- Günlük drawdown takibi tamamen kaldırıldı.
- Hesap ekleme: ad, firma, boyut, max DD tipi (statik/trailing), aşama sayısı (0–3) ve her aşamanın hedef/max DD'si, funded max DD, 1R risk %, challenge ücreti (yalnızca zincirin ilk hesabında), başlangıç tarihi.
- Aşama zinciri: "Phase N'i başlat" / "Funded'a geç" aynı ayarlarla yeni hesap açar (bakiye sıfırdan, kural o aşamadan), önceki hesap "Geçti" olur. Kartta yolculuk: ücret → aşamalar → funded → payout'lar → patlama. Patladı / Arşivle / Arşivden geri al / Aynı kurallarla yeni / Sil.
- Funded hesaba funded sertifikası ve payout (fotoğraf + net tutar + tarih) eklenir; sertifika hesap durumunu değiştirmez. Hesaplara not ve fotoğraf eklenebilir.
- Fotoğraflar uzun kenar 1800 px WebP olarak sıkıştırılır; girişliyken Storage'a (users/{uid}/prop) yüklenir, girişsizken yerelde kalır ve giriş yapılınca yüklenir. Silinen fotoğraf Storage'dan da silinir. Yedekte fotoğraflar data URL olarak gömülür, içe aktarmada geri gelir (girişliyse Storage'a yüklenir).
- Bakiye = boyut + işlemlerin dolar etkisi + bakiye düzeltmeleri. "Gerçek bakiyeyi gir" farkı tek düzeltme kaydı olarak ekler (R istatistiğine girmez).
- Kartta max DD'ye ve hedefe kalan $ ve R olarak; funded kartta payout toplamı ve sayısı.
- Bilanço: ödenen ücret, toplam payout, net sonuç, geçme oranı (funded'a ulaşan ÷ sonuçlanan zincir).
- Firestore'a yazarken dizilerdeki tanımsız alanlar da temizleniyor (önceden prop hesapları buluta yazılırken hata verebilirdi).
- Önceki sürümün prop kayıtları yeni yapıya çevrilir (ad korunur).
- Yedeğe fotoğraf gömmek için Storage CORS ayarı: storage.cors.json + README'deki gsutil komutu.

## Parça 3/4: R tabanlı model
- Veri modeli: işlemde `pnl` yok (normalizeTrade eski kayıtlardan da düşürür). Yeni alanlar `riskPct` (başlangıç bakiyesinin %'si) ve `accountStage` (işlemin alındığı aşama; 0 = Funded). `riskAmount` = bakiye × % / 100, yalnızca Prop bakiyesi için. BE her zaman 0R.
- İşlem formu: platform açılır menüsü yerine hesap çipleri (aktif prop hesapları + "Hesapsız"). Varsayılan yok; seçilmeden kayıt yapılmaz. Hesap seçiliyken risk satırı: 0.25 / 0.50 / 0.75 / 1 / % (elle). Varsayılan yok; seçilmeden kayıt yapılmaz; yanında $ karşılığı salt okunur. PnL ve Risk ($) alanları kaldırıldı; sonuç yalnızca R. Hesapsızda risk satırı görünmez. Düzenlemede işlemin kendi hesabı (arşivde olsa bile) seçili gelir; aynı hesapta kaldıysa işlemin aşaması korunur. "Son kurulumu kopyala" hesabı kopyalar, riski kopyalamaz.
- Proje geneli: R/$ düğmesi ve MetricContext kaldırıldı; ana panel, takvim, Detaylı Analiz (real/cash kopyaları), Gelişmiş Metrikler, ısı haritası, raporlar, işlem geçmişi/detay ve dışa aktarım yalnızca R. Dışa aktarımda PnL sütunu yerine Risk (%), Hesap, Hesap Türü, Aşama.
- Hesap Türü filtresi: Challenge / Funded / Hesapsız, işlemin hesap tipinden (accountCategory / accountId + aşama). Analiz filtrelerine "Aşama: Phase 1 / Phase 2 (/ 3…) / Funded" eklendi; "Platform" filtresi "Hesap" oldu.
- Tanımlamalar: platform listesi, platform kategorileri, platforma göre işlem silme ve ilgili içe/dışa aktarım kaldırıldı. Eski "Platform", "R:R Oranı", "Finansal Sonuç" başlıkları otomatik "Hesap", "Sonuç R", "Sonuç" olur. Eski localStorage anahtarları (trading_platforms_list, tj_platform_categories, last_used_trade_platform) açılışta temizlenir.
- Sistem Bütünlüğü: eksik kayıt kontrolüne "Hesap" (prop hesabı ya da açıkça Hesapsız seçilmemiş) ve "Risk %" (hesaplı işlemde) eklendi; PnL işaret kontrolleri kaldırıldı. Yedekten içe aktarma pnl okumaz, riskPct/accountStage'i taşır, BE'yi 0R yapar.
- Silinecek dosyalar (içleri boşaltıldı): src/context/MetricContext.tsx, src/components/ValueTransition.tsx

## Parça 4/4: Performans, uçtan uca test, temizlik

### İşlem formu performansı
- Form ilk değerlerini doğrudan işlemden (ya da boş) kurar; açılıştaki "sıfırla/yükle" efekti ve "kaydedilmemiş değişiklik" temeli için yapılan ek çizim kalktı (temel durum ilk çizimde alınır). App'te form `key` ile her açılışta temiz bağlanır.
- Form dört memo bileşene bölündü: Temel bilgiler (parite, yön, hesap, risk, tarih), Sonuç (durum, pipler, R), Kurulum çipleri, Notlar. Bir alana yazmak yalnızca o kartı yeniden çizer.
- Kurulum çipleri ve notlar sütunu açılış animasyonu bittikten sonra (≈300 ms, kesintiye uğratılabilir güncellemeyle) çizilir; o ana kadar aynı boyutta boş kart durur, düzen zıplamaz. Hızlı kayıtta bu sütunlar hiç çizilmez.
- Büyük harf dönüşümleri önbellekte: `smartUpper` genel önbellek, form başlıkları başlık nesnesi değişene kadar bir kez hesaplanır.
- "0R → BE" ve parite listesi imleci artık efekt yerine olay anında ayarlanır (fazladan çizim yok); parite listesi dış tıklama dinleyicisi yalnızca liste açıkken bağlı.

Ölçüm (geliştirme derlemesi; React'in kendi çizim süresi, aynı tarayıcı, her satır 7–8 tekrar). "Sonra" iki tur: test verisi büyüdükten sonraki ikinci turda (5 → 11 işlem, 1 → 3 hesap) değerler biraz yüksek, aralık olarak verildi.

| | Önce | Sonra |
|---|---|---|
| Form açılışı: çizimler | 3–5 dolu çizim (≈30 + ≈23 + ≈23 ms …) | 2 dolu çizim (ilk kare + animasyondan sonra ağır sütunlar) + 2 boş (0 ms) |
| Form açılışı: toplam çizim süresi | 75–110 ms | 20–33 ms |
| İlk kare (açılış animasyonuyla yarışan iş) | 30–38 ms | 12–18 ms |
| Parite yazarken, tuş başı | 22–25 ms | 4–7 ms |
| R yazarken, tuş başı | ≈21.5 ms | 3.5–6 ms |
| Not yazarken, tuş başı | 20–21 ms | 3–4 ms |
| Kurulum çipine tıklama | 20–21 ms | 7–10 ms |

### Uçtan uca test (tarayıcıda)
Hesap ekle (2 aşamalı, $10.000, ücret $100) → Phase 1'de +3R / −1R (risk %1 = $100; bakiye $10.200) → Phase 2'yi başlat (bakiye yeni aşamada $10.000) → +2R (%0.5) → Funded'a geç → +4R (%1; bakiye $10.400) → Payout $300 + fotoğraf (ücret $100, net +$200) → gerçek bakiye $10.050 (−$350 düzeltme kaydı) → Patladı (arşive düştü) → arşivden geri al → arşivle → aynı kurallarla yeni hesap. Hesapsız işlem (risk satırı yok). Hesap Türü (Challenge 3 / Funded 5 / Hesapsız 2 işlem) ve Aşama filtresi (Phase 2 → 1 işlem). Yedek indir (fotoğraf data URL olarak içinde, `pnl` yok) → Verileri sıfırla (0 işlem, hesaplar boş) → yedekten geri yükle (10 işlem, 4 hesap, payout fotoğrafı geri geldi). Bulut (Firebase giriş) bu testte kapalıydı; Storage yolu girişli kullanımda geçerli.

Testte bulunup düzeltilenler:
- İşlem formundaki hesap çipinde aşama iki kez yazıyordu ("E2E 10K · Funded Funded"); çipte artık zincir adı + aşama rozeti var. İşleme yazılan hesap adı değişmedi.
- Detaylı Analiz ve Strateji parite tablolarında BE işlemler L sayılıyordu ("0W/1L"); artık W / L / BE ayrı.
- Prop "Yeni hesap" açıklaması eski "platform" anlatımını kullanıyordu; güncellendi.

### Kullanılmayan kod ve dosya temizliği
- Kaldırıldı: `findActiveAccountByName` (platform döneminden kalma), App'teki `calculateComprehensiveStats` dışa aktarımı (Vite hızlı yenilemeyi bozuyordu), index.css'te hiçbir yerde kullanılmayan ~30 sınıf ve 3 animasyon (Co-Pilot, eski sertifika, eski kart/buton/rozet sistemi, platform menüsü oku; CSS 164.5 → 152.2 kB), `.env.example`'daki kullanılmayan `APP_URL`.
- Kök dizinde silinenler: `firebase-blueprint.json`, `metadata.json`, `assets/.aistudio` (AI Studio kalıntıları), `eslint.config.js` (eslint kurulu değil; denetim `tsc` ile).
- Bilgisayarındaki kopyada silinmesi gereken boş dosyalar (zip'te yoklar): `src/components/AICoPilotModal.tsx`, `CertificatesView.tsx`, `MicrophonePermissionModal.tsx`, `PropAccountsModal.tsx`, `PropAccountsPanel.tsx`, `ValueTransition.tsx`, `VoiceToJournalButton.tsx`, `VoiceToNoteButton.tsx`, `VoiceToTradeButton.tsx`, `src/context/` klasörü; kökte `firebase-blueprint.json`, `metadata.json`, `assets/`, `eslint.config.js`.
- README yayın adımları güncellendi.

### Ek: risk satırı ve sabit pencere boyu
- Risk satırı artık her zaman görünür; Hesapsız seçiliyken (ya da henüz hesap seçilmemişken) çipler soluk ve seçilemez, $ alanı "$ —".
- Hesap ↔ Hesapsız geçişinde pencere boyu değişmiyor: risk satırı hep yerinde, elle yüzde alanının yeri hep ayrılı, seçili çipin onay işareti için yer önceden ayrılı (çip genişleyip alt satıra kaymıyor), hata çerçevesi iç boşluk eklemiyor. Ölçüm: geçişler boyunca kart yüksekliği masaüstünde 385 px, telefonda 377 px sabit.

## Hesaplama testleri ve açılış hızı

### Otomatik testler (`npm test`, 47 test)
- Hesaplamalar saf modüllere ayrıldı (davranış değişmedi): `src/lib/stats.ts` (ana panel istatistikleri), `src/lib/tradeFilters.ts` (üst filtreler: Hesap Türü, Aşama, Hesap, tarih, parite, seans, pip aralıkları), `src/lib/integrity.ts` (Sistem Bütünlüğü kuralları). App ve Yedekleme ekranı bunları kullanıyor; işlem formundaki risk $ karşılığı artık Prop kartıyla aynı fonksiyondan (`defaultRiskAmount`).
- `tests/` altında: istatistikler (WIN/LOSS/BE sayımı, BE dahil kazanma oranı, Net R, ortalama kazanç/kayıp, profit factor ve sınırları, beklenti, 7/30 gün pencereleri, en iyi/kötü parite, boş liste), prop hesapları (1R, işlem $ etkisi, statik ve trailing DD, geçmiş aşım, bakiye düzeltmesi, hedef, Funded kuralı, eski işlemlerin hesaba bağlanması, zincir sonuçları, bilanço ve geçme oranı, yedekten gelen hesap doğrulaması), filtreler, veri modeli (pnl'in düşmesi, BE=0R, eski alan göçü), başlık göçleri ve büyük harf, bütünlük kuralları.
- `npm run lint` artık tip denetiminden sonra testleri de çalıştırıyor (baslat.bat'taki kontrol de dahil). Ek paket gerekmez: Node'un kendi test aracı + projede zaten olan `tsx`.
- Testlerin gerçekten hata yakaladığı denendi: kazanma oranından BE'yi çıkarmak, trailing tabanın başlangıç bakiyesini aşmasına izin vermek ve aşama filtresini gevşetmek gibi bilinçli bozmaların her biri testi kırdı.
- Testlerin bulduğu gerçek hata: bozuk/sonsuz R değeri (ör. içe aktarılan `Infinity`) 0'a çevrilmiyordu ve istatistikleri ∞ yapabiliyordu; düzeltildi.

### Açılış hızı: dışa aktarma kütüphaneleri isteğe bağlı
- Excel (xlsx), PDF (jspdf + html2canvas) ve görsel (html-to-image) kütüphaneleri artık yalnızca ilgili indirme butonuna basılınca yükleniyor. Excel aktarımı sırasında "Excel hazırlanıyor…" bildirimi görünüyor; bağlantı yoksa anlaşılır bir hata çıkıyor.
- Açılışta indirilen JavaScript: ≈3.06 MB → ≈1.98 MB (−1.08 MB, yaklaşık %35). Önceden açılışta yüklenen tek parça "vendor-export" (1.08 MB) yerine dört ayrı, isteğe bağlı parça var: xlsx 429 kB, jspdf 390 kB, html2canvas 202 kB, html-to-image 14 kB.
- PWA önbelleği bu parçaları ilk ziyaretten sonra arka planda sakladığı için sonraki indirmeler beklemesiz; çevrimdışıyken de çalışır.
- Tarayıcıda denendi: açılışta hiçbiri yüklenmiyor; Excel (10 işlem), işlem görseli (PNG) ve denetim raporu (PDF, 233 kB) indirildi.
- İkon-only indirme butonlarına erişilebilir ad ve ipucu eklendi.

### Yayın notu
- Node 20'nin desteği bitti: `render.yaml` Node 22'ye, `engines` ">=22"ye alındı.

## Taslak B görünümü (deneme)
- Ayarlar menüsünde "Yeni görünüm (taslak)" anahtarı: Taslak B'nin renk paleti (daha parlak, okunur metin; yumuşak mavi vurgu; yeni kazanç/kayıp/risk tonları) ve daha yuvarlak köşeler tüm projeye uygulanır. Düzen ve işlevler değişmez; anahtar kapatılınca klasik görünüme anında döner. Tercih tarayıcıda saklanır ve ilk çizimden önce uygulanır.
- Pencerelerin yapısal yeniden tasarımı (işlem ekleme sekmeleri, detayda dikey fiyat yolu, gün gruplu geçmiş, metrik kadranı) beğenilirse ayrı adımda uygulanacak.

## Taslak tasarımdan geri dönüş
- Proje, Taslak A/B tasarım çalışmasına başlamadan önceki klasik görünüme döndürüldü (işlem formu, pencereler, ana panel, Prop ve analiz ekranları eski hâlinde).
- Ayarlar'daki "Yeni görünüm (taslak)" anahtarı ve ona ait kod da kaldırıldı; eski `tj_ui_theme` kaydı açılışta temizlenir.
- Tasarım öncesi yapılan işler korunuyor: hesapsızda kilitli risk satırı, 47 test, dışa aktarma kütüphanelerinin geç yüklenmesi.

## Yeni verilerin kullanımı + akıcılık (parçalara bölme)
Klasik tasarım korunarak, son eklenen alanlar (risk %, hesap bağı, strateji, News day, Premium/Discount, TP target, Asia range FVG, hızlı kayıt) gerçekten işe yarayacakları yerlere taşındı.

### Prop kartında canlı R özeti
- Her aktif hesap kartında: kazanma oranı, işlem başı beklenti (R), max drawdown sınırına kalan R ve "kaç kayıp", hedefe kalan R ve "kaç kazanç".
- Geçme olasılığı: senin R dağılımınla 2000 Monte Carlo denemesi; hesabın kendi işlemi 20'yi geçince yalnızca o hesabın, değilse tüm geçmişinin R'leri kullanılır (en az 10 işlem). Statik/trailing DD kuralı birebir uygulanır. Funded hesapta "sonraki 20 işlemde ayakta kalma" olasılığı gösterilir.
- 1R, hesaptaki işlemlerin medyan risk tutarından alınır; risk girilmemişse hesabın 1R'si. Hesaplama `src/lib/propInsights.ts` (6 test).

### Kurulum karnesi (Strateji laboratuvarı → "Kurulum Karnesi" sekmesi)
- İşlemler seçtiğin en fazla 3 alanın birleşimine göre kurulumlara ayrılır (varsayılan: Strateji + Seans + Giriş modeli; ayrıca P/D, Trend, Entry TF, HTF, TP target, Asia FVG, News day, Yön, Parite).
- Her kurulum: işlem sayısı, kazanma oranı, beklenti ve %95 güven aralığı, net R, PF, hüküm (Kanıtlı edge / Umut verici / Zayıf / Sızıntı / Az örneklem). Üstte "Önceliklendir" ve "Azalt ya da bırak" özetleri.
- Sıralama küçük örneklemi cezalandırır (1 işlemlik +3R, 12 işlemlik istikrarlı kurulumu geçemez). Hesaplama `src/lib/setupScorecard.ts` (4 test).

### Yeni alanlar doğru yerlerde
- Filtre menüsüne 7 yeni satır: Strateji, Premium/Discount, TP target, Asia range FVG, News day (Var/Yok), işlem başı risk %, "yalnızca tamamlanmamış hızlı kayıtlar". Seçenekler Tanımlamalar + işlemlerde görülen değerlerden gelir; rozet sayısı ve Temizle bunları da kapsar. Seçim kalıcı (filtre deposu v4, eski kayıt güvenle taşınır). 1 yeni test.
- Filtre menüsü artık işlemleri de görüyor: Hesap, Parite, Seans vb. listelerde işlemlerde geçen ama tanımlarda olmayan değerler de çıkıyor (önceden işlemler bu pencereye hiç verilmiyordu).
- İşlem detayı: Premium/Discount satırı; hızlı kayıtlı işlemde eksik alanları sayan sarı şerit ve "Tamamla" butonu.
- İşlem listesi: hızlı kayıtlı işlemlerde "Hızlı" rozeti.
- Pre-Trade kontrol: Strateji ve News day ölçütleri eklendi; kalite seçenekleri işlemlerden de alınıyor.

### Akıcılık: geç yükleme ve bölünmüş dosyalar
- Sekmeler (Derin Analiz, Günlük, Prop, Notlar) ve pencereler (işlem formu, işlem detayı, filtre, tanımlamalar, giriş, yedekleme) ayrı parçalara bölündü; ilk açılışta yalnızca ana panel indirilir. Kalanlar tarayıcı boştayken sırayla arka planda indirilir, bu yüzden açılırken bekleme olmaz.
- Önceden açılışta beş sekmenin hepsi birden çiziliyordu; artık bir sekme ilk açıldığında çizilir, sonra bellekte kalır.
- Derin Analiz'de alttaki Gelişmiş metrikler ve Strateji laboratuvarı, ekrana yaklaşınca (ya da kısa süre sonra boşta) çizilir; sekme anında açılır.
- Strateji laboratuvarındaki Kıyaslama ve Pre-Trade kontrol sekmeleri kendi dosyalarına taşındı (`src/components/strategy/`); bir seçim değiştirince 1700 satırlık laboratuvarın tamamı yerine yalnızca o sekme yeniden çizilir. StrategyOptimizerHub 1712 → ~1385 satır.
- Ana JavaScript parçası: 803 kB → 249 kB (−%69). Yeni parçalar: DeepAnalysis 96 kB, StrategyOptimizerHub 116 kB, AdvancedMetrics 80 kB, JournalView 91 kB, AddTradeForm 51 kB, PropView 36 kB, filtre 30 kB, detay 19 kB …
- Testler: 47 → 58.

### Düzeltme: işlem formu geç doluyordu + yeni yükleniyor işareti
- İşlem ekleme penceresi: kurulum çipleri ve notlar sütunları açılış animasyonunun bitmesini (~300 ms) bekliyordu; artık pencerenin ilk karesinden hemen sonra çiziliyor.
- Geç yüklenen parçalar önceden indirilmiş olsa bile ilk açılışta bir kez "yükleniyor"a düşüyordu (React.lazy davranışı). `lazyWithPreload` artık indirilmiş parçayı beklemeden doğrudan çiziyor. İşlem formu ve işlem detayı açılıştan hemen sonra indiriliyor; kalanlar boşta.
- Sekmeler: ilk açılışta önce yükleniyor işareti çizilir (tıklamaya anında tepki), ağır içerik bir sonraki karede kesintiye uğratılabilir şekilde kurulur ve yumuşakça belirir.
- Yeni yükleniyor işareti (sekme, Derin Analiz'in alt bölümleri, işlem formu): koyu kart üzerinde mavi dönen halka + "Yükleniyor..." rozeti ve nefes alan çubuklar. ~120 ms gecikmeyle belirir; hızlı açılışlarda hiç görünmez, yanıp sönme olmaz. Hareket azaltma tercihine uyar.

### İşlem ekleme penceresi: tıklar tıklamaz, eksiksiz
- Yeni işlem formu artık açılıştan kısa süre sonra arka planda, görünmeden kurulup hazır bekliyor. "İşlem Ekle"ye basınca yalnızca görünür oluyor: React'ın o anda yapacağı bir kurulum işi yok, tüm sütunlar (temel bilgiler, sonuç, kurulum çipleri, notlar) ilk karede tam.
- Açılış/kapanış CSS geçişiyle (aynı hareket dili: açılış 280 ms expo-out, kapanış 180 ms). Kapalıyken pencere çizilmez, tıklanmaz ve odak almaz (`visibility: hidden` + `inert`); kaydırma kilidi, Esc koruması ve otomatik odak yalnızca açıkken çalışır.
- Form kapanınca bir sonraki için temiz bir form yine arka planda hazırlanır. Kapanıştan hemen sonra yeniden açılırsa eski içerik görünmez (o an temiz form kurulur). Hazır bekleyen formun tarih/saati açıldığı ana güncellenir (dokunulmamışsa).
- Düzenleme: form o işlemle kurulur ve tüm sütunlar aynı karede çizilir (eskiden kurulum çipleri ve notlar sonradan geliyordu).

### Kod parçalara bölündü
- `AddTradeForm.tsx` 2005 → 634 satır: bölümler `src/components/tradeForm/` altına (BasicInfoCard, ResultCard, SetupChips, NotesCard, ortak yardımcılar `shared.tsx`).
- `TradeList.tsx` 1689 → 1282: satır bileşeni `tradeList/TradeRow.tsx`, açılır seçim/arama kutuları ve başlık rozetleri `tradeList/controls.tsx`.
- `GlobalFilterModal.tsx` → filtre satırı ve seçim düğmeleri `filters/FilterControls.tsx`.
- `DeepAnalysis.tsx` 1593 → 1312: kümülatif kazanç grafiği `deepAnalysis/EquityChart.tsx`.
- Davranış değişmedi; kullanılmayan importlar temizlendi.

### İşlem formu: risk satırı
- 0.25 hazır risk kaldırıldı (hazırlar: 0.50 · 0.75 · 1.00). Eski 0.25'li işlemler düzenlenince elle girilen yüzde olarak açılır, veri kaybı yok.
- Riskin $ karşılığı satırın başına, 0.25'in yerine taşındı; satır artık tek sıra ve sarmıyor: chipler kalan genişliği paylaşıyor, elle yüzde girişi `%` düğmesinin yerine açılıyor (ayrıca yer ayırmıyor). $ kutusu kesik çerçeveyle salt okunur olduğunu belli ediyor; risk seçilince mor vurgu alıyor.

### Yazı tipleri: hiyerarşik yeni sistem
- Plus Jakarta Sans yerine üç aileli sistem:
  - **Inter** — arayüz, metin, etiketler. Uygulamadaki 9–11 px büyük harf etiketlerde çok daha okunaklı; optik boyutlu, açık rakam biçimleri (1/4/6/9 ayırt edilir).
  - **Manrope** — sayfa/pencere başlıkları (`heading-1`, `page-title`, h1/h2) ve büyük değerler (text-lg ve üstü: Net R, bakiye, kazanma oranı…). Büyük harfsiz büyük değerlerde hafif sıkı aralık.
  - **JetBrains Mono** — kod ve sayı rozetleri (`font-mono`; önceden o da Jakarta'ydı).
- Rakamlar her yerde eşit genişlikte (tabular): fiyat, R ve yüzde sütunları hizalı, değer değişince yazı zıplamaz.
- Okunurluk tabanı: 8–8.5 px yazılar 9 px'e çıkarıldı.
- Bildirimler (toast) de aynı yazı tipini kullanıyor.

### Yazı tipleri (2. tur): ferah, rahat okunan, terminal havasından uzak
- Üç aileli sistem (Inter + Manrope + JetBrains Mono) yerine tek aile: **DM Sans** (optik boyutlu). Geniş açıklıklı, yumuşak hatlı; küçük etiketlerde ferah, büyük değerlerde zarif. Kod/mono yazı tipi tamamen kalktı; sayı rozetleri aynı ailede eşit genişlikli rakamlarla.
- Hiyerarşi boyut + ağırlık + renkle: değer/başlık (text-lg+, sıkı aralık) → bölüm başlığı → etiket → metin (14 px, 1.6 satır aralığı).
- "Her şey kalın" görünümü yumuşatıldı: kalın 700 → 640, extrabold 800 → 700, black 900 → 740, semibold 600 → 580.
- Büyük harf etiketlerdeki makine yazısı hissi veren geniş harf aralığı azaltıldı (widest 0.1em → 0.07em, wider 0.05em → 0.045em).
- Küçük yazılar yarım piksel büyütüldü (9 → 9.5, 10 → 10.5, 11 → 11.5 px); 9.5 px altı yok. Sıkı tek satırlık etiketlere 1.1 satır aralığı.
- Eşit genişlikli rakamlar yalnızca tablolarda ve sayı alanlarında; metin içinde doğal rakam genişliği.

### İşlem formu: hesaplar tek satırda + ferah düzen
- Hesap seçimi tek satır: hesaplar satırı eşit paylaşan kartlar (ikon · hesap adı · aşama ve boyut, ör. "Phase 1 · 10K"). Sığmazsa yatay kayar, kenarlar yumuşakça solar; seçilen hesap görünür alana kayar. "Hesapsız" sağda sabit, kesik çerçeveyle ayrı duruyor.
- Sıkışıklık giderildi: kart iç boşlukları 12 → 16 px, satırlar arası 10 → 14 px, etiket altı 4 → 8 px, giriş/düğme yükseklikleri 32 → 36 px, kurulum çipleri daha dolgun; üst ve alt çubuklar ferahladı.
- Geniş ekranda sütun oranları dengelendi (temel bilgi · kurulum · notlar = 11 · 13 · 6): ilk sütun daha geniş, notlar artık dar bir şerit değil.

## Edge kokpiti (Derin Analiz) + disiplin takibi + arayüz cilası

### Edge özeti (Derin Analiz'in en üstü)
- Genel beklenti, %95 güven aralığı ve hüküm (Kanıtlı edge / Umut verici / Henüz zayıf / Negatif edge / Az örneklem).
- **Daha çok yap:** en iyi kurulumlar (Strateji · Seans · Giriş modeli) + en güçlü tekil alanlar (ör. "Seans: London").
- **Azalt ya da bırak:** en zayıf kurulumlar + en çok R kaybettiren alanlar (strateji, seans, giriş modeli, P/D, TF, HTF, trend, TP target, Asia FVG, yön, parite taranır; en az 5 işlem şartı).
- **Risk %'sine göre** beklenti (hangi riskte daha iyi oynuyorsun) ve **News day etkisi** (haber günü / normal gün).
- Her satır tıklanınca o işlemler geçmiş penceresinde açılır. Hesap `src/lib/edgeSummary.ts` (3 test).

### Disiplin ve kural simülasyonu
- Altı kural: düşük kalite setup (B-C), haber günü işlemi, normalden yüksek risk (en sık kullandığın risk %'sinin üstü), intikam işlemi (kayıptan sonra X dk içinde), aşırı işlem (günde N'den fazla), günlük stop sonrası (gün içi −X R'ye inince devam).
- Her kural: ihlal sayısı, ihlallerin toplam R'si (maliyet), "uysaydın" işlem başı beklenti; en pahalı kural en üstte. Veri yoksa "ölçmek için veri yok".
- Özet: temiz işlem oranı (çubuk), temiz vs ihlalli beklenti, "kurallara uysaydın" net R ve şu anki net R ile fark.
- Eşikler ayarlanabilir (intikam 30/60/120 dk, günlük işlem 1–4, günlük stop −1/−2/−3R) ve tarayıcıda hatırlanır. Hesap `src/lib/discipline.ts` (4 test).

### Buton ve pencere cilası (klasik tasarım aynı)
- Simge butonları: üzerine gelince belirginleşen kenar ve hafif halka, basınca çökme.
- Pencereler: daha yumuşak ve derin gölge, ince iç ışık çizgisi; başlık şeridi biraz daha ferah ve hafif aydınlık.
- Eski küçük yazı büyütme kuralları ve genel "eşit genişlikli rakam" kuralı kaldırıldı (yeni yazı hiyerarşisiyle çakışıyordu); eşit genişlik yalnızca tablolarda ve sayı alanlarında.
- Testler: 58 → 65.

## İşlem detayı: verinin tamamı ve doğru yorumu
- **Sonuç: plan ↔ gerçekleşen.** Gerçekleşen R, plan R:R (TP pip ÷ stop pip; önceden stop/TP pip hiç gösterilmiyordu) ve risk % yan yana. Hesapsız işlemde boş risk kutusu yok.
- **Fiyat yolu.** Stop = −1R ölçeğinde çizgi: SL · giriş · TP işaretleri, MAE…MFE gezinme aralığı ve çıkış noktası. Altında: MAE stop'un yüzde kaçı (stop'a %80+ yaklaştıysa kırmızı), MFE kaç R, **masada kalan R** (MFE − gerçekleşen; 1R+ ise sarı) ve **yakalanan %** (hareketin ne kadarını aldın). Stop pip girilmemişse ipucu gösterilir, MAE/MFE pip olarak bağlam listesinde kalır.
- **Kurulum geçmişi.** Bu işlemin kurulumu (Strateji · Seans · Giriş modeli) ile yapılan **diğer** işlemlerin beklentisi, kazanma oranı, net R, %95 güven aralığı ve hükmü (Kanıtlı edge / Umut verici / Zayıf / Sızıntı / Az örneklem). İşlemin kendisi hariç tutulur: "bu kurulumun geçmiş kanıtı".
- **Disiplin rozetleri.** İşlemin çiğnediği kurallar (düşük kalite, haber günü, yüksek risk, intikam, aşırı işlem, günlük stop sonrası) kırmızı rozetlerle; yoksa "Kurallara uygun". Eşikler Disiplin panelindekiyle aynı.
- **Düzeltmeler:** setup kalitesi renkleri sıraya uygun (A+ yeşil · A mavi · B-C kırmızı; önceden A sarı, B-C sarıydı); trend artık kırmızı/yeşil boyanmıyor (reversal bir hata değil, kurulum tipi); sonuç R iki ondalığa yuvarlanıyor.
- Tam geçmiş, detay penceresi nereden açılırsa açılsın (ana liste, analiz, takvim, geçmiş pencereleri) aynı şekilde kullanılır. Hesap `src/lib/tradeInsight.ts` (3 test). Testler: 65 → 68.

## NY saati, çıkış saati, Target, edge kanıtı ve tekrarların temizliği

### Giriş ve çıkış saati New York saatiyle
- İşlem formunda **Giriş (NY)** ve isteğe bağlı **Çıkış (NY)** alanları. Takvimdeki "Şimdi / Bugün / Dün" NY'ye göre çalışır. Girilen NY duvar saati gerçek ana çevrilip saklanır (ABD/Avrupa yaz saati farkı haftaları dahil; testli).
- Gösterim de NY: işlem listesi ("Tarih · NY"), işlem detayı (NY rozeti), rapor ve yedek listeleri.
- Hesaplamalar NY takvimine göre: günlük/haftalık/aylık gruplama, takvim, gün-içi disiplin kuralları (aşırı işlem, günlük stop, intikam), haftanın günü ve saat analizleri.
- Entry Time çipi, NY giriş saatinden otomatik seçilir (çipe elle dokunursan ezilmez).
- Eski kayıtlar değişmez: zaman damgaları gerçek an olduğundan yalnızca NY saatiyle gösterilir.

### Çıkış saati ve işlemde kalma süresi
- Yeni alan `exitAt`; girişten önce olamaz (form uyarır, veri modeli ve yedek içe aktarma da denetler).
- İşlem detayında "Süre" ve çıkış saati (NY). Edge özetinde **kazanan / kaybeden işlemlerde ortalama kalma süresi**.

### TP Target → Target (çıkış hedefi)
- Alanın adı **Target** oldu ve anlamı çıkış hedefi: işlemden nerede çıkmayı hedeflediğin. Kayıtlı "TP Target" başlığı otomatik olarak Target'a dönüşür (özel başlık verdiysen korunur).
- İstatistiklerde bu bağlamda: laboratuvarda "Target & Bölge" sekmesi ve "Target (çıkış hedefi) performansı", kurulum karnesi / Edge özeti / filtre / kıyaslama / Excel'de "Target (çıkış)". İşlem detayında Target artık sonuç bölümünde, süre ile yan yana.

### Hızlı kayıt
- Hızlı kayda **Stop pip** ve **TP pip** eklendi (plan R:R ve önerilen R için). MAE/MFE/Asia range yalnızca tam formda.

### Ana panel: beklenti ve edge kanıtı
- "Ortalama Beklenti" kartı **"Beklenti & Edge Kanıtı"** oldu: beklentinin %95 güven aralığı ve durum çubuğu — "Edge kanıtlandı" / "Kanıt için ~N işlem daha" / "Edge yok".

### Tekrarlar kaldırıldı
- Laboratuvardaki **Hata & Sızıntı** sekmesi kaldırıldı → Derin Analiz'deki **Disiplin** paneli.
- Laboratuvardaki **Monte Carlo Riski** sekmesi kaldırıldı → Prop kartındaki **geçme / ayakta kalma olasılığı**.
- **Pre-Trade Kontrol** sekmesi kaldırıldı → **Kurulum Karnesi**'ne "işlem öncesi kontrol" arama kutusu (ör. "London FVG" yaz, o kurulumun karnesini gör; eşleşme yoksa "kanıtsız kurulum").
- `strategy/PreTradeCheckerTab.tsx` artık kullanılmıyor (boş bırakıldı, silebilirsin).
- Edge kanıtındaki "kaç işlem daha" hesabı güven aralığıyla aynı t-değerini kullanıyor (küçük örneklemde "0 işlem daha" deyip aralığın hâlâ sıfırı kapsaması düzeltildi).
- Testler: 68 → 76.

## Tutarlılık turu: tek eşik, tek tanım, sabit disiplin kuralları
- **Tek örneklem eşiği:** `src/lib/sampleSize.ts` → `MIN_SAMPLE = 5`. Kurulum karnesi, Edge özeti, Disiplin ve Strateji laboratuvarının tüm sekmeleri (önceden 10) aynı eşiği kullanıyor; aynı kurulum bir ekranda hüküm alıp başka ekranda "az örneklem" görünmüyor. Hükümler yine %95 güven aralığına dayanıyor.
- **Düşük kalite setup tek tanım:** `isLowQualitySetup` (B-C / B / C / FOMO, "ihlal / disiplinsiz / intikam / düşük" içeren etiketler). Laboratuvarın Genel Bakış'ındaki "plan dışı işlemleri elerseniz" hesabı ile Disiplin panelinin "Düşük kalite setup" kuralı artık aynı işlemleri sayıyor.
- **Monte Carlo hesabı kaldırıldı:** sekmeden sonra arka plandaki simülasyon da kalktı (laboratuvar her açılışta 500 simülasyon çalıştırıyordu). Geçme / ayakta kalma olasılığı Prop kartında.
- **Dışa aktarma "Bu hafta / Bu ay":** New York takvimine göre (hafta pazartesi 00:00 NY).
- **Disiplin sadeleşti:** intikam kuralı ve tüm süre ayarı projeden kaldırıldı; ayar paneli yok. Sabit kurallar: **günde en fazla 2 işlem** (NY günü), günlük stop −2R, düşük kalite setup, haber günü, normalden yüksek risk. Panel başlığında "Günde en fazla 2 işlem" rozeti; işlem detayındaki rozetler aynı kuralları kullanıyor. Eski ayar kaydı (`tj_discipline_rules`) artık okunmuyor.
- Testler: 76 (intikam testi kaldırıldı, tek tanım testi eklendi).

## Düzeltmeler: hesap satırı, kapatma, ana panel, yazı tipi
- **Hesap satırı (tam form):** 4 aktif hesapta kartlar sığmayıp kayıyordu, bazı hesaplar görünmüyordu. Kartlar sadeleşti: ikon kutusu yerine sol kenar rengi (yeşil = Funded, mavi = değerlendirme), aşama kısa ("P1 · 10K"), uzun ad kısaltılır (tamamı ipucunda). 1280 ve 1440 px ekranda 4 hesap + Hesapsız tek satırda; telefonda yatay kayar.
- **İşlem penceresi kapatma:** "Kaydedilmemiş değişiklikler" uyarısı kaldırıldı; çarpı, İptal ve Esc pencereyi doğrudan kapatır (açık parite listesi varsa Esc önce onu kapatır). Bir sonraki açılışta form yine temiz gelir.
- **"Stop ve TP pip girilirse R önerilir"** yazısı kaldırıldı.
- **Ana panel:** "Beklenti & Edge Kanıtı" kartı uzundu ve satırdaki tüm kartları uzatıyordu. Kart artık **"Edge Kanıtı"**: işlem başı beklenti + durum rozeti ("✓ Kanıtlandı" / "~N işlem daha" / "Edge yok") + güven aralığı + ince ilerleme çizgisi; diğer kartlarla aynı yükseklik. Ortalama kazanç / kayıp Derin Analiz'de.
- **Etiket:** Psikoloji sekmesinde "İntikam İşlemi Riski" → "Kayıp sonrası performans". Metrik açıklamalarındaki intikam ticareti ifadeleri, güncel kurallara (günde en fazla 2 işlem, günlük stop −2R, plan dışı işlem maliyeti) göre yeniden yazıldı.
- **Çevrimdışı yazı tipi:** DM Sans artık Google Fonts yerine projeye gömülü (`@fontsource-variable/dm-sans`); woff2 dosyaları PWA önbelleğine girer, internetsiz de aynı görünür ve açılışta yazı tipi kayması olmaz.

## Edge Durumu, laboratuvar sekmeleri, form sırası, Entry Time kaldırıldı, NY yaz/kış saati güvenliği
- **Ana panel:** "Edge Kanıtı" kartının adı **Edge Durumu**.
- **Edge Özeti ve Disiplin laboratuvara taşındı:** Detaylı Analiz'in üstünden kaldırıldı; Strateji & Edge Geliştirme Laboratuvarı'nda sırasıyla **Genel Bakış → Edge Özeti → Disiplin → Kurulum Karnesi → …** sekmeleri. Satırlara tıklayınca işlemler yine geçmiş penceresinde açılır (oradan düzenlenebilir). Başlık "Edge Özeti".
- **İşlem formu kurulum sırası:** Strateji · Session · Timeframe · PD Array · Entry Timeframe · Entry Model · Target · **Confirmations** (eski adı Premium / Discount; kayıtlı "Premium / Discount" başlığı otomatik Confirmations olur, özel başlık korunur; filtre, detay, karne, kıyaslama, laboratuvar ve Excel'de de Confirmations).
- **Asia Range FVG** artık News Day / Bank Holiday'in sağında, aynı butonlu (segment) tasarımda.
- **Entry Time tamamen kaldırıldı:** formdan, Tanımlamalar'dan ve işlem detayından. Giriş saati her yerde işlem zamanından (NY) türetiliyor; eski kayıtlardaki `entryTime` okunurken düşer. Saat analizleri (saat dilimi, ısı haritası, Excel) yalnızca NY giriş zamanını kullanır.
- **NY yaz/kış saati önlemleri:**
  - Saat geri alındığında (kasım) iki kez yaşanan 01:00–01:59 → her zaman ilk geçiş (yaz saati) seçilir; giriş/çıkış ve süre gerçek zamandan hesaplanır (o gece 00:30 → 02:30 = 3 saat).
  - Saat ileri alındığında (mart) hiç yaşanmayan 02:00–02:59 → 03:xx'e kaydırılır; form "02:30 New York'ta yok, 03:30 NY olarak kaydedilir" uyarısı gösterir. Önceden bu saat 01:30'a düşüp başka bir işlemle çakışabiliyordu (düzeltildi).
  - Saklanan değer her zaman gerçek an (UTC); gösterim ve gruplamalar Intl ile NY'ye çevrilir, ABD/Avrupa farklı geçiş haftaları dahil (testli).
- **İşlem detayı sol panel:** sonuç kartları, fiyat yolu, kurulum geçmişi ve disiplin daha kompakt; işlem bağlamı iki sütunlu döşemeye geçti (hesap tam satır). Tüm detaylar kaydırmadan görünür.
- **Prop sekmesi üst kartları** ana paneldeki kartlarla aynı düzende: simgeli başlık · değer · alt rozet (zincir sayısı, payout sayısı, "payout − ücret", funded oranı); altta boş alan kalmıyor.
- **Ana panel boşlukları:** sekme içeriği sarmalayıcısı düzen sınıflarını yutuyordu; kartlar, "Yeni Pozisyon Girişi Yap" ve İşlem Geçmişi birbirine yapışıktı. Boşluklar geri geldi (tüm sekmelerde).
- Testler: 79.
- İşlem detayı sol paneli 720px yükseklikte de kaydırmasız sığacak şekilde sıkılaştırıldı (bölüm aralığı ve bağlam döşemeleri).
- App.tsx'te kalan eski `entryHours` prop'u kaldırıldı.

## İşlem detayı sol panel sırası
- Sıra: Sonuç → İşlem Bağlamı → Fiyat Yolu → Disiplin → Kurulum Geçmişi.
- İşlem Bağlamı sırası: Hesap, Strateji, Session, Trend Yapısı, Asia Range FVG, Timeframe, PD Array, Entry Timeframe, Entry Model, Target, Confirmations, News Day/Bank Holiday, Setup Kalitesi (varsa pip alanları en sonda).
- Target artık her zaman işlem bağlamında; sonuç bölümünde yalnızca işlemde kalma süresi kaldı.
- Kaydırmasız sığması için: işlem bağlamı 3 sütun (telefonda 2), Asia Range (pip) Asia Range FVG döşemesine birleşti, süre sonuç satırında 4. kart, fiyat yolu metrikleri tek satır, kurulum geçmişindeki tekrar eden değer çipleri ipucuna taşındı.
- İşlem bağlamı yeniden iki sütun: Hesap tek satır, diğer alanlar sırayla ikili.
- İşlem bağlamı eski ferah döşemesine döndü; yer açmak için Fiyat Yolu küçültüldü (ince gösterge, kenarlıksız tek satır MAE/MFE/Masada kalan/Yakalanan, açıklamalar ipucunda).

## İşlem detayı yeniden düzen
- Sol panel (%40): yalnızca Sonuç ve ferah İşlem Bağlamı.
- Sağ panel (%60): Teknik Analiz Görseli → analiz şeridi (Fiyat Yolu solda; Disiplin + Kurulum Geçmişi sağda) → Notlar. Görsel yoksa boş kutu küçültüldü.
- Telefonda başlıktaki düzenle/sil/indir butonları gizlendi (alt çubukta zaten var); Kapat butonu artık ekran dışına taşmıyor.

## İşlem detayı: gezinme ve yeni yerleşim
- Sonuç kartları 2×2 ızgara; etiket solda, değer sağda (dar panelde taşma yok).
- Disiplin işlem bağlamının altına; Fiyat Yolu ve Kurulum Geçmişi notların altına (yan yana) taşındı.
- İşlemler arası geçiş: başlıkta ‹ › butonları ve sıra göstergesi (ör. 3 / 10), klavyede ← / →. Sıra, işlemin açıldığı listenin görünen sırasını (filtre + sıralama) izler; geçişte paneller en üste döner.
- Fiyat Yolu ve Kurulum Geçmişi kutuları eşit yükseklikte; Asia Range FVG bağlamında önce pip, sonra var/yok yazılır.

## Proje geneli uyum ve kararlılık
- Saat birliği: işlem listesi tarih aralığı filtresi, Excel/CSV dışa aktarım (Tarih/Saat/Çıkış/Süre), denetim raporu tarih aralığı ve görsel indirme dosya adı NY gününe göre. Yerel saat (İstanbul) ile kayan gün farkı giderildi.
- Setup kalitesi kademesi tek kaynakta (`setupQualityTier`); form, filtre, Detaylı Analiz ve işlem detayı aynı renk kademesini kullanır. "B" artık her yerde düşük kalite (disiplin kuralıyla aynı); Detaylı Analiz'de B-C'nin nötr görünmesi düzeltildi.
- Örneklem eşiği birliği: Edge Durumu kartı ve Asia Edge Lab hükmü/varsayılanı ortak `MIN_SAMPLE` (5) eşiğine bağlandı.
- Kaldırılan ölü yapı: Entry Time tanım listesi (entryHours: durum, bulut eşitleme, yedek, tanım yöneticisi), filtre `entryTime` alanı, panelde hiç açılmayan işlem detayı penceresi.
- Escape çakışması: işlem detayında silme onayı açıkken Escape yalnızca onayı kapatır (ana uygulama ve işlem geçmişi penceresi detayı ikinci kez kapatmaz).
- Dışa aktarım: çift tarih sütunları birleşti, "PD Array" sütun adı düzeltildi, Çıkış (NY) ve Süre sütunları eklendi.
- Kural metinleri (günde en fazla işlem, günlük stop) sabitlerden türetilir.
- Sekmeler arası eşitleme genişletildi: setup kalitesi, entry model, trend, target, confirmations, strateji, Asia FVG, news day listeleri, başlıklar ve Prop hesapları da diğer sekmedeki değişikliği alır (eski listeyle üzerine yazma riski kalktı).
- Başlık göçleri (TP Target → Target, Premium / Discount → Confirmations) artık kayda da yazılır; eski Entry Time başlığı ve listesi kayıttan silinir.
- Uçtan uca doğrulama: işlem ekleme → düzenleme → silme akışı, NY saatiyle kayıt, panel sayılarının kayıtla birebir eşleşmesi.

## Yeni işlem formu: kompakt hesap seçimi, kaydırmasız yerleşim · Firebase kuralları
- Hesap seçimi: tek kutu içinde segmentli seçim (İşlem Durumu ile aynı dil). Renkli nokta = hesap türü (yeşil Funded, mavi değerlendirme), küçük aşama etiketi (P1/F); bakiye ve durum ipucunda. Hesaplar ızgarada sarar, hiçbir hesap gizlenmez veya adı kesilmez.
- Yerleşim dengelendi: 1. sütun Temel Bilgiler + Analiz notları, 2. sütun kurulum, 3. sütun Sonuç + Grafik linki (önizleme alanı kalan yeri doldurur). 1920×1080, 1440×900, 1366×768, 1536×730 ve 1280×720'de kaydırmasız; kısa ekranlarda boşluklar orantılı küçülür.
- Hızlı kayıt: Temel ve Sonuç yan yana iki sütun (eskiden tek sütunda taşıyordu).
- MAE/MFE/Asia Range pip girişleri aynı hizada.
- Firestore kuralları: işlem/not/günlük için alan doğrulaması (zorunlu alanlar, izinli değerler, boyut sınırları), belge kimliği = id, ayar belgesinde userId denetimi, silme ayrı kural. Storage: yükleme yalnızca trades/prop klasörlerine, 5 MB altı raster görsel (SVG yok).
- İstemci: kurallarla birebir aynı `isValidTrade`; yedek içe aktarma ve toplu yazımlarda bozuk kayıt atlanır (tek kayıt 400'lük yazımı düşürmez), eski biçimler (long/win, metin tarih) onarılır.
- Bulut hataları (izin, oturum, kota, bağlantı) Türkçe ve tekrar etmeyen bildirimle gösterilir; not/günlük kaydı başarısızlığı artık sessiz değil.
- Yayın: kurallar `firebase deploy --only firestore:rules,storage` ile yayınlanmalı.

## Kart doluluğu, parite birliği, yayın hazırlığı
- Ana panel kartları dolduruldu: Profit Factor'da brüt kazanç / kayıp R; Kazanma Oranı'nda BE sayısı; Parite Başarı Analizi'nde her parite için net R ve işlem sayısı; Dönemsel Performans'ta dönem başına işlem sayısı ve kazanma oranı.
- Prop kartları ana paneldeki kartlarla aynı yapı ve yükseklikte: başlık · değer · alt satırda rozet + ikinci bilgi (ortalama ücret, ortalama payout, ROI, süren zincir sayısı).
- Parite birliği: "EUR/USD", "eurusd", "EUR-USD" tek parite ("EURUSD"). Kayıtlar okunurken, kaydedilirken, filtrelerde, tanım listesinde ve form aramasında aynı kural; Asia analizleriyle tek kaynak (`canonicalAsset`). Aynı paritenin iki yazımı artık istatistikleri bölmez. Varsayılan liste: EURUSD, GBPUSD, XAUUSD, NQ100, BTCUSDT.
- Yayın: sunucu Vite'ı yalnızca geliştirmede yükler (production başlangıcı hafif); Render için TOKEN_SECRET otomatik üretilir. Yeni production duman testi derlenmiş sunucuyu başlatıp sağlık, SPA, 404, güvenlik başlıkları ve parola akışını gerçek HTTP ile doğrular.

## Haftalık değerlendirme, hesap şeridi, ölçek düzeltmeleri
- Yeni: Günlük sekmesinde haftalık değerlendirme (src/lib/weeklyReview.ts, src/components/journal/WeeklyReview.tsx). NY haftası (Pzt–Paz). Otomatik gösterilenler: net R, işlem sayısı, kazanma oranı, beklenti ve önceki haftaya göre fark; günlük R şeridi; disiplin ihlalleri ve maliyeti; en iyi/en kötü kurulum. Üç soru var. Cevaplar `weekly-<pazartesi>` kimliğiyle günlük kaydı olarak saklanır; istatistik saklanmaz, her açılışta yeniden hesaplanır. "Tek odak" cevabı bir sonraki haftanın kartında görünür. Cuma 17:00 NY'den sonra ve hafta sonu, bu hafta işlem varsa ve değerlendirme yazılmadıysa ana panelde hatırlatma çıkar. Testler: tests/weeklyReview.test.ts
- İşlem ekleme: hesap seçimi tek satır oldu (src/components/common/ScrollStrip.tsx). Sığmayınca sağ/sol okları çıkar, fare tekerleği yatay kaydırır, seçili hesap görünür alana gelir.
- Ölçek: seçim çipleri tek ölçüde (CHIP_BASE). Tarih seçici 36px. 20–26px ikon butonları 28/32px yapıldı (29 buton). İşlem satırındaki Düzenle/Sil 28px.
- Hata: sabit kimlikli günlük kayıtları (ör. haftalık) hiç eklenmiyordu; artık ekleniyor, oluşturulma zamanı korunuyor.
- Hata: misafir modunda yerel işlemler normalizasyondan geçmiyordu (parite birliği vb. uygulanmıyordu).
- Hata: günlük tarihleri UTC'ye göre ayrıştırılıp bir gün kayabiliyordu.
- Hata: bozuk yerel listeler (dizi olmayan değer) çökme yerine yok sayılıyor.
- Kaldırıldı: Ctrl+Shift+Q/A ile tetiklenen ölü "quant mode" kısayolu (Ctrl+Shift+A'yı engelliyordu). Yinelenen .no-scrollbar CSS kuralı.
- Yedekten içe aktarma haftalık cevapları koruyor.

## İşlem formu sonuç kartı, haftalık değerlendirme tek ekran
- İşlem durumu: WIN/LOSS/BREAKEVEN yazıları kutuya tam sığıyor. BREAKEVEN'a daha geniş sütun verildi, iç boşluk azaltıldı, satır kırılması kapatıldı.
- Sonuç (R) artık kartın odak noktası. Alan duruma göre renkleniyor (yeşil/kırmızı/mavi), değer büyük yazıyla ve +/− işaretiyle gösteriliyor, yanında R eki var. Kısa bir ipucu da çıkıyor; stop ve TP girildiyse ipucu yerine plan R:R görünüyor.
- Pip etiketleri tek satırda kalıyor. Asia Range sütunu genişletildi, uzun özel başlıklar taşmak yerine kısaltılıyor (tam adı üzerine gelince görünüyor).
- Haftalık değerlendirme: masaüstünde kaydırmasız tek ekran. Üstte özet, altta solda disiplin ve kurulumlar, sağda üç soru; soru kutuları kalan yüksekliği paylaşıyor. "Bu haftanın odağı" tek satıra indi. Telefonda tek sütun.

## Hesap kapsamı, grafik linki, sağlamlaştırma
- Üst çubuktaki hesap seçici (TÜMÜ) artık tek kaynak. Seçenekler: TÜMÜ · CHALLENGE · FUNDED · HESAPSIZ. Challenge ve Funded altında her hesap tek tek seçilebilir; aktif hesaplar önce gelir, kapanmış ama işlemi olan hesaplar soluk görünür. Hiçbir hesaba bağlı olmayan eski kayıtlar "Bağlı hesabı yok" altında ayrı listelenir, böylece kategori toplamı alt satırların toplamına eşit olur. Silinen hesap seçiliyse seçim kendiliğinden kategoriye döner. (src/lib/accountScope.ts, testler: tests/accountScope.test.ts)
- Seçim ana paneli, işlem listesini, detaylı analizi, günlüğü ve haftalık değerlendirmeyi birlikte kapsıyor. Hesapsız işlemler hiçbir prop görünümüne karışmıyor.
- Haftalık değerlendirme kapsam başına ayrı tutuluyor (kimlik: weekly-<pazartesi>--<kapsam>; TÜMÜ'nün eski kayıtları aynen geçerli). Başlıkta kapsam adı yazıyor, günlük listesinde yalnızca seçili kapsamın değerlendirmeleri görünüyor, ana panel hatırlatması seçili kapsama göre çıkıyor.
- Yeni işlem formu, üstte aktif tek hesap ya da Hesapsız seçiliyse hesabı önceden seçili açılıyor.
- Grafik linki: yapıştırınca form uzamıyor, kaydırma çıkmıyor; önizleme kartın kalan alanına sığıyor ve görselin tamamını gösteriyor. Baştaki/sondaki boşluklar atılıyor, şemasız link https ile tamamlanıyor. TradingView paylaşım linki işlem detayındaki gibi görsele çözülüyor (ortak yardımcı: src/lib/chartLink.ts). Görsel açılamazsa uyarı veriliyor ama link yine kaydediliyor. Yeni sekmede açma butonu eklendi.
- Sağlamlık: yerel kayıtlar anahtar anahtar okunuyor; bozuk bir not ya da günlük kaydı artık işlemlerin yüklenmesini engellemiyor. Sekmeler arası eşitlemede bozuk/dizi olmayan değerler yok sayılıyor.
- Telefon: uzun hesap adı seçildiğinde üst çubuk taşmıyor.

## Hesap menüsü düzeni, filtre tutarlılığı, kayıt mantığı testleri, kural sıkılaştırma
- Hesap menüsü:
  - Kapanmış (geçti / patladı / arşiv) hesaplar her kategoride "Kapanmış hesaplar (n)" altında katlı duruyor.
  - 8'den fazla hesap olunca üstte arama kutusu çıkıyor: ad ya da firmayla süzülüyor, Enter ilk eşleşmeyi seçiyor.
  - Seçili hesap her zaman görünür: kapanmış gruptaysa grup açık başlıyor ve menü seçili satıra kayıyor.
- Sayı tutarlılığı: varsayılan tarih aralığı "6 ay"dan "Tüm zamanlar"a geçti. Kayıtlı eski varsayılan da bir kez taşınıyor (filtre sürümü 5). Aralık daraltıldığında ana panel ve detaylı analizde "Son 3 ay gösteriliyor · n işlem · Tüm zamanları göster" notu çıkıyor.
- Filtre menüsü: üst çubuktaki hesap seçiciyle çakışan "Hesap" ve "Aşama" filtreleri kaldırıldı. Eski kayıtlı seçimler gizli filtre olarak kalmasın diye temizleniyor.
- Kayıt mantığı ayrı ve test edilebilir modüle taşındı (src/lib/recordStore.ts, tests/recordStore.test.ts):
  - ekleme / güncelleme / silme;
  - hata durumunda geri alma;
  - sabit kimlikli günlük kaydı;
  - bulut ile yerel listenin birleştirilmesi.
- Bulut eşitlemesindeki yan etki (yerel kayıtları yükleme) state güncelleyicisinin dışına alındı. Liste artık her zaman güncel durumdan birleştiriliyor; aynı anda yapılan iyimser ekleme kaybolmuyor.
- Günlük sıralaması saat dilimine bağlı Date ayrıştırması yerine tarih metniyle yapılıyor.
- Yerel not ve günlük listeleri yüklenirken doğrulanıyor: bozuk öğe atılıyor, dizi olmayan değer boş listeye dönüyor.
- İşlem modeli: isteğe bağlı metin ve sayı alanlarının türü onarılıyor. Bozuk eski kayıtlar düzeltiliyor; buluta yazımda kural reddi olmuyor. isValidTrade kuralla birebir aynı alanları denetliyor.
- firestore.rules:
  - İşlemde tüm metin alanlarına uzunluk sınırı ve hesap tipi denetimi eklendi.
  - Günlükte haftalık cevaplar (yalnızca good / avoid / focus, en fazla 5000 karakter) denetleniyor.
  - Ayar belgesinde alan sayısı, tanım listelerinin boyu ve kullanıcı adı sınırlandı.
  - Yayın: `firebase deploy --only firestore:rules,storage`

## TÜMÜ = prop hesapları, denetim düzeltmeleri
- TÜMÜ artık yalnızca Challenge + Funded'ı kapsıyor. Hesapsız işlemler (hesap bilgisi olmayan eski kayıtlar dahil) panelde, listede, analizde, günlükte ve haftalık değerlendirmede yalnızca HESAPSIZ seçilince görünüyor. Menüde TÜMÜ "Challenge + Funded", HESAPSIZ "ayrı tutulur" diye açıklanıyor; TÜMÜ'nün sayısı yalnızca prop işlemlerini sayıyor.
- Uygulama her açılışta TÜMÜ ile başlıyor; seçim yalnızca o oturum boyunca korunuyor (eski kalıcı kayıt temizleniyor).
- Kaydedilen işlem seçili görünümün dışında kalıyorsa nerede görüleceği söyleniyor (ör. "görmek için üstten HESAPSIZ seçin").
- Filtre menüsündeki seçenek listeleri seçili kapsamın işlemlerinden üretiliyor.
- Hata: Gelişmiş metriklerdeki "gün × yön" ve "saat bazlı kayıp" kovaları NY saati yerine tarayıcı saat dilimine göre kayıyordu. İstanbul'da saatler 3 saat geride, 00:00–03:00 NY işlemleri bir önceki güne yazılıyordu (London açılışı tam bu aralıkta). Düzeltildi; İstanbul saat dilimiyle test eklendi (tests/nyBuckets.test.ts).
- Hata: Asia Edge Lab'deki kayan beklenti tarihi UTC gününe göre yazılıyordu; artık NY günü.
- Sağlamlık: R işareti durumla tutarlı tutuluyor (WIN pozitif, LOSS negatif, BE 0); ters işaretli eski ya da içe aktarılmış kayıt istatistiği bozmuyor.
- "Son kurulumu kopyala" dizi sırasına bakmadan en son girilen işlemi alıyor.

## Saat dilimi, dışa aktarım, filtre tasarımı, sadeleştirme
- Saat dilimi: projenin tamamı America/New_York ile çalışıyor.
  - Kapsananlar: işlem formundaki otomatik saat ve tarih seçicinin "Şimdi / Bugün / Dün" düğmeleri, takvimler, günlük, notlar, prop tarihleri, PDF/Excel/CSV çıktıları ve dosya adlarındaki tarih.
  - Prop hesabının başlangıç günü artık NY gece yarısından sayılıyor.
  - Tüm "NY" rozet ve etiketleri kaldırıldı.
- Açılış varsayılanı: uygulama her açılışta TÜMÜ ve "Tüm zamanlar" ile başlıyor; zaman aralığı artık kalıcı tutulmuyor (filtre sürümü 6).
- İşlem detayı: ← / → ile işlemler arasında geçerken içerik geldiği yönden hafifçe kayarak beliriyor. Animasyon yalnızca opaklık ve konumla çalışıyor, görseller yeniden yüklenmiyor; azaltılmış hareket ayarı açıksa kapanıyor.
- PDF işlem çıktısı: paritenin altındaki entry model etiketleri kaldırıldı.
- Excel / CSV:
  - Formdaki her girdi kendi sütununda: hesap ID, risk ($), hızlı kayıt, grafik linkinin kendisi.
  - Sütun adları Tanımlamalar'daki başlıkları kullanıyor.
  - Notlardaki satır sonları korunuyor.
  - Günlük çıktısına haftalık değerlendirme cevapları ve son güncelleme eklendi.
  - Excel hücre sınırını aşan metin işaretlenerek kısaltılıyor.
  - Testler: tests/exportTrades.test.ts
- Kaldırıldı: "Veri Analitiği ve Denetim" raporu ve butonu. Kullanılmayan jspdf bağımlılığı da çıkarıldı. AuditReportModal.tsx artık boş, silinebilir.
- Filtre tasarımı: tüm filtre düğmeleri tek ortak bileşenden geliyor (src/components/filters/FilterControls.tsx).
  - Ortak bileşenler: FilterChip, FilterSegment, FILTER_LABEL / FILTER_INPUT / FILTER_SELECT.
  - Aynı boy, yazı ve renk: "Tümü" nötr, seçim mavi, WIN/LONG yeşil, LOSS/SHORT kırmızı, BE mavi.
  - Kapsanan yerler: filtreleme menüsü, işlem listesi (Durum / Yön), Asia Edge Lab, Setup Scorecard, karşılaştırma seçimleri ve gelişmiş metriklerdeki parite filtresi (artık aşağı açılan düzenli bir panel).

## Tek filtre yeri, edge kanıt eşiği, yumuşak geçiş
- İşlem listesinin kendi filtre panelinde artık yalnızca listeye özgü seçenekler var: sıralama ve tarih aralığı (arama üstte). Sonuç, yön, parite, PD array, setup kalitesi, seans, timeframe, trend, entry model ve Asia range filtreleri yalnızca Filtreleme Menüsü'nde. İki ayrı yerde çakışan seçimle listenin "sebepsiz" boşalması önlendi; görsel tutarsızlık da ortadan kalktı.
- Edge kanıtı: "Kanıtlandı" / "Kanıtlı edge" için hem güven aralığının sıfırın üstünde olması hem de en az 30 işlem gerekiyor (EDGE_PROOF_MIN). O sayıya kadar pozitif sonuç "Umut verici · n/30", negatif sonuç "Şu an negatif · n/30" olarak gösteriliyor. Zarar / sızıntı uyarıları eşiği beklemiyor. Bu kural ana panelde, kurulum karnesinde, Edge kokpitinde, işlem detayında ve Asia Edge Lab'de aynı.
- İşlem detayı geçişi yumuşatıldı: içerik tamamen kararmıyor, daha kısa bir mesafeden ve daha uzun süzülen bir yavaşlamayla (0,45 sn) yerine oturuyor.
- İşlem detayı geçişi yeniden ayarlandı: pencere artık hiç kararmıyor ya da ton değiştirmiyor. İçerik neredeyse tam opaklıktan (0,88) çok kısa bir mesafeyle (6px) 0,5 sn'de süzülüyor. WIN/LOSS rozetleri, R rengi ve kart zeminleri gibi renk değişimleri ani değil, aynı sürede yumuşakça karışıyor (index.css · .detail-soft; kendi geçişi olan öğeler etkilenmiyor).
- Hata: Orta genişlikte (≈800px) işlem detayının başlığında tarih metni gezinme düğmelerinin altına taşıp üst üste biniyordu. Artık xl altında başlık, rozetler ve tarih alt alta diziliyor; tarih kısa biçimde ("21 Eki 2026 Çar 19:07") ve gerekirse kısaltılarak gösteriliyor.

## Geçiş yeniliği, orta genişlik düzeltmeleri, genel denetim
- İşlem detayı geçişi yeniden tasarlandı:
  - Pencere ve zemin sabit kalıyor.
  - Bölümler (sonuç, bağlam, disiplin, görsel, notlar) geldiği yönden 5px kayarak sırayla (35 ms arayla) yerine süzülüyor.
  - Sayaçtaki yeni numara yönüyle geliyor.
  - Başlığın altındaki ince çizgi, listedeki konumu yumuşakça gösteriyor.
  - Renkler aynı sürede karışıyor.
  - Görseller yeniden yüklenmiyor; "hareketi azalt" ayarına uyuluyor.
- Orta genişlik (768–1100px) taraması: tüm sekmeler, hesap menüsü, işlem detayı, işlem formu, filtre menüsü, tanımlamalar ve haftalık değerlendirme ölçüldü. Bulunan ve düzeltilenler:
  - İşlem formu 1024–1279px'de üç sütuna sıkışıyordu: alanlar kesiliyor, yatay kaydırma çıkıyordu. Artık iki sütun; Sonuç ve Grafik Linki alta, yan yana iniyor. 1280px ve üstünde düzen eskisi gibi tek ekran.
  - Trend yapısı düğmelerinde "CONTINUATION" dar sütunda kesiliyordu.
  - İşlem listesinde Düzenle/Sil sütunu dar kaldığı için Sil düğmesi 800px civarında taşıyordu; sütun genişlikleri dengelendi.
  - Daha önce: işlem detayının başlığında tarih düğmelerin altına biniyordu.
- Güvenlik: grafik linki yalnızca http(s) bağlantısı ya da gömülü görsel olabiliyor. Bozuk ya da kötü niyetli bir yedekten gelen "javascript:" gibi tıklanınca kod çalıştırabilecek değerler yüklenirken düşüyor; işlem detayındaki "yeni sekmede aç" bağlantısı da yalnızca http(s) açıyor. Test eklendi.
- Yedekten içe aktarma:
  - Eski yedeklerdeki gömülü görseller giriş yapılmışken önce Storage'a yükleniyor. Daha önce 1 MiB'yi aşan tek bir görsel 400 kayıtlık toplu yazımın tamamını düşürüyordu.
  - Kimliği olmayan bozuk not/günlük kayıtları atlanıyor.

## Kod denetimi turu (veri doğruluğu)
- advancedMetrics: "Su altı süresi" art arda kazançlar arasındaki boşluğu da düşüş sayıyordu → yalnızca zirvenin altında geçen süre ölçülüyor (test eklendi).
- İşlem detayı içgörüsü: kurulum geçmişi ve günlük disiplin sayaçları (günlük işlem sınırı, günlük stop) hesapsız işlemleri de katıyordu → hesapsız yalnızca hesapsızla, prop işlemi yalnızca Challenge + Funded ile karşılaştırılıyor (test eklendi).
- Prop Monte Carlo: hesabın kendi işlemi 20'den azken örneklem tüm işlemlerden (hesapsız dahil) alınıyordu → yalnızca prop geçmişi; açıklama metni güncellendi.
- Strateji laboratuvarı: "A+ / A Kalite Getirisi" ve "A+ Net R" negatif olduğunda "+-2.5 R" gibi görünüyordu → işaret ve renk değere göre.

## Yayına hazırlık turu (tutarlılık, senkron, stabilite)
**Setup kalitesi tek tanım:** A+ = yüksek, A = orta, B-C / FOMO = düşük. Strateji laboratuvarı (Disiplin Deltası artık üç sütun: Yüksek / Orta / Düşük), "Sadece A+" simülasyonu, kalite kartları ve Detaylı Analiz renkleri aynı kaynaktan (`setupQualityTier`). Detaylı Analiz'deki farklı kurallı, kullanılmayan sınıflandırma silindi.

**Az örneklemli hükümler:** Ortak `signalStrength` kuralı: olumlu bulgu ancak ≥30 işlem ve %95 aralık sıfırın üstündeyse "Kanıtlı"; sızıntı, aralık tamamen negatifse beklemeden "Kesin"; geri kalanı "Erken · n/30". Edge Özeti satırları, Altın Setup, Target önerisi, Asia/Stop/Zone/News cümleleri bu rozet/notu taşır; kesin bulgular önce sıralanır. Tilt "YÜKSEK" yalnızca istatistiksel olarak anlamlıysa (Wilson aralığı) verilir.

**Senkron ve hesap güvenliği:**
- Cihazdaki veri sahibi hesapla işaretlenir; çıkış yapmadan başka hesapla girilirse eski hesabın işlemleri/notları/prop hesapları yeni hesaba yüklenmez.
- Çıkışta prop hesapları da temizlenir; bekleyen bulut yazımları için 4 sn beklenir, kalan varsa uyarı gösterilir; çıkış sırasındaki "erişim reddedildi" bildirimleri susturuldu.
- Kullanıcı adı değişince Firebase kullanıcı nesnesi kopyalanmıyor (yöntemleri kayboluyor ve tüm bulut dinleyicileri yeniden kuruluyordu).
- Buluttaki not/günlük kayıtları okunurken onarılıyor (bozuk alan ekranı çökertmez); birleştirme güncel durumdan yapılıyor (eşzamanlı ekleme kaybolmaz).
- İlk sunucu okumasında bulutta olmayan yerel tanım listeleri ve prop hesapları buluta tamamlanıyor (diğer cihazlar da görür).
- Parite yazımı düzeltmesi buluta gerçekten geri yazılıyor (eski kapanış nedeniyle atlanıyordu).
- İşlem kaydı: görsel yükleme ve bulut yazımı arka planda; yavaş/çevrimdışı bağlantı formu kilitlemiyor. Görsel yükleme en fazla 2 dk dener.

**Stabilite:** Başarısız indirilen kod parçası önbellekte kalmıyor (tekrar denenir); yeni sürüm sonrası eski sekme kendini bir kez yeniliyor. Sunucu TradingView çözümlemesi yalnızca https görsel adresi döndürüyor.

**Testler:** kalite kademeleri, bulgu güveni, tilt eşiği, not/günlük onarımı.

## İşlem ekleme · Sonuç R
- Sonuç R kutusu küçültüldü (kutu 44px → 36px). İşaret, değer ve "R" tek okunuş olarak ortada (+2.5R): aynı boyut, aynı renk (R biraz soluk), alan genişliği yazılan değere göre ayarlanır; kutunun her yerine tıklamak alana odaklar.

## Temizlik ve tam kontrol turu
**Ölü kod:**
- Gelişmiş metrikler yalnızca ekranda gösterilenleri hesaplıyor (parite × seans matrisi, haftalık hacim). Gösterilmeyen SQN/Sharpe/iflas olasılığı/su altı süresi/Markov/faz/sağlamlık hesapları kaldırıldı.
- Detaylı Analiz'in gösterilmeyen hesapları (Kelly, Sortino, Sharpe, Z-skoru, seri bağımlılığı, sızıntı endeksi, gün/parite dökümleri) ve kullanılmayan kalite sınıflandırması silindi; sayılar test edilen `lib/deepMetrics.ts`'den.
- Strateji laboratuvarındaki gösterilmeyen "Hata & Sızıntı" hesabı, kullanılmayan `CustomComboBox`, `FilterSegment`, `ALL_SCOPE`, Sortino/Kelly fonksiyonları, eski giriş saati yardımcıları, metrik açıklamalarından 22 kullanılmayan kayıt, hiç açılmayan üç rapor penceresi ve iki ölü durum değişkeni, `toggle-item` CSS'i, Yedek panelindeki ölü dal kaldırıldı.
- `html2canvas` bağımlılığı kaldırıldı; `src/utils/canvasUtils.ts` boş (silinebilir).

**Yanlış gösterilen değerler:**
- "DD Toparlanma Süresi" her zaman 0, "Son 10" PF her zaman "Sonsuz" görünüyordu (değerler hiç hesaplanmıyordu) → gerçek hesap.
- "Son 10 İşlem Ortalaması" aslında sermaye eğrisinin hareketli ortalamasıydı → son 10 işlemin işlem başına R'si.
- Kayıp yokken PF "999.00" görünüyordu → ∞ (tek biçimlendirici `formatPF`).
- "Kârlı/Zararlı Gün" kartına tıklamak hiçbir şey açmıyordu → açıklama eklendi.
- Setup kalitesi kartlarında "a+" ve "A+" ayrı sayılıp biri kayboluyordu → harf farkı birleşir; varsayılan seçenekler A+ / A / B-C.
- Sıralamadaki "RR" ve "Net R" aynı sıralamayı veriyordu → "Ort. R" (işlem başına R). Tablolarda "RR" başlığı "R" oldu.
- Türkçe/İngilizce büyük harf: "STRATEJI", "TİMEFRAME" gibi yanlış harfler → tüm büyük harfli metinler kelime bazında doğru kurala göre (GİRİŞ, TIMEFRAME).

**Çıktılar:**
- PDF: rapor penceresinde gerçek "PDF / Yazdır" (A4 yatay, seçilebilir metin, sayfalara bölünen tablo). Önceden yalnızca PNG iniyordu.
- Rapor başlığı her zaman "Analiz Raporu"ydu → seçilen rapor (Haftalık / Aylık / Filtrelenmiş / Son N). Tarih aralığı gerçek tarihleri de gösterir; R değerleri 2 basamak, BE "0R".
- CSV: Türkçe Excel için ondalık virgül (2.5 → 2,5; önceden tarih/metin olarak açılıyordu), formül enjeksiyonuna karşı koruma, satır sonları korunur.
- Excel/CSV: aynı başlık verilen iki alan artık birbirini ezmiyor; özet sayfasında tarih aralığı, PF ∞; günlükte boş kayıt saati 1970 yazmıyor.
- JSON yedeğe Storage'a yüklenmiş işlem görselleri de gömülüyor; indirme bağlantısı erken iptal edilmiyor (boş dosya riski).
- Tanımlama içe aktarımı yalnızca bilinen başlıkları ve metin değerleri alıyor.

**Diğer:** Sistem bütünlüğü panelinde her satırın hesabı görünüyor ve kontrolün hesap seçiminden bağımsız olduğu yazıyor.

## Baş harfler ve son kontrol
**Her kelimenin ilk harfi büyük (tek kural: `titleCase`):**
- Tanım listeleri (Session, Strateji, Entry Model, Target, Confirmations, Trend, PD Array, Asia Range FVG, News Day…), form başlıkları, işlemdeki tüm tanım alanları, prop hesap / firma adları, not ve günlük başlıkları: "asia range" → "Asia Range", "giriş modeli" → "Giriş Modeli", "inverse fvg" → "Inverse FVG".
- Kasıtlı büyük harfler ve kısaltmalar korunur (FVG, iFVG, NY AM, A+, B-C, PD ARRAY, PDH / PDL); rakamla başlayanlar (5M, 10K) aynen kalır; Türkçe kurallı (ilk → İlk), bağlaçlar küçük (ve, vs, x).
- Eski kayıtlar okunurken düzelir (yerel, bulut, yedek); harf farkıyla tekrar eden tanımlar tek kalır. Eşleştirmeler harf duyarsız olduğu için hesap / filtre bağları kopmaz.
- Arayüzde küçük harfle kalan düğme ve etiketler (Yeni Hesap Ekle, Payout Ekle, Hızlı Kayıt, Çıkış Saati Ekle, Hesap Adı, Başlangıç Tarihi, Kapanmış Hesaplar, Bağlı Hesabı Yok, Tüm Prop Hesapları…) aynı biçime getirildi.

**Kontrol:** Ana panel ve detaylı analiz sayıları ham veriden bağımsız yeniden hesaplandı (Net R, WR, PF, beklenti, max DD, recovery factor) ve birebir tuttu. 1440 px ve 375 px genişlikte tüm sekmeler, strateji alt sekmeleri, form, işlem detayı, rapor ve hesap menüsü taşma / üst üste binme / kesilme için tarandı: sorun yok. Konsol hatası yok.

## Görseller Firestore'da (Firebase Storage kaldırıldı)
- Ücretsiz planda Storage açılamadığı için görseller artık Firestore'daki `images` koleksiyonunda: sıkıştırılmış (en fazla ~900 KB) data URL, kullanıcı başına ayrı belge. Kayıtlarda yalnızca `fsimg:<kimlik>` referansı tutulur (`lib/imageStore.ts`).
- Prop fotoğrafları ve sertifikalar eskisi gibi dosyadan eklenir; yazım beklenmez (çevrimdışı da çalışır), görseller önbellekli yüklenir (`StoredImage`, `useImageSrc`). Kaldırılan fotoğraflar buluttan da silinir; "Verileri sıfırla" tüm görselleri siler.
- İşlem grafikleri yalnızca link (TradingView vb.). Eski kayıtlardaki gömülü görseller görüntülenmeye devam eder; formda ham veri yerine "Kayıtlı görsel var" yazar, link yapıştırınca yerini alır. Detaydaki düğme "Grafik Linki Ekle" oldu.
- JSON yedek kayıtlı görselleri gömer; yedekten yüklemede gömülü görseller yeniden kaydedilir.
- `firestore.rules`: `images` koleksiyonu (yalnızca sahibi okur/siler; boyut ve alan denetimi). `firebase.json`, `storage.rules`, `storage.cors.json` ve Storage SDK kaldırıldı.
- Yayın: `firebase deploy --only firestore:rules,firestore:indexes`

## Asia Range + Sweep Time (Strateji kaldırıldı)
- İşlem formu: Strateji çipleri kaldırıldı. Yerine geniş, üç seçenekli **Asia Range** buton grubu (Range · Trend · Swept) ve Strateji'nin yerinde **Sweep Time** saat seçici (New York saati, "HH:mm"; saat ızgarası, 5'er dakika, ±1 dk ince ayar, temizle).
- Veri: işlemde `asiaRange` ('Range' | 'Trend' | 'Swept') ve `sweepTime` ("HH:mm", NY). Okurken onarılır (harf farkı, "2:05" → "02:05"), geçersiz değer düşer; Firestore kuralı iki alanı da denetler. Eski işlemlerdeki `strategy` değeri silinmez (düzenlemede de korunur), yalnızca hiçbir yerde gösterilmez.
- Strateji her yerden kaldırıldı: Tanımlamalar sekmesi, ayar listesi / bulut senkronu / yedek, global filtre, kıyaslama seçeneği, işlem detayı, dışa aktarma sütunu, Asia Edge Lab, kapsama ve eksik alan kontrolü.
- Analizler Asia Range'e geçti: Kurulum Karnesi varsayılanı (Asia Range · Seans · Giriş Modeli), Edge Özeti taraması, en iyi kombinasyon, işlem içgörüsü, haftalık özet, kombinasyon bulucu, Detaylı Analiz kurulum çipleri. Asia Edge Lab'e "Asia Range" ve "Sweep Time (NY, saatlik)" tabloları; global filtreye Asia Range seçimi; dışa aktarmaya Asia Range ve Sweep Time sütunları; Form Başlıkları'nda iki yeni başlık.
- Yayın: kural değişti → `firebase deploy --only firestore:rules,firestore:indexes`
- Sweep Time, Asia Range'den (Range / Trend / Swept) tamamen bağımsız bir alandır; hiçbir analizde birbirine bağlanmaz.
- Edge analizleri: Sweep Saati (NY, 30 dakikalık dönemler; Asia → London → NY sırası), Sweep → Giriş Gecikmesi (0–15 dk … 8 sa+; Asia'daki sweep → London/NY girişi gece yarısını aşsa da ölçülür) ve Setup Kalitesi; Kurulum Karnesi, Edge Özeti taraması ve kombinasyon bulucuda boyut olarak eklendi. Asia Edge Lab'de gecikme tablosu.
- Edge analizleri: İşlem Süresi (giriş → çıkış: <15 dk … 4 sa+) ve Hesap Aşaması (Phase 1 / Phase 2 / Funded) boyutları; Kurulum Karnesi, Edge Özeti, kombinasyon bulucu ve Asia Edge Lab tabloları.
- Edge analizleri: PD Array (confirmations alanı) Kurulum Karnesi ve Edge Özeti taramasına eklendi (önceden yalnızca Asia Edge Lab'de vardı).
- Excel dışa aktarımına **Edge Raporu** sayfası: her girdinin her değeri (Asia Range, Sweep Saati, Sweep → Giriş, Session, PD Array, Entry Model … Risk %) ve varsayılan kurulumlar; işlem, WR, net R, beklenti ve %95 aralığı, PF, hüküm (Kanıtlı Edge / Umut Verici / Zayıf / Sızıntı / Az Veri). Boyut adları Title Case (Session, Entry Model, Target, News Day).
- Yeni hesaplanan istatistikler (mevcut girdilerden): **Planlanan R:R** (TP ÷ Stop: < 1:1.5 … 1:4+), **Stop / Asia Range** (%), **Günün Kaçıncı İşlemi** (1. / 2. / 3.+, NY günü). Kurulum Karnesi, Edge Özeti, kombinasyon bulucu, Asia Edge Lab ve Excel Edge Raporu'nda.
- Yeni girdi: **İşlem Yönetimi** (Plana Göre / BE'ye Çekildi / Kısmi Kâr / Erken Kapatıldı, çoklu; "Plana Göre" tek başına) ve BE / erken kapanan / BE'ye çekilen işlemlerde **Çıkış Sonrası TP'ye Ulaştı mı?** (Evet / Hayır). Analiz: yönetim türüne göre edge, çıkış sonrası TP kıyası ve yönetimle kaçırılan R (planlanan R − gerçekleşen R). Detay, dışa aktarma, yedek ve Firestore kuralı güncellendi.
- Edge Özeti: giriş edge'i (işleme girmeden önce bilinen alanlar) ile **yönetim edge'i** (İşlem Yönetimi, Çıkış Sonrası TP, İşlem Süresi) ayrıldı; yönetim alanları artık "daha çok yap / bırak" önerisi üretmez, ayrı bölümde gösterilir. Çoklu karşılaştırma için olumlu bulgu eşiği yükseldi (kanıtlı değilse en az 2 × örneklem eşiği) ve taranan alan sayısıyla şans uyarısı eklendi. Excel Edge Raporu'na **Tür** sütunu (Giriş / Yönetim / Bağlam / Risk / Kurulum).
- **Edge'in zamanla değişimi:** Ana paneldeki Edge Durumu kartına son 20 işlem ↔ öncesi satırı (40 işlemden sonra açılır; farkın standart hatasıyla "Edge zayıflıyor / güçleniyor", az kanıtta "sinyal"). Kurulum Karnesi'nde 20+ işlemli kurulumlara "Son 10 ↑/↓" rozeti. Excel Edge Raporu'nda Zamanla Değişim satırları. Net R kartındaki tekrar eden Beklenti etiketi kaldırıldı (beklenti Edge Durumu kartında).
- **Birbirine bağlı alanlar:** Edge Özeti bulgusu başka bir alan değeriyle büyük ölçüde örtüşüyorsa (≥ %70 ve genel orandan belirgin yüksek) altında "%80'i Session: London" notu.
- Günün kaçıncı işlemi hesaplardan bağımsız, tüm işlemler üzerinden sayılır (hesap filtresi sırayı değiştirmez).
- Ana panel: Profit Factor kartı kaldırıldı (Detaylı Analiz'de var). **Edge Durumu** iki sütun genişliğinde: işlem başı beklenti, hüküm rozeti (Az Veri / Umut Verici / Kanıtlı Edge / Sızıntı …), kanıta ilerleme ve kısa açıklama; sağda gerçek beklentinin %95 aralığı (sıfır çizgisine göre görsel) ve son 20 ↔ önceki işlemler.
- **Kombinasyonlar:** Edge Özeti tüm giriş alanı çiftlerini otomatik tarar (≈190 çift); en az 10 işlemli ve tek başına alanlara göre en az 0,25R/işlem iyi ya da kötü olan birleşimlerden en iyi 3 / en kötü 3'ü gösterir (alanlardan biriyle aynı işlemleri kapsayan birleşimler atlanır). Excel Edge Raporu'nda Tür = Kombinasyon satırları.
- **Zorunlu alanlar:** Tanımlamalar > Zorunlu Alanlar sekmesi. Önerilen varsayılan: Asia Range, Sweep Time, Session, Entry Model, PD Array, Stop / TP / Asia Range pip, Setup Kalitesi, İşlem Yönetimi. Tam kayıtta eksikse kayıt durur ve eksikler listelenir; Hızlı Kayıt muaf. Ayar cihazda saklanır.
- **Prop risk önerisi:** Prop kartındaki Monte Carlo, aynı tohumla %0,25 … %2 risk seviyelerinde de çalışır; drawdown (statik / trailing) ve hedef hesabın kendi kurallarından. Değerlendirmede hesabı yakma olasılığı ≤ %15 iken geçme olasılığı en yüksek seviye, funded'da sonraki 20 işlemde ayakta kalma ≥ %90 olan en yüksek seviye önerilir.
- **Kurallarım:** Edge Özeti'nde kesinleşmiş bulgular (kanıtlı kurulum / alan / kombinasyon → AL, kesin sızıntı → ALMA); ALMA kurallarında son 7 günün ihlal sayısı ve R'ı.
- **Hedefe ulaşma süresi:** Edge Özeti'nde kazananların girişten çıkışa medyan ve %90 süresi (genel + en çok kazananı olan 5 kurulum), kaybedenlerin medyanıyla; en az 3 kazanan gerekir.
- **Prop günlük kayıp limiti:** Hesap formunda "Günlük Kayıp %" (isteğe bağlı). Simülasyon ve risk önerisi bunu uygular (gün başı bakiyeden; günlük işlem sayısı geçmişindeki medyandan).
- **Haftalık özet:** Disiplin bölümünde Kurallarım'daki ALMA kurallarının ihlalleri ("Kural: … alma"), yalnızca haftadan önceki işlemlerle kesinleşmiş kurallar.
- **Excel Edge Raporu:** Kurallar (AL / ALMA, son 7 gün ihlalleri) ve hedefe ulaşma süresi satırları.
- **Zorunlu alan ayarı buluta eşitlenir** (ayarlar belgesinde `requiredFields`; kural güncellendi).
- **Kural sonrası performans:** Her kuralın oluştuğu an cihazda saklanır; Kurallarım'da kural sonrası işlem sayısı ve R'ı gösterilir.
- Kontrol turu: sayı biçimi proje genelinde tek tip (ondalık nokta; R, %, PF), güven aralıkları her yerde "alt – üst" biçiminde; Edge Özeti'nde olumlu bulgu eşiği metni düzeltildi; prop risk önerisi, yakma ≤ %15 ve geçme olasılığı en yükseğe yakın seviyeler içinde hedefe en hızlı ulaşanı seçer (seviyelerin medyan işlem sayısı ipucunda); Zorunlu Alanlar açıklaması bulut eşitlemesine göre güncellendi.
- İşlem Yönetimi: "BE'ye Çekildi" → "BE Çekildi" (eski kayıtlar okunurken çevrilir); "Sonra TP'ye Gitti mi?" sorusu başlık satırında, kart uzamaz. İşlem detayı: İşlem Bağlamı tamamen ikili ızgara (Hesap da yarım genişlik; Çıkış Sonrası TP ayrı satır; MAE / MFE birlikte).
- Global filtre: Sweep Saati, Sweep → Giriş, Planlanan R:R, Stop / Asia Range, Günün İşlemi, İşlem Yönetimi (seçilenlerden herhangi biri), Çıkış Sonrası TP ve İşlem Süresi; değerler kurulum karnesiyle aynı tanımdan, doğal sıralarıyla. Kıyaslama sekmesi kurulum karnesinin tüm boyutlarını iki eksende de sunar (çoklu alanlar tek tek değerlere ayrılır).
- İşlem dışa aktarımına analizdeki türetilmiş değerler eklendi: Planlanan R:R, Stop / Asia Range (%), Sweep Saati (30 dk), Sweep → Giriş (dk), Günün İşlemi, Kaçırılan R.
- İşlem dışa aktarımı (Excel ve CSV): sütunlar mantıksal gruplarda (kimlik ve zaman → sonuç ve hesap → kurulum (form sırası) → pip ölçümleri → türetilmiş analiz değerleri → notlar); tüm girdiler ve türetilmiş değerler test ile güvence altında.
- Edge Özeti taraması ve ikili kombinasyonlara News Day eklendi (ör. "Swept + News Day: Yok"); örtüşme hesabında genel oranlar önbelleğe alındı (çok işlemde hız).
- Tutarlılık: vurgu rengi proje genelinde tek mavi (sky tonları ana mavi palete çekildi); etkileşim geçişleri 150–200 ms'de birleştirildi.
- Satır satır analiz denetimi: **Veri Eksiği Panosu** artık formdaki her girdiyi form sırasıyla gösterir (Setup Kalitesi, Trend, Session, HTF, Entry TF, Target, Confirmations, İşlem Yönetimi, Çıkış Saati, Risk % eklendi). Yalnızca belirli işlemlerde sorulan alanlar kendi paydasıyla ölçülür (Çıkış Sonrası TP: BE / Erken Kapatıldı / BE Çekildi işlemleri; Risk %: hesaplı işlemler).
- **Asia Edge Lab kombinasyon bulucu** yalnızca girişten önce bilinen alanları birleştirir (İşlem Süresi ve İşlem Yönetimi çıkarıldı; Session, Trend, HTF, PD Array, Entry TF, Entry Model, Target, Confirmations, Asia Range FVG eklendi). Çoklu seçimli alanlar birleşik değer olarak sayılır; alanlardan birinin tüm işlemleriyle aynı olan birleşimler (ör. tek parite süzülmüşken "Parite + X") listelenmez.
- Yeni analiz boyutları: **Asia Range Büyüklüğü** (paritenin kendi medyanına göre Dar / Normal / Geniş), **Gün** ve **Giriş Saati (NY)**. Kurulum Karnesi, Kıyaslama, Edge Özeti taraması ve kombinasyonları, global filtre ve Excel Edge Raporu'nda.
- Günün İşlemi / Asia Range Büyüklüğü indeksi global filtreden önce kurulur (yeni eklenen işlem filtrede hemen doğru görünür).
- Strateji laboratuvarı: **MFE Yakalama** ve **Masada Kalan Kâr** aynı işlem kümesinden (MFE ve TP'si girilmiş kazananlar) hesaplanır; önceden tüm işlemlerin TP ortalaması kazananların MFE ortalamasına bölünüyordu. En İyi Kombinasyon açıklamasında eski "strateji" ifadesi Asia Range oldu; güven aralığı "alt – üst" biçiminde.
- **Kural Simülatörü** (Strateji laboratuvarı sekmesi): girişten önce bilinen alanlardan koşul seti kurulur (her koşul "Yalnızca" ya da "Hariç", çoklu değer). Kurala uyan işlemlerin beklentisi ve %95 aralığı, net R, kazanma oranı, maks. DD, vazgeçilen işlemlerin R'ı, tüm işlemlerle karşılaştırmalı sermaye eğrisi ve iki yarı testi. Koşullar cihazda hatırlanır.
- **Tesadüf Testi** (Edge Özeti): bulgular işlemlerin ilk yarısında aranır, görülmemiş ikinci yarıda sınanır (en az 40 işlem); Tuttu / Tutmadı / Az Veri ve genel tutma oranı. Kurallarım'daki her kurala "İki Yarıda Tutarlı" / "Şans Olabilir" rozeti. Excel Edge Raporu'nda Tesadüf Testi satırları ve kurallarda yarı sonucu.
- **Asia Range katı cinsinden hedef** (Asia Edge Lab): MFE ÷ Asia Range dağılımı, 0.5× … 2× range'e ulaşma oranları, medyan range katı ve TP'yi range'in k katına koyma simülasyonu (en yüksek beklentili kat vurgulanır).
- **Gün İçi Önceki İşlem** boyutu (Günün İlk İşlemi / Önceki Kazandı / Önceki Kaybetti / Önceki BE; NY günü, hesaplardan bağımsız): Asia Edge Lab tablosu, Kurulum Karnesi, Kıyaslama, Edge Özeti taraması ve kombinasyonları, global filtre, Excel raporu.
- Yazım: girdi ve özel isimler proje genelinde baş harfleri büyük (Entry Model, Stop Pip, TP Pip, MAE Pip, MFE Pip, News Day, Bank Holiday, Setup Kalitesi, İşlem Yönetimi, Çıkış Sonrası TP, Hesap Aşaması, Asia Range); Sistem Bütünlüğü eksik veri etiketleri dahil.
- Matematik denetimi: %95 güven aralığında t-değeri 30 üstü serbestlik derecesinde gerçek t dağılımıyla (önceden 31–60 arası sabit 2.0, 60 üstü 1.96: aralıklar olduğundan dar çıkıyordu ve bazı bulgular erken 'kanıtlı' sayılabiliyordu); Stop Tamponu aynı işlemler üzerinden (MAE ve stop'u girilmiş kazananlar); 'Kâr Faktörü çok yüksek' veri uyarısı yalnızca 20+ işlemde (kayıpsız ilk işlemlerde yanlış alarm veriyordu); Detaylı Analiz haftalık sermaye eğrisi ISO haftası (Pazartesi–Pazar, NY) ile, diğer haftalık hesaplarla aynı.
- Tasarım bütünlüğü: dekoratif vurgu renkleri (indigo, cyan, teal, violet, pembe, turuncu ikonlar) tek mavi vurguya çekildi; Strateji laboratuvarı sekmelerinin seçili hali tek tip. Anlam taşıyan renkler korundu (kazanç / kayıp, MAE turuncu / MFE camgöbeği, seans renkleri).
- **Performans (1000 işlemle ölçüldü):** Edge Özeti 520 → ~85 ms, Tesadüf Testi 200 → ~55 ms, Asia Edge Lab 220 → ~65 ms, Excel Edge Raporu 1.5 s → ~0.3 s, Detaylı Analiz metrikleri 160 → 3 ms, işlem sırası indeksi 126 → ~50 ms. Yöntem: NY saati ABD yaz saati kuralıyla aritmetik dönüşüm (Intl ile birebir aynı, 20.000+ anla test edildi); boyut değerleri işlem başına bir kez hesaplanır; ikili birleşim taraması sayısal kodlarla ve önce sayım; eşiğin altındaki birleşimlerin tam istatistiği hesaplanmaz; kombinasyon sıralaması toplamlar üzerinden, tam istatistik yalnızca gösterilen 12 için; saat × parite tek geçiş; News Day etiketi önbellekte; tarih etiketleri hazır biçimleyicilerle. Hesap sonuçları değişmedi (tüm testler aynı).
- İstatistik: P(Edge > 0) t dağılımıyla (küçük örneklemde normal dağılım fazla iyimserdi).
- Geçişler: kalan farklı süreler 150 / 300 ms standardına çekildi.
- **Bağımsız matematik doğrulaması** (tests/mathVerification.test.ts): temel formüller elle hesaplanmış örnekle (beklenti, örneklem std, t-tabanlı %95 aralık, Wilson aralığı, PF, drawdown, SQN); 'kanıt için gereken işlem' sayısının tam sınırda doğru olduğu; aynı ölçünün (net R, kazanma oranı, beklenti, PF, DD, SQN) ana panel, Detaylı Analiz, Asia Edge Lab, Strateji laboratuvarı ve Excel özetinde birebir aynı çıktığı; rastgele 7 / 60 / 250 işlemlik veride grupların toplamları koruduğu, aralıkların sıralı olduğu, ikili birleşim sayımlarının doğrudan sayımla aynı olduğu; zamanla değişim z değeri, disiplin toplamları, strateji alt tabloları ve prop simülasyonunun uç durumları. Uygulamada yeni hata çıkmadı.
- İşlem ekleme formu kaydırmasız: sıkı yerleşim artık 1080 piksele kadar olan pencere yüksekliklerinde devrede (önceden 860), çok kısa ekranlar (≤ 820 px) için çipler ve boşluklar biraz daha küçülür. 1366×768, 1440×900, 1920×950 / 1010 / 1080'de ve BE + BE Çekildi seçiliyken (ek soru açıkken) form tek ekrana sığıyor; yüksek ekranlarda görünüm değişmedi, telefonda yatay taşma yok.
- İşlem ekleme: Çıkış alanının yanındaki 'isteğe bağlı' yazısı kaldırıldı. İşlem detayı penceresi işlem ekleme penceresiyle aynı boyutta (aynı genişlik basamakları: 6xl / 7xl / 1440 px, ekranın %96'sı yükseklik, aynı kenar boşluğu); telefonda detay içeriği tek parça kayar (önceden sağ bölüm birkaç satıra sıkışıyordu).
- Gereksiz araç ipuçları kaldırıldı: ne işe yaradığı görünen düğmelerin (Hızlı Kayıt, Kapat, Düzenle, Sil, İndir, Önceki / Sonraki, Filtrele, hesap ve trend çipleri vb.) üzerine gelince çıkan açıklamalar ve başlığı tekrar eden etiket ipuçları silindi. Yalnızca simgeden oluşan düğmelerde açıklama ekran okuyucu için görünmez etikete taşındı. Bilgi taşıyan ipuçları korundu (güven aralığı açıklaması, kural ve yarı testi ayrıntıları, prop risk seviyesi olasılıkları, kısaltılan metnin tamamı).
- Strateji laboratuvarı sadeleşti (15 → 8 sekme): yeni araçlarla aynı soruyu güven aralığı olmadan cevaplayan Genel Bakış, Günlük Edge, Target & Confirmations, Likidite & Modeller, HTF / Entry TF & Saatler, A+ Kalite & Disiplin ve Parite & Hesap Türü kaldırıldı (karşılıkları: Edge Özeti, Kurulum Karnesi, Asia Edge Lab, Kıyaslama, Kural Simülatörü, Disiplin). Başka yerde olmayan 'Lehine 1R gidip kârsız kapanan işlemler' bulgusu MAE, MFE & Stop sekmesine taşındı (tıklanınca işlemler açılır). Laboratuvar artık Edge Özeti ile açılıyor.
- Detaylı Analiz sadeleşti: aynı sayfada iki kez gösterilen Setup Kalitesi bloğunun ikincisi (Setup Kalitesi Performansı) ve Haftalık İdeal İşlem Frekansı penceresi kaldırıldı (günlük işlem sınırı Disiplin'de ölçülüyor).
- **Ölü kod temizliği:** Kaldırılan laboratuvar sekmelerinin arka planda hâlâ çalışan hesapları silindi (strategyAnalytics 1143 → ~400 satır: giriş saati, trend, zaman dilimi matrisi, Target / Confirmations / PD Array sıralamaları, kalite, seans × yön, gün, parite, hesap türü, Altın Setup, Kırmızı Bayraklar, öneriler). Detaylı Analiz'de hiçbir yerde gösterilmeyen hesaplar (en büyük kazanç / kayıp, kalite sıralaması, parite × PD Array ısı matrisi, yön istatistikleri) ve haftalık işlem frekansı metriği kaldırıldı. Derleyici kullanılmayan değişken / import bulmuyor; kaynak dosyalarının hepsi kullanımda.
- **Az Veri uyarısı:** Detaylı Analiz'deki Session Performansı, Net Kazanç Gün Dağılımı ve Parite İstatistikleri satırlarında en az 5 işlemin altındaki gruplara "Az Veri" rozeti (laboratuvardaki örneklem eşiğiyle aynı).
- Kaldırıldı: Strateji laboratuvarındaki **Kıyaslama** sekmesi (Kurulum Karnesi'nde aynı iki alan seçilerek aynı gruplar güven aralığı ve hükümle görülüyor) ve Detaylı Analiz'deki **Performans Geçmişi** mum grafiği (Kümülatif R Eğrisi ve Takvim aynı bilgiyi veriyor) ile ona ait hesaplar, durumlar ve işlem penceresi. Laboratuvar 7 sekme. Bağımlılıkların hepsi kullanımda; derleyici kullanılmayan kod bulmuyor.
- Asia Edge Lab: Kombinasyon Bulucu ve üstteki Edge Özeti kartı kaldırıldı (Edge Özeti sekmesindeki doğrulamalı tarama ve ana paneldeki Edge kartı aynı işi yapıyor). Artık hiçbir yerde gösterilmeyen P(Edge > 0) ve Şu Anki DD alanları da hesaplamadan çıkarıldı.
- Tekrar eden tablolar kaldırıldı: Metrikler'deki Çok Boyutlu İşlem Matrisi (Kurulum Karnesi'nin güven aralıksız tekrarı), Asia Lab'deki Süpürülen Taraf (Long/Short ile aynı), Parite Bazında Edge ve Gün tabloları (Metrikler sayfasında zaten var).
- Fazlalık metrikler kaldırıldı: Asia Lab'deki 17 tek alanlı tablo (Kurulum Karnesi ve Edge Özeti aynı alanları güven aralığıyla gösteriyor; Yönetimle Kaçırılan R ayrı kart olarak kaldı), Detaylı Analiz'de SQN ve İşlem Başı Beklenti (Edge Durumu'nun tekrarı), Son 10 İşlem ortalaması ve Son 10 PF (gürültülü; Edge Kayması ve Kayan Beklenti kapsıyor).
- Laboratuvar başlığındaki WR / PF / Beklenti / Net R şeridi (aynı sayfanın üstünde var), Session Kör Nokta Matrisi (Saat × Parite ısı tablosu daha ince aynı bilgi) ve Maks. Kazanç / Maks. Kayıp kartları (sabit riskte bilgi taşımıyor) kaldırıldı; lib/advancedMetrics.ts silindi, nyIsoWeekKey tradingTime'a taşındı.
- Laboratuvar sekmeleri iş akışı sırasıyla (Edge Özeti → Kurulum Karnesi → Asia Edge Lab → MAE/MFE → Kural Simülatörü → Disiplin → Psikoloji) kart ızgarasında, kısa açıklamalı listelenir; seçilen sekme hatırlanır. Hedefe Ulaşma, TP ve Stop Daraltma simülatörleri MAE, MFE & Stop sekmesine taşındı. Psikoloji'de Maks. Win Serisi yerine Maks. Kayıp Serisi.
- Sekmeler artık açılıştan kısa süre sonra arka planda, gizli olarak sırayla hazırlanıyor (Detaylı Analiz → Günlük → Prop → Notlar); Detaylı Analiz'in iç parçaları (metrikler, laboratuvar) da önden indiriliyor. İlk geçişte 'Yükleniyor' görünmez.
- Risk yüzdeleri Tanımlamalar > Risk'ten ayarlanır (en fazla 5, 0–10 arası); işlem formundaki çipler bu listeden gelir, buluta ve yedeğe dahildir. Geçmiş işlemlerin riski değişmez.
- Stabilite: Strateji Laboratuvarı'nın her sekmesi ve pencereler (işlem formu, işlem detayı, filtre, tanımlamalar, giriş, yedekleme) ayrı hata sınırıyla korunuyor; birinde hata olursa uygulamanın geri kalanı çalışmaya devam eder. Kullanılmayan CSS kuralları silindi.
- Sağlamlık testi: bütün analiz motorları eksik/bozuk alanlı (NaN R, geçersiz saat, negatif stop vb.) 0–400 işlemle çalıştırılıyor; çökme ya da NaN yok.
- MAE ve MFE projeden tamamen kaldırıldı: işlem formu, işlem detayı (fiyat yolu), filtreler, Strateji Laboratuvarı (MAE/MFE kartları, TP / Stop Daraltma simülatörleri, Hedefe Ulaşma, Asia Range katı hedef), veri eksiği panosu, zorunlu alanlar ve Excel / CSV çıktıları. Eski kayıtlardaki MAE/MFE değerleri yüklenirken yok sayılır. 'MAE, MFE & Stop' sekmesi 'Stop & Range' oldu (stop mesafesi ve Asia Range genişliğine göre sonuçlar). Asia Range Pip formda Stop/TP ile aynı satıra taşındı.
- 'Asia Range FVG' başlığı her yerde 'Asia Range FVG (1H)' (form, filtre, tanımlamalar, karne, veri eksiği, zorunlu alanlar, Excel). Eski varsayılan başlık otomatik güncellenir; başlıklardaki zaman dilimi eki (1H, 15M…) artık silinmez.
- Akıcılık: Strateji Laboratuvarı'nda sekme değişimi çıkış animasyonunu beklemiyor (içerik anında değişir); sekmelerde iç içe çift giriş animasyonu kaldırıldı.
- Detaylı Analiz: Setup Kalitesi satır görünümüne geçti (etiket · kazanma oranı çubuğu · % · işlem sayısı); işlem sayısı arttıkça sıkışıp okunmaz hale gelmiyor. Ort. Kazanç / Ort. Kayıp kartları, R eğrisinin yüksekliğine uzayan sütundan alt metrik satırına taşındı; R eğrisi tam genişlik.
- Detaylı Analiz düzeni: üstte 3 özet kart (Kümülatif R · Long/Short · Sonuç Dağılımı); ortada R eğrisi (2/3) ve Setup Kalitesi (1/3) yan yana; R eğrisi sabit, dengeli yükseklikte.
- Detaylı Analiz yeniden sıralandı: (1) performans özeti 4 kart (Kümülatif R · Profit Factor · Ort. Kazanç · Ort. Kayıp), (2) R eğrisi + yanında risk kartları (Max Drawdown · Recovery Factor · DD Toparlanma), (3) dağılımlar (Sonuç · Long/Short · Setup Kalitesi), (4) takvim.
- Yerleşim: Detaylı Analiz dört odaklı bölüme ayrıldı (Genel Bakış · Takvim · Kırılımlar · Strateji Lab; seçim hatırlanır), sayfa tek uzun akış değil. Kırılımlar'da Session listesi ve parite kartları arasındaki zorunlu boşluklar kaldırıldı. 'Veritabanı ve Yedekleme' bloğu her sayfanın altından ayarlar menüsündeki 'Veri & Yedekleme' penceresine taşındı; sayfa altındaki tekrar eden 'Tanımlamaları Yönet' düğmesi kaldırıldı (ayarlar menüsünde var).

- Detaylı Analiz: alt sekme açıklamaları kaldırıldı, sekme etiketleri ortalandı; "Kırılımlar" → "Performans Dağılımı".
- Detaylı Analiz alt sekmeleri: ana sekme çubuğuyla aynı tasarım (kayan mavi gösterge, ok tuşlarıyla geçiş); açılan görünümler bağlı kalır, geri dönüş anında ve aynı giriş geçişiyle.
- Günlük (mobil): kayıt listesi 0 px yüksekliğe sıkışıp görünmüyordu; liste artık tüm alanı kullanır, açık kayıt varken yalnızca kayıt gösterilir.
- Strateji Lab: tekrarlayan başlık kaldırıldı; 7 sekme Detaylı Analiz sekme çubuğuyla aynı tasarımda (kayan gösterge, ok tuşları, açıklama ipucu olarak).
- Ana Panel: "Yeni Pozisyon Girişi Yap" tek buton (iç içe buton kaldırıldı), daha kompakt; mobilde tek satır.
- Strateji Lab: iç içe üçüncü kart çerçevesi kaldırıldı (mobilde içeriğe daha çok genişlik); Edge Özeti başlığındaki beklenti satırı dar ekranda taşmıyor.
- Üst başlık (mobil): "Trading Journal" tek satır, "by Mowtynn" yalnızca geniş ekranda; hesap seçicisine yer açıldı.
- Edge Özeti: Kurallarım / Tesadüf Testi / Kombinasyonlar / Yönetim Edge'i / Hedefe Ulaşma Süresi geniş ekranda ikişerli (sayfa ~%25 kısa).
- Asia Edge Lab: Kayan Beklenti ve Yönetimle Kaçırılan R yan yana en üstte, ardından Saat × Parite; Veri Eksiği Panosu (bakım aracı) en sona.
- Edge Özeti · Hedefe Ulaşma Süresi: satırlar dar ekranda alt satıra geçiyor (telefonda sayfa yana taşıyordu).
- Hesap düzeltmeleri (stratejiye uygun):
  - Stop & Range · Stop grupları: sabit 10/25 pip eşiği yerine her paritenin kendi medyan stop'una oran (Sıkı < 0.8×, Normal, Geniş > 1.25×); paritelerin medyan stop'u kartta yazılı. Paritesinde 5 stop birikmeyen işlem sınıflanmaz.
  - Psikoloji & Tilt: "kazanç/kayıp sonrası" artık yalnızca aynı NY günündeki sonraki işlem (eskiden ertesi günün işlemi de sayılıyordu); kazanma oranına ek olarak işlem başı R ve günün ilk işlemi kıyası. Seri metrikleri değişmedi.
  - Asia Range büyüklüğü: paritede 5 işlem birikmeden tüm paritelerin ortak medyanına düşülmüyor (yeni paritenin işlemleri yanlış "Geniş/Dar" sayılıyordu).
  - Veri Eksiği Panosu: kaldırılmış özelliklere (stop simülatörü, hedef tamamlama) yapılan atıflar düzeltildi.
- Denetim düzeltmeleri:
  - Güven aralığı: tüm sonuçları aynı olan küçük gruplarda (ör. 5 × −1R) sapma 0 çıkıp aralık tek noktaya çöküyordu; birkaç ardışık kayıp "kesin sızıntı / Alma kuralı" oluyordu. Aralık için 1R'lik temkinli sapma (≈7+ aynı sonuçta kesinleşir).
  - Disiplin · Normalden yüksek risk: eşik artık her hesabın kendi en sık riski (Phase 1 %1, Funded %0.5 gibi farklı riskler ihlal sayılmaz).
  - Prop: günlük kayıp limiti tanımlı hesaplarda geçmiş aşım tespit edilir (eskiden yalnızca max DD bakılıyordu); kartta uyarı, olasılık simülasyonu durur.
  - Asia Edge Lab veri seti adı: hesaba bağlı olmayan işlemler "Hesapsız / Demo" (eskiden "Live-Test / Demo").
- İkinci denetim:
  - Disiplin · Günlük işlem hakkı: sabit "günde en fazla 2 işlem" yerine kullanıcının kuralı — 1. işlem stop/BE → 2. hak, ilk iki işlem BE → 3. hak, kazanç günü kapatır (kazançtan sonra açılan işlem ihlal); üst sınır 3. Haftalık değerlendirme ve işlem detayı aynı kuralı kullanır.
  - Excel · "Süpürülen Asia Tarafı": her işleme yönden High/Low yazılıyordu; artık yalnızca Asia Range "Swept" işlemlerinde, diğerlerinde "-".
  - Excel · "Süpürülen Asia Tarafı": yalnızca Trend Yapısı Reversal olan işlemlerde yönden (short → High, long → Low); Continuation ve diğerlerinde "-" (Asia Range "Swept" alanından türetilmez).
- Sabit kurallar kaldırıldı (kullanıcı isteği: kurallar değişebilir, projede sabit kural olmayacak):
  - Strateji Lab · Disiplin sekmesi ("kurallara uysaydın" simülasyonu, işlem hakkı, günlük stop, düşük kalite, haber günü, yüksek risk ihlalleri) ve lib/discipline.ts tamamen silindi.
  - İşlem detayındaki Disiplin rozetleri kaldırıldı.
  - Haftalık değerlendirme: sabit kural ihlalleri kaldırıldı; yalnızca verinden çıkan Kurallarım (ALMA) eşleşmeleri gösterilir.
  - Setup Kalitesi renk kademesi lib/setupQuality.ts'e taşındı. Kurallarım (veriden) ve Kural Simülatörü (kullanıcının seçtiği koşullar) duruyor.
- Strateji uyumu:
  - Varsayılan kurulum tanımı: Asia Range · Trend (Continuation / Reversal) · Entry Model (eskiden Session; işlemler tek seansta alındığı için kurulumu ayırt etmiyordu). Edge Özeti, Kurallarım, Tesadüf Testi, haftalık değerlendirme ve işlem detayındaki kurulum geçmişi bu tanımı kullanır; Kurulum Karnesi'nde boyutlar yine seçilebilir.
  - Haftalık değerlendirme · Kurallarım: "kural yok" ile "kural var, uydun" ayrı yazılır; kurallar başlıklarıyla listelenir.
- Üçüncü denetim (alt sınırlar ve açıklamalar):
  - Ana Panel · Parite Başarı Analizi: en verimli / verimsiz parite yalnızca en az 5 işlemli pariteler arasından (1 işlemlik +3R parite "en verimli" olmuyor).
  - Ana Panel · Kazanma Oranı: "başabaş %" eklendi (Ort. Kayıp ÷ (Ort. Kazanç + Ort. Kayıp)); WR bunun üstündeyse yeşil. Edge Durumu kartında hükmün açıklaması görünür; aralık ve son 20 işlem başlıklarına açıklama. Tıklanmayan kartlardaki tıklanır imleç kaldırıldı.
  - Detaylı Analiz · Long/Short: net R ve R/işlem eklendi, 5 işlemden azı "Az Veri". Setup Kalitesi satırları: R/işlem sütunu, 5 işlemden azı soluk.
  - Metrik açıklamaları R tabanlı sisteme göre yeniden yazıldı (WR'de BE paydada, başabaş WR; Kümülatif R adı; Long/Short); kullanılmayan iki açıklama silindi.
  - Performans Dağılımı: gün satırlarında işlem sayısı ve WR; bölüm açıklamaları.
  - Edge Özeti: Risk %, News Day satırları 5 işlemden azsa soluk; işlemde kalma süresi en az 5 işlemle; Hedefe Ulaşma Süresi en az 10 kazananla (3 kazananda %90 = en uzun süre oluyordu); bölüm açıklamaları.
  - Stop & Range ve Psikoloji: 5 işlemden az gruplarda "Az Veri", bölüm açıklamaları.
  - Prop · Canlı R özeti: kartların açıklamaları artık görünüyor (önceden hiç gösterilmiyordu); 5 işlemden azsa "Az veri".
  - Isı haritası: en iyi / en kötü hücre yalnızca 5+ işlemli hücrelerden, sabit %40 WR şartı kaldırıldı; az veri hücreleri soluk.
  - PDF raporu: kazanma oranı rengi sabit %50 yerine başabaş kazanma oranına göre.
- Dördüncü denetim (bağımsız gözden geçirme bulgularıyla):
  - Başabaş kazanma oranı BE işlemleri hesaba katıyor (×(kazanç+kayıp)/tüm işlemler); önceden BE'li sistemlerde kârlı hesap "başabaşın altında" kırmızı görünebiliyordu. Ana Panel, PDF raporu ve açıklama.
  - Güven aralığı: 30 işlemin altındaki gruplarda sapma en az 1R alınır (−1, −1, −1, −1, −0.95R gibi neredeyse aynı 5 sonuç "kesin sızıntı / ALMA" olmuyor).
  - Edge Özeti: "Daha çok yap" ve AL kuralları artık geri kalan işlemlerden iyi olmayı şart koşar (kârlı sistemde ortalamanın altındaki büyük grup "AL" olmuyordu); satırlarda "geri kalandan ±R/işlem". Kombinasyon kuralının yönü fark yönüyle aynı olmalı. Tesadüf Testi'nde AL bulgusu ikinci yarıda geri kalandan iyi olmalı.
  - Asia Range büyüklüğü girişten önce bilinen haliyle: her işlem aynı veri setindeki aynı paritenin ÖNCEKİ range'lerinin medyanına göre (ilk 5 sınıflanmaz; sonraki işlemler eski etiketi değiştirmez). Gün içi sıra ve önceki işlem veri seti içinde (backtest / hesapsız prop'a karışmaz). Stop & Range ve Psikoloji, Kurulum Karnesi / Edge Özeti ile aynı etiketleri kullanır.
  - Prop: hesap kartı ve Canlı R özeti aynı 1R birimi (işlemlerdeki risk medyanı); simülasyonda günlük işlem sayısı hesap bazında; olasılık için en az 20 işlem.
  - Takvim: −0.0R gibi kayan nokta artıkları sıfır sayılır. Edge raporu: kayıpsız grupta PF ∞. Kurulum Karnesi "Son 10" erken sinyali "sinyal" etiketli ve soluk.
  - Detaylı Analiz kartlarında işlem sayıları; PF / Recovery 5 işlemden azsa "az veri"; DD Toparlanma düşüş sayısıyla. Asia Edge Lab min. örneklem 5'ten başlar.
  - Kurallarım · AL: kanıtlı kârlı olmanın yanında geri kalan işlemlerden %95 güvenle daha iyi olmayı şart koşar (işlemlerin çoğunu kapsayan, ortalamaya eşit gruplar — ör. "News Day: Yok" — AL kuralı olmuyor).
- Yeniden denetim düzeltmeleri:
  - Tesadüf Testi: ALMA bulgusu da ikinci yarıda hem kaybettirmeli hem geri kalandan kötü olmalı (zararlı tabanda kendiliğinden "Tuttu" olmuyordu).
  - Kurulum Karnesi · Önceliklendir: Edge Özeti ile aynı tanım (kârlı ve geri kalandan iyi); bölüm açıklamaları.
  - Edge Özeti · Daha çok yap: kurulumlar için de "fark henüz kesin değil" notu; "Kanıtlı" rozeti burada geri kalandan iyi olmanın kesinliğine göre.
  - Prop: kart başlığındaki R "≈ bakiye ÷ 1R" olarak işaretli; Canlı R özetindeki Net R "işlemlerin R toplamı" açıklamalı.
  - Asia Range büyüklüğü etiketleri "önceki medyan" olarak düzeltildi.
- Performans: Asia Range sınıflamasında her işlemde yeniden sıralama kaldırıldı (önceki değerler sıralı tutulup medyan doğrudan okunuyor; 5000 işlemde indeksleme 66 ms → 23 ms). Dayanıklılık testleri prop hesapları ve hedefe ulaşma süresini de kapsıyor.
- Tutarlılık turu (görünüm, hareket, dil):
  - Renk dili tek: vurgu mavi; yeşil/kırmızı yalnızca kazanç/kayıp ve yön; amber yalnızca uyarı / zayıf / hızlı kayıt / hesapsız. Dekoratif mor, turuncu, sarı ve rastgele renkli simgeler maviye çekildi (işlem detayı, filtre penceresi, analiz başlıkları, Asia Range pip alanı, prop kartları). Session etiketleri nötr; parite WR nötr, Net R yeşil/kırmızı. PDF raporu kartları uygulamadaki kartlarla aynı (nötr çerçeve, değer işarete göre renkli); BE her yerde gri.
  - Hesap rozeti tek kaynaktan: Challenge mavi, Funded yeşil, Hesapsız amber — işlem listesi, işlem geçmişi, işlem detayı ve formda aynı. Platform adı olmayan prop işlemi artık "Hesapsız" yazmıyor; detayda "Hesapsız HESAPSIZ" tekrarı kalktı.
  - Pencereler: tüm kapatma düğmeleri aynı (btn-icon, 16px simge); İşlem Geçmişi başlığı diğer pencerelerle aynı düzende; Veri & Yedekleme penceresi de diğerleri gibi açılıp kapanırken canlanıyor ve aynı katmanda. Satır içi vazgeç düğmelerinin erişilebilir adı "Vazgeç".
  - Detaylı Analiz başlıkları (Kümülatif R, Performans Dağılımı bölümleri) aynı simge kutusu + başlık stilinde; Strateji Lab'daki iç içe giriş animasyonu kaldırıldı. Gün çubuğundaki tanımsız renk düzeltildi.
  - Dil: arayüz metinleri, bildirimler ve onaylar tek hitapla ("sen"); "Trade" yerine "işlem". Günlük boş ekranı Notlar ile aynı (ilk günlüğü yaz düğmesi).
- Metrik denetimi (hesaplama ve analiz):
  - Ana Panel "Son 7 / 30 gün" ve tarih filtresi ("Son 1 hafta" …) uygulama günlerce açık kalınca donup kalıyordu; artık saat başı ilerliyor.
  - Kurallarım · "son 7 gün N ihlal" son işleme göre sayılıyordu (uzun aradan sonra haftalar önceki ihlaller "son 7 gün" görünüyordu); artık bugüne göre. Edge raporu da aynı.
  - Isı haritası: seans girilmemiş işlemler, başka işlemlerde seans varsa haritadan düşüyordu; artık "Belirtilmemiş" sütununda. Session Performansı'nda da aynı ad.
  - Prop: payout hesaptan çekilir ama girilen tutar net olduğu için hesaplanan bakiye ve max drawdown'a kalan payout'tan sonra olduğundan yüksek görünebiliyordu. Payout eklenince bakiye girme alanı açılır; payout'tan sonra bakiye girilmediyse kartta uyarı çıkar (fark yoksa da kontrol kaydedilir, uyarı kalkar).
  - Başabaş kazanma oranı Ana Panel ve PDF raporunda tek fonksiyondan (PDF'de 0R'lik WIN işlemlerde sonuç biraz farklı çıkabiliyordu).
  - İşlem Geçmişi penceresi: Net R eklendi; Long / Short WR yön rengiyle (yeşil / kırmızı) değil nötr gösteriliyor (düşük WR yeşil görünmesin).
  - 0R sonuçlar (seans, gün, günlük) yeşil "+0.00" yerine nötr "0.00"; işlem satırlarında R iki basamağa yuvarlanıyor; günlükte BE sayısı da görünüyor.
  - Tesadüf Testi açıklaması koddaki ölçütle aynı (ALMA bulgusu ikinci yarıda kaybettirmeli VE geri kalandan kötü olmalı).
- Zorlama testi (tests/fuzz.test.ts): tüm analiz fonksiyonları 0–140 işlemlik rastgele ve bozuk değerli (NaN, ∞, metin sayı, eksik alan) verilerle, birçok tohumla çalıştırılıyor; NaN / ∞ / hata üretmemeli, parçalar toplama eşit olmalı (karne satırları, kural simülatörü alınan + atlanan, haftalık günler, stop kovaları).
  - Bulunan hata: bozuk giriş zamanı (NaN) olan bir kayıt sermaye eğrisini, gün gruplamasını ve sıralamayı NaN ile bozuyordu; artık çıkış zamanı varsa ondan onarılıyor; yoksa kayıt analizlere ve gün sayacına girmiyor (Yedek Kurtarma'da görünür, buluta bozuk yazılmaz).
- Sınır testi (tests/stress.test.ts): 20.000 işlemde tüm analizler ~0.4 sn (Strateji Lab ~1 sn, prop simülasyonu ~25 ms); aynı kimlikli işlemler, yaz saati geçişleri, bozuk yedek ve bozuk prop hesapları çökme / NaN üretmiyor.
  - Bulunan hata: bozuk / elle düzenlenmiş kayıtta %100'ü aşan drawdown / hedef / risk yüzdesi drawdown tabanını eksiye itebiliyordu; artık 0–100 aralığına sıkıştırılıyor.
- Tek ekrana sığma ve küçük düzeltmeler:
  - İşlem detayı: teknik analiz görseli sağ sütunda notlardan kalan tüm alanı kaplıyor; notlar metin kadar (2–3 cümle) yer tutuyor, uzunsa kendi içinde kayıyor; Kurulum Geçmişi sol sütunun altına taşındı. Masaüstünde pencere kaydırma gerektirmiyor.
  - İşlem detayı · Çıkış Sonrası TP: soru sorulmayan işlemlerde (plana göre TP / stop; yönetim girilmişse) tire yerine "Erken Çıkılmadı" yazıyor. Soru BE, Erken Kapatıldı ve BE Çekildi işlemlerinde soruluyor; cevap girilmemişse tire kalır.
  - Detaylı Analiz · Genel Bakış: bölüm iç boşlukları biraz sıkılaştı, Kümülatif R eğrisi ekran yüksekliğine uyuyor (190–240px), risk kartları sütunu eşit paylaşıyor. ~875px ve üstü ekran yüksekliğinde sayfa kaydırmadan sığıyor.
  - Üst çubuktaki işlem sayısı rozeti: sayı her zaman tam ortada (sabit yükseklik, yazı tipi diğer metinlerle aynı).
- Bağımsız doğrulama turu (tests/properties.test.ts + canlı uygulamada ekran-hesap karşılaştırması):
  - Her temel metrik kütüphaneden bağımsız yazılmış ikinci bir hesapla karşılaştırılıyor: net R, WR, PF, ortalamalar, beklenti, başabaş WR, max drawdown (her zirve-dip çifti), kârlı / zararlı gün, t ve Wilson aralıkları, prop bakiyesi (statik / trailing taban, günlük limit), haftalık değerlendirme, NY gün / saat dönüşümü (Intl ile, yaz saati geçişleri dahil). Ayrıca: işlemler hangi sırayla saklanırsa saklansın tüm analizler aynı çıkmalı; R iki katına çıkınca / BE eklenince metrikler beklendiği gibi değişmeli.
  - Bulunan hata: aynı dakikaya girilmiş iki işlemde sıra, işlemlerin saklandığı (buluttan geldiği) sıraya bağlıydı; eğri, max drawdown, "günün kaçıncı işlemi" ve "önceki işlemin sonucu" yeniden yüklemede değişebiliyordu. Artık tek ortak sıralama var (giriş zamanı, eşitse kayıt sırası).
  - Seriler (Psikoloji & Tilt): BE artık nötr — seriyi bozmaz, seriye sayılmaz; kayıp serisi ancak kazançla biter (L L BE L L → 4). Eskiden aradaki BE seriyi kesip en kötü seriyi küçük gösteriyordu. Açıklama metnine eklendi.
  - İşlem detayı penceresi masaüstünde alanından 16px uzundu (arka katman hafifçe kayıyor, alt kenar ekrana yapışıyordu); yükseklik artık üst çubuğun altındaki alana tam oturuyor. Sol sütundaki satırlar biraz sıkılaştı: tam doldurulmuş işlemde de kaydırma yok.
  - Stop & Range kartlarında R değerleri diğer ekranlarla aynı biçimde (işaret + 2 basamak); Psikoloji kartlarındaki farklı yazı tipi düzeltildi.
  - Canlı kontrol: 80 işlemlik veriyle Ana Panel, Genel Bakış, Performans Dağılımı, Takvim, Isı Haritası, Kurulum Karnesi, Stop & Range, Psikoloji, Haftalık Değerlendirme, hesap kapsamları ve Prop kartındaki sayılar bağımsız hesapla birebir aynı. 5.000 işlemde sekme geçişleri < 150 ms (Edge Özeti ilk açılış ~0,5 sn, geliştirme derlemesinde); aşırı değerlerde (±6 haneli R, 3.000 karakter not, çok uzun adlar, 1970 / gelecek tarih) hiçbir ekranda NaN, taşma ya da hata yok.
- Görsel tutarlılık turu (80 işlemlik veriyle ekran ekran tarama):
  - Edge Durumu · Son 20 İşlem: hüküm ("Edge Güçleniyor" vb.) artık başlığın yanında kendi satırında, karşılaştırılan iki beklenti altında; hiçbir genişlikte kesilmiyor. Beklenti rengi sıfırda nötr.
  - Haftalık Değerlendirme: En İyi / En Kötü kurulumda ad kendi satırında tam yazıyor (R ve işlem sayısı üstte); Net R kutusunda geçen haftaya göre fark değerin yanında. Telefonda başlık alt satıra iniyor, gün şeridi tek ondalık; dar ekranda kesilen iki etiket artık kesilmiyor. Günlük sayfası kısa ekranlarda (768px) sayfayı 3px kaydırmıyor.
  - Tek ortak sayı biçimi (src/lib/format.ts): R her ekranda "+1.85R" (işaretli, iki ondalık, birim bitişik; "-0.00" yok), yüzde "%55.4", dolar "$55,517.50". Eskiden aynı değer ekrana göre "+1.85 R", "1.9R", "+1.9R" diye değişiyordu. Sıfır net R her yerde nötr renk.
  - Etiketler: "Başarı Oranı" → "Kazanma Oranı" (tek terim); yazdırma raporunda "NET R KAZANIMI" → "NET R", "55.4%" → "%55.4"; Kural Simülatörü'nde "Maks. DD" → "Max Drawdown" (eksi işaretli); "%80'i / %92'si / %100'ü" ekleri sayıya göre doğru.
  - Edge Özeti: uzun başlıklar kesilmek yerine alt satıra iniyor; kombinasyon satırları tek sütun. Kümülatif R grafiğinde eksen tarihleri genişliğe göre seçiliyor (baştaki tarihler artık görünüyor, yarım etiket yok).
  - Ortalama kazanç / kayıp kartı veri yokken "+0.00R" yerine "—".
- Ana panel üst satır + son tarama:
  - Net R ve Kazanma Oranı kartları: yandaki Edge Durumu kartı uzadığında başlığın altında tek büyük boşluk oluşuyordu. Artık başlık / değer / alt satır üç ayrı satır; fazla yükseklik aralarında eşit dağılıyor. Edge kartının kendisi de kısaldı: "30/30 işlem" sayacı ilerleme çubuğunun yanında, üst satır ikinci satıra taşmıyor.
  - Profit factor: aynı işlemler farklı sırayla toplandığında son basamaktaki kayan nokta farkı yüzünden tam sınırdaki değer (6.375) bazen 6.37, bazen 6.38 yuvarlanabiliyordu. Toplamlar bölmeden önce temizleniyor; sonuç sıradan bağımsız.
  - Rastgele veri testleri 22 yeni tohumla koşuldu; yukarıdaki dışında bulgu yok (bir test toleransı düzeltildi: ayrı ayrı yuvarlanan iki parçanın toplamı 0.01 oynayabilir).
- Dayanıklılık turu (olası hata senaryoları):
  - Giriş ekranı: tarayıcı depolamayı engellediğinde (gizli mod, çerez engeli) ya da kota dolduğunda doğru parola girilse bile giriş "bağlantı hatası"na düşebiliyor, depolama tamamen kapalıysa uygulama açılışta çökebiliyordu. Depolama erişimi artık hata fırlatmıyor; yazılamazsa anahtar oturum boyunca bellekte tutuluyor.
  - Veri & Yedek penceresindeki depolama ölçeri de aynı durumda pencereyi çökertmiyor.
  - Tüm testler beş farklı bilgisayar saat diliminde (İstanbul, Los Angeles, Tokyo, Kiritimati, New York) koşuldu: sonuçlar aynı; New York saati hesapları bilgisayarın saat dilimine bağlı değil. Bileşenlerdeki tarih kodu tarandı: hepsi NY duvar saatini kullanıyor.
  - Depolama / JSON okuma noktaları tarandı: korumasız okuma ya da yazma kalmadı.
- Görsel konfor turu (ekran görüntüsüyle, masaüstü 1348×863 ve telefon 375×812):
  - Genel Bakış: 863px yükseklikte 21px kaydırıyordu; risk sütunu sıkılaştı, eğrinin alt sınırı 160px. ~855px ve üstünde kaydırmadan sığıyor.
  - Stop & Range: başlık ile uzun yorum cümlesi aynı satıra sıkışıyordu. Başlık kendi satırında (iki bölümde de ikon), yorum kartların altında not kutusu; kartlarda net R üstte, "%56.3 WR · ort. +0.74R" altta.
  - Asia Edge Lab: "Yönetimle Kaçırılan R" kartı yandaki grafikle aynı boyda, rakam büyük ve önde, işlem başı ortalama eklendi; tarih "2026-11-11" yerine "11 Kas 2026"; değerler R birimiyle.
  - Psikoloji & Tilt: "1 Mağlubiyet / Galibiyet" → "1 Kayıp / Kazanç" (diğer ekranlardaki terim); seri yokken "0 -" yerine "—"; yorum cümlelerinin dili düzeltildi.
  - İşlem detayı · Hesap: "FUNDEDNEXT 50K · FUN…" + "FUNDED" rozeti yerine "FUNDEDNEXT 50K" + rozet (aşama iki kez yazılmıyor, ad kesilmiyor). İşlem listesinde hesap etiketi 1348px genişlikte kesilmiyor.
  - Kurulum Karnesi öncelik listesi: "+1.85R · 5" → "+1.85R · 5 işlem".
  - Telefon: üst çubukta başlık hesap seçiciye yapışıyordu (400px altında logo kutusu gizlenir); Prop kartında bakiye bloğu sağa yaslı; "payout − ücret" etiketi ve Canlı R açıklaması kesilmiyor; ana panelde "Negatif parite yok" kesilmiyor.
- Form sadeleştirme (kullanıcı isteği): projeden kaldırılan girdiler
  - Giriş / çıkış saati: formda yalnızca tarih (NY günü). Günün içindeki sıra kayıt anından gelir. İşlem listesi, işlem detayı ve yazdırma raporunda saat yazmıyor; işlem süresi ve "hedefe ulaşma süresi" analizleri kalktı.
  - Timeframe, Entry Timeframe, PD Array: form, filtre menüsü, Tanımlamalar, işlem detayı, Kurulum Karnesi / Edge Özeti / Kural Simülatörü boyutları ve Excel sütunları kaldırıldı. Depoda kalmış eski filtre seçimleri sıfırlanır.
  - İşlem Yönetimi: kaldırıldı. "Sonra TP'ye gitti mi?" sorusu artık yalnızca BREAKEVEN işlemde ("BE Sonrası TP'ye Gitti mi?"). Edge Özeti ve Asia Edge Lab'de "kaçırılan R" yerine BE işlemlerin sonradan TP'ye gitme oranı.
  - Stop Pip, TP Pip ve Planlanan R:R: kaldırıldı (Sonuç kartında yalnızca Asia Range Pip). Stop & Range ekranı "Asia Range" oldu (yalnızca range genişliği); Planlanan R:R, Stop / Asia Range karne boyutları ve işlem detayındaki Plan R:R kalktı.
  - Asia Range: formda yalnızca Range ve Trend. "Swept" eski kayıtlarda korunur, filtrede yalnızca öyle bir kayıt varsa görünür, eski kayıt düzenlenirken seçili gösterilir.
  - Saat × Parite ısı tablosu artık Sweep Saati × Parite (giriş saati tutulmadığı için).
  - Zorunlu alan listesinden kaldırılan alanlar çıktı. Eski işlemlerdeki değerler silinmedi; yalnızca formda ve analizlerde kullanılmıyor.
- Form sadeleştirme 2 + ölü kod temizliği:
  - Durum (Win / Loss / Breakeven) seçimi kalktı: Sonuç R'ye artı yazınca kazanç, eksi kayıp, 0 başabaş. Telefonda eksi tuşu olmayabileceği için alanın yanında tek dokunuşla işaret çeviren "±" düğmesi var. Sonuç R artık zorunlu (boş bırakılınca sessizce BE sayılmıyor). Kayıt 2 ondalıkla tutulur, durum yuvarlanmış değerden gelir.
  - "BE sonrası TP'ye gitti mi?" sorusu ve buna bağlı her şey kalktı (Edge Özeti ve Asia Edge Lab'deki oran, işlem detayı satırı, Karne / filtre boyutu, Excel sütunu, veri eksiği panosu).
  - Asia Range Pip kalktı: form, işlem detayı, zorunlu alan / eksik alan listeleri, filtre penceresindeki pip aralığı, Karne'deki Asia Range Büyüklüğü boyutu, Strateji Lab'deki "Asia Range" (genişlik) sekmesi ve Excel sütunu.
  - Ölü kod: önceki turda kaldırılan Timeframe, Entry Timeframe ve PD Array'in tanım listeleri (durum, bulut senkronu, yedek, Tanımlamalar), filtre durumu ve filtre mantığı tamamen silindi (filtre deposu v8: eski seçimler temizlenir). Kullanılmayan sabitler ve yardımcılar (varsayılan timeframe / PD Array listeleri, süre biçimi, giriş saati dilimi, işaretsiz R biçimi, eski kurulum etiketi, İşlem Yönetimi seçenek listesi) kaldırıldı; tarama sonunda hiç kullanılmayan dışa aktarım ya da dosya kalmadı.
  - Eski işlemlerdeki kaldırılmış alan değerleri silinmedi; yalnızca bozuk değer temizliği onları tanır (bulut kuralı uyumu için).


- İşlem ekleme ve işlem detayı yeniden tasarlandı
  - Form: Sonuç kartı Temel Bilgiler'in hemen altında; tek dokunuşla −1R / BE / +1R / +2R / +3R seçilebiliyor, hesaplı işlemde sonucun dolar karşılığı yanında görünüyor. Grafik linki ve notlar sağ sütunda birlikte. Alt çubukta kaydetmeden önce varlık · yön · R · dolar özeti.
  - İşlem detayı: üstte büyük sonuç kartı (R, Kazanç/Kayıp/Başabaş, hesap ve aşama, risk %, dolar etkisi); alanlar "Kurulum" ve "Giriş" diye iki gruba ayrıldı.

- R yuvarlama, Kurulum sütunu ve ölü kod
  - İşlem R'si tek ondalığa yuvarlanır (2.08 → 2.1, 2.04 → 2). Formda alandan çıkınca yuvarlanır, kaydedilecek değer kartta yazar; eski kayıtlar da yüklenirken aynı kuralla yuvarlanır (0'a inen küçük sonuç başabaş sayılır).
  - R her yerde gereksiz sıfırsız görünür: +2R, +2.1R, -1R, 0R (ortalamalar en çok iki ondalık).
  - Form: Sonuç kartı sütunun boyunu doldurur, altında boşluk kalmaz.
  - İşlem listesi ve işlem geçmişi: Sonuç (WIN/LOSS) sütunu R ile aynı bilgiyi verdiği için yerine Kurulum sütunu geldi (Setup Kalitesi rozeti + giriş modeli); başabaş R rozeti "BE".
  - İşlem detayı: başlıktaki WIN/LOSS rozeti kalktı (sonuç kartında var).
  - Performans Dağılımı: Session panelinin altına Entry Model ve Target sıralaması eklendi.
  - Ölü kod: dağılım sayfasındaki R'nin kopyası olan pnl alanı, detaydaki kullanılmayan durum değişkenleri ve ikonlar kaldırıldı; tarama sonunda kullanılmayan dosya, dışa aktarım ya da yerel değişken kalmadı.

- Sonuç girişi, Trend sütunu, geçişler ve POI Sweep Time
  - Sonuç R: büyük ve ortalı sayı alanı; solda Kazanç (+) / Kayıp (−) anahtarı, üstte durum (Kazanç / Kayıp / Başabaş / Girilmedi), altta kısa açıklama ve hesaplı işlemde dolar etkisi. "-" ya da "+" yazarak da yön seçilebilir.
  - İşlem listesi ve işlem geçmişi: Kurulum sütunu yerine Trend Yapısı (Continuation / Reversal).
  - Hızlı Kayıt aç / kapa: içerik kısa solup yeni düzende belirir, pencere yeni boyutuna tek hareketle oturur (eski 300 ms genişlik animasyonu ve her karede yeniden dizilme kalktı).
  - İşlem detayı: işlemler arası geçiş tek parça ve hızlı (~0.2 sn, kademesiz), renk geçişi kısaldı; dokunmatik ekranda yatay kaydırmayla önceki / sonraki işleme geçilir.
  - Sweep Time girdisinin adı POI Sweep Time oldu (kayıtlı eski varsayılan ad da yenilenir; özel ad verdiysen korunur).

- İşlem formu konfor turu
  - Kurulum: Confirmations, Entry Model'in yanına geçti; Target en altta tam genişlikte, seçenekler yan yana uzanır.
  - Sonuç R: giriş kutusu küçüldü (daha ince alan, daha küçük sayı); açıklama satırı yalnızca bilgi kattığında görünür. Renk geçişleri (kayıp ↔ kazanç ↔ breakeven) yumuşak ve yavaş. 0R "Breakeven" yazar (işlem detayında da).
  - Hızlı Kayıt: Sonuç kartı Temel Bilgiler'in boyunu doldurur, altta boşluk kalmaz.
  - Hesap seçimi: yatay kaydırmalı şerit yerine iki sütunlu, kendi içinde kayan ızgara (ad, bakiye, aşama); Hesapsız başlığın yanında. Kullanılmayan ScrollStrip bileşeni silindi.
  - Parite önerileri: form açılırken alan kendiliğinden odaklandığında açılmaz (açılış animasyonuyla çakışıp takılıyordu); tıklayınca, yazınca ya da ok tuşuyla açılır.
  - POI Sweep Time: saat seçmek dakikayı kendiliğinden seçmez; değer dakika da seçilince kaydedilir.
  - İşlem geçmişi: Trend rozetleri ikisi de mavi; Continuation'ın da ikonu var.

- Formda sabit pencere boyu ve Strateji Lab sekmeleri
  - Hesap seçimi sabit yükseklikte (iki satırlık alan, fazlası içinde kayar; hesap yoksa aynı boyda bilgi kutusu): hesap sayısı ya da seçim pencere boyunu değiştirmez.
  - Sonuç R: Girilmedi / Kazanç / Kayıp / Breakeven yazısı kaldırıldı; açıklama satırı hep yerinde ve tek satır, içerik değişince kart boyu oynamaz.
  - Strateji Lab: beş sekme satırı tam dolduruyor (eskiden altı sütunluk ızgarada sağda boşluk kalıyordu); telefonda tek kalan son sekme iki sütuna yayılır.

- Hesap alanı sadeleşti, Target altı boşluk
  - "Hesap" başlığı kaldırıldı; Hesapsız, prop hesaplarıyla aynı ızgarada ilk seçenek (alan yüksekliği yine sabit).
  - Kurulum kartı komşu sütunlardan kısa kaldığında boşluk bölümler arasına eşit dağılır; Target altında tek büyük boşluk kalmaz.

- Son düzenlemeler ve POI Sweep bütünlüğü
  - Hesap seçimi: Hesapsız prop hesaplarından sonra, en sonda.
  - Sonuç R: boşken açıklama metni yok (satırın yeri korunur, pencere boyu oynamaz).
  - Kurulum kartı: Setup Kalitesi / News Day / Asia Range bölümleri yeniden sıkı; artan boşluk yalnızca alttaki kurulum ızgarasının satırlarına dağılır.
  - POI Sweep adı her yerde: Detaylı Analiz (Asia Edge Lab ısı tablosu ve başlıkları, Kurulum Karnesi ve Edge Özeti boyutu, filtre), işlem detayı, Tanımlamalar ve Excel sütunu ("POI Sweep Saati (30 dk)").
  - Edge Özeti kural zamanları: eski "Sweep Saati" kayıtları yeni adla taşınır (ilk görülme zamanı korunur), kaldırılan girdilere (Entry TF, PD Array, Yönetim, Sweep→Giriş …) ait artık kayıtlar depodan silinir.

- Form sıkılaştırma, Trend sütunu, araç ipuçları ve ölü kod
  - Sonuç R kartı daha sıkı (iç boşluklar ve hızlı seçim düğmeleri küçüldü); POI Sweep / Entry Model / Target satır aralıkları buna paralel kısaldı; sağdaki Grafik ve Notlar aynı boya uyar.
  - İşlem listesi / geçmişi: Trend sütunu genişledi, rozet metni kesilmez (Continuation tam görünür).
  - Araç ipuçları: yalnızca analiz metriklerini açıklayanlar kaldı (beklenti aralığı, başabaş kazanma oranı, eğilim, az veri uyarıları, panel açıklamaları). Hesap adı, sekme açıklaması, kesilen metin gibi gereksiz ipuçları kaldırıldı.
  - Ölü kod: yalnızca kendi dosyasında kullanılan 71 dışa aktarım kapatıldı, kullanılmayan FilterChip başlık özelliği silindi; kullanılmayan dosya / bağımlılık yok.

- İşlem Tipi, Türkiye günü, NY session saatleri ve formun sıkılaşması
  - Trend Yapısı → İşlem Tipi: form, işlem listesi / geçmişi, detay, filtre, Tanımlamalar, Kurulum Karnesi / Edge Özeti, eksik alan uyarıları ve Excel. Kayıtlı eski varsayılan ad ve Edge Özeti kural kayıtları yeni ada taşınır; özel ad korunur.
  - Tarih: yeni işlemde gün Türkiye takvimine göre başlar (gece yarısından sonra yeni gün); işlem seçilen güne kaydedilir, gün içi sıra girildiği andan (NY) gelir.
  - Session: başlıkta NY rozeti; bilinen session'larda NY saat aralığı çipte yazar (Asia 20–00, London 02–05, NY AM 07–10, Lunch 12–13, NY PM 13:30–16). POI Sweep Time zaten NY.
  - Form: Sonuç kartı küçüldü (ayrı "Sonuç R" etiketi kalktı, alan inceldi); orta kartta bölümler doğal aralıkla sıkı (boşluk dağıtılmaz); hesap alanı en çok bir hesapta tek satır. Sağdaki Grafik ve Notlar aynı boya uyar. Hızlı Kayıt değişmedi.

- Eksikler ve iyileştirmeler
  - Session önerisi: POI Sweep Time seçilince Session boşsa saatin düştüğü NY session'ı otomatik seçilir (seçili Session değiştirilmez).
  - Kümülatif R grafiği: kesikli trend çizgisi hiç hesaplanmıyordu, eğrinin tam üstüne çiziliyordu; artık gerçek 10 noktalık hareketli ortalama.
  - Tip güvenliği: grafik noktaları, filtre / sıralama seçimleri ve dışa aktarma seçeneklerindeki "any" kullanımları gerçek tiplerle değiştirildi; Firebase girişindeki gereksiz konsol çıktıları kaldırıldı.
  - Sonuç kartı yeniden: iç içe renkli kutu ve açıklama satırı kalktı; renk (yeşil / kırmızı / mavi) giriş alanının çerçevesinde. Yön anahtarı alanın içinde yan yana +/−; yuvarlama (→ 2.1R) ya da dolar etkisi alanın sağ köşesinde.
  - İşlem detayı: alan başlıkları ve değerleri kesilmez, dar ekranda alt satıra kayar ("News Day/Bank Holiday", çoklu Target); POI Sweep Time değerinin yanındaki "NY" kalktı.
  - Sonuç girişi: işaret, sayı ve "R" aynı taban çizgisinde (önceden farklı boyutlar dikeyde kayık görünüyordu); alan ve hızlı seçim düğmeleri biraz büyüdü, kart içinde boşluk kalmaz.
  - Tüm sayfalar ve sekmeler (13 ekran, masaüstü ve telefon genişliği) hizalama, taşma ve ikon-metin ortalaması için tarandı; başka sorun bulunmadı.
  - Takvim (masaüstü): gün hücreleri biraz daha yüksek; işlem sayısı ferah bir rozet içinde ("3 işlem", sayı vurgulu), günün R'si büyük ve okunur (18px), "R" aynı taban çizgisinde.
  - Okunabilirlik: küçük metin tabanı masaüstünde bir kademe büyüdü (işlem sayıları, WR, örneklem etiketleri). Önceki taban kuralı sm:/lg: duyarlı boyutları eziyordu (takvimde R masaüstünde de küçük kalıyordu); artık duyarlı boyutu olan öğelere dokunmuyor. 13 ekran masaüstü ve telefon genişliğinde taşma / kesilme için yeniden tarandı: sorun yok.

- Telefon ve PWA
  - iPhone'da bir alana dokununca sayfanın kendiliğinden yakınlaşması kapatıldı (viewport maximum-scale=1); Android için mobile-web-app-capable eklendi.
  - Güvenli alan: ana ekrana eklenmiş uygulamada (PWA) telefonda işlem formu, detay ve diğer pencereler çentiğin / ana ekran çubuğunun altında kalmaz; sayfa yatay çentik ve alt çubuk payı bırakır; bildirimler (toast) ana ekran çubuğunun üstünde çıkar.
  - Metrik doğrulaması: 40 işlemlik örnekle Net R, WR, BE oranı, başabaş WR, beklenti, %95 aralık, son 20 / önceki 20, Profit Factor, ort. kazanç / kayıp, Max DD, Recovery Factor, Long / Short, parite ve gün performansı elle hesaplananla birebir aynı.
  - Sonuç girişi: işaret sayıyla aynı boyutta ve bitişik ("−2"), "R" sayıyla aynı boyutta ve hizada (soluk), 4px aralıkla; değer tek parça okunur.
  - Sonuç alanı sakinleştirildi: renkli zemin ve çerçeve kalktı, alan formun diğer alanları gibi nötr; kazanç / kayıp / breakeven rengi yalnızca sayıda ve yön anahtarının işaretinde.
  - Hesap seçimi: iki satırlık ızgara yerine tek satırlık kompakt açılır seçici. Seçili hesap adı, bakiyesi (5K) ve aşamasıyla (Faz 1 / Funded) görünür; listede her hesap tam adıyla, çok hesapta (6+) arama kutusuyla seçilir, klavyeyle de (↑ ↓ Enter Esc). Hesapsız listenin sonunda, ayraçla. Alan yüksekliği hesap sayısından bağımsız.
  - İşlem formu (kısa masaüstü ekranları, ör. 1366×768): aralıklar hafifçe açıldı — alan yüksekliği 32 → 34px, kart içi boşluklar, çip ve satır aralıkları biraz arttı; form yine kaydırmasız sığar (598px / 768px).
  - Setup Kalitesi, İşlem Tipi, News Day, Asia Range FVG ve Asia Range seçimleri Long / Short gibi kayan arka planla geçer (seçim bir seçenekten diğerine yumuşakça kayar); renkler tek tip mavi, kullanılmayan renk kodları temizlendi.

- Son hesap, bütünlük ve stres testi
  - Yeni işlem eklerken en son işlem eklenen hesap otomatik seçili gelir (Hesapsız dahil). Hesap arşivlenmiş / kapanmışsa ya da silinmişse seçim boş gelir; eski bir işlemi düzenlemek "son hesap"ı değiştirmez. Panelde belirli bir hesap seçiliyse o hesap öncelikli.
  - Tek hareket sistemi: notlar ve günlük ekran geçişleri ile analiz panolarının kart girişleri aynı ortak presetleri kullanır (ekrana göre değişen 0.12 / 0.25 / 0.3 sn süreler ve yerel eğri takma adları kalktı; kademeli giriş ritmi her panoda aynı).
  - Erişilebilirlik: tüm pencereler ekran okuyuculara modal diyalog olarak bildirilir (role=dialog, aria-modal).
  - Çift tıklama / Enter tekrarı aynı işlemi iki kez kaydetmez (gönderim kilidi).
  - Bozuk yerel veri: okunamayan kayıt artık sessizce boş listeyle ezilmez; ham kopyası `<anahtar>__corrupt_backup` olarak saklanır ve kullanıcı uyarılır.
  - Stres testi: 3000 işlem + bozuk kayıtlar (null, sayı, geçersiz tarih, metin R, gelecek tarih, ±100R, 5000 karakter not, mükerrer id) ile tüm sekmeler masaüstü ve telefonda gezildi: hata yok, NaN/undefined yok, taşma yok; sekme geçişleri ~70 ms (Edge Özeti ~275 ms), form ~180 ms'de açılır; işlem detayında 40 hızlı ok tuşu geçişi hatasız. 25 fuzz/property tohumu geçti.

- Takvim (telefon / PWA), çıktılar ve metrik denetimi
  - Takvim telefonda: iç içe üç kart iki katmana indi (yatay alan genişledi); hücreler dar kapsül yerine düzgün köşeli kutu (tema --radius-lg 16px'i 41px'lik hücreyi kapsüle çeviriyordu); değer ve işlem sayısı ortada ve bir tık büyük; ay başı / sonu dolgu hücreleri telefonda gizli; üst kısım tam genişlik (Bugün + ay seçici, Aylık R / İşlem Günü iki eşit kutu).
  - Görsel çıktı (işlem detayı / rapor PNG): "Az örneklem" gibi rozetler görsel çıktıda ikiye bölünüyordu (html-to-image metni bir tık geniş ölçer) → tüm rozet / çip etiketleri satır kırmaz (15 dosya). Yakalamadan önce yazı tiplerinin yüklenmesi beklenir.
  - Tüm indirmeler tek yoldan (lib/download.ts): iPhone / iPad'de (özellikle ana ekrana eklenmiş PWA) paylaş menüsü ("Dosyalara Kaydet"), diğerlerinde Blob indirme. PNG artık veri adresine gidilerek indirilmiyor (PWA'da uygulamadan çıkılamayan sayfa açıyordu). Excel, CSV, PNG, yedek JSON ve tanımlamalar JSON bu yolu kullanır.
  - PDF: açılır pencere yerine gizli çerçeveyle yazdırılır (açılır pencere engelleyicisine takılmaz, PWA'da çalışır); stil ve yazı tipi yüklenmeden basılmaz; A4 yatay genişlikte 4 sütun kart düzeni; çift tıklamada iki yazdırma açılmaz.
  - CSV: boş alan "-" formül korumasına takılıp her hücrede "'-" yazılıyordu → düz "-"; düz sayı metni de tırnaklanmaz, formüller yine etkisiz.
  - Dosya adları: Türkçe harf / boşluk / işaretler güvenli ("Haftalık İşlem Raporu" → Haftalik_Islem_Raporu); PNG raporda "İ" küçültülünce bozuk harf (i̇) oluşuyordu.
  - "Bu Hafta" / "Bu Ay" çıktıları ileri tarihli kayıtları almıyor (üst sınır); "Son N işlem" negatif / geçersiz değerde güvenli; aynı zamanlı kayıtlar kararlı sırada.
  - Excel özet sayfası: Ortalama Kazanç / Kayıp, Başabaş Kazanma Oranı ve Maks. Düşüş eklendi (uygulamadaki tanımlarla aynı).
  - Metrik doğruluğu: 0R kaydedilmiş WIN / LOSS (eski / içe aktarılan kayıt) artık başabaş sayılır (ortalama kazanç / kaybı düşürüyordu). Durumu ya da yönü bozuk kayıt analizlere girmez (net R'ye girip WR / Long-Short toplamına girmiyordu; Yedek Kurtarma'da görünür). İşlemi olmayan taraf (Long / Short, haftalık WR) "%0" yerine "—".
  - Doğrulama: 25 işlemlik örnekle Net R, WR, başabaş WR, beklenti, %95 aralık (t), son 7 gün, PF, ort. kazanç / kayıp, Max DD, Recovery Factor, DD toparlanma, kârlı / zararlı gün, takvim aylık R ve Excel özet sayfası bağımsız hesapla birebir aynı. CSV dosyası üretilip geri okundu (31 sütun, her satır eşit); Excel çalışma kitabı tarayıcıda üretilip geri okundu; PDF çerçevesi stil, yazı tipi, düzen ve satır sayısı için ölçüldü.

- Telefon takvimi ve görsel çıktı (ikinci tur)
  - Takvim (telefon / PWA): iç çerçeve telefonda kalktı, hücreler genişledi (≈40 → 44 px); gün 11 px, R 13 px, işlem sayısı 10 px (önce 10 / 11 / 9.5 px). Gün başlıkları hücrelerle aynı aralıkta, tam hizalı. |R| ≥ 10 olan günler tam sayı yazılır (+12.5 → +13) ki dar hücreden taşmasın; 320 px genişlikte "bugün" rozeti ile sayaç çakışmaz.
  - Görsel çıktı (PNG): tek satır kalması gereken rozet ve etiketler ("AZ ÖRNEKLEM" gibi) bazı tarayıcılarda görsele kopyalanırken satır kaydırma kuralını kaybediyordu; yakalama süresince kural satır içi stile yazılıyor, sonra geri alınıyor. İşlem detayı ve rapor görselinde geçerli.
  - Doğrulama: Excel / CSV özet metrikleri (WR, net R, beklenti, PF, ort. kazanç / kayıp, başabaş WR, maks. düşüş) 300 rastgele veri setinde bağımsız hesapla birebir aynı; CSV hücre biçimi (virgüllü ondalık, formül koruması, tırnak kaçışı) kontrol edildi.

- Telefon / PWA düzeni, takvim görseli, kaydırmasız masaüstü
  - İşlem listesi ve İşlem Geçmişi penceresi telefonda tablo yerine kart: parite + yön, altında tarih · session · işlem tipi ve hesap; sağda büyük R ve risk; listede düzenle / sil kartın kenarında. Masaüstü tablosu sadeleşti (yalnızca masaüstü sınıfları).
  - İşlem Geçmişi penceresi telefonda neredeyse tam ekran; başlık iki satır (dönem adı kesilmez); özet rozetleri tek satırda yana kayar. Pencere artık yalnızca ilk 100 işlemi göstermiyor: "N işlem daha göster" ile hepsi açılır.
  - Telefonda küçük etiketler bir kademe büyük (9 → 10 px, 10 → 11 px, başlık etiketleri 10.5 px). Tüm sekmeler ve pencereler 375 / 320 px'te taşma için tarandı.
  - Takvim: sağ üstte etiketsiz indirme düğmesi; ay başlığı, aylık özet ve gün ızgarası PNG olarak iner (düğme görsele girmez).
  - Masaüstü (1366×768): Genel Bakış, Takvim, Performans Dağılımı, Notlar, Günlük ve Prop kaydırmasız sığar. Gün Performansı dağılımlar satırına taşındı; takvim satır yüksekliği ekran yüksekliğine uyar (56–88 px); parite kartları 4 sütun, sayfalama yalnızca 8'den fazla paritede; Prop'ta "Yeni Hesap Ekle" başlık satırında. Filtre Menüsü masaüstünde iki sütun; Veri & Yedekleme'de eksik kayıt listesi 4 satır, tümü açılınca kendi içinde kayar.
  - Parite sayfası, filtre sonrası parite sayısı azalınca boş sayfada kalmaz (son sayfaya çekilir).
  - Gereksiz yerel araç ipuçları (title) kaldırıldı (10 yer); ısı haritasındaki hücre ayrıntısı kaldı (tek bilgi kaynağı). Kullanılmayan CSS kuralı silindi; ölü kod taraması temiz.
  - Stres testi: 1500 işlem (bir günde 408), 20 parite, çok uzun parite / hesap / session adları, ±999R, bozuk tarih / yön / saat, 18 KB not: masaüstü ve telefonda tüm sekmeler hatasız, taşmasız; sekme geçişleri ≤ 26 ms.

- Son tur
  - Masaüstü işlem geçmişi satırları koyu dolgusunu geri aldı (telefon kartı eklenirken kaybolmuştu).
  - Takvim: indirme düğmesi Aylık R'ın solunda, rozetlerle aynı yükseklikte; telefonda "İşlem Günü" tek satır.
  - Parite kartları tek satırlık Net R · WR ile kısaldı; geniş masaüstünde 5 sütun (sayfa başına 10): Performans Dağılımı 5 pariteyle de kaydırmasız.
  - Telefonda üst bardaki kapsam seçicide "TÜMÜ" yazısı (3 haneli işlem sayısıyla) kesilmiyor.
  - Parite İstatistikleri kartları eski görünümüne döndü (Net R ve WR ayrı satırlarda, 4 sütun).
  - İşlem detayı: "Giriş ve Analiz Notları" sol sütunun altına taşındı ve kalan yüksekliği doldurur (sol sütunda boşluk kalmaz, uzun not kendi içinde kayar); teknik analiz görseli sağda tüm yüksekliği kullanır. Kısa ekranlarda (yükseklik < 820 px) sol sütun hafifçe sıkışır, 1366×768'de kaydırmasız sığar.
  - İşlem detayı: Kurulum Geçmişi kaldırıldı (bileşeni, içgörü modülü, tüm işlemler bağlamı ve testleri birlikte silindi). Notlar onun yerinde, sol sütunun kalan yüksekliğini dolduruyor: 1366×768'de ~5, 1600×900'de ~10 cümle görünür, daha uzun not kendi içinde kayar. Sonuç kartı küçüldü: R 2xl, sonuç sözcüğü R'nin yanında.
  - İşlem detayı boyutlandırma: masaüstünde pencere içeriğe göre ölçülür. Grafik linki varsa grafik kutusu görselin gerçek oranında, ekranın izin verdiği en büyük boyutta (1366×768: 830×480, 1920×1080: 1257×727) ve üst / alt / yan boşluksuz; pencere genişliği ve yüksekliği buna göre. Grafik yoksa pencere sol sütunun içeriği kadar. Telefonda görsel kutunun tam genişliğinde, kutu görsel yüksekliğinde.
  - Okunabilirlik: işlem detayında etiketler 10 px, değerler 12 px (önce 9 / 11 px). Notlar alanı en az 2-3 cümlelik (kısa ekranda biraz daha az); fazlası kayar, yer varsa alan büyür.
  - İşlem detayı: başlıktaki "kaçıncı işlem" mavi ilerleme çizgisi kaldırıldı. Kurulum geçmişi grafiğin altında tek kart (kurulum adı, işlem başı R, kazanma, net, %95 aralık, hüküm); pencere ölçüsü kartı da hesaba katar. Pencere görsel yüklenmeden doğru boyutta açılır (grafiğin oranı hatırlanır, ilk açılışta tipik TradingView oranı), yüklenince yeniden boyutlanmaz.
  - Bütünlük: tüm silme / sıfırlama onayları tek iskelet (confirm-panel, ikon, başlık, metin, Vazgeç / Evet, Sil düğmeleri; aynı genişlik, renk, yükseklik ve metin dili). Tanımlamalar penceresindeki onayların arka planı ortak pencere animasyonunu kullanır. Profil menüsü ve liste seçicileri ayarlar menüsüyle aynı açılır-menü hareketini, Günlük sayfası diğer sayfalarla aynı giriş hareketini kullanır; yerel eğri / süre kalmadı.

- Tek yazı ölçeği
  - Proje genelinde etiket 11 px · ikincil metin 12 px · gövde 14 px · ikincil değer 18 px · kart değeri 20 px. Birbirine çok yakın 9.5 / 10 / 10.5 / 11.5 / 13 / 15 px boyutları kaldırıldı (eski text-[8px]…text-[11px] ve heading-3 tek etiket boyutuna bağlı; ölçek index.css'te --fs-label / --fs-secondary / --fs-body ile tek yerden yönetilir). Telefonda duyarlı küçük boyutlar da etiket boyutuna çıkar.
  - Psikoloji & Tilt kutucukları ve Prop bakiyesi diğer ikincil değerlerle aynı (18 px); takvim hücresindeki R telefonda 14 px, işlem kartında parite adı 16 px.
  - 320 px telefonda Detaylı Analiz alt sekmelerinde ikon gizlenir (etiket kesilmez), Genel Bakış kartları tek sütun, "Yeni Pozisyon Girişi Yap" alt satıra kayabilir.
  - Doğrulama: 1366×768'de kaydırmasız sayfalar ve işlem formu / detayı hâlâ sığar; 375 ve 320 px'te taşma yok; masaüstünde görünen boyutlar 11 / 12 / 14 / 16 / 18 / 20 px.
  - Yazı ölçeği koda işlendi: 528 elle verilmiş piksel boyutu (text-[8px] … text-[11px]) tek `text-label` sınıfına çevrildi; üstteki geçici CSS ezme kuralları kaldırıldı. Kodda elle piksel boyutu kalmadı (.body-text 13 → 14 px). Doğrulama: telefonda 817 yazının, masaüstünde 1344 yazının boyutu önceki ölçümle aynı; tek bilinçli fark işlem formundaki çiplerin kısa ekranda 10.5 → 11 px olması (form yine kaydırmasız sığar).

- İşlem detayı: sabit pencere ve grafik kutusu
  - Pencere ve grafik kutusu artık görselin en-boy oranına / çözünürlüğüne göre değil yalnızca ekran boyutuna göre ölçülür (kutu oranı sabit 1.85, `CHART_ASPECT`; kullanılan görsellerin ikisine de eşit uzaklıkta: TradingView ≈ 1.73, OpenMarket ≈ 1.98). TradingView, OpenMarket ya da başka bir görsel açılsa da pencere birebir aynı boyutta açılır; görsel yüklenince ya da başka işleme geçilince yeniden boyutlanmaz.
  - Görsel kutuya orantısı bozulmadan sığar; oranı farklıysa kenarlarda ince koyu boşluk kalır (kırpma yok).
  - Grafiğin altındaki Kurulum geçmişi alanı sabit yükseklikte (72 px, masaüstünde kart olmasa da yer ayrılır): kartın içeriği işleme göre değişse de pencere ve grafik boyutu değişmez. Kart bu alanda tek satırda kalır, uzun metin kesilir.
  - Telefon / tablet: kutu aynı sabit orandadır, görsel kutunun içine oturur (önceden kutu görselin oranına uyuyordu).
  - Kaldırıldı: görsel oranı önbelleği (`tj_chart_aspects`, localStorage) ve onLoad'daki oran ölçümü; artık gerekmiyor.
  - İşlem formundaki grafik linki kutusunun açıklaması "https://... grafik paylaşım linki" oldu (artık yalnızca TradingView'i anmıyor; OpenMarket de aynı şekilde yapıştırılıyor). İşlem detayında link olmayan işlemin boş durum yazısı da "Bu işleme henüz bir grafik linki eklenmemiş." oldu.

- Genel denetim (senkron · stabil · akıcı)
  - Taban: tip denetimi + 212 test + derleme yeşil; 5 sekmede konsol temiz. 800 işlemli stres testi (HESAPSIZ kapsamı, DEMO verisi): Ana Panel / Detaylı Analiz alt sekmeleri / Notlar / Günlük / Prop / filtre / ayarlar / tanımlamalar / veri yedekleme pencereleri hatasız, "NaN / undefined" yok; 48 sekme geçişi sonunda JS belleği 34 → 35 MB, hata yok (sızıntı bulunmadı). Sekme geçişleri 40–300 ms (geliştirme modunda).
  - Düzeltildi: Detaylı Analiz → Edge Özeti her açılışta (alt sekme yeniden kurulduğu için) özet + tesadüf testini baştan hesaplıyordu (800 işlemde ~0,5 sn). Sonuç artık liste başına saklanır (`cachedEdgeAnalysis`, WeakMap; anahtar: Var/Yok etiketleri + takvim günü): aynı listeyle sekmeye dönüş anında açılır, işlem eklenince / filtre değişince yeniden hesaplanır. Test eklendi (213 test).
  - İncelendi, değişiklik gerekmedi: Firestore ↔ yerel senkron (yankı karşılaştırması, sahip denetimi, bulut hatası bildirimi), işlem detayında ←/→ gezinti (~75 ms / geçiş, App yeniden çizimi sekme içeriğini etkilemiyor), tüm kalıcı yazmalar try/catch içinde.
  - Stres testi verisi test kopyasında geri alındı (4 işlem).

- Sayaç hizası ve çifte yuvarlama
  - İşlem detayı: "33 / 800" sayacı oklarla aynı yükseklikte ortalanır ve hareket etmez. Eskiden ok tuşuyla geçerken sayı aşağıdan 6 px kayarak geliyordu (yeri oynuyormuş gibi görünüyordu) ve metin satır kutusunun tabanına oturuyordu. Genişlik, toplam sayının hane sayısından kurulur (rakamlar eşit genişlikli): 9 → 10 → 100'e geçerken oklar yerinden oynamaz. Masaüstü ve 375 px telefonda ölçüldü (metin merkezi ile ok merkezi aynı, 2 → 13 arası geçişte konum ve genişlik sabit).
  - Taranan: 1366×768 ve 375×812'de tüm sekmeler, 9 alt sekme, işlem detayı, işlem formu, filtre, ayarlar, tanımlamalar ve veri yedekleme pencereleri; ortalanmamış metin, kesilen metin, yatay taşma, üst üste binen öğe aramaları temiz çıktı (sayaç dışında hizalama hatası yok).
  - Hesap doğrulaması (800 işlemi ham veriden bağımsız hesaplayıp ekranla karşılaştırma): Net R, WR, profit factor, ort. kazanç / kayıp, max DD, kurtarma faktörü, kâr / zarar günü, long / short, setup kalitesi, parite / session toplamları, son 7 / 30 gün, 19 takvim günü (işlem sayısı ve R), Kurulum Karnesi (16 satır: işlem, WR, net R, PF), tilt / seri değerleri birebir tuttu.
  - Düzeltildi (çifte yuvarlama): EdgeStats değerleri 1–3 basamağa yuvarlanıp ekranda daha az basamakla gösteriliyordu; bu, bazı değerleri bir birim fazla gösteriyordu (11/31 = %35.48 kurulum satırında "%36" görünüyordu; önceki 780 işlemin beklentisi 0.6247R iken "+0.63R"; güven aralığı alt sınırı −0.3553 iken "−0.35"). Değerler artık 6 basamakla saklanır, her ekran kendi basamağına tek seferde yuvarlar. "Geri kalandan fark" (vsRest) için de aynısı. Test eklendi (tests/doubleRounding.test.ts).

- Confirmations çoklu seçim
  - İşlem formunda Confirmations artık Entry Model / Target gibi çoklu seçimli: aynı işleme birden fazla değer işaretlenebilir (ör. 1H POI + 4H POI, ya da Discount + 1H POI). Seçili değere tekrar basmak onu kaldırır. Seçenekler Tanımlamalar → Confirmations'tan yönetilir (ekleme / yeniden adlandırma / silme aynı).
  - Veri: yeni `confirmationTags` listesi (Trade). Eski tek değerli `premiumDiscount` okunurken (yerel depo, bulut, yedekten yükleme, kayıt: hepsi `normalizeTrade`'den geçer) listeye taşınır ve alan silinir; bulutta eski belge, işlem bir sonraki kez kaydedilene dek olduğu gibi kalır (okuma her durumda doğru). Okuyan her yer tek yoldan okur (`tradeConfirmations`): iki biçimi ayrı ayrı bilmek gerekmez.
  - Düzenlemede form eski alanı bilinçli `undefined` gönderir: birleştirme eski değeri geri getirip boşaltılan seçimi yeniden doldurmaz (test eklendi).
  - Güncellenenler: işlem formu (+ "Son kurulumu kopyala"), işlem detayı (satır "1H POI, 4H POI" gösterir; hızlı kayıt eksik uyarısı), filtre (seçilen değerlerden herhangi biri eşleşirse işlem geçer; seçenekler Tanımlamalar + işlemlerdeki değerler), Tanımlamalar kullanım sayacı (her değer ayrı sayılır), yeniden adlandırma (listedeki değer tüm işlemlerde değişir, yinelenen tek kalır), Excel/CSV dışa aktarma (virgülle birleşik), Yedek Kurtarma içe aktarma (eski ve yeni yedek biçimi), veri eksiği panosu, zorunlu alan kontrolü.
  - Analiz: Kurulum Karnesi / Edge taramasında birlikte seçilen değerler tek kurulum olur ("1H POI + 4H POI"), Entry Model ve Target ile aynı kural. Boyut kimliği `premiumDiscount` olarak kaldı (kayıtlı kurulum seçimleri bozulmasın).
  - Firestore: `firestore.rules` yalnızca `confirmationTags` için liste denetimi eklendi (`optList`, 50). Kural yayınlanmasa da yeni alan kabul edilir (işlem kuralında anahtar kısıtı yok); isteğe bağlı: `firebase deploy --only firestore:rules`. `premiumDiscount` string denetimi kaldı (eski belgeler için).
  - Testler: normalize / taşıma, filtre (çoklu + eski kayıt), kurulum karnesi değeri, dışa aktarma, kayıt birleştirme (4 yeni test).
  - Akıcılık ölçümü (800 işlem, geliştirme modunda): sekme geçişi 20–55 ms (ilk Detaylı Analiz açılışı 210 ms: parça yükleme), Detaylı Analiz alt sekmeleri ≤ 50 ms, işlem detayı açılışı ~65 ms, ok ile geçiş 25–80 ms. Tek bir bileşenin çizimi 1 ms'yi geçmiyor; ölçümde darboğaz çıkmadığı için performans amaçlı kod değişikliği yapılmadı (Edge Özeti önbelleği önceki turda eklendi).

- İşlem girişi sadeleştirildi (1. tur)
  - Kaldırıldı: Target, Asia Range FVG (1H), Entry Model, News Day / Bank Holiday — formdan, filtrelerden, Tanımlamalar sekmelerinden, analizlerden (Kurulum Karnesi, Edge taraması, kural simülatörü, veri eksiği panosu), işlem detayından ve Excel/CSV çıktısından. Eski işlemlerdeki değerler silinmez; düzenlemede korunur.
  - Session formda seçilmez: POI Sweep saatinden otomatik (`autoSessionForNyTime`). Önce kill zone, dışındaki saatler session bloğuna düşer (NY: London 00–07, NY AM 07–12, Lunch 12–13:30, NY PM 13:30–18, Asia 18–24). Eski işlem saat değişmeden düzenlenirse kayıttaki session korunur.
  - Yeni işlem son işlemin paritesiyle açılır.
  - Filtre deposu v9: eski Entry Model filtresi temizlenir.

- Hesap takibi kaldırıldı: Prop / Hesapsız + payout kaydı (2. tur)
  - İşlemler yalnızca Prop ya da Hesapsız olarak ayrılır. Üst çubuktaki seçici iki parçalı düğme (PROP · HESAPSIZ); uygulama PROP ile açılır. Eski kayıtlar: Challenge / Funded ya da bir hesaba bağlı olanlar Prop, `DEMO` ya da alansız olanlar Hesapsız (`getTradeAccountKind`). Yeni Prop işlemi `prop: true`, Hesapsız `accountCategory: 'DEMO'` yazılır; eski hesap adı / aşama / risk alanları kayıtta kalır ama hiçbir yerde kullanılmaz.
  - İşlem formunda yalnızca R kaydedilir: hesap seçici, risk % çipleri, $ karşılığı ve Tanımlamalar → Risk sekmesi kaldırıldı. Hesap türü varsayılanı: üst çubukta HESAPSIZ seçiliyse Hesapsız, değilse son işlemin türü.
  - Risk ve hesap aşamasına bağlı analizler kaldırıldı: Risk %'sine göre kartı, Edge raporundaki Risk % satırları, Hesap Aşaması boyutu, risk filtresi, işlem listesi / geçmiş / PDF raporundaki Risk sütunu, işlem detayındaki $ etkisi. "Funded & Challenge" veri seti adı "Prop" oldu.
  - Prop sekmesi yalnızca payout kaydı: tarih, tutar, firma, not. Özet kartları (toplam, bu yıl, en büyük, firmalar), yıllara göre liste, firmaya göre dağılım; ekleme / düzenleme / silme (iki dokunuşla). Veri: yerelde `tj_payouts`, bulutta ayar belgesinin `payouts` alanı; yedeğe girer, yedekten birleşerek yüklenir.
  - Taşıma: eski prop hesaplarındaki payout sertifikaları (yerel ve bulut) bir kez payout listesine aktarılır (firma: hesabın firması, yoksa hesap adı). Eski `propAccounts` verisi silinmez, yalnızca okunur. Eski yedekte `payouts` yoksa içindeki prop hesaplarından aktarılır.
  - Silinen kod: `lib/propAccounts.ts`, `lib/propInsights.ts`, `components/prop/PropRSummary.tsx`, `tradeForm/AccountPicker.tsx` ve bunların testleri. Yeni: `lib/payouts.ts` + tests/payouts.test.ts.
  - Firestore: `firestore.rules`'a `prop` (bool) ve `payouts` (liste, 2000) denetimi eklendi. Kural yayınlanmasa da çalışır (alanlarda anahtar kısıtı yok); isteğe bağlı: `firebase deploy --only firestore:rules`.

- İşlem formu: Session kaldırıldı, POI Timeframe eklendi, Kurulum kartı yenilendi (3. tur)
  - Session formda görünmez; POI Sweep saatinden arka planda çıkarılıp kaydedilmeye devam eder (Session analizleri ve filtresi çalışır).
  - Yeni girdi: POI Timeframe (`poiTimeframe`, tek seçim), POI Sweep Time'ın sağında. Seçenekler Tanımlamalar > POI Timeframe'den (varsayılan: 15M · 1H · 4H · Daily); yeniden adlandırma işlemlere yansır, formda yazılan yeni değer listeye eklenir. "Son kurulumu kopyala" bunu da kopyalar.
  - POI Timeframe her yerde: filtre (Filtreleme Menüsü, zaman dilimi sırasıyla), Kurulum Karnesi / kural simülatörü boyutu, Edge taraması, veri eksiği panosu, işlem detayı (Kurulum bölümü, hızlı kayıt eksikleri), Excel/CSV sütunu, Zorunlu Alanlar seçeneği, yedekten geri yükleme, Firestore kuralı (`poiTimeframe` metin, `poiTimeframes` liste).
  - Kurulum kartı: diğer kartlar gibi başlıklı ("Kurulum", Form Başlıkları'ndan değiştirilebilir); tüm alan başlıkları ve düğme grupları tek ölçüde. Sıra: Setup Kalitesi · İşlem Tipi → Asia Range → POI Sweep Time · POI Timeframe → Confirmations.
  - Testler: POI Timeframe boyutu ve zaman dilimi sırası, kayıt normalizasyonu.

- İşlem ekleme ve işlem detayı: Kurulum akışı (4. tur)
  - Kurulum girdileri kurulumun zaman sırasıyla, numaralı düğümleri olan dikey bir rayda dizilir: 1. Asia Range → 2. POI (Sweep Time · POI Timeframe) → 3. Confirmations → 4. Değerlendirme (İşlem Tipi · Setup Kalitesi). Adım dolunca düğüm onay işaretine döner, ray bir sonraki adıma doğru ışır; kart başlığında ilerleme (4 çizgi + "3/4", tamamı dolunca yeşil). Ortak bileşen: `components/setupFlow/SetupFlow.tsx` (form ve detay aynı kuralı kullanır).
  - Form: POI Sweep Time başlığının yanında saatten otomatik çıkan session bilgi olarak görünür (seçilmez). Setup Kalitesi seçimi kademesinin rengini alır (A+ yeşil · A mavi · B-C kırmızı). Confirmations'ta birden fazla seçimde sayı. LONG / SHORT düğmelerinde yön okları.
  - Form alt çubuğu işlemin tek satırlık fişi: parite · yön · hesap türü · R, ardından kurulumun izi (Range › 03:15 London · 1H › Discount › Reversal › A+).
  - İşlem detayı: Kurulum / Giriş ızgaraları yerine aynı akış, okunur halde (değerler çip; eksik adım soluk tire ve boş düğüm). Session burada görünür. Sonuç kartında R cetveli: en az −1R … +3R ölçeğinde sıfırdan sonuca dolgu ve işaret (daha büyük sonuçta ölçek genişler).
  - İşlem ekleme penceresi daraltıldı ve dikine düzenlendi: üç sütun (11:14:8) yerine iki eşit sütun, aynı hizada biter. Sol: Temel Bilgiler · Sonuç · Grafik Linki; sağ: Kurulum akışı · Notlar. Pencere genişliği en çok 1024px (önceden 1440px'e kadar). Telefonda okuma sırası: Temel → Sonuç → Kurulum → Grafik → Notlar.
  - İşlem detayı daha rahat: sol sütunda Kurulum ve Notlar, işlem formundaki gibi başlıklı kartlar; değer çipleri ve başlıklar daha büyük ve okunaklı, POI Sweep saati öne çıkar. Başlıkta tarihin yanında sweep saati (NY) ve session. Not yoksa "eklemek için dokun" (düzenlemeyi açar). R cetvelinin etiketleri daha okunur.
  - Grafik büyütme: grafiğe tıklayınca (ya da üzerine gelince çıkan "Büyüt") uygulama içinde tam ekran açılır; Esc, ✕ ya da dışarı tıklama kapatır. "Tam Boyut" yeni sekme bağlantısı duruyor.
  - OpenMarket'in yeni paylaşım linki (`share.openmarket.xyz/<kimlik>`) tanınıyor: görsel sayfanın og:image etiketinden (snapshots.openmarket.xyz) bulunup sunucudan geçirilir. Önceden yalnızca eski `k6a.ai` linki tanındığı için yeni link "görsel yüklenemedi" hatası veriyordu.
  - Kurulum akışının sırası: 1. Asia Range → 2. İşlem Tipi · Setup Kalitesi → 3. POI (Sweep Time · POI Timeframe) → 4. Confirmations (form ve işlem detayı aynı sırada).
  - Son düzen turu (uç durumlarla denendi: uzun parite adı, +8.5R, −0.5R, BE, 7 confirmation, uzun not, hızlı kayıt, Hesapsız, Swept, 6 timeframe, 4 kalite seviyesi):
    - Zorunlu alanlar formda `*` ile işaretli (Tanımlamalar > Zorunlu Alanlar; değişince anında). Kaydetme denendiğinde boş kalan zorunlu alanların başlığı ve adım düğümü kırmızı olur; uyarı mesajı da kalır.
    - Seçenek çoksa (5+ timeframe, 4+ kalite, 3+ işlem tipi) o adımın alanları alt alta tam genişlikte dizilir; yazılar kesilmez.
    - İşlem detayı: R cetvelinde uçtaki etiketler üst üste binmez (+8R +9R gibi); başlıkta parite ve yön hiç alt satıra kaymaz (PNG çıktısında da); grafik başlığı "Grafik"; not satır aralığı sıkılaştı.
  - Konfor turu:
    - Form: otomatik session artık saat seçicinin altında küçük bir bilgi satırı ("Session London"); POI Sweep Time başlığı ve seçici daralmaz.
    - İşlem detayı: Kurulum, simge · başlık solda, değer sağda bir özet tablosu (Asia Range, İşlem Tipi, Setup Kalitesi, POI Sweep + session, POI Timeframe, Confirmations); eksik değer soluk tire. Pencere geniş ekranlarda en çok 1360px, grafiksiz işlemde 1080px.
    - İşlem listesi: Hesap sütunu kalktı (Prop / Hesapsız üstteki seçiciyle ayrılıyor); yerine sıralanabilir "Kalite" (kademe renkli) ve "POI" (sweep saati · session · timeframe). Telefondaki işlem kartı da aynı bilgileri gösterir.
    - Yuvarlak rozetler yerine düz, okunaklı metin: işlem listesinde POI "02:05 · London · 15M" (saat beyaz, session gri, timeframe mavi); işlem detayında Setup Kalitesi kademe renginde yazı, session saatin yanında mavi yazı, Confirmations noktayla ayrılmış liste, başlıkta yön oklu yazı, sonuç kartında hesap türü düz yazı.
    - Düzeltmeler: uzun notlu işlemde not metni kartın dışına taşıyordu (kart artık en az başlık + not alanı kadar, metin kart içinde kayar); çok sayıda confirmation virgülle ayrılmış düz metin, satır sonunda ayraç asılı kalmaz.
    - Confirmations (detay): birden fazlaysa başlık üstte (yanında adet), liste altta kartın tam genişliğinde ve 13px yazıyla; bir satıra 2-3 confirmation sığar.
  - Kaydırmasız detay turu:
    - Form: session POI Sweep saatinden otomatik gelir ama tıklanıp başka bir session seçilebilir (açılır menü; elle seçilince sarı ve "elle" yazar). Saat değişince yeniden otomatiğe döner.
    - İşlem detayı: grafik kutusu görselin kendi oranını alır (üst/alt boşluk yok); sol sütun grafikten uzunsa boşluk yerine grafik büyür. Sol sütun 400-450px, satırlar ve not alanı sıkılaştı; sol tarafta kaydırma gerekmez.
    - Confirmations (detay) tek satırda: sığmayanlar "…" ile kısalır, tamamı üzerine gelince görünür; başlığın yanında adet. PNG çıktısında tam liste.
- Setup Kalitesi kaldırıldı, analizler son girdilerle hizalandı:
  - Setup Kalitesi (A+ / A / B-C) formdan, işlem detayından, işlem listesinden, telefon kartından, filtrelerden, Tanımlamalar'dan (liste ve zorunlu alan), Kurulum Karnesi / Edge Özeti boyutlarından, veri eksiği panosundan, ısı haritasından ve Excel/CSV dışa aktarımından kalktı. Eski kayıtlardaki değer silinmez, yalnızca hiçbir yerde kullanılmaz (diğer kaldırılmış girdiler gibi). Saklı filtre / kural kayıtları kendiliğinden temizlenir.
  - Kurulum akışı: 1. Asia Range → 2. İşlem Tipi → 3. POI (Sweep Time · Session, altında POI Timeframe) → 4. Confirmations.
  - Form: Session her zaman görünen bir seçim çubuğu (projedeki diğer seçicilerle aynı görünüm). POI Sweep saatinden otomatik seçilir ("OTO" işareti); başka bir session'a tıklanınca elle seçim sarı görünür, "Otomatiğe dön" ile geri alınır. Saat değişince otomatiğe döner; saat girilmeden de seçilebilir.
  - İşlem listesi: Kalite sütunu yerine ayrı "POI TF" sütunu; "POI" sütunu sweep saati · session. İkisi de sıralanabilir (saat / zaman dilimi sırası, boşlar sonda). Arama POI saati ve timeframe'de de arar.
  - İşlem detayı: Kurulum tablosunda POI Sweep Time ve Session ayrı satırlar (formdaki sırayla).
  - Detaylı Analiz: Setup Kalitesi kartı yerine POI Timeframe kartı (15M › 1H › 4H › Daily; WR · R/işlem · adet).
  - Asia Edge Lab: girdisi olmayan "Backtest / Veri Seti" seçimi ve dışa aktarımdaki "Veri Seti" sütunu kaldırıldı (Prop / Hesapsız ayrımı üstteki seçiciyle). Günün işlemi sayacı hesap türü içinde.
  - Eski metinler düzeltildi: kurulum tanımı "Asia Range · İşlem Tipi" (Entry Model yok), zorunlu alan açıklamasında News Day yok, boş strateji ekranında yalnızca güncel girdiler.
- Liste sırası, büyük detay penceresi, sessiz otomatik session, Türkiye tarihi:
  - İşlem listesinde sütun sırası: ... İşlem Tipi · POI TF · POI · İşlem.
  - İşlem detayı penceresi büyüdü (en çok 1760px, kenar boşlukları azaldı). Grafik kutusu her zaman görselin kendi boyutunda; pencere grafikten uzunsa artan yer kurulum geçmişinin altında kalır, grafiğin etrafında boşluk olmaz.
  - Session: POI Sweep Time seçilince uyan session sessizce seçilir; "OTO" işareti, "Sweep saatinden" yazısı ve elle seçim rengi kalktı. Session tıklanarak değiştirilir, seçili olana yeniden tıklamak seçimi kaldırır (diğer seçicilerle aynı).
  - Tarih Türkiye'ye göre: tarih seçicilerdeki "Bugün / Dün" ve bugün işareti, takvimlerin bugünü, günlük ve "bu hafta / bu ay" dışa aktarımı Türkiye gününü kullanır. Yeni işlemin saat kısmı da Türkiye saatinden gelir (yalnızca aynı günün işlemlerini sıralar, gösterilmez); gece girilen işlem ertesi sabah girilenden önce sıralanır.
  - POI Sweep Time New York saatidir (Session da NY saatine göre bulunur).
- Yön (Long / Short) yeni işlemde boş açılır ve seçmek zorunlu: seçilmeden kaydedilirse alan kırmızıyla işaretlenir ve "Yönü seç" uyarısı çıkar (Hızlı Kayıt dahil). Düzenlemede kayıtlı yön gelir; "Son Kurulumu Kopyala" yönü de kopyalar.
- İşlem detayı sol sütunu hiçbir ekranda kaymaz: sığmazsa kademeli sıklaşır (satırlar, kart boşlukları, not alanı daralır; en sıkta R cetveli ve hızlı kayıt eksik listesi gizlenir). Uzun not kendi kutusunda kayar. Ölçüm hatası (not kartı ~8px eksik sayılıyordu) düzeltildi.
- POI Sweep Time'daki "NY" göstergeleri kaldırıldı (form seçicisi, detay başlığı ve kurulum satırı).
- Prop / Hesapsız geçişi animasyonlu: üst çubuktaki seçicide seçili zemin diğer seçicilerdeki gibi yayla kayar, rengi maviden (Prop) sarıya (Hesapsız) yumuşakça döner. Açık sekmenin içeriği yeni veriyle sekme geçişindeki aynı hareketle gelir (içerik yeniden kurulmaz, kaydırma korunur; "hareketi azalt" ayarında kapalı).
- Uçtan uca kontrol: iki hesap türünde tüm sekmeler ve alt sekmeler (Ana Panel, Detaylı Analiz: Genel Bakış / Takvim / Performans Dağılımı / Strateji Lab'ın 5 sekmesi, Notlar, Günlük, Prop) masaüstü ve telefonda açıldı; hata, NaN/undefined, kaldırılmış alan adı ya da yatay taşma yok.
- İşlem detayı · Sonuç: R artık sabit −1R…+3R ölçeği yerine hesabın ortalama R beklentisiyle kıyaslanır. Kartta "Ortalama beklenti +0.96R /işlem" ve farkı ("+1.04R üstünde" / "−0.5R altında"); cetvelde ortalama mavi çizgi ve "ORT" etiketiyle, ölçek sıfırı, sonucu ve ortalamayı kapsar. Ortalama aynı hesap türündeki (Prop / Hesapsız) diğer işlemlerden, bu işlem hariç hesaplanır; 3 işlemden azsa kıyas gösterilmez. PNG çıktısında da var.
- Grafikler daha hızlı:
  - Çözülen TradingView görsel adresleri tarayıcıda saklanır: aynı grafik (sayfa yenilense de) sunucuya sorulmadan açılır.
  - Sunucu çözülen adresleri ve OpenMarket görsellerini bellekte tutar (aynı anda gelen aynı istek tek kez çözülür); tarayıcı yanıtları bir hafta önbellekte tutar.
  - CORS başlığı göndermeyen görsel sunucusu hatırlanır: görsel iki kez indirilmez.
  - Ön yükleme: listede satırın üzerine gelince / dokununca, detayda önceki ve sonraki işlemin grafiği arka planda indirilir; sayfadaki ilk iki işlemin grafiği tarayıcı boşta kalınca hazırlanır. Detaydaki görsel yüksek öncelikle yüklenir.
- "Kurulum geçmişi" tamamen kaldırıldı (işlem detayındaki kart, grafiğin altındaki ayrılmış alan ve hesaplaması). Aynı karşılaştırma sonuç kartındaki ortalama beklentide; kombinasyon dökümü Strateji Lab › Kurulum Karnesi'nde.
- İşlem detayı penceresi daha dar: normalde en çok ekranın %90'ı (en çok 1600px); sol sütunu doldurmak gerekirse grafik en çok %95'e kadar genişler. Grafik kutusu görselin oranında kalır (boşluk yok); yine de sol sütun daha uzunsa sol sütun en çok iki kademe sıklaşır, grafiğin altında boşluk kalmaz.
- Prop · payout silme: "Sil?" onayı düğmenin genişliğini değiştirmez (simge ile yazı yerinde yumuşakça değişir, satır kaymaz); silinen satır yüksekliği kapanarak kaybolur, yılın son payout'u silinince yıl kartı da aynı şekilde kapanır; eklenen satır açılarak gelir (önce solar, yükseklik yumuşakça kapanır). Onay zamanlayıcısı tekleştirildi.
- Sonuç R alanı tek ondalık kabul eder: R zaten tek ondalıkla kaydediliyordu (1.75 sessizce 1.8 oluyordu); artık yazılan değer kaydedilenle aynı.
- Uçtan uca akış testi: işlem ekleme (yön, R, Asia Range, İşlem Tipi, POI Sweep Time → otomatik session, POI TF, confirmation), detaydan düzenleme, detayda hızlı ok geçişleri, art arda Prop/Hesapsız geçişleri ve silme; kayıtlar doğru, hata yok.
- Edge analizi tüm girdileri daha akıllı kullanır:
  - Her confirmation ayrı ayrı "Var / Yok" olarak taranır (ör. "Confirmation: SMT Divergence = Var"): birlikte seçilen kombinasyon her yeni etiketle ayrı grup açıp örneklemi dağıtıyordu. Yalnızca hem varken hem yokken yeterli işlemi olan etiketler (en sık 10) taranır; kombinasyonun kendisi de taranmaya devam eder.
  - Yeni boyut "Confirmation Sayısı" (1 / 2 / 3+; confirmation girilmemiş işlem bilinmiyor sayılır).
  - Yeni boyut "Süpürülen Asia Tarafı" (yalnızca Reversal işlemlerde yönden: short → Asia High, long → Asia Low).
  - POI Sweep saati az veride (120 işlemden az) 1 saatlik, sonrasında 30 dakikalık dilimlerle taranır; Kurulum Karnesi'nde ikisi de seçilebilir.
  - Aynı bilgiyi taşıyan alanlar (iki confirmation boyutu, saat ile session) ikili birleşim taramasında eşleştirilmez (sahte "kombinasyon" bulguları ve gereksiz çoklu karşılaştırma azalır).
  - Edge raporu (dışa aktarım) tek confirmation satırlarını da içerir; Kural Simülatörü'nde yeni alanlar seçilebilir.
  - Aynı işlemleri kapsayan birleşimler (ör. "Confirmations: Discount + Yön: Long" ile "Confirmation Sayısı: 1 + Yön: Long") Kurallarım ve Kombinasyonlar'da tek kez listelenir.
- Mevcut girdilerden yeni edge analizleri:
  - Güven aralıkları gün bazında düzeltilir: aynı NY günü aynı fikirle açılan işlemler (ör. EURUSD ve DXY) birlikte kazanıp kaybediyorsa tek karar gibi sayılır (gün kümeli standart hata; en az 10 farklı gün varsa, aralığı yalnızca genişletir). "Kanıtlı" / "Kesin" hükümleri, Kurulum Karnesi, Kural Simülatörü ve ana paneldeki güven aralığı bu düzeltmeyle hesaplanır; her gün tek işlem alınmışsa sonuç değişmez.
  - Yeni boyutlar "Önceki Sonuç Serisi" (kazanç sonrası / 1 kayıp sonrası / 2+ kayıp serisi sonrası; gün fark etmeksizin, BE seriyi bozmaz) ve "Hesap Durumu (Zirveye Göre)" (zirvede / 2R altı düşüşte / 2R+ derin düşüşte). İşlemden önce bilinir: Edge Özeti taraması, Kurulum Karnesi ve Kural Simülatörü'nde kullanılır. Günün işlemi, önceki işlem, seri ve hesap durumu birbirini içerdiği için birbirleriyle eşleştirilmez.
  - Kural Simülatörü › Hazır Günlük Kurallar: günde en fazla 1 / 2 işlem, ilk kayıptan / 2 kayıptan / ilk kazançtan sonra günü bitir, günlük −2R limiti, günlük +2R hedefi, 3 kayıp serisinden sonra 1 gün ara. Her kural için vazgeçilen işlemler ve güven aralığı, net R ve max drawdown farkı, iki yarı testi; hüküm vazgeçilen işlemlerin sonucuna göre (Kazandırır / Kazandırabilir / Kaçırtabilir / Kaçırtır).
  - Psikoloji & Tilt: "Seri ve Hesap Durumuna Göre" (her grubun beklentisi, güven aralığı, işlemleri) ve "Aynı Gün Çoklu İşlem" (çok işlemli gün sayısı, hepsi kayıp / kazanç günler, gün içi korelasyon, bağımsız karar sayısı, tek ve çok işlemli günlerin gün başı R'ı).

## Strateji Lab sadeleşti, Performans Dağılımı yenilendi
- Strateji Lab 5 sekmeden 3'e indi: Kurulum Karnesi (üstünde kısa Edge özeti), Asia Edge Lab, Kural Simülatörü (aynı gün çoklu işlem kartı burada). Psikoloji & Tilt kaldırıldı; 30 işleme kadar üstte tek "Veri toplanıyor" kartı.
- Parite İstatistikleri: kartlar satırda 3 tane, tüm genişliği kullanır (telefonda tek, 480px üstünde iki sütun). Kartta net R ve WR üstte, paritenin R eğrisi (işlemler tarih sırasıyla toplanır), işlem başı ortalama R ve son işlem tarihi. Sayfa başına 6 kart. Pariteler tek biçimde gruplanır (boş parite "BELİRSİZ").
- "Az Veri" rozeti: bölümdeki bütün satırlar 5 işlemin altındaysa rozet her satırda tekrarlanmaz, başlıkta bir kez görünür; karışıksa yalnızca az olan satırlarda.
- Net Kazanç Gün Dağılımı: hafta sonu satırları yalnızca o gün işlem varsa görünür; işlemsiz hafta içi günü "0 R" yerine "İşlem yok" yazar.
- Confirmations ve İşlem Tipi seans panelinin altından kendi bandına taşındı (iki sütun); seans ve gün panelleri artık dengeli.
- Session sıralaması satır içi düğmeler yerine filtre düğmesinin altında açılan menüde (telefonda başlık taşmıyordu); sıralama varsayılandan farklıyken ya da parite filtresi açıkken filtre düğmesi mavi kalır.
- Parite filtre menüsü kart alanının altına taşınca artık kesilmiyor; sayfa değişirken eski ve yeni kart sayfası bir an üst üste binmiyor.
- Verimlilik: gün, seans, parite, Confirmations ve İşlem Tipi kırılımları tek geçişte hesaplanır (`src/lib/breakdowns.ts`, testli). Strateji Lab görünümü bu kırılımları artık hiç hesaplamıyor (önceden iki görünüm de aynı hesabı yapıyordu).

## Günlük kaldırıldı, Haftalık Değerlendirme Notlar'da, takvimde hafta toplamı
- Günlük sekmesi kaldırıldı (kullanılmıyordu). Haftalık Değerlendirme Notlar'da kendi alt sekmesinde: yazılan haftalar şeridi (hızlı geçiş, odak ipucu), Excel / CSV dışa aktarma, bekleyen hafta alt menüde işaretli. Ana paneldeki "Değerlendir" hatırlatması bu bölümü açar. Kayıtlar aynı yerde (journals) duruyor; yedek ve geri yükleme değişmedi.
- Takvim: sağda Hafta sütunu (haftanın net R'si ve işlem sayısı; tıklanınca o haftanın işlemleri). Hafta sonu sütunları yalnızca o ay hafta sonu işlemi varsa görünür; telefonda 6 sütun.
- Genel Bakış alt satırı: dört panelin başlıkları aynı hizada. Long / Short kazanma oranı nötr renkte (kârlı SHORT kırmızı görünmüyor), R / işlem ayrı satırda; 0 gün gri.
- Ana Panel › Parite Başarı Analizi: hiçbir parite 5 işleme ulaşmadıysa "pozitif / negatif parite yok" yerine "Henüz 5 işlemli parite yok" ve en yakın parite (ör. XAUUSD 4/5).
- Verimlilik: Günlük parçası (~100 kB, sanal liste dahil) artık indirilmiyor; sekme ön hazırlığı bir adım kısaldı.

## Boş alan hatırlatması, kod temizliği
- Ana Panel › Boş alan hatırlatması: kurulum alanı boş işlem varsa işlem listesinin üstünde tek satır ("4 işlemde kurulum alanı boş · POI Timeframe 1 · Confirmations 4"). "Tamamla" o işlemleri listeler; detaydan düzenlenen işlem dolunca listeden düşer, silinebilir. Gizlenirse o anki işlemler için bir daha gösterilmez; yeni eksik işlem olursa yeniden görünür. Yalnızca hesap kapsamına (Prop / Hesapsız) uyar; alan adları Tanımlamalar'daki başlıkları kullanır. Alan listesi Asia Edge Lab'deki veri eksiği panosuyla ortak (`src/lib/tradeCompleteness.ts`, testli).
- Hata: işlem listesi pencerelerinde (Performans Dağılımı parite listesi, equity noktası) işlem detayında görünen "Sil" hiçbir şey yapmıyordu. Artık silme yalnızca çalıştığı yerde görünür; equity listesinde ve hatırlatma listesinde gerçekten siler.
- App.tsx 2665 → ~1520 satır:
  - Tanım listeleri, form başlıkları, payout'lar, zorunlu alanlar ve bulut ayar belgesi tek kancada (`src/hooks/useSettings.ts`). Beş listenin kopyala-yapıştır kaydetme kodu tek fonksiyon; kaydetme fonksiyonları kararlı (kimliği değişmez), aynı değer yeniden gelince (kendi yazımımızın bulut yankısı) ekran yeniden çizilmez. Art arda iki kayıt birbirinin eklediği pariteyi / session'ı ezmez.
  - Kayıt anahtarları, güvenli okuma, buluta yazım temizliği ve yedekten gelen ayarların doğrulanması `src/lib/appStorage.ts`'de (testli); ayar belgesine yazım `src/lib/cloudSettings.ts`'de.
  - Üst çubuk, ana sekmeler, bildirim ayarı, sekme paneli, tarih notu ve Veri & Yedekleme penceresi `src/components/app/` altında ayrı bileşenler.
  - İşlem kaydet / sil / yeniden adlandır fonksiyonları güncel listeyi ref'ten okur: işlem eklenince form ve listeler bu yüzden yeniden çizilmez.
- Ölü kod: kullanılmayan görsel bileşenleri (`StoredImage`, `useImageSrc`, `imageCompress`), Strateji Lab'in kaldırılan sekmelerinden kalan `strategyAnalytics` (ve yalnızca onu sınayan testler), hiç kullanılmayan dışa aktarımlar (`deleteImages`, `nyNow`, `istanbulDateKey`, `formatPct`), görünmeyen Firestore endeks uyarısı, işlevsiz durum değişkenleri ve kullanılmayan `react-virtuoso` bağımlılığı kaldırıldı.
- Doğrulama: 209 test (208 geçti, 1 önceden atlanan); TypeScript'te yeni hata yok; istemci paketi ve sunucu derlemesi temiz, ulaşılamayan kaynak dosyası yok. Gerçek uygulama tarayıcıda (Firebase taklidiyle, yerel modda) uçtan uca denendi: işlem ekle / düzenle / detay / sil, not, haftalık değerlendirme, ayar pencereleri, takvim, hatırlatma → düzenle / sil, yeni parite tanım listesine, diğer sekmeden gelen liste, yedekten yükleme (ayarlar + payout), verileri sıfırlama; hata yok.

## Notlar ve Haftalık Değerlendirme: konfor turu
- Notlar iki panelli: masaüstünde solda liste (arama, sabitlenenler üstte, en yeni satırın önizlemesi), sağda açık not; geri dönmeden nottan nota geçilir, son açılan not hatırlanır. Telefonda liste → not → geri.
- Otomatik kayıt: not ve haftalık cevaplar yazarken kendiliğinden kaydedilir ("Kaydediliyor… / Kaydedildi · 10:42"); Kaydet düğmesi yok. Geri, Esc, başka nota / haftaya / alt sekmeye geçmek ya da sayfayı kapatmak yazılanı kaybettirmez (önceden düzenlerken Geri / Esc yazılanı sessizce atıyordu).
- Okuma görünümü: tarihli satırlar ("4 Ara: …") hizalı bir günlük gibi; linkler tıklanabilir (TradingView), "- madde", "[ ] işaret kutusu" (tek dokunuşla işaretlenir ve kaydedilir), "# başlık". Metne tıklayınca o satırdan yazmaya geçilir; not düz metin olarak saklanır, eski notlar aynen kalır.
- Bugüne satır: notun altındaki satıra yazıp Enter → başına bugünün tarihi (Türkiye takvimi) eklenip nota işlenir; not yeniden eskiye sıralıysa en üste, değilse en sona (`src/lib/noteText.ts`, testli).
- Silme: onay penceresi yerine anında silinir, birkaç saniye "Geri al" çıkar (not içeriğiyle geri gelir).
- Haftalık: sorular öne alındı (telefonda özetin hemen altında, masaüstünde geniş sütun); işlem sayısına, günlere ve ALMA kuralı ihlallerine tıklayınca o işlemler listelenir (düzenle / sil). Kural yokken Kurallarım tek satır.
- Odak: geçen haftanın değerlendirmesinde yazılan odak bu hafta Ana Panel'in üstünde ince bir satırda (kapatılabilir, tıklayınca değerlendirme açılır). Değerlendirmede "Uydun mu? Uydum / Kısmen / Uymadım" tek dokunuş (isteğe bağlı; Excel / CSV'de "Haftanın odağına uyum" sütunu).
- Geçmiş haftalar: yazılan her hafta net R, işlem sayısı ve WR ile; o haftanın odağı ve uyum işareti, cevaplar alt alta. Haftaya tıklayınca değerlendirmesi açılır. Dışa aktarma (Excel / CSV) bu bölümün üstünde.
- Veri: haftalık kayda isteğe bağlı `focusKept` alanı (yes / partly / no; kayıt onarımı, yedekten yükleme ve dışa aktarma dahil). firestore.rules bu alanı doğrular; yayındaki kurallar alanı zaten kabul ettiği için kural yayını zorunlu değil (`firebase deploy --only firestore:rules` ile eşitlenebilir).
- Doğrulama: 217 test (216 geçti, 1 önceden atlanan); TypeScript'te yeni hata yok; istemci paketi ve sunucu derlemesi temiz. Tarayıcıda (Firebase taklidiyle) notlar ve haftalık için 18 adımlık yeni senaryo (otomatik kayıt, beklemeden not / hafta / sekme değiştirme, işaret kutusu, hızlı satır, geri al, sabitle, ara, odak ve uyum, gün → işlemler, geçmiş, telefon) ve önceki 21 adım: hepsi hatasız.

## Form sadeleşti: Seviye, POI Sweep Time, Target, Confirmations kalktı; Giriş Saati geldi (23 Aralık 2026)
- Kaldırılan dört alan formda, listede, filtrelerde, Tanımlamalar'da ve bütün analizlerde (Genel Bakış, Performans Dağılımı, Model Kontrolü, Kurulum Karnesi, Edge Özeti, Saat & Veri, Kural Simülatörü) yok; bunlardan türetilen POI Bölgesi de kalktı. **Veri silinmedi:** eski işlemlerdeki değerler kayıtta durur, işlem detayında, aramada ve dışa aktarımda (yalnızca değer varsa) görünür; eski işlem düzenlenip kaydedilince de aynen kalır (form yalnızca kendi alanlarını yazar). Tanım listeleri ayarlarda ve yedekte tutulur.
- Kurulum kartı iki adım: İşlem Tipi → Giriş Saati · Session. Parite kutusu değişmedi. Notlar iki sütunun altında tam genişlikte; form kısa pencerede de (1366×768) kaydırmadan sığar.
- Giriş Saati (`entryClock`, Türkiye saati "HH:mm"): boş başlar, çünkü işlem çoğunlukla kapandıktan sonra girilir ve "şimdi" yanlış saat yazardı. Session bu saatten otomatik seçilir (New York karşılığıyla; kışın 8, yazın 7 saat fark gerçek tarihten), elle değiştirilebilir. Listede olmayan session (ör. gece işlemi → Asia) adıyla gelir ve kaydedilince listeye eklenir. Asia bloğu piyasanın gün dönümünden (17:00 NY) başlar.
- Giriş saati 23 Aralık 2026 tarihli işlemden itibaren zorunlu (Tanımlamalar › Zorunlu Alanlar'dan kapatılabilir). Daha eski işlemler saatsiz diye eksik gösterilmez. Kayıtlı zorunlu alan ayarında POI Sweep Time'ın yerini Giriş Saati alır, kalkan alanlar düşer.
- Analiz: Genel Bakış'ta İşlem Tipi paneli; Performans Dağılımı'nda İşlem Tipi · Giriş Saati; Model Kontrolü soruları işlem tipi, giriş saati, session, parite; varsayılan kurulum İşlem Tipi · Session. Saatler New York (CRT ve session'lar yıl boyu aynı saatte), yanında Türkiye karşılığı. Kayıtlı eski filtreler ve kurallar okunurken düşer (gizli filtre kalmaz).
- Model Kontrolü telefonda: adlar artık kesilmiyor, hüküm adın altında.
- firestore.rules: `entryClock` biçim denetimi eklendi. Yayındaki kurallar yeni alanı zaten kabul ettiği için kural yayını gerekmez.
- Doğrulama: 264 testin hepsi geçti; TypeScript ve derleme temiz. Tarayıcıda (Firebase taklidiyle) bilgisayar ve telefon boyutunda: yeni işlem, gece işlemi, eski işlemi düzenleme, hızlı kaydı tamamlama, kopyalama, sıralama, filtre, tanımlamalar ve analiz sekmeleri.

## Tasarım turu: göz konforu, sade girdilere uygun ekranlar (23 Aralık 2026)
Genel görünüm aynı (koyu, klasik çizgi). Değişen: okunurluk, yerleşim, pencere boyutları, hareket.
- **Okunurluk:** gri tonlar yeniden ayarlandı; bilgi taşıyan her yazı zeminiyle en az 4,5:1 kontrastta, en küçük yazı 12 px. Ölçüm (1440×774, 25 ekran): eşiğin altında kalan yazı %43'ten %1'in altına indi. Parlama (glow) ve nabız efektleri kalktı; tıklanmayan kartlar üzerine gelince tepki vermez.
- **Hareket:** tek ölçü (`src/lib/motion.ts`): yalnızca belirme ve en çok 6 px kayma, en çok 0,2 saniye. Büyüme, zıplama, sırayla gelme yok; büyük alanlar yalnızca belirir. "Hareketi azalt" ayarına uyar. Sayfa genelindeki yumuşak kaydırma kalktı (sayfa değişince liste başına ulaşmıyordu).
- **Ana Panel:** İşlem Ekle (N) liste başlığında, telefonda sayfanın en üstünde. Haftanın odağı ve bekleyen değerlendirme tek şerit. Açık filtreler tek satırda yazar ("Son 3 ay · XAUUSD · 13 / 51 işlem"), tek dokunuşla kalkar; filtre her şeyi eleyince liste "henüz işlem yok" demez.
- **Filtreleme Menüsü:** seçenekler her zaman görünür, seçim anında uygulanır, kalan işlem sayısı altta yazar. Sessiona göre sıralama ve Asia Range süzgeci kalktı (artık girilmeyen alanlar).
- **İşlem formu:** giriş saati elle de yazılır (1320 → 13:20). Tarih ve saat seçici alanın altına, yer yoksa üstüne ya da yanına açılır; Escape yalnızca açık küçük pencereyi kapatır (önceden formu da kapatıyordu). Hızlı ve tam kayıt aynı genişlikte.
- **İşlem detayı:** oklar bütün işlemlerde aynı yerde. Çerçeve, listedeki grafiklerin ortanca oranından kurulur (ekran görüntüsünün boyu zamanla değişse de pencere ortada durur); görselin oranı hatırlandığı için pencere ilk kareden doğru boyda açılır (`src/lib/chartRatio.ts`, testli). Telefonda sıra: sonuç, grafik, kurulum, notlar; oklar ve düğmeler altta.
- **İndirme:** listedeki üç ayrı menü tek menü oldu (Excel / CSV / PDF; hangi kapsamda kaç işlem ineceği yazar). Raporda açık filtre de yazar. İndirilen görsellerde düğmeler ve boş not kartı görünmez.
- **Strateji Lab, Genel Bakış, Takvim, Haftalık, Notlar, Prop:** boş kalan sütunlar kapandı, aynı bilgiyi gösteren kartlar teke indi; Asia Range ve Süpürülen Uç kırılımları kalktı. Saat × Parite tablosunda seçim yok, renk 5 işlemden sonra gelir. Isı haritası net R gösterir. Alt sekmeler tek bileşen (`common/SubTabs`).
- **Az işlemle de düzgün:** iki paritede iki sütun, işlemsiz haftada boş kutular yerine tek satır ve yan yana sorular, 5 işlemden az grupta anlamsız güven aralığı yazmaz. Challenge simülatörü 30 işlemden önce oranın gerçekte olduğundan iyi görünebileceğini söyler. Takvim hücreleri yüksek ekranda büyür.
- **Telefon ve dar pencere:** kesilen adlar ve sayılar düzeltildi (360, 393, 820, 1024 px); taşma yok.
- **Hata:** otomatik session kısa adları (LON, NY) tanımıyordu; giriş saati yazılınca listedeki "LON" yerine ayrıca "London" ekleyecekti. Artık LON / London / Londra ve NY / New York aynı sayılır, listedeki ad seçilir (`src/lib/sessions.ts`, testli).
- **Hata:** işlem silinince alttaki satırın grafik önizlemesi kendiliğinden açılabiliyordu. Boş dönemde kazanma oranı "%0" yerine "—".
- **Verimlilik:** kaynak yaklaşık 2.800 satır kısaldı (yinelenen menü ve kartlar, kullanılmayan stiller). Yavaşlatılmış işlemcide açılış 1,8 → 1,4 sn (51 işlem), 2,3 → 1,8 sn (1.500 işlem); açılışta düzen kayması yok.
- Veri biçimi değişmedi; eski kayıtlar, yedekler ve kayıtlı ayarlar aynen okunur.
- **Yedek:** üç yeni alan yedeğe girer, geri yüklenince grafikler yeniden hesaplanmaz.
- Doğrulama: 276 testin hepsi geçti; TypeScript ve derleme temiz. Tarayıcıda (Firebase taklidiyle) 1920, 1440, 1366, 1024, 820, 393 ve 360 px genişlikte bütün sekmeler ve pencereler; ekleme, düzenleme, silme ve geri alma, filtre, indirme, not, payout, şifre kapısı ve hata ekranları.

## Ferah arayüz, yalnızca işe yarayan metrikler (23 Aralık 2026)
Kutu içindeki yazılar kutusuna göre büyüktü. Yazı bir kademe küçüldü, kutuların iç boşluğu büyüdü, kutu içinde kutu kalktı.
- **Ölçüm** (1920×1120, bütün ekranlar): içindeki yazıya göre dar kalan kutu %61'den %18'e indi; kalanların çoğu büyük rakamlı başlık kartları. Diğer genişliklerde (360–1440) oran %16–19. Kontrastı 4,5:1'in altında kalan yazı 1.481 metinde 6; taşan metin yok.
- **Görünüm:** büyük harfli başlıklar normal yazıya döndü, ağırlıklar hafifledi, rozetler düz yazı oldu, kartlar yerine ince ayraç var. Renkler: sakin koyu zemin, yumuşak yeşil ve mercan, tek dolu mavi düğme ("İşlem ekle", "İşlemi kaydet").
- **Detaylı Analiz iki görünüm:** *Performans* (R eğrisi, işlem başı ve %95 aralığı, kazanma oranı ve başabaş oranı, ortalama kazanç ve kayıp, kazanç / kayıp, en derin düşüş; işlem tipi, yön, session, parite ve giriş saati kırılımları) ve *Takvim*.
- **Projeden tamamen kaldırılan:** Strateji Lab (Model Kontrolü, Kurulum Karnesi, Edge Özeti, Tesadüf testi, Saat & Veri, Kural Simülatörü), ısı haritası, USD yönü, günün işlem sırası, kayan beklenti, dönem karşılaştırması, recovery factor, düşüşten toparlanma, gün performansı, sonuç dağılımı, en verimli / verimsiz parite, son 20 işlem eğilimi, haftalıktaki kural ve kurulum tabloları, gün / saat / sıra filtreleri, Excel'deki Edge Raporu. Hesapları, testleri ve stilleri de silindi. **İşlem verisi silinmedi.**
- **İşlem formu:** kartlar yerine düz bölümler. Sonuç, sürüklenen bir cetvelle (−1R … +6R) ya da yazarak girilir; durum R'nin işaretinden gelir. Eksik alanların hepsi tek seferde formun altında yazar, doldukça kalkar (önceden her Kaydet'te bir tanesi, köşedeki bildirimde). Yarım kalan form dışarıya kazara tıklayınca kapanmaz. Telefonda alttan açılan pencere. 1366×660'ta kaydırmadan sığar.
- **Kaydetme anı:** Net R yeni değere sayar, eğri uzar, yeni satır bir kez parlar. Telefonda bildirim üst çubuğun altında: yeni satırı ve alt çubuğu örtmez.
- **Hareket:** seçim işaretleri kayarak yer değiştirir, pencereler 0,26 saniyede yükselir, menüler 0,18 saniyede açılır. "Hareketi azalt" ayarına uyar.
- **Hata:** grafik önizlemesi, fare kıpırdamadan altına kayan satırda (kaydetme, silme, pencere kapanması) kendiliğinden açılıyordu; artık fare o satırda hareket edince açılır.
- **Hata:** "Uygulama olarak yükle" telefonda hiç görünmüyordu (tarayıcının izni menü açılmadan önce geliyordu). İzin sayfa açılırken yakalanır; düğme Ayarlar menüsünde.
- **Hata:** Google girişinde aynı sorun hem tarayıcı uyarısı hem bildirimle geliyordu; yalnızca bildirim kaldı. Bildirim metinleri kısaldı, teknik terimler çıktı.
- **Verimlilik:** kaynak yaklaşık 8.900 satır kısaldı (testlerle 10.500). İlk indirme 2.339 → 2.058 KB. İşlemci 4 kat yavaşken açılış 1,69 → 1,30 sn (telefon, 12 işlem), 1,62 → 1,26 sn (masaüstü, 51 işlem), 1,76 → 1,66 sn (telefon, 1.500 işlem).
- Veri biçimi değişmedi; eski kayıtlar, yedekler ve kayıtlı ayarlar aynen okunur. Eski varsayılan form başlıkları yeni yazıma kendiliğinden geçer, elle verilen adlar kalır.
- Doğrulama: 194 testin hepsi geçti (kaldırılan özelliklerin testleri de kalktı); TypeScript ve derleme temiz. Tarayıcıda (Firebase taklidiyle) 49 masaüstü ve 44 telefon adımı; işlem detayı 8 pencere boyunda; indirilen görseller, PDF, boş ekranlar, şifre kapısı ve hata ekranları.

## Bulut bağlantısı ilk açılışta reddedilirse kendini toparlar (23 Aralık 2026)
- **Hata:** site uzun aradan sonra ilk kez açılınca sunucu dört bulut dinleyicisini de reddetti (canlıda bir kez görüldü, sayfa yenilenince düzeldi; büyük olasılıkla oturum tazelenmeden kuruldukları için). Ekranda "Bulut erişimi reddedildi" uyarısı çıkıyor ve sayfa yenilenene kadar başka cihazda eklenen işlemler gelmiyordu (kayıt kaybı yok).
- Artık oturum tazelenir ve dinleyici 0,8 / 3 / 10 saniye sonra yeniden kurulur; uyarı yalnızca hepsi reddedilirse çıkar (`src/lib/cloudWatch.ts`, testli). Başka türden hatalar eskisi gibi hemen bildirilir.
- Doğrulama: 200 testin hepsi geçti. Oturum açık test kurulumunda (bellekte sahte bulut) ilk dört dinleyici reddedilince önceki sürüm başka cihazdaki işlemi hiç göstermedi, yeni sürüm 1 saniye içinde uyarısız gösterdi.

## Başlıklar, İşlem Raporu, kararlılık (23 Aralık 2026)
- **Yazım:** başlıklar, pencere adları, sekmeler, menüler, düğmeler, alan adları, sütunlar, metrik ve seçenek adları her kelimesi büyük harfle başlar (İşlem Ekle, İşlem Raporu, Kazanma Oranı). Bağlaçlar küçük; cümleler ve bildirimler normal yazılır. Alan adları ve dışa aktarma sütunları testle korunur.
- **İşlem Raporu:** rakamların genişliği eşit değildi (DM Sans'ta "1", "0"ın yarısı kadar), tarihler ve R değerleri satırdan satıra kayıyordu. Sütunlar için eşit genişlikte rakam taşıyan 2 KB'lık ek yazı tipi eklendi (`src/assets/fonts`, üretici: `scripts/rakam_yazi_tipi.py`); listeler ve tablolar da kullanır. Raporda başlık, özet ve tablo aynı çizgilerden başlar; giriş saati ile session tek sütunda; telefonda kesilen sütunlar parite adının altında. PDF dikey A4: 12 işlem tek sayfa. Pencere, görsel ve PDF aynı bileşen.
- **Listede tarih:** gün adı ve gün toplamı her satırda aynı hizada. Yıl yalnızca yaklaşık bir yıldan eski işlemde yazar (Ocak'ta Aralık işlemleri yılsız kalır).
- **Hata (kayıp):** oturum bayatken kaydedilen yeni işlem bulut reddedince listeden siliniyor, geri alınan silme de kayboluyordu. Artık oturum tazelenip yazım yeniden denenir; yine reddedilirse kayıt cihazda kalır ve site yeniden açılınca gönderilir (çıkış yapılsa bile). Aynı hata için üç bildirim yerine tek bildirim, kaydın ne olduğunu yazar (`src/lib/cloudWrite.ts`, `cloudRecords.ts`, testli).
- **Hata (geri gelen kayıt):** bir cihazda silinen işlem, o sırada kapalı olan diğer cihaz açılınca buluta geri yükleniyordu. Buluta ulaştığı bilinen kayıtların kimliği cihazda tutulur (`src/lib/syncedIds.ts`); bulutta artık olmayan kayıt silinmiş sayılır, hiç gönderilmemiş olan yüklenir.
- **Hata (çökme):** telefonda R eğrisinin son noktasından açılan işlem silinince Detaylı Analiz açılmıyordu.
- **Hata (Escape):** üst üste pencerelerde tek basış birden çok pencereyi kapatabiliyordu (Tanımlamalar'da silme onayı pencereyi de kapatıyordu). Bütün pencere, menü ve düzenlemeler tek düzende: her basış yalnızca en üsttekini kapatır.
- **Yeni sürüm kendiliğinden gelir:** açık sayfa eski kodla kalıyor, yenilik ancak ikinci açılışta görünüyordu. Sayfaya dokunulmadıysa hemen, dokunulduysa sekmeden ayrılınca yenilenir; açık pencere ya da form varken yenilenmez (`src/lib/appUpdate.ts`).
- **Yedek:** zorunlu alan ayarı da yedeğe girer. Yönü, paritesi ya da tarihi olmayan kayda değer uydurulmaz (önceden yönsüz kayıt Long, küçük harfli "short" da Long okunuyordu); atlanan sayısı bildirilir. Yalnızca gün yazan tarih bir önceki güne kaymaz. İnternet yokken yükleme sessizce beklemez, söyler.
- **Hafta:** "Bu Hafta" Türkiye'de Pazartesi 00:00'da değişir (önceden New York saatiyle sabah 08:00'de). Dışa aktarmada not ve dosya saatleri Türkiye saatiyle.
- **Küçükler:** tanım adı değişince açık filtre de yeni adla sürer; tanımları sürükleyerek sıralarken her adım değil, bırakınca bir kez kaydedilir; bozuk filtre kaydı açılışı etkilemez; rapor aralığı Türkçe tarihle yazar; kullanılmayan hata süzgeci kaldırıldı.
- Veri biçimi değişmedi; eski kayıtlar ve yedekler aynen okunur.

## Giriş saati New York, üç session, Demo, indirilen görseller (23 Aralık 2026)
- **Giriş Saati:** New York saatiyle girilir (grafikteki saat), yaz / kış ayarı gerekmez. Türkiye saati ve "NY" yazısı kalktı. Yeni alan `entryNy`; Türkiye saatiyle yazılmış kayıtlar (`entryClock`) o günün New York saatine kendiliğinden çevrilir, buluttaki belge bir kez yeni biçimiyle yazılır. Eski yedekler de çevrilir.
- **Session sabit:** ASIA (17:00–01:00), LON (01:00–06:00), NY (06:00–17:00). Saat seçilince session kendiliğinden gelir; ara saatler en yakın session'a yazılır. Kullanıcı başkasına dokunursa o kalır, saat değişince yeniden otomatiğe döner. Eski adlar (London, NY AM, Asia …) kayıtlarda, filtrede ve yedekte çevrilir. Tanımlamalar'daki Session listesi kalktı; alanın adı "Alan Adları"nda.
- **İşlem günü piyasa günüdür:** New York 17:00'de değişir. "Bugün", bu hafta ve bu ay buna göre; aynı günün işlemleri ASIA → LON → NY sırasıyla dizilir. Hafta sonu girilen yeni işlem Cuma gününden başlar.
- **Saat ile session ayrı:** listede ve raporda iki ayrı sütun, detay başlığında yalnızca tarih ve saat. Raporda Giriş Saati sütunu yalnızca saati olan işlem varsa görünür.
- **Hesapsız → Demo.** Seçenekler Prop ve Demo; veri biçimi aynı.
- **Araç ipuçları kaldırıldı** (fareyle beklenince çıkan gri kutular). Düğmelerin ekran okuyucu adları, eğrideki nokta kartı ve satırdaki grafik önizlemesi duruyor.
- **Yazım:** tek cümlelik kısa yazılar, sayılar ve bildirimler de her kelimesi büyük harfle ("Aynı Gün 2 İşlem, Toplam +7R", "Takvim İndirildi"). İki ve daha çok cümleli açıklamalar normal yazılır.
- **İndirilen görseller:** takvim ve işlem detayı görseli ekrandaki pencereden alınıyordu; başlık ve toplam kayıyor, telefondan dar ve düşük çözünürlüklü iniyordu. Artık ekran dışında, sabit genişlikte kendi sayfasından alınır (`src/lib/sheetImage.tsx`): telefon ve bilgisayardan aynı görsel iner, indirirken pencere kıpırdamaz. Grafik görsele gömülür; kendi adresinden alınamazsa sunucumuzdan geçer, o da olmazsa grafiksiz iner ve söyler. Boş ayda takvim indirme kapalı.
- **Takvim:** ekran ve görsel aynı hesabı kullanır (`src/lib/calendarMonth.ts`); açık gün ya da hafta listesi düzenleme ve silmeyle birlikte güncellenir, oradan işlem silinebilir.
- **Telefon:** Tanımlamalar'ın dört sekmesi yan yana sığar; haftalık özette ve raporda bölünen satırlar düzeldi.
- `firestore.rules`: `entryNy` biçim denetimi. Yayındaki kurallar yeni alanı zaten kabul ettiği için kural yayını gerekmez.
- Doğrulama: 220 testin hepsi geçti; TypeScript ve derleme temiz. Tarayıcıda (Firebase taklidiyle) 68 masaüstü ve 51 telefon adımı; bütün indirme düğmeleri iki boyutta, detay görselinin 7 hali; eski kayıtların cihazda ve sahte bulutta dönüşümü (ikinci açılışta yazım yok); bulut yazımının reddi, yedek al / geri yükle, iki sekme, 20 rastgele kullanım turu.

## Konfor: tek hareket düzeni, tek dokunuşlu haftalık, telefon ve uygulama, Excel (23 Aralık 2026)
- **Gün Türkiye'ye, saat New York'a göre.** Tarih seçimi, "bugün", hafta, ay ve takvim Türkiye takvimiyle; yalnızca Giriş Saati ve session New York saatiyle (`src/lib/tradingTime.ts`). Veri biçimi değişmedi.
- **İşlem formu:** sonuç kutusunda değer ortada. Alan adlarının yanındaki mavi noktalar kalktı; eksik alan yalnızca kaydederken söylenir. Bütün alanlar tek ızgarada: kenarlar iki boyutta da alt alta.
- **Haftalık değerlendirme tek soru:** "Hepsi Planına Uygun muydu?" Evet biter; Hayır'da uymayan işlemlere dokunulur. Ana Panel'de sorulur (hafta sonu bu hafta, hafta içi cevaplanmamış geçen hafta), yazı yazmak gerekmez. Cevap işlemin kendisinde durur (`onPlan`); "Plana Uyan / Uymayan" özeti ve hafta listesi buradan hesaplanır. Üç yazılı soru ve haftanın odağı kalktı; eski yazılar silinmedi, kendi haftasında okunur.
- **Payout:** tek dokunuşla silinir, altta "Geri Al" çubuğu çıkar. Silinen işlem, not ve tanım da aynı çubukla geri alınır (`src/lib/undo.ts`).
- **Hareket:** hareket kitaplığı kaldırıldı; bütün geçişler tek düzende, tarayıcının kendi hareketiyle (`index.css` "HAREKET", `hooks/usePaneMotion`, `components/ui`). Pencere, menü, sekme, hafta ve ay geçişleri aynı süre ve eğride; liste satırları silinince komşular zıplamadan kapanır. "Hareketi azalt" ayarına uyar.
- **Telefon:** pencereler alttan açılır ve aşağı çekilince kapanır; geri tuşu en üstteki pencereyi kapatır; takvimde, haftada ve işlemler arasında parmakla geçilir; grafik iki parmakla büyür. Sekme değişince ekranın genişleyip üst ve alt çubuğu oynatması düzeldi.
- **Uygulama olarak kurulu hali:** simgeye uzun basınca İşlem Ekle / Detaylı Analiz / Notlar; TradingView'da "Paylaş" ile grafik linki yeni işlem formuna gelir (`src/lib/launch.ts`). **Hata:** `public/` içindeki bütün PNG ve ICO simgeleri eskiden beri bozuktu (metin olarak kaydedilmiş). Sitedeki işaretle aynı görünümde yeniden üretildi (`scripts/simgeler.py`), `.gitattributes` ve test bozulmayı engeller.
- **Hata (telefonda giriş):** Google girişi telefonda yönlendirmeyle yapılıyordu; güncel tarayıcılar bu yolda oturumu siteye geri vermiyor. Artık telefonda da açılır pencere kullanılır. Hesap fotoğrafı yüklenemezse adın baş harfleri görünür.
- **Excel yeniden yazıldı** (`src/lib/workbook.ts`, `xlsx` kitaplığı kalktı): sabit başlık satırı, gerçek tarih ve sayı biçimleri, hizalı ondalıklar, tıklanan linkler, süzgeç, A4'e sığan yazdırma. CSV ve PDF aynı sütunları kullanır. Notlar tek sayfada, dosya adları Türkçe ve tarihli.
- **Hizalar:** kart iç boşluğu, sütun kenarları ve yazı çizgileri tek ölçüden (`--card-x`, `--card-y`, `--page-gap`). Form, detay, takvim, rapor, notlar, tanımlamalar, simülatör ve filtre aynı kenarlardan başlar.
- **Hata:** detay penceresi açıkken değişen işlemin eski hali kalıyordu; Escape bazı durumlarda alttaki pencereyi kapatıyordu; hızlı kayıt geçişi formu değil çubuğu canlandırıyordu; her sekme değişiminde iç geçişler yeniden oynuyordu; Excel özetinde başlık Türkçe karaktersizdi.
- **Verimlilik:** bütün kod 1.920 → 1.373 KB, uygulamanın ilk indirmesi 2.062 → 1.490 KB. İşlemci 4 kat yavaşken form 55–65 ms'de açılır, kaydırma kare atlamaz.
- `firestore.rules`: `onPlan` biçim denetimi. Yayındaki kurallar yeni alanı zaten kabul ettiği için kural yayını gerekmez.
- Doğrulama: 230 testin hepsi geçti; TypeScript ve derleme temiz. Tarayıcıda (Firebase taklidiyle) 69 masaüstü ve 52 telefon adımı, 29 telefon hareketi, 17 kurulu / çevrimdışı adımı, 13 giriş adımı, bütün indirmeler iki boyutta, sahte bulutta 10 yazım durumu, eski sürümden yeniye geçiş, 42 rastgele kullanım turu. Gerçek telefonda ve gerçek Google hesabıyla denenmedi.

## Görüntü, hesap ve hareket denetimi; raporda giriş saati (23 Aralık 2026)
- **Hata (görüntü):** İşlem Ekle penceresinde boş bir yere basınca pencerenin gölgesi kayboluyordu (odak kuralı gölgeyi de siliyordu; tıklanan mavi düğmelerin gölgesi de gidiyordu). Boşluğa çift tıklamak ya da fareyi sürüklemek başlıkları maviye boyuyordu: artık yalnızca yazı alanları, notlar ve eski cevaplar seçilir. Üst çubuk opak; %125 ve %150 ekran ölçeğinde çubukla karartma arasında aydınlık çizgi kalmaz.
- **İşlem Raporu (pencere, görsel, PDF):** Session sütununun yerinde Giriş Saati. Saati girilmemiş eski işlemde "—". Özeti Performans ve Excel ile aynı hesaptan gelir.
- **Hesaplar tek yerden:** bütün ekranlar, rapor ve Excel aynı yuvarlamayı (`roundTo`: yarım sıfırdan uzağa; eskiden 1.005 → 1.00, −0.125 → −0.12 olabiliyordu), aynı toplamı (`netROf`: kayan nokta artığı yok) ve aynı rengi (`rTone`: "0R" yeşil ya da kırmızı görünmez) kullanır. En derin düşüş, liste hangi sırayla gelirse gelsin giriş sırasıyla hesaplanır.
- **Challenge simülatörü:** seçili riskin kutusundaki oran üstteki büyük oranla aynı (farklı deneme sayısı yüzünden 1–2 puan ayrılıyordu); yan yana riskler aynı gün dizileriyle denenir.
- **Sıra:** aynı saate girilmiş işlemler her listede aynı sırada durur; buluttan yeni veri gelince satırlar yer değiştirmez. Notta tarihli satır yıl dönümünde de doğru uca eklenir.
- **Takvim:** yalnızca hafta sonu günü taşıyan ilk hafta boş satır olarak çizilmez (ör. Ağustos 2026). Tarih seçici her ay aynı boyda, ay değiştirirken oklar yerinden oynamaz.
- **Hareket:** Hızlı Kayıt'ta fazla satırlar yerinde kapanır (pencere esneyip içerik sönmüyor). Detay kapanırken grafik önce kararmıyor. R eğrisinde çizgi, dolgu ve uç nokta birlikte açılır; işlem silinince eğri baştan çizilmez. Seçim zemini öğeyle birebir aynı yerde (0.2–0.75 px kayıktı). Grafik yükleniyor işareti yalnızca bekleme uzarsa görünür.
- **Telefon:** eğrideki nokta kartı küçüldü, ekrandan taşmaz ve noktanın üstünü örtmez; Başabaş işaretinin adı yazar.
- **Hızlı Kayıt** işareti yalnızca kurulumda gerçekten boş alan kaldıysa konur.
- Aynı yardımcının dokuz kopyası, kullanılmayan işlevler ve eskimiş açıklamalar temizlendi. Veri biçimi değişmedi.
- Doğrulama: 234 testin hepsi geçti; TypeScript ve derleme temiz. Rastgele işlemlerle dolu 26 günlükte ekrandaki 4.500, Excel / CSV / rapordaki 950 sayı ayrı yazılmış bir hesapla karşılaştırıldı, fark yok; simülatör ayrı yazılmış bir benzetimle aynı. Geçişler kare kare görüntülendi. Tarayıcıda (Firebase taklidiyle) 69 masaüstü ve 52 telefon adımı, 29 telefon hareketi, 17 kurulu / çevrimdışı adımı, bütün indirmeler iki boyutta, bulut yazım durumları, canlıdaki sürümden yeniye geçiş, 24 rastgele kullanım turu.

## Başlangıç tarihi, Breakeven, ortalı sütunlar, güncel paketler (23 Aralık 2026)
- **Başlangıç Tarihi** (ayarlar > Filtrele): istatistikler seçilen günden başlar. Ana Panel özeti, Performans, Challenge simülatörü, Plana Uyan / Uymayan karşılaştırması, işlem detayındaki ortalama, raporun ve Excel'in özeti aynı kuralı kullanır (`src/lib/statsStart.ts`). Liste, takvim ve haftalar bütün işlemleri göstermeye devam eder; listede ve raporda "İstatistikler … Başlar" ayracı durur. Özetin yanındaki "… Beri" yazısı pencereyi açar. Filtrelerin "Temizle" düğmesi başlangıca dokunmaz, yanındaki ✕ kaldırır. Ayar cihazda, bulutta (`settings.statsStart`) ve yedekte tutulur; kural yayını gerekmez.
- **Breakeven:** "Başabaş" sözcüğü bütün ekranlarda, raporda, Excel ve CSV'de Breakeven oldu.
- **Liste ve rapor:** Giriş Saati ve Session değerleri başlıklarının tam ortasında (fark 0 px). Sıralama oku yazının dışında durur, başlığı kaydırmaz.
- **Kaydedince pencere beklemeden kapanır:** arkadaki sayfa, pencere açıkken ve kapanırken ikinci bir çizimle güncellenir; kaydırma kilidi kapanış bitince açılır. 6 kat yavaş işlemcide hareketin başlaması 370–565 → 180–225 ms. Filtrede dokunulan seçenek de hemen işaretlenir.
- **Paketler güncel:** React 19.3, Firebase 12.19, Tailwind 4.3.5, Vite 6.4.6, Express 4.22 ve diğerleri. Kalan güvenlik uyarıları siteye girmeyen parçalarda (Firebase'in Node kısmı, derleme aracı).
- **Açılış:** kayıtlar iki kez okunup iki kez çiziliyordu, tek sefere indi. Güncel kayıt cihaza boşuna yeniden yazılmaz; eski biçimli kayıt bir kez yeni biçimiyle yazılır.
- **Simülatör:** aynı sonuçları 2,5–3 kat hızlı hesaplar; yalnızca risk değişince altı kutu yeniden hesaplanmaz.
- **Yedek ve kayıt denetimi:** yönü ya da tarihi olmayan kayıt da sorununun adıyla görünür ("Yön Eksik", "Tarih Eksik"; önceden genel bir uyarıydı).
- **Sunucu:** grafik linki çözerken iç ağ adreslerinin IPv6 içine gizlenmiş yazımları da engellenir; indirilen sayfa 4 MB, görsel 12 MB ile sınırlı. Hata yazıları Türkçe.
- **Kod:** sıkı tip denetimi açıldı (`strict`). Aynı işi yapan kopyalar tek yere toplandı (yedekten birleştirme, toplu bulut yazımı, ay ve gün adları, R okuma). Kullanılmayan stiller ve kökteki eski araç dosyaları silindi. İşlem verisinin biçimi değişmedi.
- Doğrulama: 241 testin hepsi geçti; TypeScript ve derleme temiz. Ekrandaki, Excel, CSV ve rapordaki sayılar ayrı yazılmış bir hesapla karşılaştırıldı (başlangıç tarihi seçili ve seçili değilken), fark yok. Başlangıç tarihi: iki cihaz, çıkış, hesap değişimi, bulut reddi, iki sekme, yedek ve sıfırlama. Tarayıcıda (Firebase taklidiyle) bütün etkileşim adımları iki boyutta, kurulu ve çevrimdışı kullanım, indirmeler, canlıdaki sürümden yeniye geçiş, 20 rastgele kullanım turu. Gerçek telefonda ve gerçek Google hesabıyla denenmedi.

## Kendi grafiği, Görüntüden Kayıt, fiyattan çıkan analizler (25 Aralık 2026)
- **İşlemin grafiği kendiliğinden çizilir.** Giriş saati olan her işlemin 5M mumları alınır ve işlemle birlikte saklanır; link gerekmez. TradingView'ın açık kaynak motoru (Lightweight Charts, sol alttaki işaret lisans gereği durur), kendi grafik teması ve 3M indikatörünün on seviyesi aynı kurallarla: Asia kutusu, CRT, önceki gün / hafta / ay, giriş anındaki Sweep kartı, 4H FVG, SMT, pozisyon, EMA 50 ve 200 (`components/tradeDetail/TradeChart`, `chartDrawing`). Mumların arasında boşluk yoktur. 5M / 15M, kaydırma, yakınlaştırma, tam ekran. Kendi TradingView görseli olan işlemde önce o görünür, tek dokunuşla fiyat grafiğine geçilir. İndirilen işlem görselinde de vardır.
- **Fiyat sunucuda hesaplanır** (`POST /api/market`, `src/lib/market`): kaynak Yahoo Finance'in herkese açık grafik ucu, hesap ve anahtar istemez; yalnızca tanımlı pariteler sorulabilir. Mumlar vadeliden gelir (spot kaynağın basamakları boşluk bırakıyordu) ve spota indirilir: dövizde spotla kıyaslanarak, altın / gümüş / endekste taşıma maliyetiyle; sözleşme değişiminin mum ortasındaki atlaması ayıklanır. Kaynak 5M mumları 60 gün tutar.
- **Giriş Sebebi** elle seçilmez: girişten önce, süpürmeden sonra 4H FVG'ye değildiyse "4H FVG"; değilmediyse ve eşi (DXY, ardından GBPUSD / EURUSD; altında gümüş) seviyeyi almadıysa "SMT Sweep". Yanlışsa işlem detayında tek dokunuşla değişir. Fiyatı olmayan eski işlemde Seviye ve Confirmations'tan okunur.
- **Görüntüden Kayıt:** MT5'in Geçmiş ekranı, Atlas'ın Trade History ve The5ers'ın Trades tablosu okunur; görüntü cihazdan çıkmaz (`lib/shotReader`, tesseract.js). Yeni İşlem'deki "Görüntüden", bilgisayarda sayfanın her yerinde Ctrl+V ya da sürükleyip bırakma, telefonda "Paylaş" menüsü (`public/paylas.js`). Birden çok görüntü birlikte verilebilir. Yön, saat, session, sonuç ve fiyatlar gelir; rakamlar kâr / zararla sınanır, tutmayan satır işaretlenir, okunamayan pozisyon sayılır ve yazılır. Kayıtlı işlem yeniden eklenmez; giriş saati ya da fiyatı eksikse tamamlanır. İki hesapta açılan (ya da parça parça girilen) aynı işlem tek satırdır.
- **Parite adları** (`lib/market/names`): aracı kurumların aynı araca verdiği adlar tek araç sayılır ("US100.cash", "USTEC", "NAS100.i" → NAS100; "US500", "SP500" → SPX500; "GOLD" → XAUUSD). Grafik, SMT, görüntüden kayıt ve elle kayıt aynı adı kullanır; araç journal'da tanımlı pariteler arasındaki adıyla durur, iki adla iki kez eklenmez.
- **Eski kayıtları tamamlama:** Detaylı Analiz'deki "Görüntü Seç" ile açılınca önce tamamlanacak kayıtlar gelir, yeni işlemler kendiliğinden seçilmez. Saati yazılmamış kayıt aynı günün, aynı yönün, kazancı ya da kaybı tutan işlemiyle eşleşir; ekrandaki R kayıttakinden farklıysa satırda yazar. Stop yazmayan tabloda zarar eden satıra -1R önerilir, kazanç elle yazılır.
- **Detaylı Analiz:** Yön Okuması (12 saat sonra fiyat işlemin yönünde miydi, aynı günlerde rastgele girişin oranıyla; stop olanlarda yön mü yanlıştı giriş mi erkendi, rastgele girip aynı uzaklıkta stop olanların oranıyla), Hedef Testi (aynı girişler ve stoplar, sabit 1R–3R hedefle), Giriş Sebebi kırılımı.
- **Veri:** işlemde üç yeni alan (`fill`, `market`, `reason`). Yayındaki kurallar bilinmeyen alanı kabul ettiği için kural yayını gerekmez. Giriş saati, günü, paritesi ya da yönü değiştirilen işlemde platform fiyatları düşer ve grafik yeniden hesaplanır.
- **Düzeltme, "Grafik Hazırlanıyor"da kalma:** fiyat kaydı, giriş yapılmış olmasını ve buluttan onay gelmesini bekliyordu; oturum kapalıyken ya da bulut yanıt vermezken hiç hazırlanmıyordu. Artık ikisini de beklemez: kayıt cihazda durur, bulut görüntüsü gelince eklenir (`missingInCloud`). Açılan işlem sıranın başına geçer; fiyat gelmezse nedeni ve "Yeniden Dene" görünür. Giriş yapılmadan tamamlanan saat ve fiyatlar da ilk girişte korunur. Gerçek Firebase kütüphaneleriyle, girişli (bulut kapalı) ve girişsiz denendi: önceki sürümde grafik hiç gelmiyordu, şimdi 1–2 saniyede geliyor.
- **Düzeltme, kaybolan oturum:** `getAuth` + `setPersistence` oturumu her açılışta iki depo arasında taşıyordu; sayfa o sırada yenilenirse (yeni sürüm gelince olur) oturum siliniyordu: denemede 12'de 4. Oturum artık yalnızca localStorage'da durur (24'te 0). Kendiliğinden kapanan oturum açılışta söylenir.
- **Paylaş menüsü** artık POST ile gelir (görüntü taşıyabilsin); açık uygulama paylaşılan adrese geçer.
- **Yedek:** üç yeni alan yedeğe girer, geri yüklenince grafikler yeniden hesaplanmaz.
- Doğrulama: 280 testin hepsi geçti; TypeScript ve derleme temiz. Üretilen mumlar TradingView mumlarıyla karşılaştırıldı (EURUSD, 227 adet 5M): ortanca fark 0.4–0.5 pip. Okuyucu 99 satırlık gerçek ekran görüntülerinde 97 doğru, 2 "okunamadı", sessiz hata yok. Paylaşım yolu derlenmiş uygulamada ve gerçek servis çalışanıyla denendi; gerçek telefonda denenmedi.

## Kural Kontrolü, Masada Kalan R, Daily ve Weekly FVG, her platformun tablosu (25 Aralık 2026)
- **Grafikte üç bölge:** 4H'nin yanında Daily ve Weekly FVG de hesaplanır (iki yıllık 1 saatlik mumlardan, işlem günü 17:00 NY). İşlem yönündeki, dönüşün ucunun ulaştığı ve teması yeni olan bölgeler çizilir; Giriş Sebebi 4H, Daily, Weekly FVG ya da SMT Sweep olur. Sağ üstteki High / Low tablosu kalktı. İki yıllık geçmiş tek istekte alınır, sunucuda bir gün saklanır.
- **Önizleme:** listede satırın üstüne gelince kendiliğinden çizilen grafik de açılır (~50 ms'de çizilir, saklanır). Kendi TradingView görseli olan işlemde önce o; görsel açılmazsa fiyat grafiği.
- **Kural Kontrolü** (`lib/market/model`, `steps`): süpürülen seviye ve karşı ucunun durup durmadığı, giriş sebebi, ucu yapan hareketin son dibini / tepesini fitiliyle aşan 5M gövde kapanışı. İşlem penceresinde üç satır; Continuation işleminde süpürme aranmaz. Haftalıktaki "Planına Uygun muydu?" sorusu 24 Aralık 2026'dan sonraki işlemlerde bundan cevaplanır, eksik adım yazar; elle verilen cevap önce gelir. Yalnızca fiyatı bulunamayan işlem sorulur.
- **Masada Kalan R:** erken kapama (hedefe kadar tutulsaydı) ve erken giriş (5M onayı beklenseydi). Kaçırılan ve kazandıran yan yana durur; yalnızca birini saymak yanıltırdı. Hedef, süpürülen seviyenin alınmamış karşı ucu, en az 2R. Pencerede işlem başına, Detaylı Analiz'de toplam; sayıya dokununca o işlemler açılır.
- **Edge Nereden Geliyor:** işlem başı R üçe ayrılır: piyasanın gidişi (aynı günlerde, aynı yöne rastgele giriş), seçilen an, çıkışlar. **Hedef Testi**'nde her hedefin rastgele karşılığı, **Yön ve Stop**'ta kazananların stopa ne kadar yaklaştığı da var.
- **Görüntüden Kayıt her platformla:** tanınmayan tabloda sütunların sırası ve saatin dilimi bilinmez; satırlar sunucuda gerçek mumlarla eşlenir (`POST /api/market/match`, `lib/market/match`, `lib/shotTable`). Doğru dilimde her işlemin girişi açıldığı dakikanın, çıkışı kapandığı dakikanın mumundadır. Birden çok dilim uyarsa satır "Kontrol Et" olarak işaretlenir ya da alınmaz. Sunucuya yalnızca parite, saat ve fiyat gider, görüntü gitmez.
- **Ekranlar:** işlem penceresinin sol sütunu yeniden kuruldu (girdiler üç sütun, Kural Kontrolü, Masada Kalan R); indirilen işlem görseli aynı düzende. Listede, raporda ve PDF'te Giriş Sebebi sütunu, filtrede Giriş Sebebi. Excel ve CSV'ye fiyattan bulunanlar eklendi (Sweep, 5M Onay, Plana Uygun, fiyatlar, Masada Kalan). Sütunlar tablonun kendi genişliğine göre gizlenir.
- **Düzeltme, uydurma iğne:** vadelinin akışı birkaç dakika koptuğunda kaynak dönen ilk mumu önceki günün uzlaşma fiyatıyla açıyordu (60 günde altında 2, euroda 2 mum; 60 dolara varan fitil). Grafikte dev bir iğne çiziyor, işlemi hiç değmediği stopa değmiş sayıyordu. Bu mumlar ayıklanır (`withoutStrays`); kopukluk olmadan gelen ani hareketin fitili gerçektir, olduğu gibi kalır.
- **Veri:** işlemin fiyat kaydı üçüncü sürüme geçti; eski kayıt okunur, fiyatı hâlâ alınabilen işlemler arka planda yeniden hesaplanır. Yeni alan yok, kural yayını gerekmez.
- Doğrulama: 311 testin hepsi geçti; TypeScript ve derleme temiz. Tablo okuma yedi platform biçiminde (cTrader, DXtrade, Match-Trader, TradeLocker, MT5 masaüstü ve iki panel) uydurma işlemlerle uçtan uca denendi: 252 satırın hepsi doğru. Tanınan üç ekranın okunuşu değişmedi. İşlem penceresi on ekran boyunda, tablolar on genişlikte ölçüldü. Gerçek platform ekranlarında ve gerçek telefonda denenmedi.

## Çıkış Testi, işlemin Devamı, Geç Giriş, tek giriş sebebi, İşlem Geçmişi (25 Aralık 2026)
- **Fiyat daha uzun saklanır:** işlemin 5M mumları girişten iki işlem günü sonrasına uzar (önceden çoğu işlemde çıkıştan üç saat sonrası). Kaynak 5M'yi 60 günde siler; sonradan denenecek bir çıkış kuralı artık sunucuya sormadan, bütün eski işlemlerde oynatılabilir (`pathOf`, `lib/market/insights`). Kayıt ~2.7 → ~4.5 KB.
- **Çıkış Testi** (Hedef Testi'nin yerine): stopun kuralı seçilir (Stop Yerinde, 1R'de Breakeven, 1R'de Yarısını Kapat), satırlar hedeflerdir; stratejinin asıl hedefi olan Karşı Uç da satırdır. Kuralın kurtardığı ve götürdüğü R birlikte yazar, beyaz çizgi aynı günlerde rastgele girişin aynı kuraldaki sonucudur. Satırlar aynı işlemlerdir, çubukların ölçeği üç kuralda ortaktır.
- **Devamı:** işlem grafiğinde 5M / 15M'nin yanında; kapattıktan sonra fiyatın iki günde ne yaptığını gösterir, çıkış anı ince bir çizgiyle işaretlidir. Açıkken işlemler arasında gezilince açık kalır, indirilen görsele de girer. İlk görünüm değişmedi.
- **Geç Giriş** (Masada Kalan R): 5M onayından on dakikadan sonra girilen işlemde, onay mumunun kapanışında girilseydi ne olurdu. Kart böylece iki yanı da ölçer: onaydan önce ve sonra. Süpürme de bölge de yoksa onay aranmaz, erken ve geç giriş ölçülmez.
- **Tek giriş sebebi:** grafikte (pencere, önizleme, indirilen görsel) yalnızca girişe sebep olan bölge çizilir. 4H FVG, stopun durduğu hareketin içinde değilen bölgedir; süpürmeden sonra değilen önce gelir, ince boşluk ve fiyatın içinden geçip gittiği bölge sayılmaz. Daily ve Weekly FVG ancak fiyat ona dışarıdan yeni girmiş ve daha önce işlem görmemiş derinliğine değmişse sebeptir; günlerdir içinde durulan bölge değildir. Kural Kontrolü'nde sebep elle değiştirilince çizilen bölge de değişir. Kısa işlemin 15M görünümünde mumlar ekranı doldurur, solda boşluk kalmaz.
- **İşlem Geçmişi** (Görüntüden Kayıt'ın yeni adı) baştan sağlamlaştırıldı:
  - Görüntü iki kez okunur, satırlar görüntüdeki yerinden eşlenir ve her alan oylanır; okumaların ayrı söylediği, sağlaması tutmayan ya da çözülemeyen satır yakından, başka büyütmelerle yeniden okunur (`shotFlow`, `shotVote`).
  - Kâr / zararın işareti renginden de okunur: silik kalan eksi artık yönü ters çevirmez. Yazan "Buy" / "Sell" ve "Win" / "Loss" işaretten önce gelir.
  - Üç platformun tutarı da kuruşu kuruşuna hesaplanır (komisyonuyla); tek bir rakamı yanlış okunan satır yakalanır. Noktası kaybolan fiyat paritenin olabileceği yerden bölünür, binlikli tutarlar ve noktasız tarihler okunur. Tablonun tarih sırasına uymayan gün düzeltilir ya da işaretlenir.
  - Her satır gerçek fiyatla sınanır (`POST /api/market/check`): giriş ve çıkış o dakikaların mumunda mı? Okumalar ayrı söylediyse tutan alınır; platformun saati başka bir dilimdeyse gerçek saat bulunur. Az önce kapanan işlemde yalnızca bilinen uç sınanır. Sunucu okuma başlarken uyandırılır; ulaşılamazsa satırlar okunduğu gibi listelenir.
  - Kontrol edilmesi gereken satır kendiliğinden kaydedilmez, nedeni yazar (o saatte bu fiyat yok ya da rakamlar tutmuyor). Aynı günün benzer kaydı varsa (saati elle başka yazılmış) satır saatiyle birlikte uyarılır, ikinci kez eklenmez. Giriş saati görünmeyen satır da söylenir.
- **Altın, gümüş ve endeks seviyeleri:** vadelinin yeni sözleşmeye geçtiği an artık yeni sözleşmenin kendi mumlarından bulunur (GCG27 gibi). Önceden gövdesi beklenen atlamaya en yakın mum alınıyordu; oynak günde yanlış mum seçilince o günün fiyatı ~29 dolar yukarıda kalıyor, haftalık ve aylık dipler kayıyordu.
- **Veri:** fiyat kaydı altıncı sürüme geçti; fiyatı hâlâ alınabilen işlemler arka planda bir kez yeniden hesaplanır. Yeni alan yok, kural yayını gerekmez.
- Doğrulama: 325 testin hepsi geçti; TypeScript ve derleme temiz. Okuma 99 gerçek satırda ve bunların küçültülüp sıkıştırılmış çeşitlerinde, ayrıca cevabı bilinen 452 satırlık MT5, Atlas ve The5ers benzeri ekranda denendi: asıl görüntülerde yanlış okunup sessizce geçen satır yok. Fiyatla sınama gerçek mumlarla denendi: 54 gerçek pozisyonun fiyatı bilinen 53'ü tutuyor; yanlış gün hep, yanlış saat dörtte üç yakalanıyor. Saklanan mumlarda oynatılan yol, gerçek fiyatlarla sunucunun hesabıyla karşılaştırıldı: aynı (fark en çok 0.05R). Kayıt geçişi, bilgisayar ve telefon akışları, on pencere ve on tablo genişliği denendi.

## 5M Onay, Masada Kalan R, oturum kapalıyken yapılanlar, benzer kayıtlar (26 Aralık 2026)
- **Masada Kalan R gerçek sonuca göre:** her satır işlemin gerçek sonucuyla kıyaslanır ve sonuna kadar, hedefe ya da stopa kadar izlenir (en geç cuma kapanışı). Önceden bir gün sonra kesiliyor, erken ve geç giriş de "hedefe kadar tutulsaydı" ile kıyaslanıyordu: hedefe gitmeden dönen, tutulsa stop olacak bir işlemde bile masada R kalmış görünebiliyordu. Tutmak kötü olacaksa "Korudun", beklemek kötü olacaksa "Kazandırdı" yazar; altında ne olacağı bir cümleyle durur. Sonu henüz belli değilse bunu söyler.
- **5M Onay** (`scanTurns`, `lib/market/model`): uçtan sonraki son küçük dibin (long'da tepenin) ötesinde gövdeyle kapanış. Dipler kapanışların kendi oynaklığına göre bulunur; uca giden son itişin başladığı dar bölge de sayılır. Önceden yalnızca uçtan önceki büyük dip arandığı için gerçek onaylar "Yok" görünüyordu. Kırılan seviye grafikte "Onay" çizgisiyle durur, bulunanın doğru olup olmadığı bir bakışta görülür.
- **Elle düzeltme:** Kural Kontrolü'nde 5M Onay da Giriş Sebebi gibi dokununca Var / Yok olur (yeni alan: `confirmed`); Giriş Sebebi'nin sırasına "Yok" eklendi, yanlış dokunuş geri alınabilir. Bulunana dönülünce düzeltme kalkar. Masada Kalan R, Plana Uygunluk, grafik ve çıktılar düzeltilmiş hali kullanır.
- **Giriş Sebebi:** bir iki piplik ince 4H boşluk, fiyat tam ondan döndüyse sebep sayılır.
- **Çıkış Testi** ve rastgele kıyas da cuma kapanışına kadar oynatılır; haftası bitmemiş ve cuma öğleden sonraki rastgele girişler sayılmaz.
- **Oturum kapalıyken yapılan değişiklikler kaybolmaz** (`lib/awayChanges`): kendiliğinden kapanan oturumda silinen işlem girişte geri geliyor, düzenlenen eski haline dönüyordu. Artık işaretlenir ve girişte buluta işlenir; aynı kaydın başka cihazda değişen alanı da kalır. Buluttan silinenler geri alınabilir. Tanımlar, payout'lar ve başlangıç tarihi de böyle. "Oturumun kapanmış" bildiriminde Giriş Yap düğmesi var.
- **İşlem Geçmişi:** saati elle yanlış yazılmış kayda benzeyen satır artık "Kayıtlı İşlem Tamamlanacak" bölümündedir; seçilince kaydın saati düzelir, fiyatları eklenir, ikinci kayıt oluşmaz. Bir kayıt en çok bir satıra benzer. Telefonda düğmesi yazılı olarak Kaydet'in yanındadır.
- **Fiyata Göre:** yazılan sonuç platform fiyatlarının verdiği sonuçtan 0.3R'den çok ayrılıyorsa işlem penceresinde ikisi de görünür.
- **Arayüz:** "Edge Nereden Geliyor" satırları kartı doldurur, çubuklar tam genişliktedir; grafikte bölgenin adı seviye adının üstüne binmez; masada kalan listesindeki kırıntı çubuklar kalktı; telefonda menü açılınca bildirim yolundan çekilir.
- **Veri:** fiyat kaydı yedinci sürüme geçti; fiyatı hâlâ alınabilen işlemler arka planda bir kez yeniden hesaplanır. Kural yayını gerekmez.

## 4H ve D grafikleri, yazısız işaretler, İşlem Tipi fiyattan (30 Aralık 2026)
- **4H ve D:** işlem grafiğinde 5M ve 15M'nin yanında 4H (yaklaşık son bir ay) ve D (yaklaşık son altı ay) var. Mumlar işlemin kaydında saklanır, fiyat kaynağı eski günleri silse de grafik kalır (`lib/market/frames`). 4H'te PD, PW ve PM, D'de PW ve PM seviyeleri çizilir. İndirilen görsel ekrandaki görünümü taşır.
- **Yazısız işaretler:** girişte ok, çıkışta nokta, girişle stop arasında sola uzayan soluk bant. 4H ve D'de işlemin olduğu mumlar dikey şeritle belli olur. Yazı yalnızca seviyelerin adıdır.
- **Kalkanlar:** Giriş Sebebi, grafikteki FVG kutusu ve 5M Onay. Bölgenin ne olduğunu (FVG, order block, arz talep) grafiği okuyan bilir; bant yalnızca yerini gösterir. Eski işlemlerdeki kayıtları silinmez, gösterilmez.
- **Kural Kontrolü** iki satırdır: Sweep (bir uç alınmış, karşısı duruyor) ve Hedef (en az 2R). Continuation'da sweep aranmaz.
- **İşlem Tipi** seçilmezse fiyattan bulunur (`kindOf`, `lib/market/model`): dönüşün ucu bir seviye aldıysa Reversal, işlem Asia'nın alınmış ucuna doğruysa ya da hiçbir uç alınmamışken Asia'nın içinden girildiyse Continuation. İşlem penceresinde dokununca değişir, seçim kalıcıdır. Artık zorunlu alan değildir; İşlem Geçmişi ekranında da sorulmaz.
- **Masada Kalan R** tek soruya iner: daha geç kapansaydı ne olurdu? Erken kapananda hedefe kadar tutmanın sonucu, hedefte kapananda fiyatın sonradan en çok nereye gittiği, ne kadar sonra gittiği ve nasıl bittiği yazar. Sayım ilk stopta ya da cuma kapanışında durur.
- **Tarayıcı hafızası dolduğunda** çıkan bildirim ne olduğunu söyler: değişiklik bu cihaza yazılamadı, Google hesabı açıksa bulutta duruyor.
- **Veri:** fiyat kaydı sekizinci sürüme geçti; fiyatı hâlâ alınabilen işlemler arka planda bir kez yeniden hesaplanır. Yeni alan yok, kural yayını gerekmez.
- Doğrulama: 339 testin hepsi geçti; TypeScript ve derleme temiz. Kayıtlar 41 gerçek pozisyonda gerçek fiyatlarla hesaplandı: 4H ve D mumları eksiksiz, en uzun kayıt sınırın yarısında. İşlem penceresi, form, içe aktarma, analiz, haftalık değerlendirme, rapor ve indirmeler bilgisayar ve telefon boyutunda gözle denendi.

## Günlük Tek İşlem, fiyat analizlerinin kapsamı, hedefin kaynağı (30 Aralık 2026)
- **Günlük Tek İşlem** (Detaylı Analiz, Performans; `lib/dayOrder`): aynı günlerde gerçekleşen toplam ile yalnızca günün ilk işleminin toplamı yan yana durur (net R, gün başına, gün sonu birikimli en derin düşüş). Yanında **İlk Zarar Sonrası**: ilk işlem zararla tamamen kapandıktan sonra açılan ikinci işlemlerin sayısı, toplamı ve ortalaması. Sıra filtrelerden önce, bütün kayıtlardan çıkar. Saniyesi yazan kayıtta saniyeye, yazmayanda dakikaya bakılır; sırası kanıtlanamayan gün hesaba girmez, "Belirsiz" olarak sayılır. Parça parça kapanan pozisyon ve yinelenen kayıt bir kez sayılır, ilki açıkken açılan ikinci işlem ilk zarar sonrası sayılmaz. Kayıtlar yalnızca okunur.
- **İçe aktarma:** aynı pozisyonun parçalı kapanışları tek satırdır (çıkışı lotla ağırlıklı ortalama, kapanışı son parçanınki). Yalnızca aynı dakikada açılmış iki pozisyon birleşmez.
- **Kapsam görünür:** fiyat kartları kaç işlemi saydığını yazar ("30/50 İşlem"), Yön ve Stop'ta isabet ile kapsam ayrıdır, kartların altında içeride ve dışarıda kalan işlemlerin toplamı ve yönü durur. Gerçek çıkış, rastgele giriş ve başka çıkışlar hep aynı işlemlerden, fiyattan çıkan maliyetsiz R ile kıyaslanır; bir yanı eksik işlem hepsinden düşer.
- **Adlar görülene göre:** "Seçtiğin An" yerine "Giriş Farkı" (saat, bölge, giriş modeli ve şans birlikte), "Yön Yanlış" ve "Giriş Erken" yerine "Fiyat Lehte" ve "Fiyat Aleyhte". Rastgele girişin tanımı kartında yazar. Stop olanlardan yalnızca stopu ölçüm anından önce değenler sayılır.
- **Hedefin kaynağı ayrıldı** (`lib/market/left`): platformda yazan TP, fiyattan bulunan referans hedef ve eski kaydın Target etiketi birbirinin yerine geçmez. TP'ye varmadan elle kapatılan işlem TP'siyle, ötekiler referansla kıyaslanır ve hangisi olduğu yazar. Masada Kalan R'nin iki yanı da fiyattandır, kayıtlı net R ile karışmaz. Hedef ve stop aynı mumda görüldüyse sonuç "Belirsiz"dir, toplamlara girmez.
- **Kural Kontrolü** fiyattan "uymadı" demez: önceden belirlenmiş bölgede sweep şart değildir, karşı uç 2R vermeyince sonraki likidite hedeflenebilir. Ölçülemeyen adım nedeniyle birlikte "Değerlendirilemedi" yazar. Haftalık'ta da böyledir; bu işlemler sorulmaz, "Değiştir" açılınca dokunulmadıkça "Belirsiz" kalır.
- **Örneklem ilerlemesi:** "Kanıt İçin … İşlem Daha" ve "Kanıtlandı" kalktı. Seçili başlangıç gününden beri "40/100 İşlem · İlk Değerlendirme", 100'den sonra işlem sayısı ve ortalamanın %95 aralığı yazar.
- **Takvim:** altında haftanın günleri, takvimin sütunlarıyla aynı hizada: işlem yapılan gün sayısı, toplam ve gün başına ortalama R. İşlemsiz gün paydaya girmez, beş günden az gözlem soluk yazılır.
- **Challenge Simülatörü:** sonucun yanında kaç denemenin kaç işlem günü ve kayıttan türetildiği yazar. Geçen, kalan ve süresi içinde bitmeyen denemeler sayıyla durur, üçünün toplamı bütün denemelerdir. "%100" yalnızca hepsi geçtiyse yazar (3999 / 4000 ">%99.9"). Yan yana risklerde de aynı sayıda deneme yapılır.
- **Veri:** yeni alan yok, fiyat kaydının sürümü değişmedi, kural yayını gerekmez.
- Doğrulama: 363 testin hepsi geçti; TypeScript ve derleme temiz. Gün sırası, kurallardan ayrıca yazılan ikinci bir hesapla 4.000 rastgele veri setinde (22.441 kayıt) karşılaştırıldı: fark yok, satırların sırası değişince de sonuç aynı. Simülatör ikinci bir hesapla beş planda tutuyor. Sunucunun yazdığı fiyat kaydı önceki sürümle bayt bayt aynı. Yeni bölümler on bir ekran genişliğinde ölçüldü, bilgisayar ve telefon boyutunda gözle denendi.

## Tek Prop sırası, doğrulanmış kopyalar, saniyeler ve haftanın günleri (30 Aralık 2026)
- **Tek havuz:** Günlük Tek İşlem ve İlk Zarar Sonrası yalnızca Prop ve Demo'yu ayırır. Challenge, Funded, firma ya da hesap numarası değişince günlük sıra baştan başlamaz; aşama satırları kalktı (`lib/dayOrder`).
- **Doğrulanmış kopya tek karardır:** işlem numarası aynı olan ya da parite, yön, açılış saniyesi, giriş fiyatı ve stopu birebir aynı olan kayıtlar iki analizde bir kez sayılır. Saatin, paritenin ya da yönün benzemesi yetmez. Kopyaların ya da parçaların R'si ayrıysa başlangıç riski saklanmadığı için ortak R bulunamaz, gün karşılaştırmada "Belirsiz" olur. Listeler, genel net R ve takvim toplamları bütün kayıtları saymaya devam eder.
- **Belirsizlik ölçüsünde kalır:** sonraki girişlerin aynı anda açılması kesin olan ilk girişi geçersiz kılmaz, yalnızca İlk Zarar Sonrası'nda belirsizdir; hepsi ilki açıkken açıldıysa orada da bellidir. Kart kaç günde birden fazla giriş olduğunu, belirsizliğin nedenini, sırası saniyeden belli olan günleri ve ikinci işlem adedini yazar; iki sayının neden ayrı olabildiği altında bir cümledir.
- **Saniyeler:** aynı gün aynı dakikada açılmış işlemlerin giriş saati listede, işlem penceresinde ve raporda saniyesiyle durur (platform yazdıysa). Aynı dakikadaki işlemlerin sırası da saniyeden gelir.
- **Haftanın Günleri:** başlığın yanında kullanılan tarih aralığı yazar; görünen aydan bağımsızdır. Her günün en iyi işlem günü çıkarılınca kalan toplamı eklendi, tek gözlemde "—". Dar ekranda günler satır satır tablodur.
- **Veri:** yeni alan yok, kayıtlar değişmez, kural yayını gerekmez.
- Doğrulama: 367 testin hepsi geçti; TypeScript ve derleme temiz. Kurallar ayrıca yazılan ikinci bir hesapla 6.000 rastgele veri setinde (40.024 kayıt) karşılaştırıldı: fark yok, satırların sırası değişince de sonuç aynı. Ekranlar on bir genişlikte ölçüldü.

## Stopun kaynağı, masada kalan R'nin cümlesi, kapsam satırı, %95 aralığı ve ikinci hakkın oranı (30 Aralık 2026)
- **Stopun kaynağı ayrıldı** (`stopSource`, `measuredR`; `lib/market/stored`): platform stop yazmadıysa kayıttaki stop kayıtlı sonuçtan geriye hesaplanıyordu ve kesin sayılıyordu; ölçülen R böylece kayıtlı sonucun kendisi oluyordu. Artık yalnızca platformda yazan ve kaydın onunla hesaplandığı stop kesindir. Ötekiler Masada Kalan R, Edge Nereden Geliyor, Çıkış Testi, stop olanlar ve ters gidiş ölçülerine girmez, paydalar küçülür. İşlem penceresinde "Tahmini Stop" ve neden tahmin olduğu yazar, Kural Kontrolü'nde uzaklıklar yerine kayıtlı sonuca bakılır, çıktıda bu R'ler "-" olur. Yönün 12 saatlik okuması stopa bakmadığı için değişmez.
- **Masada Kalan R:** cümle görünen farkla aynı şeyi söyler. Fark aynı işlemlerden, ara sonuç yuvarlanmadan bulunur; işareti de tutarı da yazıdaki tek ondalıktan gelir, sıfıra yuvarlanan fark nötrdür (önceden 0.5R altı "değişmezdi" diyordu). Üç durum ayrıdır: ölçülebilen işlem yok, erken çıkış yok, masada kalan ile korunan birbirini götürüyor. Stopla kapanan işlem için hedefe kadar tutulmuş denmez. Yalnızca hedeften önce kapananların değiştiği başlıkta yazar (kendi TP'sinde kapanıp referansa varmayan işlem de böyledir, ona "erken kapattın" denmez); Çıkış Testi her işlemi kurala göre yeniden kapattığı için iki kart aynı sonucu vermek zorunda değildir.
- **Kapsam satırı** kayıtlı R ile fiyattan R'yi adıyla ayırır: "3/8 İşlem · Kayıtlı … · Fiyattan … · Kapsam Dışı 5 İşlem, Kayıtlı …". Aradaki fark maliyet diye açıklanmaz.
- **İşlem başının %95 aralığı** örneğin kendi yayılımından hesaplanır; 30 işlemin altında eklenen en az 1R'lik varsayılan sapma kalktı. Örnekte hem kazanç hem kayıp yoksa aralık yazmaz. Sonuç filtresi açıkken "Sonuç Filtreli, Beklenti Değil" yazar (`lib/rangeNote`).
- **İlk Zarar Sonrası:** ikinci hakkın oranı aynı hesap türü ve tarih aralığının bütün günlerinden çıkar; parite, yön, session ve sonuç filtreleri oranı değiştirmez. Katkı yalnızca filtreden geçen ikinci işlemlerdendir. Filtre açıkken kartta yazar.
- **Rastgele giriş** üç kartta aynı anlatılır: önceki ve sonraki 10 gün. Edge ve Çıkış Testi yarım saatte bir, yalnızca haftası kapanmış girişlerden; Yön saatte bir girişten 12 saat sonrasına bakar.
- **Veri:** yeni alan yok, kayıtlar ve fiyat kaydının sürümü değişmez, kural yayını gerekmez.

## Referans hedefin sırası, simülatörde aralık, breakeven sınırı ve hesap taraması (31 Aralık 2026)
- **Referans hedef** (`lib/market/model` · `goalOf`): her işlemde aynı sıra, Asia, CRT, önceki gün, hafta, ay; en az 2R uzaktaki ilk alınmamış seviye. Yalnızca girişte grafikte duran seviyeler sayılır: Asia bitmeden ya da CRT kapanmadan girilen işlemde o gecenin sonradan oluşan ucu hedef oluyordu, fiyat o ucu kendisi yaptığı için hedefe varılmış görünüyordu. Süpürülen seviyenin karşı ucunun durup durmadığı ayrı yazılır (`plan.swept.open`), Kural Kontrolü'ndeki Sweep adımı ona bakar.
- **Challenge Simülatörü:** önde tek yüzde yerine geçme aralığı durur. İşlem başı ortalamanın %80 aralığının iki ucunda plan yeniden oynanır (`passRange`): iyi ya da kötü günler sıklaşır, sonuçların kendisi değişmez. Rastgele üretilmiş geçmişlerde gerçek oran denemelerin %74 ile %97'sinde aralığın içinde kaldı (5 ile 100 işlem arası, iki plan; hedeflenen %80). Süre işlem günü yerine kayıtlardaki tempoyla hafta olarak yazar. Risk kutuları %0.5, %0.8, %1, %1.25, %1.5, %2.
- **Breakeven** girişten kapanan işlemdir: -0.1R ile +0.1R arası. Daha büyük her sonuç kazanç ya da kayıptır. R silinmez, toplamlara girer; ortalama kazanca ve kayba girmez. Durum her yerde sonuçtan türer (`statusOfR`), breakeven kazanma oranı bu küçük R'leri de hesaba katar.
- **Çıkış Testi** yalnızca hedefleri karşılaştırır; stopu girişe çeken iki kural kalktı. Satırın adı Referans Hedef.
- **Düzelen hesaplar:** pazartesi girilen ve haftayı açık bitiren işlemin mumları dövizde cuma 13:40'ta kesiliyordu, sonuç kapanış yerine o saatin fiyatından çıkıyordu. Girişten tam on gün önce, 5M ve 1 saatlik mumların birleştiği yerde bir saate kadar fiyat bilinmiyordu, geçen haftanın ya da ayın ucu oradaysa yanlış bulunuyordu. Tatil haftasında TP'ye varmadan kapanan işlem hafta sonu boyunca TP yerine referansla kıyaslanıyordu. Sunucu, biten fiyat parçasını kaynağın son dakikaları yazılmadan bir gün saklayabiliyordu.
- **Veri:** yeni alan yok, kural yayını gerekmez. Fiyat kaydının sürümü 9: 60 günden yeni işlemler ilk açılışta kendiliğinden yeniden hesaplanır.

## MT5 ekranlarının tamamı, tek Sweep ve Hedef hesabı, beş yeni analiz (31 Aralık 2026)
- **MT5 İşlem Geçmişi:** Android, iPhone ve masaüstünün Pozisyonlar, İşlemler ve Emirler sekmeleri okunur; Türkçe ve İngilizce, koyu ve açık (`lib/shotMt5`). İşlemler sekmesinde pozisyon girişlerinden ve çıkışlarından kurulur (`lib/shotLegs`): parça parça kapanış lotla ağırlıklı tek işlemdir, uzun pozisyonu kapatan satış yeni bir short değildir, ters dönüşte kapanan ve kalan lot ayrılır. Emir işlem sayılmaz; giriş emri ilk stopu ve ilk hedefi verir. Bakiye, kredi, düzeltme ve toplam satırları pozisyon açmaz.
- **Okunan her rakam sınanır** (`lib/shotMoney`): yön, fiyat farkı, lot ve kâr / zarar birbirini tutmalıdır. Okumaların ayrı söylediği, rakamı kenarda kesik ya da başlığı çözülemeyen satır güvenilir kayda dönüşmez, sayısı yazar. Listenin ucunda birkaç pikseli çubuğun altında kalan satır, boyu ötekilerden kısa olduğu için tanınır; tamamı başka görüntüde varsa oradan alınır. Çizgi, boş alan, okunamayan değer ve sıfır ayrı şeylerdir. Komisyon ve swap sonuca bir kez girer.
- **Tek kayıt:** ekleme de tamamlama da aynı eşleştirmeyi kullanır (`lib/samePosition`). Numara ikisinde de yazıyorsa o söyler; yazmıyorsa parite, yön, anlar, fiyatlar ve lot birlikte tutmalıdır. Görüntüden eklenen işlemin kimliği pozisyonun kendisinden çıkar: ters sırada seçmek, yeniden denemek, Kaydet'e art arda basmak, kopan bağlantı ya da ikinci cihaz ikinci bir kayıt oluşturmaz, buluttaki düzeltmeyi ezmez. Kayıtlı işlemde yalnızca boş alanlar dolar. Eşleşmeyen satır tamamlarken kendiliğinden eklenmez; başka hesaptaki kopyası olabilecek işlem sorulur.
- **Sweep ve Hedef tek hesaptandır** (`lib/market/model`, `steps`): işlem penceresi, grafik, Masada Kalan R, Yön ve Stop ile Çıkış Testi girişte bilinen aynı seviyeleri kullanır, girişten sonraki mumlar hükmü değiştirmez. Seviyeye değmek sweep değildir, geçmek gerekir. Sonuçlar Uydu, Uymadı, Belirsiz ya da Gerekli Değil. 2R şartı yuvarlanmadan sınanır. Platformda yazan ilk TP planı doğrular ya da ihlal eder; kapanışta görülen TP en az 2R ise uygundur, altındaysa sonradan taşınmış olabileceği için belirsizdir. Fiyattan bulunan hedef "Referans" olarak görünür, tek başına onay vermez. Kayıtlı sonuçtan bulunan stop hiçbir şartı doğrulamaz.
- **Son 20 İşlem** (Detaylı Analiz, Performans; `lib/recentWindow`): son 20 kapanışın işlem başı R'si, ondan önceki bütün işlemlere göre farkı, kayan eğri ve iki dönemin ölçüleri. İki grup örtüşmez, kıyas 40. işlemde başlar. Sırası bilinmeyen kapanışlar yalnızca pencerenin sınırını kesiyorsa o nokta boş kalır.
- **En Uzun Toparlanma ve Şu An** (`lib/recovery`): En Derin Düşüş ile aynı eğriden, işlem günü ve işlem sayısıyla. Gün içi sıra sonucu değiştirebiliyorsa üçü de gün sonu değerleridir ve "Gün Sonu" yazar. Toplam R eğrisi artık kapanış sırasıyla çizilir.
- **En İyi İkinci İşlem Hariç** (İlk Zarar Sonrası), **Stop Sonrası Hedef** (Yön ve Stop; `lib/market/afterStop`) ve **Gövde ve Fitil Stopu** (Çıkış Testi; `lib/market/stopTest`). Stop sonrası ölçüm platformda yazan başlangıç stopunda kapanan işlemlerden, girişten sonraki ilk 12 saattedir; kendi TP'si ile referans hedef ayrı sayılır. Gövde ve fitil kıyasının hesabı hazırdır ama Tynn'in hangi mumlardan oluştuğu hiçbir kayıtta yazmadığı için kart "Tynn Referansı Doğrulanamadı" der, seviye uydurulmaz.
- **Eksik sonuç sıfır değildir:** sonucu okunamayan kayıt 0R breakeven gibi ortalamalara, sayaca ve yedekten dönüşe girmiyor artık; "Sonuç Eksik" olarak görünür.
- **Veri:** kayda yalnızca isteğe bağlı alanlar eklendi (`fill` içinde ilk stop ve hedef, kapanış nedeni, lot, net tutar, platformdaki ad); eski kayıtlar ve yedekler olduğu gibi okunur, kural yayını gerekmez. Fiyat kaydının sürümü 10: 60 günden yeni işlemler ilk açılışta kendiliğinden yeniden hesaplanır.
- Doğrulama: 434 testin hepsi geçti; TypeScript ve derleme temiz. Testlerin bir kısmı yazıdan değil piksellerden başlar (`tests/gorsel`, hesapların hepsi uydurma). Okuyucu ayrıca 435 uydurma MT5 ekranında sınandı (telefon ve masaüstü, açık ve koyu, sıkıştırılmış, kenarı kesik, ayrıntısı açık): ilk kez gördüğü 105 görüntüde 1.215 satırın 1.211'i, son haliyle 5.001 satırın 5.000'i her alanıyla doğru; 494 pozisyonun hepsi tek ve eksiksiz. Uydurma ekran gerçek cihazların hepsini temsil etmez. Son 20, toparlanma, ikinci işlem, stop sonrası hedef ve Masada Kalan R ayrıca yazılan ikinci bir hesapla rastgele günlüklerde karşılaştırıldı: fark yok. Ekranlar on bir genişlikte ölçüldü; aktarım iki cihazda, bağlantı kopukken ve Kaydet'e art arda basılarak denendi.

## Referans ile aday aynı karardan, liste başlıkları, simülatörün cümlesi, uçtan uca görüntü testi (31 Aralık 2026)
- **Referans mı, aday mı** (`lib/market/model` · `isReference`, `lib/market/left` · `referenceAim`): Asia'nın ya da CRT 01'in girişte duran karşı ucu, en az 2R uzaktaysa 3M referansıdır; gerçek TP yazmasa da geçerlidir. Önceki günün, haftanın ve ayın ucu ile 2R'den yakın karşı uç yalnızca adaydır: uzun vadeli yön girişte doğrulanamaz, işlemin yönünden ya da sonraki fiyattan çıkarılmaz. Önceden bu ayrımı yalnızca Kural Kontrolü yapıyor, Masada Kalan R, Çıkış Testi, Stop Sonrası Hedef, açılan listeler ve dışa aktarım adayı da referans sayıyordu. Artık hepsi kararı aynı yerden alır.
- **Paydalar:** yalnızca adayı olan işlem referansa dayanan hesapların payından da paydasından da çıkar, sayısı ve nedeni kartın altında yazar. Kendi TP'si yazan işlem TP'siyle ölçülmeye devam eder. Çıkış Testi'nde sabit hedefler bütün ölçülebilen işlemlerden, Referans Hedef satırı yalnızca geçerli referansı olanlardandır; iki örneklem ayrıysa her birinin altında kendi gerçek çıkışı durur. Doğrulanan stop sayısı değişmez. Ölçülebilen işlem yoksa "0R" değil "—" yazar.
- **Kural Kontrolü:** 2R şartını yalnızca emirle verilen ilk TP ile ilk stop birlikte doğrular. Kapanışta yazan TP artık uzaksa da "Uydu" demez; satır nedeni söyler: "İlk TP Yazmıyor, Kapanışta 1.5R", "İlk Stop Yazmıyor, İlk TP 3R", "Referans Adayı PDH, 2.4R".
- **Liste başlığı:** Masada Kaldı ve Korudun listelerinin başlığında karttaki toplam durur, satırlardaki sonuçların toplamı "Kayıtlı Net" adıyla ayrı yazar. Satırlar kayıtlı R'yi göstermeye devam eder.
- **Challenge Simülatörü:** iki uçlu oran "Geçen Deneme Aralığı"dır. Altında nasıl bulunduğu yazar: kayıtlardan işlem başı ortalamanın %80 güven aralığı ve plan, ortalama o iki uçtayken yeniden oynatılınca geçen denemelerin payı. Kişinin gelecekteki geçme olasılığı gibi anlatılmaz. Hesap değişmedi.
- **MT5 okuması, dört düzeltme:** altın fiyatının başındaki tek rakamın ("4 190.10") kutusu olduğundan uzun ölçülebildiği için listenin en üstündeki sağlam satır kesik sayılabiliyordu. iPhone'da açılan kutunun yarısını örttüğü satır, komşusu yakından okunurken tam görünüyor ve yanlış lotla ikinci bir kayda dönüşebiliyordu. "-522.00" yerine "-§22.00" okunan tutar 22 sayılıyordu; içinde okunamamış rakam olan tutar, fiyat ve stop artık hiç okunmamış sayılır, satır yakından okunur, masaüstünde yandaki sütun onun yerine geçmez. Kâr / zararı hiç okunamamış MT5 satırı güvenilir sayılmaz, İncelenecek'e düşer.
- **Veri:** yeni alan yok, eski işlemlerin değerleri değişmez, kural yayını gerekmez. Fiyat kaydının sürümü 11: 60 günden yeni işlemler ilk açılışta kendiliğinden yeniden hesaplanır; daha eski kayıtta adaya göre saklanmış sonuç okunmaz.
- Doğrulama: 456 testin hepsi geçti; TypeScript ve derleme temiz. Aday, geçerli Asia ve CRT referansı, gerçek TP ve elenen adayın stop sayısını değiştirmediği ayrı testlerdedir (`tests/reference.test.ts`). Yeni uçtan uca test piksellerden başlar, istatistikte biter (`tests/gorselAkis.test.ts`): 1 lotluk girişin 0.40 ve 0.60 lotluk iki çıkışı, örtüşen ve kesik ekranlar, aynı saniyede açılmış iki pozisyon, eksik ilk stop, girişe taşınmış stop, bir kez düşülen giderler, saniyeyle kesinleşen kapanış sırası, elle yazılmış R. Özetlerin hepsini taşıyan uydurma bir journal regresyon testidir (`tests/acceptance.test.ts`). Okuyucu 633 uydurma MT5 ekranında 7.028 satırın 7.027'sini her alanıyla okudu, 766 pozisyonun hepsi tek ve eksiksiz; uydurma ekran gerçek cihazların hepsini temsil etmez. Masada Kalan R, Çıkış Testi ve Stop Sonrası Hedef ayrıca yazılan ikinci bir hesapla rastgele işlemlerde karşılaştırıldı: fark yok. Ekranlar 360, 390 ve 1920 pikselde denendi, on bir genişlikte ölçüldü.

## Son sadeleştirme: Kural Kontrolü ve gövde / fitil kıyası kalktı, ilk TP, MT5 denetimi (31 Aralık 2026)
- **Kural Kontrolü kalktı:** işlem penceresindeki Sweep ve Hedef satırları, Uydu / Uymadı / Belirsiz hükümleri, özetleri ve ikonları. Aynı hükümden beslenen plana uygunluk da kalktı: Ana Panel'deki ve Haftalık'taki soru, Plana Uyan / Uymayan kıyası, haftalar tablosundaki sütun, dışa aktarımın Sweep, Hedef, Plana Uyan, Uymayan sütunları. Journal artık hiçbir yerde soru sormaz. Eskiden elle verilmiş cevap (`onPlan`) kayıtta ve yedekte durur, varsa dışa aktarımda "Plana Uygun" sütunuyla çıkar.
- **Gövde ve Fitil Stopu kalktı:** kart, hesabı (`lib/market/stopTest`) ve Tynn alanı. Ekranda zaten kullanılmayan girişe çekme ve yarısını kapatma kuralları ile onların rastgele kıyası da kayıttan ve sunucunun hesabından çıktı.
- **Korunanlar:** Asia, CRT, PDH / PDL, PWH / PWL, PMH / PML, alındıkları anlar, SMT, işlem tipi, referans hedef, grafik ve bütün analizler. İki sürüm aynı verilerle yan yana çalıştırıldı: her sayfanın, altı filtrenin ve her işlem penceresinin yazısı karşılaştırıldı, kaldırılanlar dışında fark yalnızca aşağıdaki satırdadır. Sunucunun fiyat kaydı 920 rastgele işlemde birebir aynı.
- **Stop Sonrası Hedef:** "Kendi TP'ne Varan" yalnızca emirle verilen ilk TP'yi sayar. Kapanışta yazan TP yolda taşınmış ya da sonradan eklenmiş olabilir, onun yerine geçmez. İlk TP'si bilinmeyen stop paydaya girmez, sayısı altta yazar; hiçbirininki bilinmiyorsa oran yerine "—" durur.
- **MT5 okuması, dört düzeltme:**
  - iPhone'da açılan ayrıntı kutusunun numarası bir okumada seçilemezse kutu, listedeki satırının yanında ikinci bir işlem olarak kaydedilebiliyordu. Kutu artık numarasından, yan yana iki saatinden ya da etiketlerinden tanınır ve bir okumanın tanıması yeter.
  - Emir numarasının bir hanesi yanlış okunursa, İşlemler ve Pozisyonlar birlikte seçildiğinde aynı işlem iki kez listelenebiliyordu. Aynı saniyenin iki emri birbirine yakın numara alır: numaralar çok uzaksa biri yanlış okunmuştur, kararı saat, fiyat ve lot verir. Yakınsa birleştirilmez, sorulur (`lib/samePosition`).
  - Yalnızca İşlemler sekmesinden aktarırken, aynı paritede aynı yönde birlikte açık iki pozisyonun çıkışları karışabiliyordu. Artık endekste de tutarından ayrılır; tutarın da ayıramadığı çift İncelenecek'e düşer, Pozisyonlar sekmesi de seçildiyse eşlemeyi o söyler.
  - İlk emrinin yalnızca stopu okunmuş kayda hedefi sonradan eklenebilir.
- **İşlem penceresi:** kalkan bölümün yeri kapandı. Bilgisayarda sol sütun daraldı, grafik büyüdü, küçük ekranda da R cetveli görünür kalır. Telefonda grafik zaman ekseniyle birlikte ilk ekrana sığar, girdiler hemen altındadır. Haftalar tablosunun sütunları satıra yayıldı. Çıkış Testi'nin hesabı iki kez yapılmıyor.
- **Veri:** yeni alan yok, kayıtların değerleri değişmez, kural yayını gerekmez. Fiyat kaydının sürümü 11'de kalır, hiçbir işlem yeniden sorulmaz.
- Doğrulama: 451 testin hepsi geçti; TypeScript ve derleme temiz, ilk indirme 375 KB'tan 372 KB'a indi. Uydurma hesaplardan çizilen 963 telefon ekranında (MT5, Android ve iPhone; 189'u ilk kez görüldü) 107 hesabın 1.286 pozisyonunda eksik, yanlış ya da çift kayıt yok; uydurma ekran gerçek cihazların hepsini temsil etmez. Bilinen sınır: kârı her çıkışın kendi kurundan çevrilen ve parçaları uzak fiyatlardan kapanan pozisyon (USDJPY gibi) doğru okunsa da İncelenecek'e düşebilir. Ekranlar 1920, 1366, 768, 393, 390 ve 360 pikselde gerçek tarayıcıda denendi.

## Kilitten önce son düzeltmeler: kapanış stopu ile başlangıç stopu, Yön ve Piyasa (31 Aralık 2026)
- **Riskin ölçüldüğü stop tek yerde tanımlı** (`lib/market/query` · `riskStop`): emirle verilen ilk stop; emri okunmadıysa ya da emirde stop yoksa platformun yazdığı, kapanıştaki stop. İkisi kayıtta ayrı durur, biri ötekinin yerine yazılmaz. Şuralarda karışabiliyordu:
  - İşlem penceresindeki "Stop" ile "Fiyata Göre" ve dışa aktarımın Stop sütunu, ilk stop bilinse de kapanıştakine bakıyordu. Stopu yolda taşınmış işlemde grafikteki çizgiyle yazan fiyat ayrı düşüyor, "Fiyata Göre" olduğundan büyük bir R gösteriyordu.
  - Parçaları ayrı satırlarda yazan ekranda, parça parça kapanan pozisyonun stopu listede üstte duran satırdan alınıyordu. Artık ilk kapanan parçanınki alınır, satırların sırası sonucu değiştirmez.
  - Girişin birkaç puan gerisine çekilmiş stop ilk risk sayılıyordu: orada kapanan işlem -1R, elle kârda kapanan 8R yazılabiliyordu. Girişe bu kadar yakın stop (EURUSD'de 1.6 pip) artık girişte sayılır, sonuç hesaplanmaz, sorulur; ilk stop emirden biliniyorsa risk yine odur.
- **Kalan sınır:** MT5'in Pozisyonlar sekmesi yalnızca kapanıştaki stopu yazar. Emri okunmayan işlemde stop zarar tarafında belirgin biçimde yer değiştirdiyse ilk hali hiçbir satırda görünmez, sonuç kapanıştakiyle ölçülür.
- **Stop Sonrası Hedef:** "Kendi TP'ne Varan" satırı ve hesabı kalktı. Referans Hedefe Varan, stop sayısı ve ölçülemeyenler aynı.
- **Edge Nereden Geliyor:** "Piyasanın Gidişi" satırının adı "Yön ve Piyasa". Baz alınan rastgele girişler işlemin yönündedir, yön seçiminin payı da bu satırdadır; açıklaması bunu söyler. Hesap değişmedi.
- **Yazım:** Türkçe harfi atılınca kısaltmaya benzeyen kelime artık kısaltma sayılmaz: haftanın gözlemindeki "BEŞ" "Beş" oldu.
- **Veri:** yeni alan yok, kayıtların değerleri değişmez, kural yayını gerekmez. Fiyat kaydının sürümü 11'de kalır.
- Doğrulama: 453 testin hepsi geçti; TypeScript ve derleme temiz. İki sürüm 3.209 uydurma işlemde yan yana çalıştırıldı: yukarıdakiler dışında hiçbir sayı ve yazı değişmedi. Stopu sık sık taşınan 400 uydurma MT5 hesabında (3.661 pozisyon) R ve iki stop ayrı bir hesapla karşılaştırıldı, fark yok.

## Bölünmüş risk, NAS100'ün fiyatı, başlangıç riski (1 Ocak 2027)
- **Riski birden çok girişe bölünmüş işlem artık tek işlemdir** (`lib/ideas`, `lib/stake`). Sonucu, girişlerin net sonuçlarının toplamı bölü başlangıç risklerinin toplamıdır: 40 dolar riskle +3R ve 40 dolar riskle -1R, önceden +2R sayılıyordu, +1R'dir. Riskler eşit değilse her giriş kendi dolar riskiyle girer. Her girişin kaydı, R'si ve satırı olduğu gibi durur; birleşme hiçbir yere yazılmaz, her açılışta kayıtlardan yeniden bulunur.
  - Birleşme üç kanıt ister: girişler aynı hesaptadır, biri açıkken öteki açılmıştır, planın bir ucu ortaktır (başlangıç stopları riskin onda biri içinde aynı ya da aynı gün aynı hedef). Parite, yön ve yakın saat kanıt değildir. Biri bile bilinmiyorsa girişler ayrı işlem kalır; kaçının neden ayrı sayıldığı Detaylı Analiz'in kapsam yazısındadır.
  - Hesap, aktarılan ekranlardan bilinir (`fill.account`): ortak bir pozisyon gösteren görüntüler aynı hesaptır, küme her cihazda aynı kısa anahtarı alır. Hesap numarası okunmaz, saklanmaz. Eskiden aktarılmış kayıtta anahtar yoktur, geçmiş tahminle değiştirilmez.
  - **İşlem sayan her yer** onu bir kez sayar: Net R, kazanma oranı, breakeven, %95 aralığı, eğri, düşüş ve toparlanma, Son 20, Günlük Tek İşlem, İlk Zarar Sonrası, takvim, haftalar, kırılımlar, Challenge Simülatörü, Excel ve PDF özeti. Fiyat kartlarında (Edge Nereden Geliyor, Yön ve Stop, Çıkış Testi, Masada Kalan R, Stop Sonrası Hedef) işlemin ölçüsü girişlerininkinin risk paylarıyla toplamıdır; bir girişi ölçülemeyen işlem yarım ölçülmez. Yalnızca "Kazananlar Stopa Ne Kadar Yaklaştı" pozisyonun davranışını ölçer, girişleri sayar ve bunu yazar.
  - Listede her giriş kendi satırındadır, günün toplamı işlemindir. İşlem penceresinde "Bölünmüş Risk: 2 Giriş, İşlemin Sonucu +1R" yazar. Dosyada böyle işlem varsa Risk Payı ve İşlemin Sonucu sütunları çıkar, ikincisinin toplamı Net R'dir. Yeni kart, soru ya da tıklama yok.
- **NAS100'ün fiyatı** (`lib/market/series` · `measuredCarry`): vadeli fiyat nakit endekse sabit bir oranla (%3.5) indiriliyordu. Oran sabit değildir: gerçek veride iki yılda %3.3 ile %4.5 arasında gezdi, aralık sonunda fiyat 42 puan yüksek kalıyor, doğru okunmuş satırlar fiyatı tutmadığı için reddediliyordu. Oran artık her günün kapanışında nakit endeksten (^NDX) ölçülür; endeks alınamazsa %4.1 kullanılır. Kabul sınırı (binde bir) değişmedi: yanlış okunan fiyat yine yakalanır. Öteki paritelerin fiyatı birebir aynı.
  - Ölçümde kullanılmayan 439 günde sapmanın ortancası binde 0.2, günlerin %99.3'ü sınırın içinde; sabit %4.1'de %88.8, eskisinde %87.5. On bir aracı kurumun 55 uç fiyatından 54'ü sınırın içinde, eskisinde 38'i.
- **Fiyat isteği en az on günlük yapılır** (`lib/market/read` · `askedRange`): kaynak 31 Aralık 2026'dan beri vadelilerde bir haftadan dar isteğe boş dönüyor. Sunucu mumları on günlük parçalarla aldığından, her yeni parçanın ilk haftasında girilen işlemin grafiği ve fiyat analizi boş kalırdı. Yeni başlamış parça artık geriye doğru geniş sorulur, fazlası atılır.
- **MT5 aktarımında başlangıç riski:**
  - Stopu bilinmeyen zararda -1R önerilmiyor. Yalnızca yerinde kapanan işlem 0R önerisi alır; ötekiler elle yazılır.
  - İlk stop sonradan (Emirler ekranından) öğrenilince, sonucu kapanıştaki stopla hesaplanmış kayıt gerçek riskle düzelir: stop genişletildiyse zarar -1R'de kalmaz. Elle yazılmış ya da düzeltilmiş sonuca dokunulmaz.
  - İşlem penceresi ve dosya, ikisi de biliniyor ve farklıysa "İlk Stop" ile "Kapanıştaki Stop"u ayrı yazar.
- **Yön ve Piyasa'nın açıklaması** hesabın tamamını söyler: aynı yönde, yarım saatte bir, aynı stop uzaklığıyla, 2R hedefle, hafta kapanışına kadar; cuma öğleden sonrası ve haftası kapanmamış girişler hariç.
- **Veri:** isteğe bağlı tek yeni alan `fill.account`; eski kayıtlar ve yedekler olduğu gibi okunur, eski sürüme dönülürse alan yok sayılır, kural yayını gerekmez. Fiyat kaydının sürümü 12: yalnızca NAS100 işlemleri yeniden hesaplanır.
- **Kalan sınırlar:** MT5'in Pozisyonlar sekmesi yalnızca kapanıştaki stopu yazar. Ortak bir pozisyon göstermeyen ekranların aynı hesap olduğu bilinemez. Stopu da hedefi de başka olan giriş ayrı işlemdir. Endeks alınamadığı anda aktarılan NAS100 işlemi sabit oranla hesaplanır.
- Doğrulama: 491 testin hepsi dört ayrı saat diliminde geçti; TypeScript ve derleme temiz. Bölünmüş girişleri kendi kuralıyla bulan ikinci bir program 80 uydurma günlükte 10.196 girişin bütün ölçülerini, ekran yazılarını ve dosyalarını ayrıca hesapladı: üç yuvarlama sınırı dışında fark yok; kurala bilerek sokulan on hatanın onunu da yakaladı. Bölünmemiş 20 günlükte iki sürümün 176.008 değeri aynı. Uydurma 180 MT5 hesabının metninde ve 107 hesabın çizilmiş ekranlarında (1.286 pozisyon) eksik, çift ya da yanlış kayıt yok; uydurma ekran gerçek cihazların hepsini temsil etmez.

## MT5 aktarımı: aynı numaralı başka işlem, sonradan gelen bilgi, sonucun kaynağı (1 Ocak 2027)
- **Bilet numarası tek başına kanıt değildir** (`lib/samePosition` · `likeness`). Her sunucu kendi sırasından numara verir, iki hesapta aynısı çıkabilir. Önceden ikinci işlem "zaten kayıtlı" sayılıp kayboluyor, emri ilk işlemin stopunu ve sonucunu değiştirebiliyordu. Artık numara; parite, yön, açılış ve kapanış anı, giriş ve çıkış fiyatı, lot ile birlikte tutmalıdır:
  - Hepsi tutuyorsa ya da biri yanlış okunmuşsa aynı işlemdir. Dakika ile saniye ve platformun saat kayması çelişki değildir.
  - Açıkça başkaysa yeni işlemdir, kendiliğinden eklenir; kayıtlı olan değişmez.
  - Bir kısmı çelişiyorsa satır İncelenecek'e düşer ve kayıttakinin nesi başka olduğunu yazar ("Aynı Numaralı Kayıtta Giriş 3550.00"). Seçilmedikçe kaydedilmez.
  - Emir, ancak saati ya da fiyatı ve lotu da tutan pozisyonu tamamlar. Riski bölünmüş işlemde "aynı numara" ayrıcalığı giriş fiyatı da aynıysa geçerlidir.
  - Prop ile Demo birbirine yalnızca numara da tutunca bağlanır; saati tutan kayıt öteki türdeyse sorulur.
- **Parça parça kapanan pozisyon:** her parçasını ayrı satırda yazan tabloda ikinci parça, ilki önceden kayıtlıysa kayboluyordu. Kayıtlı parça görüntüde kendi satırında duruyorsa öteki eklenir, ikisi tek pozisyon sayılır. Tek başına gelen satır kayıtlı bütünün içinde de olabilir, sorulur.
- **Sonradan okunan hesap anahtarı, lot ve net tutar artık kayda eklenir.** Önceden "zaten kayıtlı" deniyordu: önce A, sonra B, ardından ikisini gösteren görüntü gelince girişler ayrı kalıyordu. Hesap yalnızca aynı görüntüde birlikte görülünce bağlanır. Aynı görüntüyü yeniden yüklemek değişiklik üretmez; yükleme sırası sonucu değiştirmez.
- **Sonucun kaynağı kayıtta tutulur** (`fill.auto`): uygulamanın hesapladığı ya da önerdiği sayı. İlk stop, lot ya da tutar sonradan gelince yalnızca o sonuç yeniden hesaplanır ve durumu da değişir. Formda ya da listede sonuca dokunulunca, aynı sayı bırakılsa da, kaynak silinir ve sonuç bir daha değişmez. Bu sürümden önceki kayıtların kaynağı bilinmez: eksikleri eklenir, sonucu değişmez, platformun söylediği yanında yazar.
  - Stopu bilinmeyen ve girişine yakın kapanan işlemin 0R'si tahmindir, öyle yazar: işlem penceresinde "Tahmini, Stopu Bilinmiyor", Detaylı Analiz'in kapsam yazısında sayısıyla.
  - Yeniden hesap, aktarımdaki kuralla yapılır: giderler girer (endekste gece maliyeti de), lotla tutmayan tutar girmez.
- **Fiyatın yaşı:** yazıda "60 gün" diyordu. Kaynak 5M mumlarını 60 × 24 saat tutar; grafik girişten önceki saatleri de gösterdiği için işlemin fiyatı, girişinin üstünden 59 × 24 saat geçene kadar alınır ve yenilenir. Takvim günü değildir: 59. günün işlemi giriş saatine kadar alınır, sonra alınmaz. Davranış aynı, yazı düzeltildi.
- **Veri:** isteğe bağlı tek yeni alan `fill.auto`. Hiçbir kayıt toplu olarak değiştirilmez; eski kayıtlar ve yedekler olduğu gibi okunur, eski sürüme dönülürse alan yok sayılır, kural yayını gerekmez.
- **Kalan sınırlar:** yalnızca İşlemler sekmesinden aktarılan, aynı saniyede aynı fiyattan açılmış iki pozisyonun çıkışları karışabilir; ikisi de görünüyorsa İncelenecek'e düşer. Emir, pozisyonundan önce tek başına yüklenirse saklanmaz, yeniden seçilmelidir.
- Doğrulama: 510 testin hepsi dört ayrı saat diliminde geçti; TypeScript ve derleme temiz. Durumlar önce test olarak yazıldı (`tests/mt5Rounds.test.ts`): on sekiz testten on altısı önceki sürümde hata verir. Uydurma iki hesabın ekran metinleri 540 kez rastgele sırada, parça parça yüklendi (9.630 pozisyon, 1.804'ünün numarası öteki hesapta da var, 10.962 yükleme): her pozisyon bir kez ve doğru kaydedildi, sonuç hepsini birlikte yüklemekle aynı çıktı. Tek fark, gece maliyeti kadar giden bir endeks işleminde 0.2R'dir: tutardan iki karşılık da çıkabiliyor. Kurala bilerek sokulan 33 hatanın hepsini testler yakaladı. Uydurma ekran gerçek cihazların hepsini temsil etmez.

## MT5 aktarımı: net sonuç iki yolda da aynı, çelişen emir bağlanmaz (1 Ocak 2027)
- **Net zarar artık kazanca dönmez** (`lib/shotMoney` · `paidR`). Fiyat birkaç puan kârda kapanmış ama gece maliyeti ile komisyon kârı aşmış işlemde (net -3 dolar, ilk risk 8 dolar) pozisyon ve emir birlikte yüklenince -0.4R, ilk stop sonradan gelince +0.4R çıkıyordu: ikinci yol, giderler yarım R'yi geçince fiyat farkına dönüyordu. Artık tek hesap var, net tutar bölü ilk riskin dolar karşılığı. İlk aktarım da kaydı sonradan tamamlayan görüntü de onu kayıttaki aynı bilgilerle yapar: bilgiler hangi sırayla gelirse gelsin sonuç aynıdır, aynı görüntüyü yeniden yüklemek bir şey değiştirmez.
  - Platformun yazdığı brüt tutar kayıtta saklanır (`fill.gross`), ekranda görünmez. Lotun sağlamasıdır; endekste bir puanın dolar karşılığı da net tutardan değil ondan çıkar. Birkaç sentlik tutara birden çok karşılık uyuyorsa hiçbiri seçilmez.
  - Bilgi yetmiyorsa sonuç uydurulmaz, satır seçili gelmez ve nedenini yazar: yeni işlemde "Net -3.00 Dolar, Fiyat Kârda: Sonucunu Yaz", kayıtlı işlemde "Fiyatla Tutmuyor, Pozisyonlar Görüntüsünü de Seç". Elle yazılan sonucun işareti net tutarınkidir.
  - Brüt tutarı saklanmamış kayda ilk stop tek başına gelirse sonuç, ancak fiyat da net tutar da aynı R'yi söylüyorsa yenilenir; değilse sorulur. Pozisyonu yeniden yüklenen kaydın sonucunu uygulama yazdıysa düzelir. Elle yazılan ve kaynağı bilinmeyen sonuç hiçbir durumda değişmez.
  - Bölünmüş endeks işleminin sonucu girişlerin yuvarlanmış R'sinden değil, net tutarlarından çıkar (`lib/stake`). Karşılığı bilinmeyen paritede giderler brütteki payları kadar düşülür, önceden hiç sayılmıyordu. Giderlerini de yazan panelde, giderler kârı aştı diye satır kuşkulu sayılmaz.
- **Aynı numara ve aynı saniye, çelişen fiyatı ve lotu geçersiz kılmaz** (`lib/samePosition` · `orderFit`, `lib/shotLegs` · `openerOf`). Girişi 3600 olan işleme, 3550'den 0.09 lotluk emrin stopu bağlanıp sonucunu değiştirebiliyor, doğru emir sonradan gelince düzelmiyordu; girişiyle aynı fiyattaki haftalar önceki emir de bağlanabiliyordu.
  - Emir; numarası, anı, fiyatı ve lotu birlikte tutuyorsa bağlanır. Korunanlar: birkaç puanlık fiyat kayması, yalnızca dakikası bilinen saat, platformun saat kayması, bir kısmı gerçekleşen ya da bir parçası kayıtlı emir, gerçekleştiği an okunamadığı için verildiği an görünen bekleyen emir (en çok bir gün önce).
  - Aynı numaralı adaylardan her bakımdan en yakını seçilir, görüntülerin ve satırların sırası sonucu değiştirmez. Böyle biri yoksa ve stopları başkaysa hiçbiri bağlanmaz. İki görüntünün aynı emir için başka stop yazması da çelişkidir; biri kuşkulu okunmuşsa öteki geçerlidir.
  - Çelişen emir kayıtlı işlemi değiştirmez, sorulur: "Aynı Numaralı Emirde Giriş 3550.00, 0.09 Lot, Stop 3540.00". Pozisyonuyla birlikte yüklenmişse işlem eklenir, emir yalnızca satırda söylenir. Doğru emir tek başına gelince kendiliğinden bağlanır. Öteki hesap türündeki kayıt çelişen emirle ne değişir ne sorulur.
  - Kayıttaki ilk stop emirdekinden başkaysa ikisi yan yana yazar ("Kayıttaki İlk Stop 3540.00, Emirde 3580.00"), yalnızca seçilirse değişir ve sonuç yeniden hesaplanır.
  - Kapanış emri de fiyatı ve lotu tutuyorsa pozisyonundur.
- **Pencere:** sorulan kayıtlı işlemler "Tamamlanacak" başlığının altında durmaz, kendi başlığındadır: "1 Kayıtlı İşlem İncelenecek, Seçmezsen değişmez." Yeni alan, sekme ya da olağan akışta tıklama yok.
- **Veri:** isteğe bağlı tek yeni alan `fill.gross`. Hiçbir kayıt toplu olarak değiştirilmez; eski kayıtlar ve yedekler olduğu gibi okunur, eski sürüme dönülürse alan yok sayılır, kural yayını gerekmez.
- **Kalan sınırlar:** tam girişinde kapanmış, gece maliyeti olan endeks işleminin kaç R olduğu hesaplanamaz, sorulur: brüt tutarı sıfırdır, puanın karşılığı ondan çıkmaz. Kârı her çıkışın kendi kurundan çevrilen parçalı USDJPY pozisyonu İncelenecek'e düşebilir. Aynı saniyede aynı fiyattan açılmış iki pozisyonun çıkışları yalnızca İşlemler sekmesinden ayrılamaz. Fiyat yerine "Market" yazan emir satırı okunmaz, okunamayan satır olarak sayılır; ilk stop ondan alınmaz.
- Doğrulama: 533 testin hepsi dört ayrı saat diliminde geçti; TypeScript ve derleme temiz. İki durum önce test olarak yazıldı (`tests/mt5Costs.test.ts`): yirmi üç testten yirmisi önceki sürümde hata verir, üçü korunan davranışı sınar. Uydurma iki hesabın ekran metinleri, riskin 1.6 katına varan gece maliyetleri ve araya katılan 1.639 çelişen emirle, 450 kez rastgele sırada parça parça yüklendi (8.067 pozisyon, 10.216 yükleme). Önceki sürüm aynı denemede 957 kayda başka emrin stopunu bağlıyor, 243 kayda doğru emri bağlamıyor, 51 sonucu ters işaretle yazıyordu: üçü de sıfır. Uygulamanın hesapladığı 12.409 sonucun hepsi, net tutarın kayıttaki stopla ölçülen riske oranına eşit. Kalan altı fark yukarıdaki sınırlardandır. Kurala bilerek sokulan 75 hatanın hepsini testler yakaladı. Uydurma 107 hesabın çizilmiş ekranlarında (1.286 pozisyon) okuma öncekiyle aynı; uydurma ekran gerçek cihazların hepsini temsil etmez, gerçek bir Emirler ekranı henüz denenmedi.

## MT5'in Emirler ve İşlemler ekranları: telefondaki gerçek düzen (1 Ocak 2027)
- **Emirler: "0.30 / 0.30 at market" yazan satır okunur** (`lib/shotMt5`). Telefon piyasa emrinde fiyat yerine "market" yazar; numara fiyatın altında tek başına, borsa kimliği S/L'nin yanında, yorum en altta durur. Bu satır önceden okunamıyordu: Pozisyonlar ile birlikte seçilince "1 Satır Okunamadı, Elle Ekle" çıkıyor, emirle birlikte verilmiş ilk stop hiç alınmıyordu. Masaüstü listesinin fiyat sütunundaki "market" de tanınır.
- **Fiyatı olmayan emir, anıyla ve lotuyla sınanır** (`lib/samePosition` · `orderFit`). Piyasa emri beklemez: anı pozisyonun açılışı, lotu onunki olmalıdır. Numarası tutup saati ya da lotu tutmayan emir bağlanmaz, sorulur ("Aynı Numaralı Emirde 0.02 Lot, Stop 3580.00"). Numarası görünmeyen emrin saniyesi ve lotu birlikte tutmalıdır. Girişten beşte birden uzak görünen stop ya da hedef yanlış okunmuştur, emrin planı sayılmaz (`lib/shotOpeners` · `plannedLevels`).
- **İşlemler: "Masraflar" giderdir** (`feesIn`). Türkçe ekran komisyonu bu adla yazar. Tanınmadığı için yalnızca bu ekrandan aktarılan işlemde komisyon sonuca girmiyordu: beş pip stoplu, 0.30 lotluk işlem -1.1R yerine -1R çıkardı. Artık Pozisyonlar ekranıyla aynı net tutar çıkar.
- **İşlemler: kapanış, altında yazan "Pozisyon" numarasına göre bağlanır** (`lib/shotLegs` · `fromDeals`). Önceden yalnızca kâr / zararının tuttuğu pozisyona yazılıyordu.
  - Aynı fiyattan açılmış iki pozisyonun kapanışları karışmaz, sorulmaz. Girişi görünmeyen kapanış, tutarı uysa da başka pozisyona yazılmaz; o sırada başka işlem açık olsa da "1 Kapanışın Girişi Görünmüyor" diye söylenir.
  - Numara tek başına kanıt değildir, tutar da tutmalıdır: iki hesapta aynı numara çıkabilir. Hanesi eksik ya da fazla okunan numara aynı sayılır; tek hanesi başka olan, tutarı tutuyorsa eşlenir ama işaretlenir. Ayrıntısı kapalı satırlarda eski kural geçerlidir, numarası yazanların lotu ayrılır.
  - Birkaç parçada gerçekleşen emir tek pozisyondur. Aynı saniyede, aynı lot ve fiyattan iki satırın numaralarından en az ikisi başkaysa iki ayrı işlemdir.
- **Ortası okunamamış numara alınmaz** ("#10000/01"): eksik hali kayda geçmez, öteki okuma tamamlar.
- **Yorumdaki stop değişmedi:** kapatan emrin "[sl …]" yorumu kapanıştaki stoptur, ilk stop sayılmaz. Pozisyonlar satırının ayrıntısı kapalıysa stop ondan alınır.
- **Veri ve pencere:** yeni alan, metin ya da tıklama yok; kayıtlı işlemlere dokunulmaz.
- **Kalan sınırlar:** stopsuz açılıp stopu sonradan konan işlemin ilk stopu bu ekranların hiçbirinde yazmaz; risk kapanıştaki stoptan hesaplanır. Açılış saati görünmeyen (ayrıntısı kapalı) pozisyona, fiyatını yazmayan emrin stopu bağlanmaz. Aynı fiyattan açılmış pozisyonların kapanışları, ayrıntıları kapalıysa yine ayrılamaz, sorulur. İşlemler ekranı hedefi ancak hedefte kapanan işlemde yazar.
- Doğrulama: 550 testin hepsi dört ayrı saat diliminde geçti; TypeScript ve derleme temiz. Yeni on yedi testin (`tests/mt5Market.test.ts`, `tests/mt5Deals.test.ts`) on altısı önceki sürümde hata verir, biri korunan davranışı sınar. Gerçek düzenle çizilmiş 60 uydurma Emirler ekranındaki 415 satırın 189'u okunuyordu, şimdi 415'i; 84 ilk stopun 16'sı alınıyordu, şimdi 84'ü. 60 uydurma İşlemler ekranındaki 217 giderin 80'i okunuyordu, şimdi 216'sı, biri boş kalıyor. Uydurma iki hesap bu düzenle 240 kez rastgele sırada, parça parça yüklendi (4.357 pozisyon, 5.450 yükleme): önceki sürüm 1.226 işleme doğru emri bağlamıyor, beş işleme başkasının kapanışını yazıyordu; ikisi de sıfır. Eski düzenin ekran sınavları (107 hesap) birebir aynı. Kurala bilerek sokulan 111 hatanın hepsini testler yakaladı.

## MT5 aktarımı: bir emir tek pozisyonundur, aynı numara iki karar olabilir (1 Ocak 2027)
- **Emir yalnızca açtığı işlemi tamamlar** (`lib/shotOpeners` · `withOpeners`). İki hesapta aynı numarayı almış iki işlem kayıtlıyken tek emir ikisini de seçili getiriyordu: ikincisinin ilk stopu ve sonucu da değişiyor, +1.5R ve -1R yerine +1.5R ve -0.5R yazıyordu. Artık emrin uyduğu bütün pozisyonlara, görüntüdeki satırlara ve kayıtlı işlemlere birlikte bakılır, en yakını onundur.
  - Yakınlık sırayla çelişki, numara, an, fiyat ve lottur. Emrin anında açılmış pozisyon, lotu onun bir parçası kadar olsa da başka saatte açılandan öncedir.
  - Sıra sonucu değiştirmez: işlemler ve emir ayrı ayrı, tek turda ya da ters sırada yüklense de, aynı emir yeniden yüklense de sonuç aynıdır. Emrin stopunu zaten taşıyan kayıt varsa emir başkasına dağıtılmaz.
  - Ayırt edilemiyorsa kimseye bağlanmaz: kayıtlı işlem İncelenecek'e düşer, yeni işlem eklenir ve emir yalnızca satırında söylenir.
  - Korunanlar: parça parça kapanmış ya da parçaları ayrı kayıtlı pozisyon, bir kısmı gerçekleşen emir, gerçekleştiği an okunamayan bekleyen emir (en çok bir gün önce, fiyatı birebir). Başka saatin yalnızca yakın fiyatlı emri artık kendiliğinden bağlanmaz, sorulur.
  - Yorumunda "[sl …]" ya da "[tp …]" yazan emir kapanışındır, hiçbir pozisyonu açmış sayılmaz.
- **Seçili hesap türünün dışındaki kayıt kendiliğinden değişmez** (`lib/shotImport` · `checked`, `scopedDrafts`). Tek emirle de, pozisyonuyla birlikte de kayıt seçili gelmez: "Prop Kaydı, Seçersen Tamamlanır". Yalnızca kayıtlı işlemler tamamlanırken geçerli tür üst çubukta seçili olandır; yeni işlem varsa eskisi gibi penceredeki seçimdir. Aynı işlem iki türde de kayıtlıysa seçili türdeki tamamlanır.
- **Günlük analizde aynı numara tek karar demek değildir** (`lib/dayOrder` · `sameDecision`). Aynı numaralı, başka saatte ve fiyatta açılmış iki işlem birleşiyordu: biri zarar, öteki kârsa gün "belirsiz" sayılıyor, ikisi de zararsa -2R yerine -1R yazıyordu. Numarayla birlikte açılış da tutmalıdır. Parçalı kapanış, başka hesaptaki kopya, girişi ya da saat dilimi başka okunmuş aynı pozisyon yine bir kez sayılır.
- **Veri ve pencere:** yeni alan, sekme ya da olağan akışta tıklama yok; kayıtlı işlemlere dokunulmaz. Önceki sürümün öteki işleme yazmış olabileceği ilk stop kendiliğinden düzeltilmez.
- **Kalan sınır:** yalnızca öteki hesabın işlemi kayıtlıyken, ondan en çok bir gün önceki, numarası, lotu ve fiyatı birebir aynı emir bekleyen emirden ayırt edilemez, ona bağlanır. Asıl işlem de kayıtlıysa ya da aynı turda yüklenirse emir onundur.
- Doğrulama: 561 testin hepsi dört ayrı saat diliminde geçti; TypeScript ve derleme temiz. Durumlar önce test olarak yazıldı (`tests/mt5Ticket.test.ts`): on bir testin hepsi önceki sürümde hata verir. Uydurma iki hesap, pozisyonlarının yarıya yakını aynı numaralı, rastgele sırada ve Prop ile Demo arasında değişerek 2.500 kez yüklendi (9.220 pozisyon, 26.064 yükleme): kendi emri bağlanmayan işlem, seçili türün dışında kendiliğinden değişen kayıt ve birleşen gün kararı yok; başka emrin stopunu alan 19 kaydın hepsi yukarıdaki sınırdandır. Önceki sürüm bu denemenin yalnızca 500'ünde 490 işleme kendi emrini bağlamıyor, 78 kayda başka emrin stopunu yazıyor, seçili türün dışındaki kaydı 96 kez değiştiriyor, 228 günün kararını birleştiriyordu. Kurala bilerek sokulan 156 hatanın hepsini testler yakaladı. Gerçek pencerede yapay ekranlarla telefon ve masaüstü genişliğinde denendi; numarası gerçekten çakışan iki hesabın ekranı elde yok.

## MT5 aktarımı: eksik ya da çelişen kanıt kesin sonuç sayılmaz (1 Ocak 2027)
- **Bir gideri okunamayan işlem kendiliğinden kaydedilmez** (`lib/shotMoney` · `unseenCost`, `costDoubt`). Komisyon satırı kesik ekranda swap tek başına brüt kârı aşıyordu; önceki sürüm görünen gideri de atıyor, iki zararı +0.7R ve %100 kazanma diye kaydediyor, tam ekran gelince -0.7R ve %0 yazıyordu. Artık ilk ekranda hiçbir şey kaydedilmez, tam ekranla -0.7R çıkar.
  - Okunamayan gider sıfır değildir. Görünen gider sonuçtan düşülür, satır İncelenecek'e düşer: "Komisyonu Görünmüyor, Tamamını Gösteren Görüntüyü de Seç".
  - İstenip kaydedilirse görünen gider kayıtta durur. Ötekini gösteren ekran aynı turda ya da sonra, hangi sırayla gelirse gelsin net tutarı tamamlar ve giderler bir kez düşülür. Tam kayıt eksik ekranla değişmez, elle yazılan sonuç hiç değişmez.
  - İki görüntü aynı gideri başka yazıyorsa çok olanıyla gösterilir ve sorulur; kayıttakinden başka çıkan gider de sorulur ("Swap Kayıtta -5.20, Görüntüde -6.20"). Kuruş yuvarlaması çelişki değildir.
  - İki gider de yazmıyorsa sonuç eskisi gibi fiyat farkındandır; yalnızca giderlerin geri alabileceği kadar küçük kazanç sorulur. Eski kayıtlar yeniden sınıflandırılmaz.
- **Çelişen emir ilk stopu değiştirmez** (`lib/samePosition` · `orderFit`, `lib/shotOpeners`).
  - Başka paritenin emri numarası, saniyesi ve lotu aynı olsa da eşlenmez; paritenin broker eki başka parite sayılmaz. Kapanıştan sonra verilmiş emir açılış emri değildir.
  - Okunmuş iki numara başkaysa aralarındaki fark ne olursa olsun iki ayrı emirdir. Öteki her şeyi tutuyorsa biri yanlış okunmuş olabilir, sorulur: "Aynı Saniyede #2413101 Numaralı Emir Var, Seçersen Stop 3580.00 Yazılır". Hanesi eksik numara okunamamış sayılır.
  - Reddedilen, iptal edilen, süresi dolan ve hâlâ bekleyen emir gerçekleşmemiştir (`lib/shotMt5` · `doneLots`). Bir kısmı gerçekleşen, o kısmıyla geçerlidir.
  - Bekleyen sanılıp başka hesabın aynı numaralı işlemine yazılmış ilk stop, emrin tam anında açılmış asıl işlem ya da kaydın kendi emri görülünce kalkar ve satırda söylenir. Sonuç +1.5R ve -1R olur, önceki sürüm ikinciyi -0.5R bırakıyordu. Gerçek bekleyen emir kaydında kalır.
  - Parça parça kapanan pozisyonda emrin lotu parçaların toplamıyla karşılaştırılır. Sunucunun saati fiyattan başka bulunduysa emirler de o kadar kayar.
- **Takvimde olmayan gün başka güne kaydırılmaz** (`lib/shotBasics` · `isDay`). 30 Şubat 2 Mart diye kaydediliyordu; artık okunamamış sayılır, tablolarda da. Kapanışından sonra açılmış görünen MT5 satırı seçili gelmez, önceki güne de kaydırılmaz: "Kapanışından Sonra Açılmış Görünüyor, Görüntüyü Yeniden Al".
- **Aynı pozisyonun ayrı kapanışları kaybolmaz, iki kez sayılmaz** (`lib/shotLegs`). İki görüntüdeki 0.04 lotluk iki çıkıştan biri kayboluyordu. Sayıları fiyatlarından çıkan iki satır iki kapanıştır: 0.08 lot, ortalama çıkış, tek karar. İşlemler dökümünde de görünen parça ayrıca sayılmaz.
  - Aynı fiyattan ikinci kapanış, saatinin birden çok hanesiyle ayrılır; tek hanesi başka olan aynı satırın yanlış okunmuş halidir.
  - Ayrı görüntüde sonra gelen daha büyük kapanış pozisyonun bütünü de olabilir: toplanmaz, küçüğü sorulur. İşlemler'in yazdığıyla çelişen satır da işaretlenir.
- **Veri ve pencere:** sekme, kart, zorunlu alan ya da olağan akışta tıklama eklenmedi. İsteğe bağlı üç alan: `fill.swap` ve `fill.fees` (yalnızca net tutar bilinmiyorken), `fill.first.at` (yalnızca bekleyen emirde). Kayıtlar toplu olarak değiştirilmez, eski sürüm bu alanları yok sayar, kural yayını gerekmez.
- **Kalan sınırlar:** giderin sağlaması yoktur; tek görüntüde yanlış okunan gider (uydurma ekranlarda 1.821 satırda 10) fark edilmez. Önceki sürümde bekleyen emirden yazılmış ilk stopun anı kayıtta olmadığından kendiliğinden kalkmaz. Yalnızca öteki hesabın işlemi kayıtlıyken emrin onun olmadığı bilinemez. Kapanışlarını ayrı satırlarda yazan gerçek bir MT5 ekranı elde yok, kural uydurma satırlarla sınandı.
- Doğrulama: 574 testin hepsi dört ayrı saat diliminde geçti; TypeScript ve derleme temiz. Durumlar test olarak yazıldı (`tests/mt5Evidence.test.ts`): on üç testin hepsi önceki sürümde hata verir. Rastgele gider, kesik satır, parçalı kapanış ve yabancı emirle 2.000 deneme (4.982 pozisyon, 14.275 yükleme) yalnızca kendiliğinden seçilenler kaydedilerek yapıldı: kazanç yazılan zarar, kaybolan ya da iki kez sayılan kapanış, başka emrin stopu yok, sonunda her kaydın neti ve sonucu tam bilgininkiyle aynı. Önceki sürüm aynı sınavın 500 denemesinde 103 adımda zararlı işlemi kazanç gösteriyor, 128 pozisyonun lotunu, 143'ünün sonucunu yanlış bırakıyor, 41'ine başka emrin stopunu yazıyordu. Kurala bilerek sokulan 274 hatanın hepsini testler yakaladı. Uydurma ekran görüntüleriyle gerçek pencerede telefon ve masaüstü genişliğinde denendi; komisyonu kesik ekran hiçbir şey kaydetmiyor, tam ekran iki işlem, -0.7R ve %0 yazıyor.

## MT5 aktarımı: bütün ile son parçası iki kez sayılmaz, emir durumu Türkçe de okunur (2 Ocak 2027)
- **Pozisyonun bütünü ile aynı saniyede kapanan son parçası birlikte seçilmez** (`lib/shotParts` · `mayContain`). Toplam satırı (0.08 lot) ile son kapanış (0.04 lot) ayrı görüntülerde gelince ikisi de kaydediliyordu: 0.12 lot, +1.7R. Artık büyüğü alınır, +1.5R; küçüğü İncelenecek'te sorulur: "Bu Pozisyonun 0.08 Lotu Listede, Ayrı Kapanışsa Seç". Görüntülerin sırası ve tekrarı sonucu değiştirmez, hiçbir satır silinmez.
  - Parçaların hepsi de görünüyorsa lotları, ağırlıklı çıkışları ve son anları bütünü verir: bir kez sayılır, sorulmaz. Parçaların hepsi aynı fiyattan kapanmışsa bu kanıt değildir, sorulur. Parçaları ayrı ayrı kayıtlı pozisyonun bütünü de yeniden eklenmez.
  - Gerçekten ayrı gerçekleşen parçalar korunur: yan yana duran satırlar, aynı saniyede iki fiyattan kapanan emir, numarası başka bölünmüş girişler. İki satırın tutarı da kendi çıkışını ve lotunu söylüyorsa biri ötekinin yanlış okunmuş hali sayılmaz (`lib/samePosition` · `bothSound`).
  - Açılış emrinin lotu bütünün lotuyla karşılaştırılır; toplam satırı parçalarıyla birlikte görününce emir artık çelişkili sayılmaz (`lib/shotOpeners` · `lotsOf`).
- **İşlemler dökümü hangi kapanışın kayıtlı olduğunu söyler** (`lib/shotParts` · `split`). Döküm pozisyonun kapanışlarını tek tek taşır; kayıtların hangilerini yazdığı toplamlarından bulunur.
  - Yalnızca bir parça kayıtlıysa eksik kapanış yeni işlem olarak gelir, ilk stopu kayıtlı parçanınkidir.
  - Hem bütünü hem parçası kayıtlıysa kayıt incelemeye çıkar: "İki Kez Sayılıyor: 0.04 Lotu Ayrı Kayıtta, Seçersen Düzelir". Kendiliğinden seçilmez. Seçilirse bütünün kaydı yalnızca kalan kapanışı yazar; iki kaydın toplamı 0.08 lot ve +1.5R olur. Kayıt, not ya da görsel silinmez.
  - Bütünün sonucu elle yazılmışsa ya da parçalarının hepsi ayrıca kayıtlıysa hiçbir şey değiştirilmez, silinecek kayıt söylenir.
  - Fiyat sınamasında ortalama çıkış değil son kapanış sınanır (`lib/shotMatch` · `checkRow`).
- **Emrin durumu harflerinden bağımsız okunur** (`lib/shotMt5` · `stateOf`). "İptal edildi" ve "Süresi doldu" büyük İ ile ü yüzünden tanınmıyor, gerçekleşmemiş emir ilk stopu değiştiriyordu (+3R yerine +1.5R). Durum artık küçük harfe ve işaretsiz harflere çevrilerek aranır: "İPTAL EDİLDİ", "iptal edildi", "EXPİRED" aynıdır. Okuyucunun benzeriyle yazdıkları da ("lptal", "Siiresi", "SURES/") tanınır.
  - Lotu tam yazan iptal ya da süre dolumu gerçekleşme kanıtı değildir. Bir kısmı gerçekleşen emir ("0.10 / 0.04 İptal edildi", "PARTİAL") o kısmıyla geçerlidir, "FİLLED" ve "Gerçekleşti" tamdır. Türkçede "Doldu" tek başına gerçekleşti de demek olduğundan iptal sayılmaz.
- **Veri ve pencere:** kayıtta yeni alan yok, olağan akışta yeni tıklama yok. Eski kayıtlar toplu düzeltilmez; iki kez kayıtlı pozisyon yalnızca dökümü yüklenince bulunur.
- **Kalan sınırlar:** fiyat kaynağı açıkken toplam satırının ortalama çıkışı o dakikada hiç görülmemiş bir fiyat olabilir; o zaman toplam da incelemeye düşer. Yalnızca görüntülerle gelen toplam ve son parça hep sorulur, döküm gelmeden hangisi olduğu söylenemez. Kapanışlarını ayrı satırlarda yazan gerçek bir MT5 ekranı elde yok, kural uydurma ekranlarla sınandı.
- Doğrulama: 586 testin hepsi dört ayrı saat diliminde geçti; TypeScript ve derleme temiz. Durumlar test olarak yazıldı (`tests/mt5Parts.test.ts`, `tests/mt5Evidence.test.ts`): yeni ve genişletilen on üç testin hepsi önceki sürümde hata verir. Toplam satırı, tek tek ve yan yana kapanışlar, döküm ve emirle 1.600 rastgele deneme (2.331 pozisyon, 28.000 yükleme) yalnızca kendiliğinden seçilenler kaydedilerek yapıldı: iki kez sayılan ya da eksik kalan kapanış, yanlış net ve yanlış ilk stop yok. Önceki sürüm aynı sınavın 500 denemesinde 126 adımda kapanışı iki kez sayıyor, sonunda 53 pozisyonu fazla, 125'ini eksik lotla bırakıyordu. Yirmi altı durum yazısı 208 uydurma emir ekranında okundu: hepsi doğru, önceki sürüm 14'ünü gerçekleşmiş sayıyordu. Kurallara bilerek sokulan 379 hatanın hepsini testler yakaladı. Uydurma ekran görüntüleriyle gerçek pencerede telefon ve masaüstü genişliğinde, fiyat kaynağı açık ve kapalı denendi: toplam ile son parça iki sırada da +1.5R ve 0.08 lot.
