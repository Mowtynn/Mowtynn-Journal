import { DefinitionTitles, AccountCategory, PlatformCategory } from "../types";

/**
 * İşlemin hesap türü: Prop ya da Hesapsız. Yeni kayıtlarda `prop: true` / `accountCategory: 'DEMO'`;
 * eski kayıtlarda Challenge / Funded (ya da bir prop hesabına bağlı) olanlar Prop sayılır.
 */
export function getTradeAccountKind(trade: { prop?: boolean; accountCategory?: PlatformCategory; accountId?: string }): AccountCategory {
  if (trade.accountCategory === 'DEMO') return 'DEMO';
  if (trade.prop === true || trade.accountCategory === 'FUNDED' || trade.accountCategory === 'CHALLENGE' || trade.accountId) return 'PROP';
  return 'DEMO';
}

/** Hesap türü etiketleri (üst seçici, işlem listesi) */
export const ACCOUNT_KIND_LABELS: Record<AccountCategory, string> = {
  PROP: 'Prop',
  DEMO: 'Hesapsız',
};

/** İşlemin hesap etiketi: "Prop" ya da "Hesapsız" */
export function getTradeAccountName(trade: { prop?: boolean; accountCategory?: PlatformCategory; accountId?: string }): string {
  return ACCOUNT_KIND_LABELS[getTradeAccountKind(trade)];
}

/** Hesap türü rozet renkleri — her yerde aynı: Prop mavi, Hesapsız amber */
export const ACCOUNT_KIND_BADGE: Record<AccountCategory, string> = {
  PROP: 'bg-blue-500/10 text-blue-300 border-blue-500/30',
  DEMO: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
};
export const DEFAULT_SESSIONS = ["London", "NY AM"];
export const DEFAULT_ASSETS = ["EURUSD", "GBPUSD", "XAUUSD", "NQ100", "BTCUSDT"];
export const DEFAULT_TREND_TYPES = [
  "Continuation",
  "Reversal"
];
/**
 * Confirmations (çoklu): SMT (DXY'a karşı), cTrend (HTF bias'a karşı işlem), LRLR, 2nd Entry (Tynn sonrası ek giriş),
 * SMT Sweep (gap'siz seviye işlemi: seviye DXY'a karşı SMT ile alınır; SMT'yi de içerir). Tanımlamalar'dan değiştirilir.
 */
export const DEFAULT_PREMIUM_DISCOUNTS = ["SMT", "cTrend", "LRLR", "2nd Entry", "SMT Sweep"];
/** Modelden önceki varsayılan Confirmations (göçte yalnızca bunlar kaldırılır; kullanıcının eklediği etiketler kalır) */
export const LEGACY_PREMIUM_DISCOUNTS = ["Premium", "Discount", "Equilibrium / OTE"];
/**
 * Eski POI Timeframe listesi (Aralık 2026'da formdan kalktı; POI bölgesi İşlem Tipi ve SMT Sweep etiketinden türetilir).
 * Eski işlemlerde kayıtlı değerler okunmaya ve analizde kullanılmaya devam eder.
 */
export const DEFAULT_POI_TIMEFRAMES = ["1H", "4H", "Daily", "Weekly", "SMT Sweep"];
export const LEGACY_POI_TIMEFRAMES = ["15M", "1H", "4H", "Daily"];
/**
 * Seviye (tek seçim): Asia'nın ötesindeki referans. Yolda PDH/PWH/PMH ya da CRT ucu alındıysa o seviye; alınmadıysa
 * FVG (yalnızca gap; continuation'da Asia içindeki 1H FVG de FVG); fiyat Asia high/low'un kendisinde gap'siz, SMT ile
 * döndüyse SMT Sweep. Asia H/L seviye değildir: her reversal'ın ön koşulu (süpürülen taraf yönden türetilir).
 * Target'ın ayrı listesi var (Aralık 2026'ya kadar iki alan bu listeyi paylaşıyordu). Tanımlamalar'dan değiştirilir.
 */
