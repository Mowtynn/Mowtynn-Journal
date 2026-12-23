/**
 * Not metni: düz metin olarak saklanır, okurken satır türlerine göre gösterilir.
 *  - "# Başlık"            → başlık
 *  - "- madde" / "• madde" → madde
 *  - "[ ] iş" / "[x] iş"   → işaretlenebilir kutu (başında "- " de olabilir)
 *  - "4 Ara: …"            → tarihli satır (günlük kayıt düzeni)
 *  - http(s) adresleri     → tıklanabilir link
 * Hızlı satır: bugünün tarihi (Türkiye takvimi) başa eklenerek nota yazılır; notun tarih sırası (eski → yeni ya da
 * yeni → eski) korunur. Saf fonksiyonlar: arayüzden bağımsız, testli.
 */
import { istanbulWallDate } from './tradingTime';

const MONTHS_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const MONTH_KEYS = MONTHS_TR.map((m) => m.toLocaleLowerCase('tr'));

export type NoteLine =
  | { kind: 'blank'; index: number }
  | { kind: 'heading'; index: number; text: string }
  | { kind: 'check'; index: number; checked: boolean; text: string }
  | { kind: 'bullet'; index: number; text: string }
  | { kind: 'dated'; index: number; date: string; text: string }
  | { kind: 'text'; index: number; text: string };

const DATED_RE = /^(\d{1,2}\s+(?:Oca|Şub|Mar|Nis|May|Haz|Tem|Ağu|Eyl|Eki|Kas|Ara)\p{L}*(?:\s+\d{4})?)\s*:\s*(.*)$/iu;
const CHECK_RE = /^(?:[-*•]\s+)?\[( |x|X)\]\s?(.*)$/;
const BULLET_RE = /^[-*•]\s+(.*)$/;
const HEADING_RE = /^#{1,3}\s+(.*)$/;

export function parseNoteLine(raw: string, index: number): NoteLine {
  const line = raw.replace(/\s+$/, '');
  if (!line.trim()) return { kind: 'blank', index };
  const trimmed = line.trimStart();
  let m = HEADING_RE.exec(trimmed);
  if (m) return { kind: 'heading', index, text: m[1] };
  m = CHECK_RE.exec(trimmed);
  if (m) return { kind: 'check', index, checked: m[1].toLowerCase() === 'x', text: m[2] };
  m = BULLET_RE.exec(trimmed);
  if (m) return { kind: 'bullet', index, text: m[1] };
  m = DATED_RE.exec(trimmed);
  if (m) return { kind: 'dated', index, date: m[1].replace(/\s+/g, ' '), text: m[2] };
  return { kind: 'text', index, text: line };
}

export const parseNote = (content: string): NoteLine[] => (content ? content.split('\n').map(parseNoteLine) : []);

/** İşaret kutusunu açar / kapatır (yalnızca o satırdaki ilk kutu) */
export function toggleCheckLine(content: string, index: number): string {
  const lines = content.split('\n');
  const line = lines[index];
  if (line === undefined) return content;
  lines[index] = line.replace(/\[( |x|X)\]/, (_, v: string) => (v === ' ' ? '[x]' : '[ ]'));
  return lines.join('\n');
}

/* ---------- Linkler ---------- */

export type InlinePart = { kind: 'text'; text: string } | { kind: 'link'; href: string; label: string };

const URL_RE = /https?:\/\/[^\s<>"']+/g;

/** Kısa link etiketi: "tradingview.com/x/AbC123" (uzun yollar kırpılır) */
export function linkLabel(href: string): string {
  try {
    const u = new URL(href);
    const host = u.hostname.replace(/^www\./, '');
    const path = (u.pathname + u.search).replace(/\/$/, '');
    const full = host + (path === '/' ? '' : path);
    return full.length > 42 ? `${full.slice(0, 41)}…` : full;
  } catch {
    return href;
  }
}

export function splitLinks(text: string): InlinePart[] {
  const parts: InlinePart[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    let href = m[0];
    // Cümle sonundaki noktalama linke dahil edilmez
    const trail = /[.,;:!?)\]]+$/.exec(href);
    if (trail) href = href.slice(0, -trail[0].length);
    const start = m.index ?? 0;
    if (start > last) parts.push({ kind: 'text', text: text.slice(last, start) });
    parts.push({ kind: 'link', href, label: linkLabel(href) });
    last = start + href.length;
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
  return parts;
}

