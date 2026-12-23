/**
 * Excel (.xlsx) yazıcısı. Dosya, içinde birkaç XML olan bir zip'tir; bunun için ayrı kütüphane indirilmez.
 * Başlık satırı kalın ve sabittir, sayılar sağa yazılar sola hizalanır, uzun notlar hücrenin içinde satırlara bölünür,
 * grafik linkleri tıklanır, yazdırınca bütün sütunlar tek sayfa genişliğine sığar.
 */
export type Cell = string | number;

export interface SheetColumn {
  header: string;
  /** Karakter olarak genişlik */
  width: number;
  /** Sayılar sağa yaslanır; başlık her zaman sütunuyla aynı hizada durur */
  align?: 'left' | 'right';
  /** Excel sayı biçimi (ör. "0.0", "dd.mm.yyyy") */
  format?: string;
  /** Artı değer yeşil, eksi değer kırmızı */
  signed?: boolean;
  /** Uzun metin hücrede alt satıra iner */
  wrap?: boolean;
}

export interface Sheet {
  name: string;
  columns: SheetColumn[];
  rows: Cell[][];
  /** Başlıkta süzme okları */
  filter?: boolean;
}

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** XML'e yazılabilir metin: yasak denetim karakterleri ve yarım kalmış emoji parçaları atılır */
const xml = (v: string): string =>
  v
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF\uD800-\uDFFF]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
/** Excel hücre metnindeki "_x0041_" yazımını karakter sanır; olduğu gibi görünsün diye kaçırılır */
const cellText = (v: string): string => xml(v.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_'));

/** 0 → A, 25 → Z, 26 → AA */
export const columnName = (index: number): string => {
  let out = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
};

/** Tıklanabilir adres (yalnızca tam bir http/https adresi) */
const linkOf = (v: Cell): string | null => {
  if (typeof v !== 'string' || !/^https?:\/\/\S+$/i.test(v) || v.length > 2000) return null;
  try {
    return new URL(v).href;
  } catch {
    return null;
  }
};

const FONT = '<name val="Calibri"/><family val="2"/>';
const FONTS = {
  plain: `<font><sz val="11"/>${FONT}</font>`,
  head: `<font><b/><sz val="11"/>${FONT}</font>`,
  link: `<font><u/><sz val="11"/><color rgb="FF2F66C4"/>${FONT}</font>`,
  up: `<font><sz val="11"/><color rgb="FF157F57"/>${FONT}</font>`,
  down: `<font><sz val="11"/><color rgb="FFC43D3D"/>${FONT}</font>`,
} as const;
const FONT_IDS = Object.keys(FONTS) as (keyof typeof FONTS)[];

interface Look {
  font: keyof typeof FONTS;
  align: 'left' | 'right';
  format?: string;
  wrap?: boolean;
  head?: boolean;
}

/** Kullanılan biçimler; her hücre buradaki sırasını taşır */
function createStyles() {
  const looks: Look[] = [];
  const formats: string[] = [];
  const seen = new Map<string, number>();
  const idOf = (look: Look): number => {
    const key = JSON.stringify([look.font, look.align, look.format, !!look.wrap, !!look.head]);
    let id = seen.get(key);
    if (id === undefined) {
      if (look.format && !formats.includes(look.format)) formats.push(look.format);
      looks.push(look);
      id = looks.length; // 0: hazır biçim
      seen.set(key, id);
    }
    return id;
  };
  const toXml = () => {
    const xf = (l: Look) => {
      const numFmt = l.format ? 164 + formats.indexOf(l.format) : 0;
      // Sağa yaslı sayı ile yanındaki yazı birbirine değmez: iki karakter pay
      const indent = l.align === 'right' ? ' indent="2"' : '';
      return `<xf numFmtId="${numFmt}" fontId="${FONT_IDS.indexOf(l.font)}" fillId="${l.head ? 2 : 0}" borderId="${l.head ? 1 : 0}" xfId="0"${numFmt ? ' applyNumberFormat="1"' : ''} applyFont="1"${l.head ? ' applyFill="1" applyBorder="1"' : ''} applyAlignment="1"><alignment horizontal="${l.align}" vertical="${l.head ? 'center' : 'top'}"${l.wrap ? ' wrapText="1"' : ''}${indent}/></xf>`;
    };
    return (
      `${HEAD}<styleSheet xmlns="${NS}">` +
      (formats.length ? `<numFmts count="${formats.length}">${formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${xml(f)}"/>`).join('')}</numFmts>` : '') +
      `<fonts count="${FONT_IDS.length}">${FONT_IDS.map((k) => FONTS[k]).join('')}</fonts>` +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF1F6"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFC9D0DB"/></bottom><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      `<cellXfs count="${looks.length + 1}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${looks.map(xf).join('')}</cellXfs>` +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
    );
  };
  return { idOf, toXml };
}

