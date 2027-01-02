// Opens the files NHS England publishes inside a ZIP, and uploads compressed by
// the browser. Nothing is unpacked beyond a limit, whatever the file claims.

import { gunzipSync, inflateRawSync } from 'node:zlib';

const LARGEST = 120 * 1024 * 1024;
const END_RECORD = 0x06054b50;
const LIST_RECORD = 0x02014b50;
const STORED = 0;
const DEFLATED = 8;

/** Each file in a ZIP: `[{ name, read() }]`. */
export function readZip(buffer) {
  // The list of files is at the end, before a comment of up to 64 KB.
  let end = buffer.length - 22;
  const earliest = Math.max(0, end - 0xffff);
  while (end >= earliest && buffer.readUInt32LE(end) !== END_RECORD) end -= 1;
  if (end < earliest) throw new Error('The ZIP file is damaged or incomplete.');

  const files = [];
  let position = buffer.readUInt32LE(end + 16);
  for (let left = buffer.readUInt16LE(end + 10); left > 0; left -= 1) {
    if (position + 46 > buffer.length || buffer.readUInt32LE(position) !== LIST_RECORD) {
      throw new Error('The ZIP file is damaged or incomplete.');
    }
    const method = buffer.readUInt16LE(position + 10);
    const packedLength = buffer.readUInt32LE(position + 20);
    const nameLength = buffer.readUInt16LE(position + 28);
    const name = buffer.subarray(position + 46, position + 46 + nameLength).toString('utf8');
    const start = buffer.readUInt32LE(position + 42);
    if (!name.endsWith('/')) {
      files.push({
        name,
        read() {
          const from = start + 30 + buffer.readUInt16LE(start + 26) + buffer.readUInt16LE(start + 28);
          const packed = buffer.subarray(from, from + packedLength);
          if (method === STORED) return packed;
          if (method !== DEFLATED) throw new Error(`${name} is packed in a way CAIP cannot open.`);
          return inflateRawSync(packed, { maxOutputLength: LARGEST });
        },
      });
    }
    position += 46 + nameLength + buffer.readUInt16LE(position + 30) + buffer.readUInt16LE(position + 32);
  }
  return files;
}

export const isZip = (fileName) => /\.zip$/i.test(fileName);
export const isGzip = (buffer) => buffer[0] === 0x1f && buffer[1] === 0x8b;
export const gunzip = (buffer) => gunzipSync(buffer, { maxOutputLength: LARGEST });
