/**
 * Zero-dependency real OOXML (.xlsx) workbook generator for JPS Cloud ERP.
 * Produces styled multi-sheet Excel files with frozen header panes, AutoFilter,
 * auto-fitted column widths, true numeric cells, and safe inline strings
 * (immune to CSV formula injection).
 */

export type ExcelCellValue = string | number | boolean | null | undefined;

export interface ExcelSheetSpec {
  name: string;
  title?: string;
  subtitle?: string;
  headers: string[];
  rows: ExcelCellValue[][];
  totalsRow?: ExcelCellValue[];
}

export interface ExcelWorkbookSpec {
  fileName: string;
  sheets: ExcelSheetSpec[];
}

const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

const utf8Encoder = new TextEncoder();

function toUtf8(str: string): Uint8Array {
  return utf8Encoder.encode(str);
}

function escapeXml(raw: string): string {
  // Strip illegal XML 1.0 control characters
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSheetName(raw: string, fallbackIdx: number, used: Set<string>): string {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim() || `Sheet ${fallbackIdx}`;
  let base = cleaned.slice(0, 31).trim() || `Sheet ${fallbackIdx}`;
  let candidate = base;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` (${n})`;
    candidate = `${base.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
    n += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function colIndexToLetter(zeroBased: number): string {
  let n = zeroBased + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function buildStylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="#,##0.##"/>
  </numFmts>
  <fonts count="5">
    <font><sz val="10"/><color rgb="FF1E293B"/><name val="Calibri"/></font>
    <font><b/><sz val="13"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><i/><sz val="9"/><color rgb="FF475569"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="6">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF312E81"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF4F46E5"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="9">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" indent="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" indent="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="4" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;
}

function renderCellXml(ref: string, val: ExcelCellValue, styleIdx: number, isNumericStyle?: number): string {
  if (val === null || val === undefined || val === '') {
    return `<c r="${ref}" s="${styleIdx}"/>`;
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    const s = isNumericStyle ?? styleIdx;
    return `<c r="${ref}" t="n" s="${s}"><v>${val}</v></c>`;
  }
  if (typeof val === 'boolean') {
    return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${val ? 'Yes' : 'No'}</t></is></c>`;
  }
  const str = String(val);
  return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${escapeXml(str)}</t></is></c>`;
}

function buildWorksheetXml(sheet: ExcelSheetSpec): string {
  const colCount = Math.max(1, sheet.headers.length);
  const lastCol = colIndexToLetter(colCount - 1);

  // Measure column widths from headers + rows + totals
  const widths = new Array<number>(colCount).fill(12);
  for (let c = 0; c < sheet.headers.length; c++) {
    widths[c] = Math.max(widths[c], Math.min(44, sheet.headers[c].length + 4));
  }
  for (const row of sheet.rows) {
    for (let c = 0; c < Math.min(colCount, row.length); c++) {
      const v = row[c];
      if (v === null || v === undefined) continue;
      const len = String(v).split('\n')[0].length;
      widths[c] = Math.max(widths[c], Math.min(48, len + 3));
    }
  }
  if (sheet.totalsRow) {
    for (let c = 0; c < Math.min(colCount, sheet.totalsRow.length); c++) {
      const v = sheet.totalsRow[c];
      if (v === null || v === undefined) continue;
      widths[c] = Math.max(widths[c], Math.min(48, String(v).length + 4));
    }
  }

  const colsXml = widths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w.toFixed(1)}" customWidth="1"/>`)
    .join('');

  const rowsXml: string[] = [];
  const merges: string[] = [];
  let rowNum = 1;

  if (sheet.title) {
    rowsXml.push(`<row r="${rowNum}" ht="26" customHeight="1">${renderCellXml(`A${rowNum}`, sheet.title, 1)}</row>`);
    if (colCount > 1) merges.push(`<mergeCell ref="A${rowNum}:${lastCol}${rowNum}"/>`);
    rowNum += 1;
  }
  if (sheet.subtitle) {
    rowsXml.push(`<row r="${rowNum}" ht="18" customHeight="1">${renderCellXml(`A${rowNum}`, sheet.subtitle, 2)}</row>`);
    if (colCount > 1) merges.push(`<mergeCell ref="A${rowNum}:${lastCol}${rowNum}"/>`);
    rowNum += 1;
  }

  const headerRowNum = rowNum;
  const headerCells = sheet.headers
    .map((h, c) => renderCellXml(`${colIndexToLetter(c)}${headerRowNum}`, h, 3))
    .join('');
  rowsXml.push(`<row r="${headerRowNum}" ht="24" customHeight="1">${headerCells}</row>`);
  rowNum += 1;

  for (let rIdx = 0; rIdx < sheet.rows.length; rIdx++) {
    const row = sheet.rows[rIdx];
    const isZebra = rIdx % 2 === 1;
    const strStyle = isZebra ? 5 : 4;
    const numStyle = isZebra ? 7 : 6;
    const cells = Array.from({ length: colCount }, (_, c) =>
      renderCellXml(`${colIndexToLetter(c)}${rowNum}`, row[c], strStyle, numStyle)
    ).join('');
    rowsXml.push(`<row r="${rowNum}">${cells}</row>`);
    rowNum += 1;
  }

  const lastDataRow = Math.max(headerRowNum, rowNum - 1);

  if (sheet.totalsRow && sheet.totalsRow.length > 0) {
    const cells = Array.from({ length: colCount }, (_, c) =>
      renderCellXml(`${colIndexToLetter(c)}${rowNum}`, sheet.totalsRow![c], 8, 8)
    ).join('');
    rowsXml.push(`<row r="${rowNum}" ht="20" customHeight="1">${cells}</row>`);
  }

  const mergeBlock = merges.length > 0 ? `<mergeCells count="${merges.length}">${merges.join('')}</mergeCells>` : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="${headerRowNum}" topLeftCell="A${headerRowNum + 1}" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml.join('')}</sheetData>
  <autoFilter ref="A${headerRowNum}:${lastCol}${lastDataRow}"/>
  ${mergeBlock}