export const DEFAULT_LEVELS = ["PDH/PDL", "PWH/PWL", "PMH/PML", "CRT", "FVG", "SMT Sweep"];
/**
 * Target (tek seçim): hedeflenen likidite, hedef sırasıyla: Asia high/low, CRT ucu, PDH/PWH/PMH, LRLR; yakında
 * likidite yoksa HTF FVG. Tanımlamalar'dan değiştirilir.
 */
export const DEFAULT_TARGETS = ["Asia H/L", "CRT", "PDH/PDL", "PWH/PWL", "PMH/PML", "LRLR", "FVG"];

/**
 * Girdi değerlerinin yeni adları (Aralık 2026): girdiler İngilizce; CRT mumları tek "CRT".
 * Hem tanım listelerine (bir kez) hem işlemlere (okunurken) uygulanır. Anahtarlar küçük harf.
 */
export const VALUE_RENAMES: Record<"poiTimeframe" | "level" | "confirmation", Record<string, string>> = {
  // 4H gap içindeki 1H işlemleri 4H'dir (işlemi taşıyan bölge)
  poiTimeframe: { "1h (4h içinde)": "4H", "1h(infvg)": "4H", "gap yok": "SMT Sweep", "no gap": "SMT Sweep" },
  level: { "crt 01:00": "CRT", "crt 05:00": "CRT" },
  confirmation: { "2. giriş": "2nd Entry" },
};
export const renameValue = (kind: keyof typeof VALUE_RENAMES, v: string): string =>
  VALUE_RENAMES[kind][v.trim().toLocaleLowerCase("tr")] ?? v;
/** Büyük harfe çevrilmeyen değer (şu an yok: tüm girdiler büyük harf). Eski kayıt uyumu için tutulur. */
export const keepCase = (_v?: string | null): boolean => false;

/** Listesi olmayan form alanlarının başlıkları: Tanımlamalar > Form Başlıkları'ndan değiştirilir (Target'ın başlığı kendi sekmesinde). */
export const FORM_LABEL_KEYS = [
  "basicInfoCard", "financialCard", "setupCard", "notesCard", "direction", "tradeDate",
  "rr", "chartLink", "sweepTime",
] as const;

export const DEFAULT_DEFINITION_TITLES: DefinitionTitles = {
  platforms: "Hesap",
  assets: "Parite",
  sessions: "Session",
  trendTypes: "İşlem Tipi",
  premiumDiscounts: "Confirmations",
  poiTimeframes: "POI Timeframe",
  levels: "Seviye",
  basicInfoCard: "Temel Bilgiler",
  financialCard: "Sonuç",
  setupCard: "Kurulum",
  notesCard: "Analiz & Notlar",
  direction: "Yön",
  tradeDate: "Tarih",
  rr: "Sonuç R",
  chartLink: "Grafik Linki",
  asiaRange: "Asia Range",
  sweepTime: "POI Sweep Time",
  target: "Target",
};

/**
 * Uygulamada geçen İngilizce terimler (i → I). Listede olmayan kelimeler Türkçe kabul edilir (i → İ):
 * arayüz Türkçe olduğu için varsayılan Türkçedir; tamamı zaten büyük harf olan kısaltmalar (FVG, NY AM) olduğu gibi kalır.
 */
