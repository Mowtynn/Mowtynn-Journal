import express from "express";
import helmet from "helmet";
import compression from "compression";
import { rateLimit } from "express-rate-limit";
import http from "http";
import path from "path";
import crypto from "crypto";
import dns from "node:dns/promises";
import net from "node:net";
import type { Candle } from "./src/lib/market/levels";
import { askedRange, readMarket, type LoadCandles } from "./src/lib/market/read";
import { checkRows, matchRows, readCheckRows, readMatchRows } from "./src/lib/market/match";
import { readMarketQuery } from "./src/lib/market/query";

// Yerel çalıştırmada .env.local / .env dosyalarını yükle (README bunu söylüyordu ama sunucu hiç okumuyordu;
// SITE_PASSWORD tanımsız kalıyor ve giriş "parola yapılandırılmamış" hatası veriyordu).
// Ortamda zaten tanımlı değişkenler (Render paneli) ezilmez.
for (const envFile of [".env.local", ".env"]) {
  try {
    (process as any).loadEnvFile?.(envFile);
  } catch {
    /* dosya yok: sorun değil */
  }
}

// ---------------------------------------------------------------------------
// Grafik çözücü ve görsel ucu yalnızca internetteki adreslere gider: sunucunun kendi ağına istek attırılamaz (SSRF)
// ---------------------------------------------------------------------------
const isPrivateAddress = (ip: string): boolean => {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    // IPv4'ün IPv6 yazımı IPv4 gibi denetlenir. Adres çubuğu onu onaltılık biçime çevirir: ::ffff:127.0.0.1 → ::ffff:7f00:1
    const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(l);
    if (dotted) return isPrivateAddress(dotted[1]);
    const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(l);
    if (hex) {
      const [hi, lo] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
      return isPrivateAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    // İnternetteki adresler 2000::/3 aralığındadır; kalanı (kendisi, yerel ağ, bağlantı içi, çok noktaya yayın) kapalı
    return !/^[23][0-9a-f]{3}:/.test(l);
  }
  return true;
};

const assertPublicHttpUrl = async (raw: string): Promise<URL> => {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Geçersiz URL");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Yalnızca http(s) desteklenir");
  if (url.username || url.password) throw new Error("Kimlik bilgili URL desteklenmez");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw new Error("Özel ağ adresine erişim engellendi");
    return url;
  }
  const records = await dns.lookup(host, { all: true });
  if (records.length === 0 || records.some((r) => isPrivateAddress(r.address))) {
    throw new Error("Özel ağ adresine erişim engellendi");
  }
  return url;
};

// Yönlendirmeyi körlemesine izlemez: her adımda adresi yeniden denetler
const safeFetch = async (raw: string, init: RequestInit, maxRedirects = 3): Promise<Response> => {
  let current = raw;
  for (let i = 0; i <= maxRedirects; i++) {
    const url = await assertPublicHttpUrl(current);
    const res = await fetch(url.toString(), { ...init, redirect: "manual", signal: AbortSignal.timeout(10000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location") as string, url).toString();
      continue;
    }
    return res;
  }
  throw new Error("Çok fazla yönlendirme");
};

/** Yanıtı en çok `max` bayta kadar okur; daha uzunsa bağlantıyı bırakıp null döner (boyutunu bildirmeyen yanıt belleği doldurmasın) */
const readLimited = async (res: Response, max: number): Promise<Buffer | null> => {
  if (!res.body || Number(res.headers.get("content-length") || 0) > max) {
    await res.body?.cancel();
    return null;
  }
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(parts);
    size += value.length;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
};

// Sayfa olarak paylaşılan grafik linkleri: TradingView (tradingview.com/x/…) ve OpenMarket (share.openmarket.xyz/<kimlik>, eski k6a.ai/<kimlik>)
const isChartShareUrl = (raw: string): boolean => {
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    if (host === "tradingview.com" || host.endsWith(".tradingview.com")) return u.pathname.startsWith("/x/");
    if (host === "k6a.ai" || host === "www.k6a.ai") return u.pathname.length > 1;
    // OpenMarket'in yeni paylaşım linki (görsel snapshots.openmarket.xyz'den, og:image ile bulunur)
    if (host === "share.openmarket.xyz") return u.pathname.length > 1;
    return false;
  } catch {
    return false;
  }
};

const decodeHtmlAttr = (s: string): string =>
  s.replace(/&amp;/g, "&").replace(/&#0*38;/g, "&").replace(/&quot;/g, '"').replace(/&#0*39;/g, "'").replace(/&#x2F;/gi, "/");

// Sayfadaki <meta> etiketlerinden önizleme görselini bulur. Öznitelik sırası ve tırnak biçimi fark etmez;
// property ya da name olabilir; og:image yoksa twitter:image kullanılır.
const extractMetaImage = (html: string): string | null => {
  const wanted = ["og:image", "og:image:secure_url", "og:image:url", "twitter:image", "twitter:image:src"];
  const found = new Map<string, string>();
  const tagRe = /<meta\s[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html))) {
    const tag = m[0];
    const attr = (name: string): string => {
      const r = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag);
      return r ? (r[1] ?? r[2] ?? r[3] ?? "") : "";
    };
    const key = (attr("property") || attr("name")).trim().toLowerCase();
    const content = attr("content").trim();
    if (key && content && wanted.includes(key) && !found.has(key)) found.set(key, decodeHtmlAttr(content));
  }
  for (const k of wanted) {
    const v = found.get(k);
    if (v) return v;
  }
  return null;
};