</worksheet>`;
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

function buildStoreZip(entries: ZipEntry[]): Uint8Array {
  const now = new Date();
  const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
  const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = toUtf8(entry.name);
    const dataBytes = entry.data;
    const sum = crc32(dataBytes);

    // Local file header (30 bytes + name)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8
    lv.setUint16(8, 0, true); // method: STORE
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, sum, true);
    lv.setUint32(18, dataBytes.length, true);
    lv.setUint32(22, dataBytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);
    localParts.push(lfh, dataBytes);

    // Central directory header (46 bytes + name)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, dataBytes.length, true);
    cv.setUint32(24, dataBytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);
    centralParts.push(cdh);

    offset += lfh.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out;
}

export function buildExcelWorkbookBytes(spec: ExcelWorkbookSpec): Uint8Array {
  const usedNames = new Set<string>();
  const safeSheets = spec.sheets.map((s, idx) => ({
    ...s,
    name: sanitizeSheetName(s.name, idx + 1, usedNames),
  }));

  const sheetOverrides = safeSheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetOverrides}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookSheetsXml = safeSheets
    .map(
      (s, i) =>
        `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
    )
    .join('');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${workbookSheetsXml}</sheets>
</workbook>`;

  const sheetRelsXml = safeSheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
    )
    .join('');
  const stylesRelId = safeSheets.length + 1;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetRelsXml}
  <Relationship Id="rId${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: toUtf8(contentTypesXml) },
    { name: '_rels/.rels', data: toUtf8(rootRelsXml) },
    { name: 'xl/workbook.xml', data: toUtf8(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: toUtf8(workbookRelsXml) },
    { name: 'xl/styles.xml', data: toUtf8(buildStylesXml()) },
    ...safeSheets.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: toUtf8(buildWorksheetXml(s)),
    })),
  ];

  return buildStoreZip(entries);
}

export function getExportDateStamp(): string {
  const istMs = Date.now() + 5.5 * 3600 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

export function sanitizeExcelFileName(base: string): string {
  const clean = base.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80) || 'JPS_Export';
  return clean.toLowerCase().endsWith('.xlsx') ? clean : `${clean}.xlsx`;
}

export function downloadExcelWorkbook(spec: ExcelWorkbookSpec): void {
  const bytes = buildExcelWorkbookBytes(spec);
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizeExcelFileName(spec.fileName);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