/** Sayfa adı: Excel'in yasakladığı işaretler atılır, en fazla 31 karakter */
const sheetName = (v: string): string => v.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Sayfa';

/** Dosyanın içindeki belgeler (ad → metin) */
export function workbookParts(sheets: readonly Sheet[]): { name: string; text: string }[] {
  const styles = createStyles();
  const strings = new Map<string, number>();
  let used = 0;
  const textId = (v: string): number => {
    used++;
    let id = strings.get(v);
    if (id === undefined) {
      id = strings.size;
      strings.set(v, id);
    }
    return id;
  };

  const pages = sheets.map((sheet) => {
    const last = `${columnName(sheet.columns.length - 1)}${sheet.rows.length + 1}`;
    const links: { ref: string; url: string }[] = [];
    const cell = (v: Cell, c: number, r: number): string => {
      const col = sheet.columns[c];
      const ref = `${columnName(c)}${r}`;
      const align = col.align ?? 'left';
      if (typeof v === 'number' && Number.isFinite(v)) {
        const font = col.signed && v !== 0 ? (v > 0 ? 'up' : 'down') : 'plain';
        return `<c r="${ref}" s="${styles.idOf({ font, align, format: col.format, wrap: col.wrap })}"><v>${v}</v></c>`;
      }
      const url = linkOf(v);
      if (url) links.push({ ref, url });
      return `<c r="${ref}" s="${styles.idOf({ font: url ? 'link' : 'plain', align, wrap: col.wrap })}" t="s"><v>${textId(String(v))}</v></c>`;
    };
    const head = sheet.columns.map((col, c) => `<c r="${columnName(c)}1" s="${styles.idOf({ font: 'head', align: col.align ?? 'left', head: true })}" t="s"><v>${textId(col.header)}</v></c>`).join('');
    const body = sheet.rows.map((row, i) => `<row r="${i + 2}">${row.map((v, c) => cell(v, c, i + 2)).join('')}</row>`).join('');
    const text =
      `${HEAD}<worksheet xmlns="${NS}" xmlns:r="${REL}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${last}"/>` +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>' +
      `<sheetFormatPr defaultRowHeight="15"/><cols>${sheet.columns.map((col, c) => `<col min="${c + 1}" max="${c + 1}" width="${col.width}" customWidth="1"/>`).join('')}</cols>` +
      `<sheetData><row r="1" ht="22" customHeight="1">${head}</row>${body}</sheetData>` +
      (sheet.filter ? `<autoFilter ref="A1:${last}"/>` : '') +
      (links.length ? `<hyperlinks>${links.map((l, i) => `<hyperlink ref="${l.ref}" r:id="rId${i + 1}"/>`).join('')}</hyperlinks>` : '') +
      '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToHeight="0"/></worksheet>';
    return { name: sheetName(sheet.name), text, links, last, filter: !!sheet.filter };
  });

  const quoted = (name: string) => `'${xml(name.replace(/'/g, "''"))}'`;
  const absolute = (ref: string) => ref.replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2');
  const names = pages
    .map((p, i) => (p.filter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${quoted(p.name)}!$A$1:${absolute(p.last)}</definedName>` : '') + `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${quoted(p.name)}!$1:$1</definedName>`)
    .join('');
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

  return [
    {
      name: '[Content_Types].xml',
      text:
        `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/>${pages.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}` +
        `<Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="${type}.sharedStrings+xml"/></Types>`,
    },
    { name: '_rels/.rels', text: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    {
      name: 'xl/workbook.xml',
      text: `${HEAD}<workbook xmlns="${NS}" xmlns:r="${REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${pages.map((p, i) => `<sheet name="${xml(p.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${names}</definedNames></workbook>`,
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      text:
        `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${pages.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}` +
        `<Relationship Id="rId${pages.length + 1}" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rId${pages.length + 2}" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
    },
    ...pages.flatMap((p, i) => [
      { name: `xl/worksheets/sheet${i + 1}.xml`, text: p.text },
      ...(p.links.length
        ? [{ name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, text: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${p.links.map((l, k) => `<Relationship Id="rId${k + 1}" Type="${REL}/hyperlink" Target="${xml(l.url)}" TargetMode="External"/>`).join('')}</Relationships>` }]
        : []),
    ]),
    { name: 'xl/styles.xml', text: styles.toXml() },
    { name: 'xl/sharedStrings.xml', text: `${HEAD}<sst xmlns="${NS}" count="${used}" uniqueCount="${strings.size}">${Array.from(strings.keys(), (v) => `<si><t${/^\s|\s$|\n/.test(v) ? ' xml:space="preserve"' : ''}>${cellText(v)}</t></si>`).join('')}</sst>` },
  ];
}

// ---- Zip ----

let crcTable: Uint32Array | null = null;
export const crc32 = (data: Uint8Array): number => {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

/** Sıkıştırma tarayıcının kendi aracıyla; yoksa dosya sıkıştırılmadan yazılır (geçerli bir zip olarak kalır) */
async function deflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | null> {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

export async function zipParts(parts: readonly { name: string; text: string }[], now = new Date()): Promise<Uint8Array<ArrayBuffer>> {
  const encoder = new TextEncoder();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = (Math.max(0, now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const locals: Uint8Array<ArrayBuffer>[] = [];
  const centrals: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const part of parts) {
    const name = encoder.encode(part.name);
    const raw = encoder.encode(part.text);
    const packed = await deflate(raw);
    const small = packed && packed.length < raw.length ? packed : null;
    const body = small ?? raw;
    // İki başlıkta da aynı sırayla duran bilgiler
    const info = (view: DataView, at: number) => {
      view.setUint16(at, 20, true);
      view.setUint16(at + 2, 0, true);
      view.setUint16(at + 4, small ? 8 : 0, true);
      view.setUint16(at + 6, time, true);
      view.setUint16(at + 8, date, true);
      view.setUint32(at + 10, crc32(raw), true);
      view.setUint32(at + 14, body.length, true);
      view.setUint32(at + 18, raw.length, true);
      view.setUint16(at + 22, name.length, true);
    };
    const local = new Uint8Array(30 + name.length + body.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    info(localView, 4);
    local.set(name, 30);
    local.set(body, 30 + name.length);
    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    info(centralView, 6);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const size = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, parts.length, true);
  endView.setUint16(10, parts.length, true);
  endView.setUint32(12, size, true);
  endView.setUint32(16, offset, true);
  const out = new Uint8Array(offset + size + end.length);
  let at = 0;
  for (const piece of [...locals, ...centrals, end]) {
    out.set(piece, at);
    at += piece.length;
  }
  return out;
}

export const buildWorkbook = (sheets: readonly Sheet[]): Promise<Uint8Array<ArrayBuffer>> => zipParts(workbookParts(sheets));