const safeEqual = (a: string, b: string): boolean => {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
};

// Site erişim jetonu: "<bitiş_ms>.<HMAC>" biçiminde, süreli ve imzalı. Parola (veya TOKEN_SECRET) değişince eski jetonlar geçersiz olur.
// Eski sürümdeki sha256(parola) jetonu hem süresizdi hem de çalınırsa parolayı çevrimdışı kırmaya yarıyordu.
const TOKEN_TTL_SESSION_MS = 12 * 60 * 60 * 1000;
const TOKEN_TTL_REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const tokenKey = (): Buffer | null => {
  const base = process.env.TOKEN_SECRET || process.env.SITE_PASSWORD;
  if (!base) return null;
  return crypto.createHmac("sha256", "tj-site-token-v4").update(base).digest();
};
const signSiteToken = (ttlMs: number): { token: string; expiresAt: number } | null => {
  const key = tokenKey();
  if (!key) return null;
  const expiresAt = Date.now() + ttlMs;
  const sig = crypto.createHmac("sha256", key).update(String(expiresAt)).digest("hex");
  return { token: `${expiresAt}.${sig}`, expiresAt };
};
const isValidSiteToken = (token: unknown): boolean => {
  const key = tokenKey();
  if (!key || typeof token !== "string" || token.length > 200) return false;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^\d{10,16}$/.test(parts[0])) return false;
  if (Number(parts[0]) < Date.now()) return false;
  const expected = crypto.createHmac("sha256", key).update(parts[0]).digest("hex");
  return safeEqual(parts[1], expected);
};

