import zlib from 'node:zlib';
import { sanitizeZipEntryPath } from '../src/shared/scrapeAssets';

export interface ZipInputEntry {
  path: string;
  data: Buffer | string;
  modifiedAt?: Date;
}

export interface ParsedZipEntryMeta {
  path: string;
  compressionMethod: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
}

const ALREADY_COMPRESSED_EXT = /\.(png|jpe?g|webp|gif|avif|woff2?|mp4|webm|mp3|ogg|zip|gz|br|pdf)$/i;

// Standard IEEE 802.3 CRC-32 lookup table
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getUTCFullYear()));
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);

  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

function deduplicateEntryPath(rawPath: string, seen: Set<string>): string {
  const safe = sanitizeZipEntryPath(rawPath);
  if (!seen.has(safe)) {
    seen.add(safe);
    return safe;
  }
  const slashIdx = safe.lastIndexOf('/');
  const dotIdx = safe.lastIndexOf('.');
  const hasExt = dotIdx > slashIdx;
  const stem = hasExt ? safe.slice(0, dotIdx) : safe;
  const ext = hasExt ? safe.slice(dotIdx) : '';
  let idx = 2;
  while (seen.has(`${stem}-${idx}${ext}`)) {
    idx += 1;
  }
  const unique = `${stem}-${idx}${ext}`;
  seen.add(unique);
  return unique;
}

/**
 * Builds a standards-compliant PKZIP archive buffer (UTF-8 filenames, DEFLATE/STORE, CRC-32).
 * All paths are sanitized against ZIP-slip traversal and deduplicated deterministically.
 */
export function buildZipArchive(entries: ZipInputEntry[]): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  const seenPaths = new Set<string>();
  let offset = 0;

  for (const entry of entries) {
    const safePath = deduplicateEntryPath(entry.path, seenPaths);
    const nameBuf = Buffer.from(safePath, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
    const crc = computeCrc32(rawBuf);

    // Use DEFLATE (method 8) when beneficial; STORE (method 0) for empty or already-compressed formats
    let method = 0;
    let payloadBuf = rawBuf;
    if (rawBuf.length > 64 && !ALREADY_COMPRESSED_EXT.test(safePath)) {
      const deflated = zlib.deflateRawSync(rawBuf, { level: 6 });
      if (deflated.length < rawBuf.length) {
        method = 8;
        payloadBuf = deflated;
      }
    }

    const { dosTime, dosDate } = toDosTimeDate(entry.modifiedAt || new Date());

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
    localHeader.writeUInt16LE(20, 4); // Version needed to extract (2.0)
    localHeader.writeUInt16LE(0x0800, 6); // General purpose bit flag (UTF-8 encoding)
    localHeader.writeUInt16LE(method, 8); // Compression method
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payloadBuf.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // Extra field length

    localChunks.push(localHeader, nameBuf, payloadBuf);

    // Central Directory File Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // Central file header signature
    centralHeader.writeUInt16LE(20, 4); // Version made by
    centralHeader.writeUInt16LE(20, 6); // Version needed to extract
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 bit flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payloadBuf.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // Extra length
    centralHeader.writeUInt16LE(0, 32); // File comment length
    centralHeader.writeUInt16LE(0, 34); // Disk number start
    centralHeader.writeUInt16LE(0, 36); // Internal file attributes
    centralHeader.writeUInt32LE(0, 38); // External file attributes
    centralHeader.writeUInt32LE(offset, 42); // Relative offset of local header

    centralChunks.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + payloadBuf.length;
  }

  const centralDirBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // End of central directory signature
  eocd.writeUInt16LE(0, 4); // Disk number
  eocd.writeUInt16LE(0, 6); // Start disk
  eocd.writeUInt16LE(seenPaths.size, 8); // Entries on disk
  eocd.writeUInt16LE(seenPaths.size, 10); // Total entries
  eocd.writeUInt32LE(centralDirBuf.length, 12); // Central directory size
  eocd.writeUInt32LE(offset, 16); // Central directory offset
  eocd.writeUInt16LE(0, 20); // ZIP comment length

  return Buffer.concat([...localChunks, centralDirBuf, eocd]);
}

/**
 * Lightweight PKZIP Central Directory reader used to verify archive integrity in tests.
 */
export function parseZipEntries(zipBuf: Buffer): Array<ParsedZipEntryMeta & { content: Buffer }> {
  // Locate EOCD signature from end of buffer
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65557); i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP buffer: End of Central Directory signature not found');
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  const results: Array<ParsedZipEntryMeta & { content: Buffer }> = [];

  let cursor = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (zipBuf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error(`Invalid Central Directory header at entry ${i}`);
    }
    const compressionMethod = zipBuf.readUInt16LE(cursor + 10);
    const crc32 = zipBuf.readUInt32LE(cursor + 16);
    const compressedSize = zipBuf.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuf.readUInt32LE(cursor + 24);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localOffset = zipBuf.readUInt32LE(cursor + 42);
    const entryPath = zipBuf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');

    if (zipBuf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Invalid local header for ${entryPath}`);
    }
    const localNameLen = zipBuf.readUInt16LE(localOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressedData = zipBuf.subarray(dataStart, dataStart + compressedSize);
    const content =
      compressionMethod === 8
        ? zlib.inflateRawSync(compressedData)
        : compressionMethod === 0
          ? Buffer.from(compressedData)
          : (() => {
              throw new Error(`Unsupported compression method ${compressionMethod}`);
            })();

    if (computeCrc32(content) !== crc32) {
      throw new Error(`CRC-32 mismatch for ZIP entry ${entryPath}`);
    }

    results.push({
      path: entryPath,
      compressionMethod,
      crc32,
      compressedSize,
      uncompressedSize,
      content,
    });

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return results;
}
