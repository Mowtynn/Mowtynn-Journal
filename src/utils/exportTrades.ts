import type { Note, Trade } from '../types';
import { byEntryTime, tradeConfirmations } from '../lib/tradeModel';
import { partsOf, recordsOf } from '../lib/ideas';
import { getNyParts, istanbulWallDate, WEEKDAY_NAMES_TR, nyWallDate } from '../lib/tradingTime';
import { getTradeAccountName } from '../constants/constants';
import { breakevenWinRateOf } from '../lib/stats';
import { edgeOfTrades } from '../lib/edgeStats';
import { saveBlob } from '../lib/download';
import { roundTo } from '../lib/format';
import { countedIn } from '../lib/statsStart';
import { leftOf } from '../lib/market/left';
import { riskStop } from '../lib/market/query';
import { leftRows } from '../lib/market/leftText';
import { measuredR, trendOf } from '../lib/market/stored';
import { weekLabel, type WeekRow } from '../lib/weeklyReview';
import { buildWorkbook, type Sheet } from '../lib/workbook';

/** Dosya adı için güvenli metin: Türkçe harfler sadeleşir, boşluk / işaretler "_" olur (her işletim sisteminde açılır) */
export const fileSlug = (v: string): string => {
  const map: Record<string, string> = { ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U' };
  const out = v
    .replace(/[çÇğĞıİöÖşŞüÜ]/g, (c) => map[c])
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return out.slice(0, 80) || 'rapor';
};

interface ExportOptions {
  title?: string;
  definitionTitles?: Record<string, string>;
  /** İstatistiklerin başlangıç günü: Özet sayfası o günden sayar, İşlemler sayfası hepsini yazar */
  statsStart?: string;
}

/** İşlem günü "GG.AA.YYYY": uygulamanın her yerinde görünen tarih */
const tradeDay = (timestamp: number): string =>
  Number.isFinite(timestamp) ? nyWallDate(timestamp).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '-';

/** Gerçek bir an (notun yazılması, dosyanın indirilmesi) Türkiye saatiyle */
const formatDateTime = (timestamp: number) => {
  if (!Number.isFinite(timestamp)) return { date: '-', time: '-' };
  const d = istanbulWallDate(timestamp);
  return {
    date: d.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' }),
    time: d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', hour12: false }),
  };
};


// ==========================================
// Ortak yazıcılar (CSV ve Excel)
// ==========================================

type Row = Record<string, string | number>;

/**
 * CSV hücresi. Ayırıcı ";" (Türkçe Excel varsayılanı) olduğu için ondalık ayırıcı virgüldür:
 * "2.5" yazılsaydı Türkçe Excel bunu tarih (2 Mayıs) ya da metin olarak açardı.
 * Formül enjeksiyonuna karşı = + - @ ile başlayan METİNLER tek tırnakla başlatılır (sayılar etkilenmez).
 */
export const csvCell = (v: unknown): string => {
  if (v === null || v === undefined) return '""';
  let str: string;
  if (typeof v === 'number') str = Number.isFinite(v) ? String(v).replace('.', ',') : '';
  else {
    str = String(v);
    // Boş alan yer tutucusu "-" ve düz sayı metni (ör. "-1,5") formül değildir; tırnakla bozulmaz
    if (/^[=+\-@\t\r]/.test(str) && str !== '-' && !/^[+-]?\d+([.,]\d+)?$/.test(str)) str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
};

export const rowsToCsv = (rows: Row[]): string => {
  const headers = Object.keys(rows[0] || {});
  const lines = [headers.map(csvCell).join(';'), ...rows.map((row) => headers.map((h) => csvCell(row[h])).join(';'))];
  return '\uFEFF' + lines.join('\r\n');
};

const downloadCsv = (rows: Row[], filename: string) => {
  const blob = new Blob([rowsToCsv(rows)], { type: 'text/csv;charset=utf-8;' });
  void saveBlob(blob, `${fileSlug(filename.replace(/\.csv$/i, ''))}.csv`);
};

/** Excel dosyasını bellekte üretip ortak kaydetme yolundan teslim eder (iPhone PWA'da paylaş menüsü) */
const saveWorkbook = async (sheets: Sheet[], filename: string) =>
  saveBlob(new Blob([await buildWorkbook(sheets)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${fileSlug(filename.replace(/\.xlsx$/i, ''))}.xlsx`);

/** "22.12.2026" → Excel'in gün sayısı (tarih sütunu metin değil gerçek tarih olur: sıralanır, süzülür) */
export const excelDay = (v: string): number | null => {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(v);
  return m ? Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])) / 86_400_000 + 25569 : null;
};

/** Sayı sütununun biçimi: en uzun ondalığa göre, ki 2 ile 1,9 aynı hizada dursun ("2,0" ve "1,9"). Tam sayılarda biçim yok */
export const decimalFormat = (values: readonly unknown[]): string | null => {
  const digits = values.reduce<number>((m, v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(m, (String(v).split('.')[1] || '').length) : m), 0);
  return digits ? `0.${'0'.repeat(Math.min(digits, 3))}` : null;
};

const PRICE_COLUMNS: ReadonlySet<string> = new Set(['Giriş Fiyatı', 'Çıkış Fiyatı', 'Stop', 'Kapanıştaki Stop']);

/** En fazla bu kadar karakter genişlik; daha uzun metin hücrede alt satıra iner */
const MAX_WIDTH = 60;

/**
 * Satırlardan Excel sayfası: sayı sütunu sağa, yazı ve tarih sola hizalı; genişlik içeriğe göre; R sütunları işaretli ve renkli.
 */
export const tableSheet = (name: string, rows: Row[]): Sheet => {
  const keys = Object.keys(rows[0] || {});
  const columns = keys.map((header) => {
    const values = rows.map((row) => row[header]);
    const texts = values.filter((v): v is string => typeof v === 'string' && v !== '-');
    const numeric = values.some((v) => typeof v === 'number');
    const dates = !numeric && texts.length > 0 && texts.every((v) => excelDay(v) !== null);
    const signed = numeric && /(^|[\s(])R\)?$/.test(header);
    // Fiyatlar paritesine göre farklı basamaktadır (1.0851, 3650.2): ortak biçim verilmez, yazıldığı gibi durur
    const decimals = PRICE_COLUMNS.has(header) ? null : decimalFormat(values) ?? (signed ? '0' : null);
    const longest = values.reduce<number>((m, v) => String(v ?? '').split('\n').reduce((k, line) => Math.max(k, line.length), m), 0);
    const width = Math.min(MAX_WIDTH, Math.max(header.length + (numeric ? 7 : 5), longest + (numeric ? 6 : 3)));
    return {
      header,
      width,
      align: numeric ? ('right' as const) : ('left' as const),
      format: dates ? 'dd.mm.yyyy' : decimals && signed ? `+${decimals};-${decimals};${decimals}` : (decimals ?? undefined),
      signed,
      wrap: longest + 3 > MAX_WIDTH || texts.some((v) => v.includes('\n')),
      dates,
    };
  });
  return {
    name,
    filter: true,
    columns,
    rows: rows.map((row) => columns.map((c) => {
      const v = row[c.header] ?? '';
      return typeof v === 'string' ? ((c.dates ? excelDay(v) : null) ?? fitCell(v)) : v;
    })),
  };
};

const summarySheet = (name: string, rows: { Metrik: string; Değer: string | number }[]): Sheet => ({
  name,
  columns: [{ header: 'Metrik', width: 34 }, { header: 'Değer', width: 44 }],
  rows: rows.map((r) => [r.Metrik, r.Değer]),
});

const nowText = () => {
  const x = formatDateTime(Date.now());
  return `${x.date} ${x.time}`;
};

// ==========================================
// 📊 TRADE (İŞLEM GEÇMİŞİ) EXPORT UTILITIES
// ==========================================

/** Excel hücre sınırı (32.767 karakter); daha uzun metin kesilip işaretlenir */
const EXCEL_CELL_MAX = 32000;
export const fitCell = (v: string) => (v.length > EXCEL_CELL_MAX ? `${v.slice(0, EXCEL_CELL_MAX)}… (kısaltıldı)` : v);

const TYPE_TEXT: Record<string, string> = { LONG: 'Long', SHORT: 'Short' };
const STATUS_TEXT: Record<string, string> = { WIN: 'Kazanç', LOSS: 'Kayıp', BREAKEVEN: 'Breakeven' };

const listText = (v?: string[] | null) => (Array.isArray(v) && v.length > 0 ? v.join(', ') : '-');

/** Formdan kalkan alanlar: aktarılan işlemlerden en az birinde değer varsa sütunu yazılır (eski kayıtlar eksiksiz çıkar) */
const REMOVED_FIELDS: { key: string; label: string; text: (t: Trade) => string }[] = [
  { key: 'levels', label: 'Seviye', text: (t) => t.level || '-' },
  { key: 'sweepTime', label: 'POI Sweep Time', text: (t) => t.sweepTime || '-' },
  { key: 'target', label: 'Target', text: (t) => t.target || '-' },
  { key: 'premiumDiscounts', label: 'Confirmations', text: (t) => listText(tradeConfirmations(t)) },
  { key: 'asiaRange', label: 'Asia Range', text: (t) => t.asiaRange || '-' },
  { key: 'onPlan', label: 'Plana Uygun', text: (t) => (t.onPlan === undefined ? '-' : t.onPlan ? 'Evet' : 'Hayır') },
];

/** Fiyattan bulunanlar; aktarılan işlemlerden en az birinde değer varsa sütunu yazılır. Masada kalan R eksiyse erken kapamak korumuştur; stopu platformda yazmayan işlemde tahmin olacağı için yazılmaz */
const PRICE_FIELDS: { label: string; value: (t: Trade) => string | number }[] = [
  { label: 'Giriş Fiyatı', value: (t) => t.fill?.entry ?? '-' },
  { label: 'Çıkış Fiyatı', value: (t) => t.fill?.exit ?? '-' },
  { label: 'Stop', value: (t) => riskStop(t.fill) ?? '-' },
  // Yalnızca emirdeki ilk stop da biliniyor ve yolda taşınmışsa: 'Stop' sütunu ilkidir
  { label: 'Kapanıştaki Stop', value: ({ fill: f }) => (f?.first?.stop && f.stop && f.stop !== f.first.stop ? f.stop : '-') },
  { label: 'Masada Kalan (R)', value: (t) => { const x = measuredR(t) === null ? undefined : leftRows(t)?.[0]; return x && x.r !== null ? roundTo(x.r, 1) : '-'; } },
  { label: 'Kapattıktan Sonra En Çok (R)', value: (t) => { const x = measuredR(t) === null ? undefined : leftOf(t)?.later; return x ? roundTo(x.best, 1) : '-'; } },
];

/** Riski bölünmüş işlem varsa yazılan sütunlar: her girişin risk payı ve işlemin sonucu. Sonuç yalnızca ilk girişte durur, sütunun toplamı Net R'dir */
const SHARE = 'Risk Payı (%)';
const WHOLE = 'İşlemin Sonucu (R)';

/**
 * İşlem satırları: formda girilen her alan eksiksiz bir sütundur (boş alan "-"). Riski bölünmüş işlemin (lib/ideas) her girişi ayrı satırdır.
 * Sütun adları kullanıcının Tanımlamalar'da verdiği başlıkları kullanır.
 */
export const prepareTradeExportRows = (ideas: readonly Trade[], titles: Record<string, string> = {}) => {
  const trades = recordsOf(ideas);
  const split = trades.length > ideas.length;
  const shares = new Map(ideas.flatMap((t) => partsOf(t).map((p, i) => [p.trade, { [SHARE]: partsOf(t).length > 1 ? roundTo(p.share * 100, 1) : '-', [WHOLE]: i ? '-' : t.rr }] as const)));
  // Kullanıcının verdiği başlık başka bir sütunla aynıysa (ör. iki alana da "Timeframe" denmiş) sütun EZİLMEZ:
  // ikinci sütun "(Alan adı)" ekiyle ayrışır. Sabit sütun adları da (Gün, Aşama…) korunur.
  const FIXED = new Set(['Sıra', 'Gün', 'Durum', 'Hızlı Kayıt', SHARE, WHOLE, ...PRICE_FIELDS.map((f) => f.label)]);
  // Bu sütunlar yalnızca listede öyle bir işlem varsa yazılır
  const priced = PRICE_FIELDS.filter((f) => trades.some((t) => f.value(t) !== '-'));
  const anyQuick = trades.some((t) => t.quickEntry);
  const removed = REMOVED_FIELDS.filter((f) => trades.some((t) => f.text(t) !== '-'));
  const usedLabels = new Map<string, string>();
  const T = (key: string, fallback: string) => {
    const want = (titles[key] && String(titles[key]).trim()) || fallback;
    let label = want;
    const owner = usedLabels.get(label.toLocaleLowerCase('tr'));
    if ((owner && owner !== key) || FIXED.has(label)) label = `${want} (${fallback})`;
    if (label !== want && (usedLabels.has(label.toLocaleLowerCase('tr')) || FIXED.has(label))) label = `${want} [${key}]`;
    usedLabels.set(label.toLocaleLowerCase('tr'), key);
    return label;
  };
  return trades.map((t, index) => {
    usedLabels.clear();
    const ny = getNyParts(t.createdAt);
    const shot = t.screenshot || '';

    return {
      'Sıra': index + 1,
      [T('tradeDate', 'Tarih')]: tradeDay(t.createdAt),
      'Gün': ny ? WEEKDAY_NAMES_TR[ny.weekday] : '-',
      [T('assets', 'Parite')]: t.asset || '-',
      [T('direction', 'Yön')]: TYPE_TEXT[t.type] || '-',
      // Durum formda seçilmez; R'nin işaretinden gelir (kayıtta tutulur)
      'Durum': STATUS_TEXT[t.status] || '-',
      [`${T('rr', 'Sonuç')} (R)`]: Number(t.rr) || 0,
      ...(split ? shares.get(t) : {}),
      [T('platforms', 'Hesap')]: getTradeAccountName(t),
      // Kurulum: formdaki sırayla
      [T('trendTypes', 'İşlem Tipi')]: trendOf(t) || '-',
      [T('entryClock', 'Giriş Saati')]: t.entryNy || '-',
      [T('sessions', 'Session')]: t.session || '-',
      ...Object.fromEntries(priced.map((f) => [f.label, f.value(t)])),
      ...(anyQuick ? { 'Hızlı Kayıt': t.quickEntry ? 'Evet (Eksik Alan Olabilir)' : 'Hayır' } : {}),
      ...Object.fromEntries(removed.map((f) => [T(f.key, f.label), f.text(t)])),
      [T('notesCard', 'Not')]: t.notes ? t.notes : '-',
      // Kayıtlı / gömülü görsel hücreye sığmaz; bağlantı ise aynen yazılır
      [T('chartLink', 'Grafik Linki')]: !shot ? '-' : shot.startsWith('data:') || shot.startsWith('fsimg:') ? 'Kayıtlı Görsel (Uygulamada Görüntülenir)' : shot,
    };
  });
};

export const exportTradesToExcel = async (trades: Trade[], filename: string, options?: ExportOptions): Promise<void> => {
  if (!trades || trades.length === 0) throw new Error('Dışa Aktarılacak İşlem Bulunamadı');
  await saveWorkbook([tableSheet('İşlemler', prepareTradeExportRows(trades, options?.definitionTitles)), summarySheet('Özet', tradeSummaryRows(trades, options?.title, options?.statsStart))], filename);
};

/** Özet sayfası: Performans ekranındaki sayılarla aynı hesap (işlemler lib/ideas'tan) */
export const tradeSummaryRows = (trades: Trade[], title?: string, statsStart = '') => {
  const sorted = [...trades].sort(byEntryTime);
  const { list, since } = countedIn(sorted, statsStart);
  const e = edgeOfTrades(list);
  const be = breakevenWinRateOf(list);
  const range = sorted.length ? `${tradeDay(sorted[0].createdAt)} – ${tradeDay(sorted[sorted.length - 1].createdAt)}` : '-';
  return [
    { Metrik: 'Rapor Başlığı', Değer: title || 'İşlem Geçmişi Raporu' },
    { Metrik: 'Dışa Aktarma Tarihi', Değer: nowText() },
    { Metrik: 'İşlem Tarih Aralığı', Değer: range },
    ...(since ? [{ Metrik: 'İstatistiklerin Başlangıcı', Değer: since.split('-').reverse().join('.') }] : []),
    { Metrik: 'İşlem Sayısı', Değer: e.n },
    ...(recordsOf(list).length > e.n ? [{ Metrik: 'Giriş Sayısı', Değer: `${recordsOf(list).length} (Riski Bölünmüş İşlemler Bir Kez Sayılır)` }] : []),
    { Metrik: 'Kazanç', Değer: e.wins },
    { Metrik: 'Kayıp', Değer: e.losses },
    { Metrik: 'Breakeven', Değer: e.breakevens },
    { Metrik: 'Net R', Değer: roundTo(e.netR) },
    { Metrik: 'İşlem Başı R', Değer: roundTo(e.expectancy, 3) },
    { Metrik: 'Kazanma Oranı (%)', Değer: roundTo(e.winRate, 1) },
    { Metrik: 'Breakeven Kazanma Oranı (%)', Değer: be === null ? '-' : roundTo(be, 1) },
    { Metrik: 'Ortalama Kazanç (R)', Değer: roundTo(e.avgWin) },
    { Metrik: 'Ortalama Kayıp (R)', Değer: roundTo(e.avgLoss) },
    { Metrik: 'Kazanç / Kayıp (Profit Factor)', Değer: e.profitFactor === null ? '-' : roundTo(e.profitFactor) },
    { Metrik: `En Derin Düşüş${e.dailyDrawdown ? ', Gün Sonu' : ''} (R)`, Değer: e.maxDrawdownR ? -roundTo(e.maxDrawdownR) : 0 },
  ];
};

export const exportTradesToCSV = (trades: Trade[], filename: string, options?: ExportOptions) => {
  if (!trades || trades.length === 0) throw new Error('Dışa Aktarılacak İşlem Bulunamadı');
  // CSV'de metin bölünmez (notlardaki satır sonları tırnak içinde korunur)
  downloadCsv(prepareTradeExportRows(trades, options?.definitionTitles), filename);
};

// ==========================================
// 🗓️ HAFTALIK EXPORT
// ==========================================

const FOCUS_KEPT_LABELS = { yes: 'Uydum', partly: 'Kısmen', no: 'Uymadım' } as const;
const OLD_ANSWERS: { label: string; text: (r: WeekRow) => string }[] = [
  { label: 'Neyi İyi Yaptım?', text: (r) => r.entry?.weekly?.good?.trim() || '-' },
  { label: 'Neyi Tekrar Etmemeliyim?', text: (r) => r.entry?.weekly?.avoid?.trim() || '-' },
  { label: 'Gelecek Haftanın Odağı', text: (r) => r.entry?.weekly?.focus?.trim() || '-' },
  { label: 'Haftanın Odağına Uyum', text: (r) => (r.entry?.focusKept ? FOCUS_KEPT_LABELS[r.entry.focusKept] : '-') },
];

/** Haftalar (en yeni üstte): işlemlerden hesaplanan sonuç; eski yazılı cevapların sütunu yalnızca varsa */
export const prepareWeeklyExportRows = (weeks: WeekRow[]) => {
  const old = OLD_ANSWERS.filter((o) => weeks.some((r) => o.text(r) !== '-'));
  return weeks.map((r, index) => ({
    'Sıra': index + 1,
    'Hafta': weekLabel(r.weekStart),
    'Hafta Başı (Pzt)': r.weekStart.split('-').reverse().join('.'),
    'İşlem': r.totals.n,
    'Net R': roundTo(r.totals.netR),
    'İşlem Başı R': r.totals.n ? roundTo(r.totals.expectancy) : '-',
    'Kazanma (%)': r.totals.n ? roundTo(r.totals.winRate, 1) : '-',
    ...Object.fromEntries(old.map((o) => [o.label, o.text(r)])),
  }));
};

export const exportWeeklyToExcel = async (weeks: WeekRow[], filename: string): Promise<void> => {
  if (!weeks.length) throw new Error('Dışa Aktarılacak Hafta Bulunamadı');
  await saveWorkbook([tableSheet('Haftalar', prepareWeeklyExportRows(weeks))], filename);
};

export const exportWeeklyToCSV = (weeks: WeekRow[], filename: string) => {
  if (!weeks.length) throw new Error('Dışa Aktarılacak Hafta Bulunamadı');
  downloadCsv(prepareWeeklyExportRows(weeks), filename);
};

// ==========================================
// 📝 NOTES (NOTLAR) EXPORT UTILITIES
// ==========================================

const prepareNoteExportRows = (notes: Note[]) => {
  return notes.map((n, index) => {
    const created = formatDateTime(n.createdAt);
    const updated = formatDateTime(n.updatedAt || n.createdAt);

    return {
      'Sıra': index + 1,
      'Oluşturulma Tarihi': created.date,
      'Oluşturulma Saati': created.time,
      'Son Güncelleme': `${updated.date} ${updated.time}`,
      'Başlık': n.title || 'İsimsiz Not',
      'Sabitli': n.isPinned ? 'Evet' : 'Hayır',
      'Not İçeriği': n.content || '-',
    };
  });
};

export const exportNotesToExcel = async (notes: Note[], filename: string): Promise<void> => {
  if (!notes || notes.length === 0) throw new Error('Dışa Aktarılacak Not Bulunamadı');
  await saveWorkbook([tableSheet('Notlar', prepareNoteExportRows(notes))], filename);
};

export const exportNotesToCSV = (notes: Note[], filename: string) => {
  if (!notes || notes.length === 0) throw new Error('Dışa Aktarılacak Not Bulunamadı');
  downloadCsv(prepareNoteExportRows(notes), filename);
};