async function startServer() {
  const app = express();
  // Render/Heroku gibi proxy arkasında gerçek istemci IP'si (rate limit için şart)
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  
  app.use(compression({
    threshold: 1024, // 1 KB'tan küçük yanıt sıkıştırılmaz
  }));

  app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: false,
  }));
  
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;
  // `node dist/server.cjs`, NODE_ENV tanımlı olmasa da Vite'ın geliştirme sunucusunu başlatmaz
  const isProduction = process.env.NODE_ENV === "production" || (process.argv[1] || "").endsWith("server.cjs");

  // Yalnızca giriş ve jeton doğrulama gövde alır; ikisi de küçüktür
  const smallJson = express.json({ limit: "10kb" });

  // Parola denemesi sınırı
  const passwordRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10, // Aynı IP'den en fazla 10 BAŞARISIZ deneme
    skipSuccessfulRequests: true, // doğru girişler hakkı tüketmez
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: "Çok fazla başarısız deneme yapıldı. Güvenlik nedeniyle 15 dakika bekleyin." },
  });

  // Jeton doğrulama sayfa her yenilendiğinde çağrılır; parola limitinden ayrı ve daha geniştir
  // (aksi halde 10 sayfa yenilemesi kullanıcıyı sistemden atıyordu).
  const tokenRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: "Çok fazla istek. Biraz bekleyin." },
  });

  // Site jetonu isteyen uçlar (grafik çözme, görsel, fiyat)
  const requireSiteAuth = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const sitePassword = process.env.SITE_PASSWORD;
    if (!sitePassword) {
      return res.status(500).json({ error: "Sistem parolası yapılandırılmamış (SITE_PASSWORD)." });
    }
    const headerToken = req.headers['x-site-token'] || 
      (typeof req.headers['authorization'] === 'string' ? req.headers['authorization'].replace(/^Bearer\s+/i, '') : '') ||
      (req.query.site_token as string) ||
      (req.query.token as string);

    if (!headerToken || typeof headerToken !== 'string' || !isValidSiteToken(headerToken)) {
      return res.status(401).json({ error: "Erişim Engellendi: Geçerli site erişim jetonu gereklidir." });
    }
    next();
  };

  // Sağlık denetimi (Render) ve uykudaki sunucuyu uyandırma
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Site parolası → süreli jeton
  app.post("/api/verify-password", passwordRateLimiter, smallJson, (req, res) => {
    try {
      const { password, remember } = req.body || {};
      
      const sitePassword = process.env.SITE_PASSWORD;
      
      if (!sitePassword) {
         return res.status(500).json({ success: false, error: "Sistem parolası yapılandırılmamış. Lütfen ayarlardan SITE_PASSWORD değişkenini ekleyin." });
      }
      
      if (typeof password === 'string' && safeEqual(password, sitePassword)) {
        const signed = signSiteToken(remember === true ? TOKEN_TTL_REMEMBER_MS : TOKEN_TTL_SESSION_MS);
        if (!signed) return res.status(500).json({ success: false, error: "Sistem parolası yapılandırılmamış." });
        res.json({ success: true, token: signed.token, expiresAt: signed.expiresAt });
      } else {
        res.status(401).json({ success: false, error: "Hatalı şifre." });
      }
    } catch {
      res.status(500).json({ success: false, error: "Sunucu hatası." });
    }
  });

  // Jeton hâlâ geçerli mi (parola ya da anahtar değişince açık oturumlar kapanır)
  app.post("/api/verify-token", tokenRateLimiter, smallJson, (req, res) => {
    res.json({ success: isValidSiteToken(req.body?.token) });
  });

  // Grafik paylaşım linkleri değişmez (aynı link hep aynı görsel): çözülen görsel adresi ve proxy'lenen görsel bellekte tutulur,
  // böylece aynı grafik ikinci kez açılınca dış siteye gidilmez. Boyut sınırlı (eski kayıtlar atılır).
  const RESOLVE_TTL_MS = 7 * 24 * 3600 * 1000;
  const SHARE_PAGE_MAX_BYTES = 4 * 1024 * 1024;
  const resolveCache = new Map<string, { image: string; at: number }>();
  const resolveInflight = new Map<string, Promise<string | null>>();
  const resolveShareImage = (pageUrl: string): Promise<string | null> => {
    const hit = resolveCache.get(pageUrl);
    if (hit && Date.now() - hit.at < RESOLVE_TTL_MS) return Promise.resolve(hit.image);
    let p = resolveInflight.get(pageUrl);
    if (!p) {
      p = (async () => {
        const htmlRes = await safeFetch(pageUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Accept': 'text/html,application/xhtml+xml' }
        });
        if (!htmlRes.ok) return null;
        const image = extractMetaImage((await readLimited(htmlRes, SHARE_PAGE_MAX_BYTES))?.toString("utf8") ?? "");
        // Yalnızca https görsel adresi döner (sayfadan gelen değer doğrulanmadan istemciye verilmez)
        if (!image || !/^https:\/\/[^\s"'<>]+$/i.test(image)) return null;
        resolveCache.set(pageUrl, { image, at: Date.now() });
        if (resolveCache.size > 2000) resolveCache.delete(resolveCache.keys().next().value as string);
        return image;
      })().finally(() => resolveInflight.delete(pageUrl));
      resolveInflight.set(pageUrl, p);
    }
    return p;
  };

  // Paylaşım linki (TradingView, OpenMarket) → görselin kendi adresi
  app.get("/api/resolve-tv", requireSiteAuth, async (req, res) => {
    const urlParam = typeof req.query.url === 'string' ? req.query.url : '';
    try {
      if (!urlParam || !isChartShareUrl(urlParam)) {
        return res.json({ url: urlParam });
      }
      const image = await resolveShareImage(urlParam);
      if (image) {
        // Tarayıcı da bir hafta saklar (aynı link aynı görsel)
        res.setHeader("Cache-Control", "private, max-age=604800");
        return res.json({ url: image });
      }
      res.json({ url: urlParam });
    } catch {
      res.json({ url: urlParam });
    }
  });

  // CORS başlığı göndermeyen sitelerin (OpenMarket) grafik görselini kendi sunucumuzdan geçirir: görsel aynı kökenden gelince
  // tarayıcı onu okuyabilir ve işlem detayındaki "PNG indir" çıktısında grafik boş kalmaz.
  // Yalnızca paylaşım linki izin listesindeki sitelerden olabilir; görsel adresi sayfadan çıkarılır, yalnızca resim türleri geçer.
  const CHART_IMAGE_MAX_BYTES = 12 * 1024 * 1024;
  // Proxy'lenen görseller için bellek önbelleği (toplam en çok ~64 MB; en eski önce atılır)
  const IMAGE_CACHE_MAX_BYTES = 64 * 1024 * 1024;
  const imageCache = new Map<string, { buf: Buffer; type: string }>();
  let imageCacheBytes = 0;
  const cacheImage = (key: string, buf: Buffer, type: string) => {
    if (buf.length > IMAGE_CACHE_MAX_BYTES / 4 || imageCache.has(key)) return;
    imageCache.set(key, { buf, type });
    imageCacheBytes += buf.length;
    while (imageCacheBytes > IMAGE_CACHE_MAX_BYTES && imageCache.size) {
      const k = imageCache.keys().next().value as string;
      imageCacheBytes -= imageCache.get(k)!.buf.length;
      imageCache.delete(k);
    }
  };
  app.get("/api/chart-image", requireSiteAuth, async (req, res) => {
    const urlParam = typeof req.query.url === 'string' ? req.query.url : '';
    try {
      if (!urlParam || !isChartShareUrl(urlParam)) return res.status(400).json({ error: "Desteklenmeyen link" });
      const cached = imageCache.get(urlParam);
      if (cached) {
        // En son kullanılan sona alınır
        imageCache.delete(urlParam);
        imageCache.set(urlParam, cached);
        res.setHeader("Content-Type", cached.type);
        res.setHeader("Cache-Control", "private, max-age=604800");
        return res.send(cached.buf);
      }
      const image = await resolveShareImage(urlParam);
      if (!image) return res.status(404).json({ error: "Görsel bulunamadı" });
      const imgRes = await safeFetch(image, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
      const type = (imgRes.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!imgRes.ok || !/^image\/(png|jpeg|jpg|webp|gif)$/.test(type)) return res.status(502).json({ error: "Görsel alınamadı" });
      const buf = await readLimited(imgRes, CHART_IMAGE_MAX_BYTES);
      if (!buf) return res.status(413).json({ error: "Görsel çok büyük" });
      cacheImage(urlParam, buf, type);
      res.setHeader("Content-Type", type);
      res.setHeader("Cache-Control", "private, max-age=604800");
      res.send(buf);
    } catch {
      res.status(502).json({ error: "Görsel alınamadı" });
    }
  });

  // ---------------------------------------------------------------------------
  // Fiyat: işlemin grafiği ve fiyattan çıkan analizler burada hesaplanır (src/lib/market), telefona yalnızca sonuç gider. Kaynak Yahoo
  // Finance'in herkese açık grafik ucu; hesap ve anahtar istemez. Mumlar takvime göre sabit parçalar halinde alınır: aynı günlerin
  // işlemleri aynı parçayı kullanır. Geçmişteki parça değişmez, uzun süre bellekte tutulur.
  // ---------------------------------------------------------------------------
  const DAY_MS = 86_400_000;
  const PRICE_CHUNK = { "5m": 10 * DAY_MS, "1h": 60 * DAY_MS } as const;
  /** Kaynak 5M mumlarını 60 gün (60 × 24 saat), 1 saatlikleri iki yıl tutar; sınırın kendisi sorulmaz */
  const FIVE_MIN_KEPT = 59.9 * DAY_MS;
  const HOURLY_KEPT = 729 * DAY_MS;
  const PRICE_HOSTS = ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"];
  const PRICE_MAX_BYTES = 6 * 1024 * 1024;
  const PRICE_CACHE_MAX = 160;
  const priceCache = new Map<string, { bars: Promise<Candle[]>; until: number }>();
  const fetchPrices = async (symbol: string, step: string, from: number, to: number): Promise<Candle[]> => {
    let last = "Fiyat kaynağı yanıt vermedi";
    const asked = askedRange(from, to, Date.now());
    for (const host of PRICE_HOSTS) {
      const url = `${host}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${step}&period1=${Math.floor(asked.from / 1000)}&period2=${Math.floor(asked.to / 1000)}&includePrePost=true`;
      const r = await safeFetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; TradingJournal/1.0)", "Accept": "application/json" } }).catch(() => null);
      if (!r?.ok) {
        last = `Fiyat kaynağı ${r ? r.status : "bağlantı"} hatası verdi`;
        await r?.body?.cancel().catch(() => {});
        continue;
      }
      const body = await readLimited(r, PRICE_MAX_BYTES);
      const result = body ? JSON.parse(body.toString("utf8"))?.chart?.result?.[0] : null;
      const q = result?.indicators?.quote?.[0];
      if (!q || !Array.isArray(result.timestamp)) return [];
      return result.timestamp.flatMap((t: number, i: number) => {
        const bar = { t: t * 1000, o: q.open?.[i], h: q.high?.[i], l: q.low?.[i], c: q.close?.[i] };
        // Geniş sorulan aralığın fazlası atılır. Kapalı borsanın (nakit endeks) son fiyatını kaynak, eski günlerin isteğine de ekler
        return Object.values(bar).every(Number.isFinite) && bar.t >= from && bar.t < to ? [bar] : [];
      });
    }
    throw new Error(last);
  };
  /** Bitmiş parça bir gün, süren parça iki dakika tutulur; alınamayan parça tutulmaz. Kaynak son dakikaları geç yazar: parça bittikten bir saat sonra bitmiş sayılır */
  const cachedPrices = (key: string, now: number, keep: number, fetch: () => Promise<Candle[]>): Promise<Candle[]> => {
    const hit = priceCache.get(key);
    if (hit && hit.until > now) return hit.bars;
    const entry = { bars: fetch(), until: now + keep };
    entry.bars.catch(() => { if (priceCache.get(key) === entry) priceCache.delete(key); });
    priceCache.delete(key);
    priceCache.set(key, entry);
    while (priceCache.size > PRICE_CACHE_MAX) priceCache.delete(priceCache.keys().next().value as string);
    return entry.bars;
  };
  const loadCandles: LoadCandles = async (symbol, step, from, to) => {
    const now = Date.now();
    const within = (b: Candle) => b.t >= from && b.t < to;
    // Daily ve Weekly FVG'lerin geçmişi: iki yılın 1 saatlikleri tek istekte alınır, gün boyu değişmez
    if (step === "1h" && now - from > 200 * DAY_MS) {
      return (await cachedPrices(`${symbol}|1h|uzun`, now, DAY_MS, () => fetchPrices(symbol, "1h", now - HOURLY_KEPT, now))).filter(within);
    }
    const size = PRICE_CHUNK[step];
    const since = step === "5m" ? Math.max(from, now - FIVE_MIN_KEPT) : from;
    const parts: Promise<Candle[]>[] = [];
    for (let k = Math.floor(since / size); k * size < to; k++) {
      const end = (k + 1) * size;
      parts.push(cachedPrices(`${symbol}|${step}|${k}`, now, end < now - 3_600_000 ? DAY_MS : 120_000, () => fetchPrices(symbol, step, Math.max(k * size, step === "5m" ? now - FIVE_MIN_KEPT : 0), Math.min(end, now))));
    }
    return (await Promise.all(parts)).flat().filter(within);
  };
  const priceRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Çok fazla istek. Biraz bekleyin." },
  });
  app.post("/api/market", priceRateLimiter, requireSiteAuth, smallJson, async (req, res) => {
    const q = readMarketQuery(req.body, Date.now());
    if (!q) return res.status(400).json({ error: "Geçersiz istek." });
    try {
      res.json({ record: await readMarket(q, loadCandles, Date.now()) });
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : "Fiyat alınamadı" });
    }
  });

  // Ekran görüntüsünden okunan tablo: saat dilimi, giriş ve çıkış gerçek fiyattan bulunur
  app.post("/api/market/match", priceRateLimiter, requireSiteAuth, express.json({ limit: "80kb" }), async (req, res) => {
    const rows = readMatchRows(req.body);
    if (!rows) return res.status(400).json({ error: "Geçersiz istek." });
    try {
      res.json(await matchRows(rows, loadCandles, Date.now()));
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : "Fiyat alınamadı" });
    }
  });

  // Bilinen platformların okunan işlemleri: giriş ve çıkış fiyatı o dakikaların mumunda mı
  app.post("/api/market/check", priceRateLimiter, requireSiteAuth, express.json({ limit: "160kb" }), async (req, res) => {
    const query = readCheckRows(req.body);
    if (!query) return res.status(400).json({ error: "Geçersiz istek." });
    try {
      res.json(await checkRows(query.rows, query.zone, loadCandles, Date.now()));
    } catch (e) {
      res.status(502).json({ error: e instanceof Error ? e.message : "Fiyat alınamadı" });
    }
  });

  // Telefondan paylaşım: isteği uygulamanın servis çalışanı karşılar (public/paylas.js). Henüz kurulmadıysa buraya düşer, form açılır
  app.post("/paylas", (_req, res) => res.redirect(303, "/?ac=islem"));

  // Geliştirme: Vite ara katmanı
  if (!isProduction) {
    // Vite yalnızca geliştirmede yüklenir (production başlangıcı hafif kalır)
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === "true"
          ? false
          : { server: httpServer, ...(process.env.HMR_CLIENT_PORT ? { clientPort: Number(process.env.HMR_CLIENT_PORT) } : {}) },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath, {
      etag: true,
      setHeaders: (res, filePath) => {
        const normalized = filePath.split(path.sep).join("/");
        if (normalized.includes("/dist/assets/")) {
          // Dosya adı içeriğin özetini taşır: kalıcı önbelleklenir
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        } else if (filePath.endsWith(".html") || filePath.endsWith("sw.js") || filePath.endsWith("manifest.webmanifest")) {
          res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        } else {
          res.setHeader("Cache-Control", "public, max-age=3600");
        }
      }
    }));

    // Var olmayan API ve dosya istekleri HTML yerine gerçek 404 döndürsün
    app.use("/api", (_req, res) => {
      res.status(404).json({ error: "Bulunamadı" });
    });
    app.get("*", (req, res) => {
      if (path.extname(req.path)) {
        return res.status(404).type("text/plain").send("Not found");
      }
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  // Son çare hata yakalayıcı: yığın izi sızdırmadan JSON döner (bozuk JSON, 413 vb.)
  app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) return next(err);
    const status = Number(err?.status || err?.statusCode) || 500;
    const message =
      status === 413 ? "İstek çok büyük." :
      status === 400 ? "Geçersiz istek." :
      "Sunucu hatası.";
    if (status >= 500) console.error("Unhandled server error:", err);
    res.status(status).json({ error: message });
  });

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  // Render yeniden başlatırken açık bağlantıları düzgünce kapat
  const shutdown = () => {
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

startServer().catch((err) => {
  console.error("Sunucu başlatılamadı:", err);
  process.exit(1);
});