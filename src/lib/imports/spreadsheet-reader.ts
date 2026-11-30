export interface ParsedSpreadsheetResult {
  format: 'csv' | 'tsv' | 'xlsx';
  headers: string[];
  rows: Array<Record<string, string>>;
}

function unescapeXmlEntities(raw: string): string {
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, '&');
}

function colLettersToZeroIndex(letters: string): number {
  let idx = 0;
  const up = letters.toUpperCase();
  for (let i = 0; i < up.length; i += 1) {
    idx = idx * 26 + (up.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && ch === delimiter) {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

export function parseCsvOrTsvText(
  rawText: string,
  forcedFormat?: 'csv' | 'tsv'
): ParsedSpreadsheetResult {
  const cleanText = rawText.replace(/^\uFEFF/, '');
  const lines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    return { format: forcedFormat ?? 'csv', headers: [], rows: [] };
  }

  const headerLine = lines[0];
  const tabCount = (headerLine.match(/\t/g) ?? []).length;
  const semiCount = (headerLine.match(/;/g) ?? []).length;
  const commaCount = (headerLine.match(/,/g) ?? []).length;

  let delimiter = ',';
  let format: 'csv' | 'tsv' = forcedFormat ?? 'csv';
  if (tabCount >= Math.max(commaCount, semiCount) && tabCount > 0) {
    delimiter = '\t';
    format = 'tsv';
  } else if (semiCount > commaCount) {
    delimiter = ';';
  }

  const headers = splitDelimitedLine(headerLine, delimiter).map((h, i) => h || `cot_${i + 1}`);
  const rows: Array<Record<string, string>> = [];

  for (let r = 1; r < lines.length; r += 1) {
    const vals = splitDelimitedLine(lines[r], delimiter);
    if (vals.every((v) => v === '')) continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c += 1) {
      obj[headers[c]] = vals[c] ?? '';
    }
    rows.push(obj);
  }

  return { format, headers, rows };
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(
      'Trình duyệt hoặc môi trường hiện tại không hỗ trợ giải nén DEFLATE của tệp .xlsx — vui lòng lưu dưới dạng .csv UTF-8.'
    );
  }
  const stream = new Blob([Uint8Array.from(compressed)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

interface ZipEntryRef {
  name: string;
  method: number;
  compressedSize: number;
  localHeaderOffset: number;
}

function readZipCentralDirectory(bytes: Uint8Array): ZipEntryRef[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let pos = bytes.length - 22; pos >= minOffset; pos -= 1) {
    if (view.getUint32(pos, true) === 0x06054b50) {
      eocdOffset = pos;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Tệp không phải định dạng .xlsx (ZIP) hợp lệ.');
  }

  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdEnd = Math.min(bytes.length, cdOffset + cdSize);

  const decoder = new TextDecoder('utf-8');
  const entries: ZipEntryRef[] = [];
  let cursor = cdOffset;

  while (cursor + 46 <= cdEnd) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    entries.push({ name, method, compressedSize, localHeaderOffset });
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

async function readZipEntryText(bytes: Uint8Array, entry: ZipEntryRef): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const p = entry.localHeaderOffset;
  if (view.getUint32(p, true) !== 0x04034b50) {
    throw new Error(`Không đọc được mục ${entry.name} trong tệp .xlsx.`);
  }
  const nameLen = view.getUint16(p + 26, true);
  const extraLen = view.getUint16(p + 28, true);
  const dataStart = p + 30 + nameLen + extraLen;
  const payload = bytes.subarray(dataStart, dataStart + entry.compressedSize);

  const decoder = new TextDecoder('utf-8');
  if (entry.method === 0) {
    return decoder.decode(payload);
  }
  if (entry.method === 8) {
    const raw = await inflateRawBytes(payload);
    return decoder.decode(raw);
  }
  throw new Error(`Phương thức nén (${entry.method}) trong tệp .xlsx chưa được hỗ trợ.`);
}

function parseSharedStringsXml(xml: string): string[] {
  const out: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const tParts: string[] = [];
    const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(siMatch[1])) !== null) {
      tParts.push(unescapeXmlEntities(tMatch[1]));
    }
    out.push(tParts.join(''));
  }
  return out;
}

function parseWorksheetXml(xml: string, sharedStrings: string[]): string[][] {
  const matrix: string[][] = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const rowCells: string[] = [];
    const cellRegex = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch: RegExpExecArray | null;

    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
      const attrs = cellMatch[1];
      const inner = cellMatch[2] ?? '';
      const refMatch = attrs.match(/\br="([A-Za-z]+)\d+"/);
      const colIdx = refMatch ? colLettersToZeroIndex(refMatch[1]) : rowCells.length;
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : 'n';

      let val = '';
      if (cellType === 'inlineStr') {
        const tMatches = [...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)];
        val = tMatches.map((m) => unescapeXmlEntities(m[1])).join('');
      } else {
        const vMatch = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
        const rawV = vMatch ? unescapeXmlEntities(vMatch[1]) : '';
        if (cellType === 's') {
          const sIdx = Number(rawV);
          val = Number.isInteger(sIdx) && sIdx >= 0 ? sharedStrings[sIdx] ?? '' : '';
        } else {
          val = rawV;
        }
      }

      while (rowCells.length <= colIdx) rowCells.push('');
      rowCells[colIdx] = val.trim();
    }

    if (rowCells.some((c) => c !== '')) {
      matrix.push(rowCells);
    }
  }

  return matrix;
}

export async function parseXlsxBytes(bytes: Uint8Array): Promise<ParsedSpreadsheetResult> {
  const entries = readZipCentralDirectory(bytes);
  const sharedEntry = entries.find((e) => e.name.toLowerCase() === 'xl/sharedstrings.xml');
  const sheetEntry =
    entries.find((e) => e.name.toLowerCase() === 'xl/worksheets/sheet1.xml') ??
    entries.find((e) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name));

  if (!sheetEntry) {
    throw new Error('Không tìm thấy trang tính dữ liệu (sheet1.xml) trong tệp .xlsx.');
  }

  const sharedStrings = sharedEntry
    ? parseSharedStringsXml(await readZipEntryText(bytes, sharedEntry))
    : [];
  const sheetXml = await readZipEntryText(bytes, sheetEntry);
  const matrix = parseWorksheetXml(sheetXml, sharedStrings);

  if (matrix.length === 0) {
    return { format: 'xlsx', headers: [], rows: [] };
  }

  const headers = matrix[0].map((h, i) => h || `cot_${i + 1}`);
  const rows: Array<Record<string, string>> = [];

  for (let r = 1; r < matrix.length; r += 1) {
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c += 1) {
      obj[headers[c]] = matrix[r][c] ?? '';
    }
    rows.push(obj);
  }

  return { format: 'xlsx', headers, rows };
}

export async function parseSpreadsheetBytes(input: {
  bytes: Uint8Array;
  fileName: string;
}): Promise<ParsedSpreadsheetResult> {
  const lower = input.fileName.toLowerCase();
  if (lower.endsWith('.xlsx')) {
    return parseXlsxBytes(input.bytes);
  }
  const text = new TextDecoder('utf-8').decode(input.bytes);
  return parseCsvOrTsvText(text, lower.endsWith('.tsv') ? 'tsv' : 'csv');
}
