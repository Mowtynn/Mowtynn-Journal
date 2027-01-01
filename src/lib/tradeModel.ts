import { ASIA_RANGE_TYPES, type Trade, type TradeFill } from '../types';
import { titleCase, renameValue } from '../constants/constants';
import { roundTo } from './format';
import { canonicalSession } from './sessions';
import { canonicalAsset, nyDateKey, trClockToNy } from './tradingTime';

/** R tek ondalığa yuvarlanır (2.08 → 2.1, 2.04 → 2, -1.25 → -1.3): kayıt, hesap ve görünüm aynı sayıyı kullanır */
export const roundR = (v: number): number => roundTo(v, 1);

/** İşlemin R'si; bozuk kayıtta 0 */
export const rOf = (t: Pick<Trade, 'rr'>): number => (typeof t.rr === 'number' && Number.isFinite(t.rr) ? t.rr : 0);
/** Ekranda yazan R; bozuk kayıtta null ("—" görünür) */
export const rOrNull = (t: Pick<Trade, 'rr'>): number | null => (typeof t.rr === 'number' && Number.isFinite(t.rr) ? t.rr : null);
/** Toplamdaki kayan nokta artığını (1.2 − 1 − 0.2 = −5.5e−17) ve eksi sıfırı temizler: 0R'lik toplam yeşil ya da kırmızı görünmez */
export const cleanR = (v: number): number => Math.round(v * 1e6) / 1e6 || 0;
/** İşlemlerin toplam R'si: ekranlar, rapor ve cümleler aynı toplamı kullanır */
export const netROf = (list: readonly Pick<Trade, 'rr'>[]): number => cleanR(list.reduce((s, t) => s + rOf(t), 0));

/**
 * Breakeven, girişten kapanan işlemdir: spread sonucu o zaman da bir iki pip oynatır, bu kadar (R) sapma kazanç ya da kayıp sayılmaz. R'nin
 * kendisi silinmez, toplamlara girer
 */
const BREAKEVEN_R = 0.1;
/** İşlem durumu R'den gelir (formda ayrıca seçilmez) */
export function statusOfR(r: number): Trade['status'] {
  const v = roundR(r);
  return Math.abs(v) <= BREAKEVEN_R ? 'BREAKEVEN' : v > 0 ? 'WIN' : 'LOSS';
}

/** Kaldırılmış "İşlem Yönetimi" alanının eski kayıtlardaki geçerli değerleri (Firestore kuralı bu listeyi denetler) */
const MANAGEMENT_TYPES = ['Plana Göre', 'BE Çekildi', 'Kısmi Kâr', 'Erken Kapatıldı'] as const;

/**
 * Kronolojik sıra (eskiden yeniye). Aynı dakikaya girilmiş işlemlerde sıra platformun yazdığı saniyeden, o da yoksa kayıt kimliğinden
 * gelir (kimlik kayıt anını içerir: önce kaydedilen önce gelir). Böylece eğri, max drawdown, "günün kaçıncı işlemi" ve "önceki işlemin
 * sonucu" gibi sıraya bağlı analizler işlemlerin saklandığı / buluttan geldiği sıraya göre değişmez.
 */
