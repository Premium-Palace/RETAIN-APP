const textDecoder = new TextDecoder();

export async function readXlsx(buffer: ArrayBuffer): Promise<{ headers: string[]; rows: string[][] }> {
  const files = await unzip(new Uint8Array(buffer));
  const shared = parseSharedStrings(files.get("xl/sharedStrings.xml") ?? "");
  const sheet = files.get("xl/worksheets/sheet1.xml") ?? firstSheet(files);
  if (!sheet) throw new Error("That spreadsheet has no worksheet.");
  return sheetToTable(sheet, shared);
}

function firstSheet(files: Map<string, string>): string | undefined {
  const name = [...files.keys()].find((key) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(key));
  return name ? files.get(name) : undefined;
}

export function parseSharedStrings(xml: string): string[] {
  const items: string[] = [];
  for (const match of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    const texts = [...match[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((item) => decodeXml(item[1]));
    items.push(texts.join(""));
  }
  return items;
}

export function sheetToTable(xml: string, shared: string[]): { headers: string[]; rows: string[][] } {
  const table: string[][] = [];
  for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const line: string[] = [];
    for (const cell of rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cell[1] ?? "";
      const ref = /r="([A-Z]+)\d+"/i.exec(attrs)?.[1] ?? "";
      const index = ref ? columnIndex(ref) : line.length;
      const kind = /t="([^"]+)"/.exec(attrs)?.[1] ?? "";
      const body = cell[2] ?? "";
      let value = "";
      if (kind === "s") {
        value = shared[Number(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "")] ?? "";
      } else if (kind === "inlineStr") {
        value = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((item) => decodeXml(item[1])).join("");
      } else {
        value = decodeXml(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? "");
      }
      while (line.length < index) line.push("");
      line[index] = value.trim();
    }
    if (line.some((value) => value !== "")) table.push(line);
  }
  const width = table.reduce((max, row) => Math.max(max, row.length), 0);
  const padded = table.map((row) => {
    const next = row.slice();
    while (next.length < width) next.push("");
    return next;
  });
  const headers = (padded.shift() ?? []).map((header) => header.trim());
  return { headers, rows: padded };
}

function columnIndex(letters: string): number {
  let index = 0;
  for (const char of letters.toUpperCase()) index = index * 26 + (char.charCodeAt(0) - 64);
  return index - 1;
}

function decodeXml(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

async function unzip(bytes: Uint8Array): Promise<Map<string, string>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = findEocd(bytes);
  if (eocd < 0) throw new Error("That file is not a spreadsheet.");
  const count = view.getUint16(eocd + 10, true);
  let cursor = view.getUint32(eocd + 16, true);
  const files = new Map<string, string>();
  for (let index = 0; index < count; index += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const compressed = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = textDecoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength));
    const localName = view.getUint16(localOffset + 26, true);
    const localExtra = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localName + localExtra;
    const stored = bytes.subarray(dataStart, dataStart + compressed);
    const raw = method === 0 ? stored : method === 8 ? await inflateRaw(stored) : null;
    if (raw && (name.endsWith(".xml") || name.endsWith(".rels"))) files.set(name, textDecoder.decode(raw));
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

function findEocd(bytes: Uint8Array): number {
  const start = Math.max(0, bytes.length - 22 - 65535);
  for (let index = bytes.length - 22; index >= start; index -= 1) {
    if (bytes[index] === 0x50 && bytes[index + 1] === 0x4b && bytes[index + 2] === 0x05 && bytes[index + 3] === 0x06) return index;
  }
  return -1;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new DecompressionStream("deflate-raw");
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  await writer.write(data as unknown as BufferSource);
  await writer.close();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const step = await reader.read();
    if (step.done) break;
    chunks.push(step.value);
    length += step.value.byteLength;
  }
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}
