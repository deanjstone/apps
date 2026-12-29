// Reads the CSV files out of an Emporia zip, in memory. The central directory is the index, so
// data descriptors do not matter. Only stored and deflated entries are read; an encrypted entry,
// a damaged archive or an entry that inflates past the size cap is refused with ZipRefused and
// nothing is written anywhere. The cap is checked while inflating, not after.

const END_RECORD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const END_RECORD_BYTES = 22;
const CENTRAL_HEADER_BYTES = 46;
const LOCAL_HEADER_BYTES = 30;
const MAX_COMMENT_BYTES = 0xffff;
const ENCRYPTED_FLAG = 0x0001;
const STORED = 0;
const DEFLATED = 8;

export class ZipRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZipRefused";
  }
}

export interface CsvEntry {
  name: string;
  text: string;
}

const isCsvEntry = (name: string): boolean => !name.startsWith("__MACOSX/") && name.toLowerCase().endsWith(".csv");

const findEndRecord = (data: DataView): number => {
  if (data.byteLength < END_RECORD_BYTES) throw new ZipRefused("the file is not a zip archive");
  const lowest = Math.max(0, data.byteLength - END_RECORD_BYTES - MAX_COMMENT_BYTES);
  for (let offset = data.byteLength - END_RECORD_BYTES; offset >= lowest; offset -= 1) {
    if (data.getUint32(offset, true) === END_RECORD_SIGNATURE) return offset;
  }
  throw new ZipRefused("the file is not a zip archive");
};

async function inflate(payload: Uint8Array, method: number, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  if (method === STORED) {
    if (payload.byteLength > maxBytes) throw new ZipRefused("the CSV inside the zip is too large");
    return new Uint8Array(payload);
  }
  if (method !== DEFLATED) throw new ZipRefused(`zip compression method ${method} is not supported`);

  const reader = new Blob([new Uint8Array(payload)]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value === undefined) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try {
          await reader.cancel();
        } catch (cancelError) {
          console.warn("sparky: the oversized zip entry could not be cancelled cleanly", cancelError);
        }
        throw new ZipRefused("the CSV inside the zip is too large");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof ZipRefused) throw error;
    throw new ZipRefused("the zip file is damaged");
  }
  const inflated = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    inflated.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return inflated;
}

export async function readCsvsFromZip(archive: Uint8Array, maxBytes: number): Promise<CsvEntry[]> {
  try {
    const data = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
    const end = findEndRecord(data);
    const entryCount = data.getUint16(end + 10, true);
    let cursor = data.getUint32(end + 16, true);
    const damaged = () => new ZipRefused("the zip directory is damaged");
    const entries: CsvEntry[] = [];
    let remaining = maxBytes;

    for (let index = 0; index < entryCount; index += 1) {
      if (cursor + CENTRAL_HEADER_BYTES > archive.byteLength) throw damaged();
      if (data.getUint32(cursor, true) !== CENTRAL_SIGNATURE) throw damaged();
      const flags = data.getUint16(cursor + 8, true);
      const method = data.getUint16(cursor + 10, true);
      const compressedSize = data.getUint32(cursor + 20, true);
      const uncompressedSize = data.getUint32(cursor + 24, true);
      const nameLength = data.getUint16(cursor + 28, true);
      const extraLength = data.getUint16(cursor + 30, true);
      const commentLength = data.getUint16(cursor + 32, true);
      const localOffset = data.getUint32(cursor + 42, true);
      if (cursor + CENTRAL_HEADER_BYTES + nameLength > archive.byteLength) throw damaged();
      const name = new TextDecoder().decode(archive.subarray(cursor + CENTRAL_HEADER_BYTES, cursor + CENTRAL_HEADER_BYTES + nameLength));
      cursor += CENTRAL_HEADER_BYTES + nameLength + extraLength + commentLength;

      if (!isCsvEntry(name)) continue;
      if ((flags & ENCRYPTED_FLAG) !== 0) throw new ZipRefused("the CSV in the zip is encrypted");
      if (uncompressedSize > remaining) throw new ZipRefused("the CSV inside the zip is too large");
      if (localOffset + LOCAL_HEADER_BYTES > archive.byteLength) throw damaged();
      if (data.getUint32(localOffset, true) !== LOCAL_SIGNATURE) throw damaged();

      const localNameLength = data.getUint16(localOffset + 26, true);
      const localExtraLength = data.getUint16(localOffset + 28, true);
      const start = localOffset + LOCAL_HEADER_BYTES + localNameLength + localExtraLength;
      if (start > archive.byteLength || start + compressedSize > archive.byteLength) throw damaged();
      const payload = archive.subarray(start, start + compressedSize);
      const inflated = await inflate(payload, method, remaining);
      remaining -= inflated.byteLength;
      entries.push({ name, text: new TextDecoder().decode(inflated) });
    }
    if (entries.length === 0) throw new ZipRefused("the zip has no CSV file");
    return entries;
  } catch (error) {
    if (error instanceof ZipRefused) throw error;
    throw new ZipRefused("the zip file is damaged");
  }
}

export async function readCsvFromZip(archive: Uint8Array, maxBytes: number): Promise<string> {
  const [first] = await readCsvsFromZip(archive, maxBytes);
  return first!.text;
}
