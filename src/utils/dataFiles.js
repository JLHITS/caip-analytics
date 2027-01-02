// Sends one of NHS England's data files to be imported. They are larger than one
// request may be, so they go in parts.

import { ApiError } from './api.js';
import { adminFetch, callPrivateApi } from './account.js';

const PATH = '/api/admin/national-data-file';
const PART_SIZE = 4_000_000;
const AT_ONCE = 3;

// Text shrinks to a fifth or less. Workbooks and ZIP files are compressed already.
async function pack(file) {
  if (!/\.csv$/i.test(file.name) || typeof CompressionStream === 'undefined') return file;
  return new Response(file.stream().pipeThrough(new CompressionStream('gzip'))).blob();
}

async function sendPart(upload, part, content) {
  const response = await adminFetch(`${PATH}?upload=${upload}&part=${part}`, {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: content,
  });
  if (!response.ok) {
    const answer = await response.json().catch(() => null);
    throw new ApiError(answer?.error || 'The file could not be sent. Please try again.', { status: response.status });
  }
}

/**
 * Upload a file. Returns `add({ dataset, replace })`, which imports it and can be
 * called again with different choices without sending the file again.
 */
export async function uploadDataFile(file) {
  const content = await pack(file);
  const upload = crypto.randomUUID();
  const parts = Math.max(1, Math.ceil(content.size / PART_SIZE));
  const waiting = Array.from({ length: parts }, (_, part) => part);
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (waiting.length > 0) {
      const part = waiting.shift();
      await sendPart(upload, part, content.slice(part * PART_SIZE, (part + 1) * PART_SIZE));
    }
  }));
  return (choices = {}) => callPrivateApi(PATH, { upload, parts, fileName: file.name, ...choices });
}