/* ---------- Tarihli satırlar ---------- */

/** Bugünün (Türkiye takvimi) kısa tarihi: "4 Ara" */
export function noteDateLabel(ts: number): string {
  const d = istanbulWallDate(ts);
  return `${d.getDate()} ${MONTHS_TR[d.getMonth()]}`;
}

/** Tarihli satırın sıralama anahtarı (ay × 31 + gün); tarihli değilse null */
function datedKey(line: string): number | null {
  const m = DATED_RE.exec(line.trim());
  if (!m) return null;
  const [day, month] = m[1].split(/\s+/);
  const mi = MONTH_KEYS.indexOf(month.slice(0, 3).toLocaleLowerCase('tr'));
  return mi < 0 ? null : mi * 31 + Number(day);
}

/**
 * Notun tarihli satırları yeniden eskiye mi sıralı? Ardışık satırların çoğunluğuna bakılır. Satırlarda yıl yazmaz: aylar arası
 * büyük sıçrama yıl dönümüdür (Ara → Oca ileri, Oca → Ara geri).
 */
function isNewestFirst(lines: string[]): boolean {
  const keys = lines.map(datedKey).filter((k): k is number => k !== null);
  let up = 0;
  let down = 0;
  for (let i = 1; i < keys.length; i++) {
    const diff = keys[i] - keys[i - 1];
    if (!diff) continue;
    if (Math.abs(diff) > 300 ? diff < 0 : diff > 0) up++;
    else down++;
  }
  return down > up;
}

/**
 * Hızlı satır: "<tarih>: <metin>" notun tarih sırasına uygun yere eklenir.
 * Not yeniden eskiye sıralıysa ilk tarihli satırın üstüne, değilse en sona.
 */
export function appendDatedLine(content: string, dateLabel: string, text: string): string {
  const entry = `${dateLabel}: ${text.trim()}`;
  const lines = content.split('\n');
  if (isNewestFirst(lines)) {
    const first = lines.findIndex((l) => datedKey(l) !== null);
    lines.splice(first, 0, entry);
    return lines.join('\n');
  }
  const body = content.replace(/\s+$/, '');
  return body ? `${body}\n${entry}` : entry;
}

/** Listede gösterilen kısa önizleme: günlük düzenindeki notta en yeni tarihli satır, değilse ilk dolu satır */
export function notePreview(content: string): string {
  const lines = content.split('\n');
  const dated = lines.filter((l) => datedKey(l) !== null);
  const pick = dated.length ? (isNewestFirst(lines) ? dated[0] : dated[dated.length - 1]) : lines.find((l) => l.trim()) || '';
  const parsed = parseNoteLine(pick, 0);
  switch (parsed.kind) {
    case 'blank':
      return '';
    case 'dated':
      return `${parsed.date}: ${parsed.text}`;
    default:
      return parsed.text.trim();
  }
}

/** Kısa zaman: "Bugün 10:42", "Dün 18:05", "2 Ara", başka yıl "2 Ara 2025" (Türkiye saati) */
export function noteStamp(ts: number, now = Date.now()): string {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const d = istanbulWallDate(ts);
  const n = istanbulWallDate(now);
  const dayKey = (x: Date) => x.getFullYear() * 400 + x.getMonth() * 32 + x.getDate();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const yesterday = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1);
  if (dayKey(d) === dayKey(n)) return `Bugün ${hm}`;
  if (dayKey(d) === dayKey(yesterday)) return `Dün ${hm}`;
  const base = `${d.getDate()} ${MONTHS_TR[d.getMonth()]}`;
  return d.getFullYear() === n.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}