const EN_WORDS = new Set([
  "asia", "high", "low", "session", "sessions", "timeframe", "timeframes", "time", "entry", "model", "models", "target", "targets",
  "confirmation", "confirmations", "continuation", "reversal", "premium", "discount", "equilibrium", "mitigation", "breaker",
  "holiday", "news", "day", "bank", "win", "wins", "rate", "profit", "factor", "loss", "drawdown", "recovery", "range", "fvg",
  "ifvg", "liquidity", "sweep", "trend", "setup", "live", "test", "backtest", "funded", "challenge", "phase", "stop", "pip", "pips",
  "trading", "journal", "iphone", "ipad", "order", "block", "fair", "value", "gap", "inverse", "displacement", "market", "structure",
  "shift", "break", "silver", "bullet", "judas", "swing", "london", "york", "new", "tokyo", "sydney", "firm", "kill", "zone", "killzone",
  "edge", "lab", "filter", "filters", "link", "chart", "tradingview", "breakeven", "short", "long", "limit", "ratio",
  "matrix", "insight", "insights", "high/low", "pdh", "pdl", "ote", "smt", "mss", "bos", "choch", "sibi", "bisi", "silver",
  "with", "mowtynn", "testfirm", "pip'", "sharpe", "sortino", "kelly", "sqn", "minimum", "maximum",
  "imbalance", "rejection", "retest", "internal", "external", "intraday", "daily", "weekly", "monthly", "open", "close", "midnight",
  "unicorn", "turtle", "soup", "power", "three", "consolidation", "expansion", "retracement", "accumulation", "manipulation",
  "distribution", "previous", "week", "inside", "outside", "candle", "wick", "body", "level", "levels", "point", "points", "pivot",
  "fib", "fibonacci", "volume", "profile", "vwap", "trendline", "channel", "flag", "wedge", "triangle", "double", "top", "bottom",
  "head", "shoulders", "engulfing", "pin", "bar", "doji", "hammer", "star", "morning", "evening", "deep", "shallow", "fill", "filled",
  "mitigated", "unmitigated", "valid", "invalid", "confluence", "bias", "bullish", "bearish", "neutral", "scalp", "swing", "position",
  "first", "second", "third", "pullback", "spike", "mitigation block", "propulsion", "vacuum", "void", "institutional", "algorithm",
  "silver bullet", "macro", "quarter", "quarterly", "theory", "in", "out", "is",
]);

/** Her zaman büyük harf yazılan kısaltmalar (girdi küçük yazılsa da): fvg → FVG, ny am → NY AM */
const ABBREVIATIONS = new Set([
  "fvg", "ifvg", "ob", "bb", "mb", "rb", "mss", "bos", "choch", "smt", "ote", "pdh", "pdl", "pwh", "pwl", "pmh", "pml", "ny", "am", "pm",
  "kz", "htf", "ltf", "ict", "eq", "cisd", "sibi", "bisi", "bpr", "rr", "tp", "sl", "be", "nq", "es", "ym", "dxy", "usd", "eur", "gbp",
  "jpy", "chf", "cad", "aud", "nzd", "xau", "xag", "btc", "eth", "ftmo", "ote", "nwog", "ndog", "rth", "eth", "cpi", "nfp", "fomc",
  "ppi", "gdp", "pmi", "ecb", "boe", "fed", "ath", "atl", "adr", "atr", "sma", "ema", "rsi", "macd", "vwap", "poi", "ssl", "bsl",
  "erl", "irl", "pd", "mt4", "mt5", "tv", "kpi", "roi", "pnl", "id", "bos/choch",
]);
/** Küçük kalan bağlaçlar (başlıkta ilk kelime değilse) */
const CONNECTORS = new Set(["ve", "veya", "ile", "ya", "da", "de", "ki", "vs", "vs.", "x", "of", "and", "or", "the", "to", "for", "on", "at", "by"]);

/**
 * Girdiler, tanımlar, özel isimler ve başlıklar için her kelimenin ilk harfi büyük (Türkçe / İngilizce kurallı):
 * "asia range" → "Asia Range", "giriş modeli" → "Giriş Modeli", "inverse fvg" → "Inverse FVG".
 * Kasıtlı büyük harfler korunur (FVG, iFVG, NY AM, A+, B-C, PD ARRAY); rakamla başlayan parçalar (5M, 10K) aynen kalır.
 */
