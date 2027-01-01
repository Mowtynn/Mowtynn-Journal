/** İşlemin kayıtlı hesap tipi (eski kayıtlarda Challenge / Funded; yenilerde yalnızca DEMO) */
export type PlatformCategory = 'FUNDED' | 'CHALLENGE' | 'DEMO';
/** Hesap türü: Prop ya da Demo. Üst çubuktaki kapsam seçici de bu ikisidir. */
export type AccountCategory = 'PROP' | 'DEMO';

export const ASIA_RANGE_TYPES = ['Range', 'Trend', 'Swept'] as const;
type AsiaRangeType = (typeof ASIA_RANGE_TYPES)[number];

export interface Trade {
  id: string;
  asset: string;            // e.g., BTC/USDT, ETH/USDT, AAPL
  type: 'LONG' | 'SHORT';   // Trade direction
  rr: number;               // Sonuç (R), tek ondalık
  status: 'WIN' | 'LOSS' | 'BREAKEVEN'; // Formda seçilmez, R'den gelir (tradeModel · statusOfR)
  notes: string;            // Analysis notes, setup descriptions
  screenshot: string | null; // Base64 data URI of compressed screenshot
  createdAt: number;        // Timestamp of entry
  /** Prop hesabında alınan işlem (yeni kayıtlar). Demoda accountCategory = 'DEMO'. Okumak için getTradeAccountKind. */
  prop?: boolean;
  accountCategory?: PlatformCategory; // DEMO = Demo; eski kayıtlarda Challenge / Funded
  session?: string;         // Session: ASIA, LON ya da NY; giriş saatinden otomatik, formda değiştirilebilir
  /** İşlem Tipi (Continuation / Reversal), elle seçildiyse. Boşsa fiyattan bulunan geçerlidir; okumak için `trendOf` (lib/market/stored) */
  trend?: string;
  /** Giriş saati, New York saatiyle "HH:mm" (23 Aralık 2026'dan beri; POI Sweep Time'ın yerine) */
  entryNy?: string;
  /** Eski biçim: Türkiye saatiyle giriş. Okunurken `entryNy`'ye çevrilir ve silinir (normalizeTrade) */
  entryClock?: string;
  /** Eski: plana uygun muydu (Aralık 2026'da kalktı; işaretlenmiş değer kayıtta, yedekte ve dışa aktarımda durur) */
  onPlan?: boolean;
  /** İşlemin platformdaki hali (ekran görüntüsünden): fiyatlar, gerçek anlar, işlem numarası */
  fill?: TradeFill;
  /** Fiyattan hesaplanan kayıt (lib/market/read · MarketRecord), JSON metni: grafikler, işlem tipi, girişten sonra ne olduğu */
  market?: string;
  /** 25-30 Aralık 2026'da elle düzeltilmiş giriş sebebi ve 5M onayı: artık hiçbir ekranda yok, kayıtta durur */
  reason?: string;
  confirmed?: boolean;
  /**
   * Kaldırılmış girdiler (Aralık 2026): Seviye, POI Sweep Time, Target ve Confirmations formda, filtrelerde ve analizlerde
   * yok. Eski kayıtlarda saklı kalır (silinmez); işlem detayında ve dışa aktarımda yalnızca doluysa görünür.
   */
  level?: string;           // Seviye: Asia'nın ötesindeki referans (PDH/PDL … CRT ya da yalnızca FVG)
  sweepTime?: string;       // POI Sweep saati, New York saatiyle "HH:mm" (giriş saati değil)
  target?: string;          // Hedeflenen likidite (Asia H/L, CRT ucu, PDH/PDL, LRLR, FVG …)
  /** Confirmations (çoklu seçim): ör. SMT, cTrend, LRLR. `tradeConfirmations()` ile okunur. */
  confirmationTags?: string[];
  /**
   * Eski tek seçimli Confirmations (Premium / Discount...). Okunurken `confirmationTags`'e taşınır ve silinir
   * (normalizeTrade); yalnızca henüz normalize edilmemiş eski kayıtlarda görünür.
   */
  premiumDiscount?: string;
  /** Eski sürümün strateji alanı: artık formda, filtrelerde ve analizlerde yok; eski kayıtlarda saklı kalır. */
  strategy?: string;
  asiaRange?: AsiaRangeType; // Asia Range davranışı: Range / Trend (eski kayıtlarda Swept)
  poiTimeframe?: string;    // Eski: Tynn bölgesinin zaman dilimi (Aralık 2026'da formdan kalktı; eski değer korunur)
  quickEntry?: boolean;     // Hızlı kayıtla girildi; ayrıntılar sonra tamamlanacak
  /**
   * Kaldırılmış girdiler: formda, filtrelerde ve analizlerde yok. Eski kayıtlarda saklı kalır (silinmez),
   * yalnızca bozuk değer temizliği ve yedek kurtarma bunları tanır.
   */
  stopPips?: number;
  tpPips?: number;
  asiaRangePips?: number;
  timeframe?: string;
  htfTimeframe?: string;
  confirmations?: string[];
  management?: string[];
  afterExitTp?: boolean;
  exitAt?: number;
  platform?: string;        // Eski prop hesap takibi: hesabın adı
  accountId?: string;       // Eski prop hesap takibi: PropAccount.id
  accountStage?: number;    // Eski prop hesap takibi: 1, 2, 3 = Phase, 0 = Funded
  riskPct?: number;         // Risk (%)
  riskAmount?: number;      // Riskin dolar karşılığı
  entryModels?: string[];   // Entry Model
  tpTargets?: string[];     // Target
  asiaRangeFvg?: string;    // Asia Range FVG (1H)
  newsDay?: boolean;        // News Day / Bank Holiday: true = Var, false = Yok
  planFidelity?: string | null; // Setup Kalitesi (A+ / A / B-C): kaldırıldı
}

