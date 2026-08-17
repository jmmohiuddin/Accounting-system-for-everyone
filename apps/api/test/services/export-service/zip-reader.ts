import { inflateRawSync } from 'node:zlib';

/**
 * A minimal zip READER, for asserting on archives this codebase writes.
 *
 * ── Why it is hand-rolled rather than a dependency ─────────────────────
 *
 * A test that verified `archiver`'s output with `archiver`'s own code
 * would prove only that the library agrees with itself. This walks the
 * central directory the way an unrelated tool (Finder, Excel, `unzip`)
 * does — entry names come from the directory at the END of the file, which
 * is the record every real reader trusts and the one a truncated or
 * mis-finalized archive gets wrong.
 *
 * It handles exactly what this codebase produces: stored and deflated
 * entries, no encryption, no zip64, no multi-disk. Anything else throws
 * rather than returning a half-read answer.
 */

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_FILE_SIGNATURE = 0x02014b50;
const LOCAL_FILE_SIGNATURE = 0x04034b50;

const STORED = 0;
const DEFLATED = 8;

export interface ZipEntry {
  name: string;
  /** The entry's contents, decompressed. */
  text: string;
  /** Uncompressed size, as the central directory records it. */
  size: number;
}

/** Locates the End Of Central Directory record by scanning backwards for
 * its signature — the only way to find it, since it is variable-length. */
function findEndOfCentralDirectory(buffer: Buffer): number {
  // 22 is the fixed part of the record; the comment that may follow it is
  // capped at 0xffff.
  for (let offset = buffer.length - 22; offset >= 0; offset -= 1) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) return offset;
  }
  throw new Error('Not a zip file: no end-of-central-directory record.');
}

/** Every entry in the archive, in central-directory order. */
export function readZipEntries(buffer: Buffer): ZipEntry[] {
  const eocd = findEndOfCentralDirectory(buffer);
  const entryCount = buffer.readUInt16LE(eocd + 10);
  let cursor = buffer.readUInt32LE(eocd + 16);

  const entries: ZipEntry[] = [];
  for (let index = 0; index < entryCount; index += 1) {
    if (buffer.readUInt32LE(cursor) !== CENTRAL_FILE_SIGNATURE) {
      throw new Error(`Central directory entry ${index} has the wrong signature.`);
    }

    const method = buffer.readUInt16LE(cursor + 10);
    // Read from the CENTRAL directory, never from the local header: an
    // archive written as a stream does not know an entry's size when it
    // writes that entry's local header, and records zeroes there.
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength);

    if (buffer.readUInt32LE(localOffset) !== LOCAL_FILE_SIGNATURE) {
      throw new Error(`Entry "${name}" does not point at a local file header.`);
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const data = buffer.subarray(dataStart, dataStart + compressedSize);

    let contents: Buffer;
    if (method === STORED) {
      contents = data;
    } else if (method === DEFLATED) {
      contents = inflateRawSync(data);
    } else {
      throw new Error(`Entry "${name}" uses compression method ${method}, which is not supported.`);
    }

    entries.push({ name, text: contents.toString('utf8'), size: uncompressedSize });
    cursor += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}

/** Just the names, in archive order — the assertion that actually proves a
 * pack arrived whole. */
export function readZipEntryNames(buffer: Buffer): string[] {
  return readZipEntries(buffer).map((entry) => entry.name);
}

/** One entry's text, by name. Throws rather than returning undefined: a
 * missing entry is the failure, and `undefined` reaching an assertion
 * about its CONTENT would report the wrong one. */
export function readZipEntryText(buffer: Buffer, name: string): string {
  const entry = readZipEntries(buffer).find((candidate) => candidate.name === name);
  if (!entry) {
    throw new Error(
      `No entry "${name}" in the archive. It contains: ${readZipEntryNames(buffer).join(', ')}`,
    );
  }
  return entry.text;
}