export const byEntryTime = (a: Pick<Trade, 'createdAt' | 'id' | 'fill'>, b: Pick<Trade, 'createdAt' | 'id' | 'fill'>): number =>
  a.createdAt - b.createdAt || openedSecond(a) - openedSecond(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** Platformun yazdığı gerçek açılış anı; bilinmiyorsa 0, aynı dakikadakilerin önünde durur */
export const openedSecond = (t: Pick<Trade, 'fill'>): number => t.fill?.openedAt ?? 0;

/**
 * Tek işlem modeli. Eski sürümlerden kalan alanlar (Liquidity Sweep, `entry` metni, 1H bias, spread, çıkış nedeni)
 * okunurken temizlenir; Entry Model her zaman `entryModels` dizisinde tutulur. Yerel depo, bulut snapshot'ı,
 * yedekten yükleme ve kayıt aynı fonksiyondan geçer: istatistikler iki farklı veri biçimini karıştırmaz.
 */
// entryTime: eski sürümün giriş saati etiketi (kaldırıldı). Bugünkü giriş saati ayrı alandadır: entryNy
const LEGACY_KEYS = ['entry', 'liquiditySweep', 'liquiditySweeps', 'concept', 'htfBias', 'spreadPips', 'exitReason', 'entryDate', 'entryTime', 'maePips', 'mfePips'];

const splitList = (v: unknown): string[] =>
  typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : [];

const cleanList = (v: unknown): string[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const out: string[] = [];
  v.forEach((x) => {
    if (typeof x !== 'string') return;
    // Tanım değerleri her kelimenin baş harfi büyük (Order Block, Inverse FVG); harf farkıyla tekrar eden tek kalır
    const t = titleCase(x);
    if (t && !out.some((o) => o.toLocaleLowerCase('tr-TR') === t.toLocaleLowerCase('tr-TR'))) out.push(t);
  });
  return out.length > 0 ? out : undefined;
};

/**
 * İşlemin Confirmations değerleri (çoklu). Normalize edilmemiş eski kayıtta tek değerli `premiumDiscount` da okunur,
 * böylece okuyan her yer iki biçimi ayrı ayrı bilmek zorunda kalmaz.
 */
export function tradeConfirmations(t: { confirmationTags?: unknown; premiumDiscount?: unknown }): string[] {
  if (Array.isArray(t.confirmationTags)) return t.confirmationTags.filter((x): x is string => typeof x === 'string' && x.trim() !== '');
  return typeof t.premiumDiscount === 'string' && t.premiumDiscount.trim() ? [t.premiumDiscount.trim()] : [];
}

// Paritenin tek biçimi tradingTime.canonicalAsset'te (Asia analizleriyle aynı kural)
export { canonicalAsset };

/** Tanım listesindeki pariteleri tek biçime getirir, yinelenenleri atar (sıra korunur) */
export function canonicalAssetList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const x of list) {
    const c = canonicalAsset(x);
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

/** "9:5", "09:05", "0905" → "09:05"; geçersizse undefined */
export function normalizeClock(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const m = v.trim().match(/^(\d{1,2}):?(\d{2})$/);
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return undefined;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** Harf duyarsız karşılaştırma anahtarı (Türkçe "I" → "ı" farkı da yok sayılır) */
const lowerKey = (s: string) => s.trim().toLocaleLowerCase('tr').replace(/ı/g, 'i');
/**
 * Seviye / Target ayrımının yürürlüğe girdiği an (13 Aralık 2026 00:00 TSİ). Bundan önceki işlemlerde Seviye = Asia H/L
 * okunurken yeni karşılığına çevrilir; sonrakilere dokunulmaz (Asia H/L sonradan Seviye'ye geri eklenirse korunur).
 */
export const LEVEL_SPLIT_CUTOFF = Date.UTC(2026, 11, 12, 21, 0, 0);

/**
 * Giriş saati bu günden (işlem tarihi) itibaren sorulur. Daha eski kayıtlarda saat hiç sorulmadığı için boş olması
 * eksik sayılmaz: zorunlu alan denetimi, Ana Panel hatırlatması ve veri eksiği panosu onları dışarıda bırakır.
 */
export const ENTRY_CLOCK_SINCE = '2026-12-23';
export const asksEntryClock = (t: { createdAt?: number }): boolean =>
  typeof t.createdAt === 'number' && Number.isFinite(t.createdAt) ? nyDateKey(t.createdAt) >= ENTRY_CLOCK_SINCE : true;

/** Sonucu elle yazılan işlemin fiyatları: sonradan okunan bilgi o sonucu artık değiştirmez */
export function handTyped(fill: TradeFill): TradeFill;
export function handTyped(fill: TradeFill | undefined): TradeFill | undefined;
export function handTyped(fill: TradeFill | undefined): TradeFill | undefined {
  if (!fill) return undefined;
  const { auto: _a, ...rest } = fill;
  return rest;
}

/** Platformdaki fiyatlar: giriş, çıkış ve kapanış anı yoksa kayıt işe yaramaz, düşer */
function cleanFill(v: unknown): TradeFill | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const f = v as Record<string, unknown>;
  const signed = (k: string) => (typeof f[k] === 'number' && Number.isFinite(f[k]) ? { [k]: f[k] as number } : {});
  const num = (k: string) => ((f[k] as number) > 0 ? signed(k) : {});
  const word = (k: string, max: number) => (typeof f[k] === 'string' && f[k] ? { [k]: (f[k] as string).slice(0, max) } : {});
  const plan = f.first && typeof f.first === 'object' ? (f.first as Record<string, unknown>) : {};
  const first = Object.fromEntries(['stop', 'target', 'at'].filter((k) => typeof plan[k] === 'number' && Number.isFinite(plan[k]) && (plan[k] as number) > 0).map((k) => [k, plan[k]]));
  const out = {
    ...num('entry'), ...num('exit'), ...num('stop'), ...num('target'), ...(first.stop || first.target ? { first } : {}), ...(f.by === 'sl' || f.by === 'tp' ? { by: f.by } : {}),
    ...num('openedAt'), ...num('closedAt'), ...word('ticket', 40), ...word('symbol', 40), ...word('account', 60), ...num('lots'), ...signed('net'), ...signed('gross'), ...signed('swap'), ...signed('fees'), ...signed('auto'),
  } as TradeFill;
  return out.entry && out.exit && out.closedAt ? out : undefined;
}

/** Saklanan piyasa kaydı en çok bu kadar yer tutar (girişten iki işlem günü sonrasına kadar mumlar ~4.5 KB) */
const MARKET_MAX = 20_000;

export function normalizeTrade<T extends Partial<Trade> & Record<string, any>>(raw: T): Trade {
  const t: Record<string, any> = { ...raw };
  const models = cleanList(t.entryModels) ?? cleanList(splitList(t.entry));
  if (models) t.entryModels = models;
  else delete t.entryModels;
  for (const k of ['confirmations', 'tpTargets']) {
    const l = cleanList(t[k]);
    if (l) t[k] = l;
    else delete t[k];
  }
  // Confirmations çoklu seçim: eski tek değerli `premiumDiscount` listeye taşınır ve alan silinir (bulutta bir sonraki
  // kayıtta eski anahtar da kalkar; rules'taki `premiumDiscount` string denetimi böylece hiç tetiklenmez).
  const tags = cleanList(t.confirmationTags) ?? cleanList(typeof t.premiumDiscount === 'string' ? [t.premiumDiscount] : undefined);
  // Yeniden adlandırılan değerler (2. Giriş → 2nd Entry …) okunurken yeni adla
  if (tags) t.confirmationTags = [...new Set(tags.map((x) => renameValue('confirmation', x)))];
  else delete t.confirmationTags;
  delete t.premiumDiscount;
  if (typeof t.poiTimeframe === 'string') t.poiTimeframe = renameValue('poiTimeframe', t.poiTimeframe);
  if (typeof t.level === 'string') t.level = renameValue('level', t.level);
  if (typeof t.target === 'string') t.target = renameValue('level', t.target);
  LEGACY_KEYS.forEach((k) => delete t[k]);
  // Biçim onarımı (yedek/eski kayıt): "long" → LONG, "win" → WIN, metin tarih/sayı → ms, boşluklu parite → kırpılmış
  if (typeof t.type === 'string') t.type = t.type.trim().toUpperCase();
  if (typeof t.status === 'string') t.status = t.status.trim().toUpperCase();
  if (typeof t.asset === 'string') t.asset = canonicalAsset(t.asset);
  if (typeof t.createdAt === 'string') {
    const n = Number(t.createdAt);
    const ms = Number.isFinite(n) ? n : Date.parse(t.createdAt);
    if (Number.isFinite(ms)) t.createdAt = ms;
  }
  // Giriş zamanı bozuksa (NaN / çöp) ve geçerli bir çıkış zamanı varsa o kullanılır. İkisi de yoksa kayıt geçersiz kalır:
  // buluta yazılmaz, Yedek Kurtarma'da görünür ve analizlerden çıkarılır (applyGlobalFilters).
  if ((typeof t.createdAt !== 'number' || !Number.isFinite(t.createdAt)) && typeof t.exitAt === 'number' && Number.isFinite(t.exitAt)) {
    t.createdAt = t.exitAt;
  }
  // Seviye'den Asia H/L ve SMT Sweep kalktı (Aralık 2026). Önceki işlemlerde: gap'li işlem → FVG; gap'siz (SMT ile) işlemde
  // Seviye boşalır, Confirmations'a SMT Sweep eklenir. Bölgesi bilinmeyen (İşlem Tipi ve POI girilmemiş) işlemde tahmin
  // yapılmaz: Seviye boşalır. Target'taki Asia H/L hedef olarak kalır. (Alanlar formdan kalktı; eski kayıtlarda okunur.)
  if (typeof t.level === 'string' && typeof t.createdAt === 'number' && t.createdAt < LEVEL_SPLIT_CUTOFF) {
    const lk = lowerKey(t.level);
    const tagged = Array.isArray(t.confirmationTags) && t.confirmationTags.some((x: unknown) => typeof x === 'string' && lowerKey(x) === 'smt sweep');
    const gapless = lk === 'smt sweep' || tagged || (typeof t.poiTimeframe === 'string' && lowerKey(t.poiTimeframe) === 'smt sweep');
    const known = (typeof t.trend === 'string' && t.trend.trim() !== '') || (typeof t.poiTimeframe === 'string' && t.poiTimeframe.trim() !== '');
    if ((lk === 'asia h/l' || lk === 'smt sweep') && gapless) {
      delete t.level;
      if (!tagged) t.confirmationTags = [...(Array.isArray(t.confirmationTags) ? t.confirmationTags : []), 'SMT Sweep'];
    } else if (lk === 'asia h/l') {
      if (known) t.level = 'FVG';
      else delete t.level;
    }
  }
  // R sonlu bir sayıdır: metin "2.5" → 2.5. Okunamayan sonuç breakeven sayılmaz: kazanç ya da kayıp yazan kayıt geçersiz kalır, analizlere ve
  // buluta girmez (yedekten yüklerken atlandığı söylenir). Breakeven'ın kendisi 0R'dir
  if (typeof t.rr !== 'number' || !Number.isFinite(t.rr)) {
    const n = typeof t.rr === 'string' && t.rr.trim() ? Number(t.rr) : NaN;
    t.rr = Number.isFinite(n) ? n : t.status === 'BREAKEVEN' ? 0 : NaN;
  }
  // Tek ondalık: eski kayıtlardaki 2.08 gibi değerler de 2.1 olarak hesaplanır ve görünür
  if (t.rr && Number.isFinite(t.rr)) {
    t.rr = roundR(t.rr);
    if (t.rr === 0) t.status = 'BREAKEVEN';
  }
  // Proje R tabanlı: dolar sonucu tutulmaz
  delete t.pnl;
  // Eski kayıtta durum elle seçilirdi: breakeven'a yazılmış büyük R sayılmaz; kazanç artı, kayıp eksidir (ters işaret istatistiği bozmasın)
  if (t.status === 'BREAKEVEN' && Math.abs(t.rr) > BREAKEVEN_R) t.rr = 0;
  else if ((t.status === 'WIN' && t.rr < 0) || (t.status === 'LOSS' && t.rr > 0)) t.rr = -t.rr;
  // Durum R'den türetilir. (Tanımsız durum ise kaydı geçersiz bırakır: Yedek Kurtarma'da görünür, analizlere girmez.)
  if (Number.isFinite(t.rr) && (t.status === 'WIN' || t.status === 'LOSS' || t.status === 'BREAKEVEN')) t.status = statusOfR(t.rr);
  if (t.newsDay !== true && t.newsDay !== false) delete t.newsDay;
  // Asia Range: yalnızca Range / Trend / Swept (harf farkı onarılır); saatler "HH:mm"
  if (t.asiaRange !== undefined) {
    const v = typeof t.asiaRange === 'string' ? t.asiaRange.trim().toLowerCase() : '';
    const hit = ASIA_RANGE_TYPES.find((x) => x.toLowerCase() === v || (x === 'Swept' && (v === 'sweep' || v === 'sweept')));
    if (hit) t.asiaRange = hit;
    else delete t.asiaRange;
  }
  // Eski kayıtlardaki İşlem Yönetimi: yalnızca tanımlı seçenekler; "Plana Göre" diğerleriyle birlikte olamaz
  if (t.management !== undefined) {
    // Eski adı "BE'ye Çekildi" → "BE Çekildi"
    const norm = (v: string) => v.trim().toLocaleLowerCase('tr-TR').replace("be'ye çekildi", 'be çekildi');
    const list = Array.isArray(t.management)
      ? MANAGEMENT_TYPES.filter((x) => (t.management as unknown[]).some((v) => typeof v === 'string' && norm(v) === x.toLocaleLowerCase('tr-TR')))
      : [];
    const clean = list.includes('Plana Göre') && list.length > 1 ? list.filter((x) => x !== 'Plana Göre') : list;
    if (clean.length) t.management = clean;
    else delete t.management;
  }
  if (t.afterExitTp !== undefined && typeof t.afterExitTp !== 'boolean') delete t.afterExitTp;
  // Giriş saati New York saatidir. Türkiye saatiyle yazılmış kayıt (entryClock; önceki sürüm) o günün New York saatine çevrilir:
  // bu alan yalnızca eski sürümün son yazdığı kayıtta bulunur, bu yüzden varsa o geçerlidir
  const trClock = normalizeClock(t.entryClock);
  if (trClock && typeof t.createdAt === 'number' && Number.isFinite(t.createdAt)) t.entryNy = trClockToNy(nyDateKey(t.createdAt), trClock);
  delete t.entryClock;
  for (const k of ['sweepTime', 'entryNy']) {
    const v = normalizeClock(t[k]);
    if (v) t[k] = v;
    else delete t[k];
  }
  // Çıkış anı: sonlu ve girişten önce olmayan bir zaman damgası; değilse düşer
  if (typeof t.exitAt !== 'number' || !Number.isFinite(t.exitAt) || (typeof t.createdAt === 'number' && t.exitAt < t.createdAt)) delete t.exitAt;
  // İsteğe bağlı alanların türü (Firestore kuralı bunları denetler; bozuk eski kayıt toplu yazımı düşürmesin)
  for (const k of OPTIONAL_TEXT_KEYS) {
    if (t[k] === undefined || (k === 'planFidelity' && t[k] === null)) continue;
    if (typeof t[k] !== 'string') delete t[k];
    else {
      // Girdi / tanım değerleri baş harfleri büyük biçimde (Asia Range, Entry Model); kısaltmalar korunur
      t[k] = titleCase(t[k]);
      if (t[k].length > TEXT_MAX) t[k] = t[k].slice(0, TEXT_MAX);
      if (!t[k]) delete t[k];
    }
  }
  // Session yalnızca ASIA, LON, NY: eski adlar (London, NY AM …) bugünkü adına çevrilir
  if (typeof t.session === 'string') t.session = canonicalSession(t.session, t.entryNy);
  for (const k of OPTIONAL_NUMBER_KEYS) {
    if (t[k] === undefined) continue;
    const n = typeof t[k] === 'number' ? t[k] : t[k] === null || t[k] === '' ? NaN : Number(t[k]);
    if (Number.isFinite(n)) t[k] = n;
    else delete t[k];
  }
  if (t.accountCategory !== undefined && !['FUNDED', 'CHALLENGE', 'DEMO'].includes(t.accountCategory)) delete t.accountCategory;
  if (t.quickEntry !== undefined && typeof t.quickEntry !== 'boolean') delete t.quickEntry;
  if (t.onPlan !== undefined && typeof t.onPlan !== 'boolean') delete t.onPlan;
  if (t.confirmed !== undefined && typeof t.confirmed !== 'boolean') delete t.confirmed;
  if (t.fill !== undefined) {
    const f = cleanFill(t.fill);
    if (f) t.fill = f;
    else delete t.fill;
  }
  if (t.market !== undefined && (typeof t.market !== 'string' || t.market.length > MARKET_MAX)) delete t.market;
  if (t.prop !== undefined && t.prop !== true) delete t.prop;
  if (typeof t.notes !== 'string') t.notes = t.notes == null ? '' : String(t.notes);
  if (t.screenshot !== null && typeof t.screenshot !== 'string') t.screenshot = null;
  // Grafik linki yalnızca http(s) bağlantısı ya da gömülü görsel olabilir: "javascript:" gibi tıklanınca kod
  // çalıştırabilecek değerler (bozuk / kötü niyetli yedekten) düşer; şemasız "www.…" linki https ile tamamlanır.
  if (typeof t.screenshot === 'string') {
    const v = t.screenshot.trim();
    if (!v) t.screenshot = null;
    else if (/^https?:\/\//i.test(v) || /^data:image\//i.test(v) || /^fsimg:[A-Za-z0-9_-]{1,100}$/.test(v)) t.screenshot = v;
    else if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+\//i.test(v)) t.screenshot = `https://${v}`;
    else t.screenshot = null;
  }
  return t as Trade;
}

/** Metin alanları için üst sınır (kuraldaki 200 ile aynı) */
const TEXT_MAX = 200;
const OPTIONAL_TEXT_KEYS = ['reason', 'timeframe', 'htfTimeframe', 'poiTimeframe', 'level', 'target', 'session', 'planFidelity', 'trend', 'premiumDiscount', 'strategy', 'asiaRangeFvg', 'platform'] as const;
const OPTIONAL_NUMBER_KEYS = ['stopPips', 'tpPips', 'asiaRangePips', 'riskPct', 'riskAmount', 'accountStage'] as const;

/**
 * Buluta yazılabilir işlem: Firestore kurallarındaki (firestore.rules · validTrade) zorunlu alanlarla birebir aynı.
 * Kurala uymayan tek kayıt toplu yazımın tamamını düşürdüğü için yazmadan önce burada ayıklanır.
 */
export function isValidTrade(t: unknown): t is Trade {
  if (!t || typeof t !== 'object') return false;
  const x = t as Record<string, any>;
  return (
    typeof x.id === 'string' && x.id.length > 0 && x.id.length <= 128 &&
    typeof x.asset === 'string' && x.asset.length > 0 && x.asset.length <= 64 &&
    (x.type === 'LONG' || x.type === 'SHORT') &&
    (x.status === 'WIN' || x.status === 'LOSS' || x.status === 'BREAKEVEN') &&
    typeof x.createdAt === 'number' && Number.isFinite(x.createdAt) &&
    typeof x.rr === 'number' && Number.isFinite(x.rr) &&
    (x.notes === undefined || x.notes === null || (typeof x.notes === 'string' && x.notes.length <= 50000)) &&
    OPTIONAL_TEXT_KEYS.every((k) => x[k] === undefined || x[k] === null || (typeof x[k] === 'string' && x[k].length <= TEXT_MAX)) &&
    OPTIONAL_NUMBER_KEYS.every((k) => x[k] === undefined || x[k] === null || typeof x[k] === 'number') &&
    (x.accountCategory === undefined || x.accountCategory === null || ['FUNDED', 'CHALLENGE', 'DEMO'].includes(x.accountCategory)) &&
    (x.accountId === undefined || x.accountId === null || (typeof x.accountId === 'string' && x.accountId.length <= 128)) &&
    (x.asiaRange === undefined || x.asiaRange === null || (ASIA_RANGE_TYPES as readonly string[]).includes(x.asiaRange)) &&
    (x.management === undefined || x.management === null || (Array.isArray(x.management) && x.management.every((v: unknown) => (MANAGEMENT_TYPES as readonly unknown[]).includes(v)))) &&
    (x.afterExitTp === undefined || x.afterExitTp === null || typeof x.afterExitTp === 'boolean') &&
    (x.prop === undefined || x.prop === null || typeof x.prop === 'boolean') &&
    (x.onPlan === undefined || x.onPlan === null || typeof x.onPlan === 'boolean') &&
    (x.confirmed === undefined || x.confirmed === null || typeof x.confirmed === 'boolean') &&
    ['sweepTime', 'entryNy', 'entryClock'].every((k) => x[k] === undefined || x[k] === null || (typeof x[k] === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x[k])))
  );
}

export const normalizeTrades = (list: unknown): Trade[] =>
  Array.isArray(list) ? list.filter((x) => x && typeof x === 'object').map((x) => normalizeTrade(x as any)) : [];

/**
 * Bulut belgesinde eski biçimde bir değer var mı (Türkiye saatli giriş, eski session / Seviye / Target adları …)?
 * Varsa belge bir kez yeni biçimiyle yazılır; uygulama zaten okurken çevirir, bu yalnızca bulutu da eşitler.
 */
export function hasRenamedValues(raw: Record<string, unknown>, normalized: Trade): boolean {
  if (raw.entryClock !== undefined) return true;
  if (typeof raw.session === 'string' && raw.session !== normalized.session) return true;
  if (typeof raw.poiTimeframe === 'string' && raw.poiTimeframe !== normalized.poiTimeframe) return true;
  if (typeof raw.level === 'string' && raw.level !== normalized.level) return true;
  if (typeof raw.target === 'string' && raw.target !== normalized.target) return true;
  if (Array.isArray(raw.confirmationTags)) {
    const a = raw.confirmationTags.filter((x): x is string => typeof x === 'string');
    const b = normalized.confirmationTags || [];
    if (a.length !== b.length || a.some((x, i) => x !== b[i])) return true;
  }
  return false;
}