const titleCache = new Map<string, string>();
export function titleCase(text: string | undefined | null): string {
  if (typeof text !== "string") return "";
  const key = text;
  const hit = titleCache.get(key);
  if (hit !== undefined) return hit;
  let wordIndex = 0;
  const res = key
    .trim()
    .replace(/\s+/g, " ")
    .split(/([\s/\-()&,+:·|]+)/)
    .map((part) => {
      if (!part || /^[\s/\-()&,+:·|]+$/.test(part)) return part;
      const first = wordIndex === 0;
      wordIndex++;
      const m = part.match(/^([^A-Za-zÇĞİÖŞÜçğıöşü]*)([A-Za-zÇĞİÖŞÜçğıöşü])(.*)$/);
      if (!m) return part; // rakam / sembol
      const [, lead, ch, rest] = m;
      if (lead && /\d/.test(lead)) return part; // 5M, 10K, 3.
      const lower = part.toLocaleLowerCase("tr-TR").replace(/[^a-zçğıöşü0-9]/gi, "");
      const enLower = part.toLowerCase().replace(/[^a-z0-9]/g, "");
      // Kasıtlı büyük harf (FVG, iFVG, PnL) korunur
      if (/[A-ZÇĞİÖŞÜ]/.test(rest)) return part;
      if (ABBREVIATIONS.has(enLower) || ABBREVIATIONS.has(lower)) return lead + (ch + rest).toUpperCase();
      if (!first && CONNECTORS.has(part.toLocaleLowerCase("tr-TR"))) return part.toLocaleLowerCase("tr-TR");
      const isEn = EN_WORDS.has(enLower) || !/[çğıöşüÇĞİÖŞÜ]/.test(part) && EN_WORDS.has(part.toLowerCase());
      const up = isEn ? ch.toUpperCase() : ch.toLocaleUpperCase("tr-TR");
      return lead + up + rest;
    })
    .join("");
  if (titleCache.size > 2000) titleCache.clear();
  titleCache.set(key, res);
  return res;
}

/** Listeyi baş harfleri büyük biçime çevirir; büyük/küçük harf farkıyla tekrar eden öğeler tek kalır */
export function titleCaseList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  list.forEach((x) => {
    if (typeof x !== "string") return;
    const v = titleCase(x);
    const k = v.toLocaleLowerCase("tr-TR");
    if (v && !seen.has(k)) {
      seen.add(k);
      out.push(v);
    }
  });
  return out;
}
// Aynı başlıklar her çizimde tekrar dönüştürülmesin: sonuçlar önbellekte (başlık sayısı sınırlı; taşmaya karşı üst sınır)
const upperCache = new Map<string, string>();
/** Türkçe / İngilizce karışık metni doğru büyük harfe çevirir: Giriş → GİRİŞ, Timeframe → TIMEFRAME, Strateji → STRATEJİ */
export function smartUpper(text: string | undefined | null): string {
  if (!text) return "";
  const key = String(text);
  const hit = upperCache.get(key);
  if (hit !== undefined) return hit;
  const res = key
    .split(/(\s+|\/|-|\(|\)|,|&|\.|:)/)
    .map((w) => {
      if (!w) return w;
      if (/[çğıöşüÇĞİÖŞÜ]/.test(w)) return w.toLocaleUpperCase("tr-TR");
      if (w === w.toUpperCase()) return w; // FVG, NY, A+ …
      return EN_WORDS.has(w.toLowerCase()) ? w.toUpperCase() : w.toLocaleUpperCase("tr-TR");
    })
    .join("");
  if (upperCache.size > 500) upperCache.clear();
  upperCache.set(key, res);
  return res;
}

export const cleanDefinitionTitleString = (str?: string): string => {
  if (!str) return "";
  // Eski açıklama ekleri "(Varlık)" vb. düşer; zaman dilimi etiketi "(1H)", "(15M)" korunur
  let clean = str.replace(/\s*\((?!\s*\d+\s*[mhdw]\s*\))[^)]*\)/gi, "").trim();
  if (/varlık/i.test(clean)) return "Parite";
  return clean;
};

const normalizeCache = new Map<string, string>();

