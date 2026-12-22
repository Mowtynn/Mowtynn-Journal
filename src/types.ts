/** İşlemin kayıtlı hesap tipi (eski kayıtlarda Challenge / Funded; yenilerde yalnızca DEMO = hesapsız) */
export type PlatformCategory = 'FUNDED' | 'CHALLENGE' | 'DEMO';
/** Hesap türü: Prop ya da Hesapsız (demo / backtest). Üst çubuktaki kapsam seçici de bu ikisidir. */
export type AccountCategory = 'PROP' | 'DEMO';

export const ASIA_RANGE_TYPES = ['Range', 'Trend', 'Swept'] as const;
type AsiaRangeType = (typeof ASIA_RANGE_TYPES)[number];
/** Formda seçilebilenler. "Swept" kaldırıldı: yalnızca eski kayıtlarda görünür. */
export const ASIA_RANGE_FORM_TYPES: readonly AsiaRangeType[] = ['Range', 'Trend'];

export interface Trade {
  id: string;
  asset: string;            // e.g., BTC/USDT, ETH/USDT, AAPL
  type: 'LONG' | 'SHORT';   // Trade direction
  rr: number;               // Sonuç (R): artı kazanç, eksi kayıp, 0 başabaş
  status: 'WIN' | 'LOSS' | 'BREAKEVEN'; // Formda seçilmez: kayıtta R'nin işaretinden yazılır
  notes: string;            // Analysis notes, setup descriptions
  screenshot: string | null; // Base64 data URI of compressed screenshot
  createdAt: number;        // Timestamp of entry
  /** Prop hesabında alınan işlem (yeni kayıtlar). Hesapsızda accountCategory = 'DEMO'. Okumak için getTradeAccountKind. */
  prop?: boolean;
  accountCategory?: PlatformCategory; // DEMO = hesapsız; eski kayıtlarda Challenge / Funded
  session?: string;         // Session: giriş saatinden otomatik (Asia, London, NY AM …); formda değiştirilebilir
  trend?: string;           // İşlem Tipi (eski adı Trend Yapısı): Continuation / Reversal
  /**
   * Giriş saati, Türkiye saatiyle "HH:mm" (23 Aralık 2026'dan beri; POI Sweep Time'ın yerine). Session ve saat analizleri
   * New York karşılığını kullanır: `entryNyClock()`.
   */
  entryClock?: string;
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

/** Alınan payout: Prop sekmesinde kaydedilir (hesap takibi yok) */
export interface Payout {
  id: string;
  date: string;     // YYYY-MM-DD
  amount: number;   // elime geçen net tutar ($)
  firm: string;     // prop firması (ör. FTMO)
  note?: string;
  createdAt: number;
}

export interface WeeklyAnswers {
  good: string;   // Bu hafta neyi iyi yaptım?
  avoid: string;  // Neyi tekrar etmemeliyim?
  focus: string;  // Gelecek haftanın tek odağı
}

/** Önceki değerlendirmede yazılan odağa bu hafta uyuldu mu (kullanıcının kendi işareti) */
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
  /** Haftalık değerlendirme cevapları (yalnızca haftalık kayıtta; istatistikler saklanmaz, işlemlerden hesaplanır) */
  weekly?: WeeklyAnswers;
  /** Haftalık kayıtta: geçen haftadan gelen odağa uyum (Ayarlar belgesi değil; kayıt üst düzeyinde tutulur) */
  focusKept?: FocusKept;
  createdAt: number;
  updatedAt: number;
}

export interface TradeStats {
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  breakevenTrades: number;
  winRate: number;         // Yüzde (kazanç / tüm işlemler)
  bestAsset: string;
  worstAsset: string;
  netR: number;
  averageWinRR: number;
  averageLossRR: number;
  profitFactorRR: number;
  largestWinRR: number;
  largestLossRR: number;
  expectancyRR: number;
  weeklyR: number;        // son 7 gün
  monthlyR: number;       // son 30 gün
  // Kart ayrıntıları
  bestAssetR: number;
  bestAssetCount: number;
  worstAssetR: number;
  worstAssetCount: number;
  /** En az `minPairTrades` işlemli parite sayısı (en verimli / verimsiz yalnızca bunlar arasından seçilir) */
  rankedPairs: number;
  /** En çok işlem alınan parite ve işlem sayısı (eşik dolmadan kartta ilerleme göstermek için) */
  mostTradedAsset: string;
  mostTradedCount: number;
  weeklyCount: number;
  weeklyWins: number;
  monthlyCount: number;
  monthlyWins: number;
  grossWinR: number;
  grossLossR: number;
}

/** İşlem listesinin kendi süzgeçleri: arama, sıralama, tarih aralığı (diğerleri üstteki Filtreleme Menüsü'nde) */
export interface TradeFilter {
  search: string;
  sortBy: 'dateDes' | 'dateAsc' | 'assetAsc' | 'assetDes' | 'typeAsc' | 'typeDes' | 'rrAsc' | 'rrDes' | 'platformAsc' | 'platformDes' | 'timeAsc' | 'timeDes';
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
  basicInfoCard?: string;
  financialCard?: string;
  setupCard?: string;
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