/** Fiyattan bulunanın elle düzeltilmesi; `undefined` düzeltmeyi kaldırır */
export type TradeFix = Partial<Pick<Trade, 'trend'>>;

/** İşlemin MT5'teki / platformdaki hali: grafiği çizmek ve aynı işlemi iki kez eklememek için kayıtla birlikte saklanır */
export interface TradeFill {
  /** Parça parça açılıp kapandıysa lotla ağırlıklı ortalama */
  entry: number;
  exit: number;
  /** Platform kapanıştaki son hallerini yazar */
  stop?: number;
  target?: number;
  /**
   * Emirle verilen ilk stop ve hedef; yalnızca emri de okunduysa. `at`: pozisyondan önce verilmiş (bekleyen) emirden alındıysa o emrin anı; aynı
   * numarayla o anda açılmış başka bir pozisyon çıkarsa emir onundur, buradan kalkar
   */
  first?: { stop?: number; target?: number; at?: number };
  /** Stopta ya da hedefte kapandığı platformda yazıyor */
  by?: 'sl' | 'tp';
  /** Gerçek an (ms). Saniyesi ekranda yazmıyorsa tam dakikadır */
  openedAt?: number;
  /** Son parçanın kapandığı an */
  closedAt: number;
  ticket?: string;
  /** Platformdaki parite adı, lot ve hesaba geçen tutar (giderler düşülmüş). Sonuç tutarın ilk riske oranıdır (shotMoney · paidR), riski bölünmüş girişin payı da ondan */
  symbol?: string;
  lots?: number;
  net?: number;
  /** Giderler hariç kâr / zarar; `net` ile farkı giderlerdir. Lotun ve tutarın sağlamasıdır, endekste puanın dolar karşılığı da ondan çıkar */
  gross?: number;
  /** Ekranda yazan gider, yalnızca öteki okunamadığı için `net` bilinmiyorken (eksi; 0 yazıyorsa 0). Öteki de öğrenilince `net` yazılır, bunlar kalkar */
  swap?: number;
  fees?: number;
  /**
   * Uygulamanın bu fiyatlardan yazdığı sonuç (R): hesaplanan ya da, stop bilinmiyor ve işlem girişine yakın kapandıysa, önerilen 0. Kayıttaki
   * sonuç hâlâ buysa sonradan okunan stop, lot ve tutarla düzelir. Sonuca elle dokunulunca silinir. Yoksa sonuç elle yazılmıştır ya da kaynağı
   * bilinmez (Ocak 2027 öncesi) ve hiç değişmez
   */
  auto?: number;
  /** Aynı hesabın ekranında birlikte görülen pozisyonların ortak anahtarı; hesap numarası değildir. Birden çoksa (boşlukla) hepsi aynı hesaptır */
  account?: string;
}

/** Alınan payout: Prop sekmesinde kaydedilir (hesap takibi yok) */
export interface Payout {
  id: string;
  date: string;     // YYYY-MM-DD
  amount: number;   // elime geçen net tutar ($)
  firm: string;     // prop firması (ör. FTMO)
  note?: string;
  createdAt: number;
}

/** Eski haftalık değerlendirmenin yazılı cevapları (Aralık 2026'da kalktı; yazılmış haftalar Geçmiş Haftalar'da okunur) */
export interface WeeklyAnswers {
  good: string;   // Bu hafta neyi iyi yaptım?
  avoid: string;  // Neyi tekrar etmemeliyim?
  focus: string;  // Gelecek haftanın tek odağı
}

/** Eski kayıtlarda: önceki haftada yazılan odağa uyuldu mu */
export type FocusKept = 'yes' | 'partly' | 'no';
export const FOCUS_KEPT_VALUES: readonly FocusKept[] = ['yes', 'partly', 'no'];

export interface JournalEntry {
  id: string;
  date: string; // YYYY-MM-DD format
  title: string;
  content: string;
  mood?: 'excellent' | 'good' | 'neutral' | 'bad' | 'terrible';
  tags?: string[];
  isFavorite?: boolean;
  /** Eski haftalık değerlendirmenin cevapları (istatistikler saklanmaz, işlemlerden hesaplanır) */
  weekly?: WeeklyAnswers;
  /** Eski haftalık kayıtta: geçen haftadan gelen odağa uyum */
  focusKept?: FocusKept;
  createdAt: number;
  updatedAt: number;
}

/** İşlem listesinin kendi süzgeçleri: arama, sıralama, tarih aralığı (diğerleri Filtreler penceresinde) */
export interface TradeFilter {
  search: string;
  sortBy: 'dateDes' | 'dateAsc' | 'assetAsc' | 'assetDes' | 'typeAsc' | 'typeDes' | 'rrAsc' | 'rrDes' | 'timeAsc' | 'timeDes';
  startDate?: string;
  endDate?: string;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
  isPinned?: boolean;
}

export interface DefinitionTitles {
  platforms: string;
  assets: string;
  sessions: string;
  trendTypes?: string;
  premiumDiscounts?: string;
  poiTimeframes?: string;
  levels?: string;
  // Listesi olmayan form alanlarının başlıkları (Tanımlamalar > Form Başlıkları)
  direction?: string;
  tradeDate?: string;
  rr?: string;
  chartLink?: string;
  entryClock?: string;
  asiaRange?: string;
  sweepTime?: string;
  target?: string;
  notesCard?: string;
}