export function normalizeSearchString(str: string | undefined | null): string {
  if (!str) return "";
  const cached = normalizeCache.get(str);
  if (cached !== undefined) return cached;
  const res = String(str)
    .replace(/İ/g, "i")
    .replace(/I/g, "i")
    .replace(/ı/g, "i")
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .toLowerCase()
    .trim();
  if (normalizeCache.size > 3000) {
    normalizeCache.clear();
  }
  normalizeCache.set(str, res);
  return res;
}

export function caseInsensitiveMatch(text: string | undefined | null, query: string | undefined | null): boolean {
  if (!query || !query.trim()) return true;
  if (!text) return false;
  const normalizedText = normalizeSearchString(text);
  const normalizedQuery = normalizeSearchString(query);
  return normalizedText.includes(normalizedQuery);
}

export function caseInsensitiveEquals(a: string | undefined | null, b: string | undefined | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return normalizeSearchString(a) === normalizeSearchString(b);
}

export const sanitizeDefinitionTitles = (raw: Partial<DefinitionTitles> = {}): DefinitionTitles => {
  // Yalnızca bilinen başlık anahtarları ve metin değerler alınır (bozuk / yabancı yedek ekranı çökertmez)
  const picked: Partial<DefinitionTitles> = {};
  if (raw && typeof raw === 'object') {
    (Object.keys(DEFAULT_DEFINITION_TITLES) as (keyof DefinitionTitles)[]).forEach((key) => {
      const v = (raw as Record<string, unknown>)[key];
      if (typeof v === 'string' && v.trim()) picked[key] = titleCase(v).slice(0, 60);
    });
  }
  const result: DefinitionTitles = {
    ...DEFAULT_DEFINITION_TITLES,
    ...picked,
  };

  (Object.keys(result) as (keyof DefinitionTitles)[]).forEach((key) => {
    if (result[key]) {
      result[key] = cleanDefinitionTitleString(result[key]);
    }
  });

  if (!result.assets || /varlık/i.test(result.assets)) {
    result.assets = "Parite";
  }

  // Sweep Time → POI Sweep Time: kayıtlı eski varsayılan yeni adı alır (kullanıcının kendi verdiği farklı ad korunur)
  if (/^sweep time$/i.test(result.sweepTime || '')) result.sweepTime = DEFAULT_DEFINITION_TITLES.sweepTime;
  // Trend Yapısı → İşlem Tipi (Continuation / Reversal): eski varsayılan ad yenilenir, özel ad korunur
  if (/^trend (yapısı|yapisi|type)$/i.test((result.trendTypes || '').trim())) result.trendTypes = DEFAULT_DEFINITION_TITLES.trendTypes;

  // Kaldırılan Liquidity Sweep başlıkları eski kayıtlardan düşer
  delete (result as any).liquiditySweeps;
  delete (result as any).concepts;
  delete (result as any).pnl;
  // Entry Time kaldırıldı (giriş saati işlem zamanından gelir)
  delete (result as any).entryHours;

  // R tabanlı model: platform listesi yerine hesap; dolar sonucu yok
  if (!result.platforms || /platform/i.test(result.platforms)) result.platforms = "Hesap";
  // Premium / Discount → Confirmations (özel başlık verildiyse korunur)
  if (!result.premiumDiscounts || /^premium\s*\/?\s*discount$/i.test(result.premiumDiscounts.trim())) result.premiumDiscounts = "Confirmations";
  if (!result.financialCard || /finansal/i.test(result.financialCard)) result.financialCard = "Sonuç";
  if (!result.rr || /^r\s*:\s*r( oranı)?$/i.test(result.rr.trim())) result.rr = "Sonuç R";

  if (!result.sessions || /oturum|seans/i.test(result.sessions)) {
    result.sessions = "Session";
  }

  // Formdan kaldırılan alanların başlıkları (Entry Model, Target, News Day, Asia Range FVG) eski kayıtlardan düşer
  delete (result as any).entryModels;
  delete (result as any).tpTargets;
  delete (result as any).newsDays;
  delete (result as any).asiaRangeFvgs;
  delete (result as any).riskPresets;
  // Setup Kalitesi kaldırıldı
  delete (result as any).planFidelities;

  return result;
};

