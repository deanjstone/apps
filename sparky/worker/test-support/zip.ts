// Packs deflated entries into a zip, the way a phone's file picker hands one over. Test-only.

const u16 = (value: number): Uint8Array => {
  const bytes = new Uint8Array(2);
  new DataView(bytes.buffer).setUint16(0, value, true);
  return bytes;
};

const u32 = (value: number): Uint8Array => {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, true);
  return bytes;
};

const concat = (parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
};

export interface ZipEntry {
  name: string;
  text: string;
  /** A lying size in the headers, to imitate a zip bomb whose header understates its contents. */
  declaredUncompressedSize?: number;
}

export async function zipWithCsvs(entries: ZipEntry[]): Promise<Uint8Array<ArrayBuffer>> {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let localOffset = 0;

  for (const entry of entries) {
    const plain = new TextEncoder().encode(entry.text);
    const name8 = new TextEncoder().encode(entry.name);
    const deflated = new Uint8Array(
      await new Response(new Blob([plain]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer(),
    );
    const uncompressedSize = entry.declaredUncompressedSize ?? plain.byteLength;
    const local = concat([
      u32(0x04034b50), u16(20), u16(0), u16(8), u16(0), u16(0), u32(0),
      u32(deflated.byteLength), u32(uncompressedSize), u16(name8.byteLength), u16(0),
    ]);
    const localBlock = concat([local, name8, deflated]);
    const central = concat([
      u32(0x02014b50), u16(20), u16(20), u16(0), u16(8), u16(0), u16(0), u32(0),
      u32(deflated.byteLength), u32(uncompressedSize), u16(name8.byteLength), u16(0), u16(0), u16(0), u16(0),
      u32(0), u32(localOffset), name8,
    ]);
    localParts.push(localBlock);
    centralParts.push(central);
    localOffset += localBlock.byteLength;
  }

  const localBlock = concat(localParts);
  const central = concat(centralParts);
  const end = concat([
    u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(central.byteLength), u32(localBlock.byteLength), u16(0),
  ]);
  return concat([localBlock, central, end]);
}

export async function zipWithCsv(name: string, text: string): Promise<Uint8Array<ArrayBuffer>> {
  return zipWithCsvs([{ name, text }]);
}

/** A zip whose CSV entry claims deflate compression but holds bytes that are not a deflate stream. */
export async function zipWithCorruptCsv(name = 'corrupt.csv'): Promise<Uint8Array<ArrayBuffer>> {
  const name8 = new TextEncoder().encode(name);
  const payload = new Uint8Array([1, 2, 3, 4]);
  const local = concat([
    u32(0x04034b50), u16(20), u16(0), u16(8), u16(0), u16(0), u32(0),
    u32(payload.byteLength), u32(100), u16(name8.byteLength), u16(0),
  ]);
  const localBlock = concat([local, name8, payload]);
  const central = concat([
    u32(0x02014b50), u16(20), u16(20), u16(0), u16(8), u16(0), u16(0), u32(0),
    u32(payload.byteLength), u32(100), u16(name8.byteLength), u16(0), u16(0), u16(0), u16(0),
    u32(0), u32(0), name8,
  ]);
  const end = concat([
    u32(0x06054b50), u16(0), u16(0), u16(1), u16(1), u32(central.byteLength), u32(localBlock.byteLength), u16(0),
  ]);
  return concat([localBlock, central, end]);
}
