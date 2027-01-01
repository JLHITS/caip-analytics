import { z } from 'zod';
import { parseCatalogue, parseList, selectCodes } from './builder.js';

const origin = 'https://www.opencodelists.org';
const catalogue = origin + '/api/v1/codelist/?coding_system_id=ctv3&include-users';
const version = z.string().regex(/^[a-f0-9]{8}$/);
const limit = 2_000_000;
export const lookupSchema = z.union([
  z.strictObject({ lookup: z.literal('catalogue') }),
  z.strictObject({ lookup: z.literal('review'), version }),
]);
export const attachmentSchema = z.strictObject({
  version, sha256: z.string().regex(/^[a-f0-9]{64}$/),
  role: z.enum(['include', 'exclude']),
  only: z.array(z.string().regex(/^[a-zA-Z0-9.]{5}$/)).min(1).max(500).optional(),
});

export class ListError extends Error {}

async function download(fetchImpl, url, type) {
  // All requests originate from the fixed catalogue, never a supplied URL.
  const res = await fetchImpl(url, {
    redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(15000),
    headers: { Accept: type, 'User-Agent': 'SystmOneReportBuilder/1.5 (+https://github.com/JLHITS/systmone-report-builder)' },
  });
  const size = res.headers.get('content-length');
  if (res.status !== 200 || res.headers.get('content-type')?.split(';')[0].trim() !== type || Number(size) > limit) {
    await res.body?.cancel();
    throw new Error('Unexpected response');
  }
  // Bound the decompressed body too. Preserve the BOM for the skill's raw CSV digest.
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let text = '', bytes = 0;
  for await (const part of res.body) {
    bytes += part.byteLength;
    if (bytes > limit) throw new Error('Response too large');
    text += decoder.decode(part, { stream: true });
  }
  if (size !== null && !res.headers.has('content-encoding') && Number(size) !== bytes) throw new Error('Truncated response');
  return text + decoder.decode();
}

export function createLists(fetchImpl = fetch) {
  // Cache public metadata briefly for browsing. Always recheck publication and
  // fetch the selected CSV independently when planning a report.
  let cached, expiry = 0;
  async function load(version, fresh) {
    if (fresh || !cached || Date.now() >= expiry) {
      cached = await parseCatalogue(await download(fetchImpl, catalogue, 'application/json'));
      expiry = Date.now() + 300000;
    }
    if (!version) return { lists: cached };
    const entry = cached.find(e => e.version === version);
    if (!entry) throw new ListError('That published CTV3 version is unavailable. Start a new report and review a different list.');
    const csv = await download(fetchImpl, entry.url + 'download.csv', 'text/csv');
    try {
      return { list: await parseList(csv, entry) };
    } catch {
      throw new ListError('The CTV3 file could not be verified. Check the original codes and terms or choose another list.');
    }
  }

  return {
    browse: ({ version }) => load(version, false),
    async resolve(choice) {
      const { list } = await load(choice.version, true);
      if (choice.sha256 !== list.sha256) throw new ListError('The source file has changed. Start a new report and review it again.');
      try {
        const members = await selectCodes(list, choice);
        return { ...members, version: list.version, name: list.name, role: choice.role, terms: list.rows };
      } catch {
        throw new ListError('Choose distinct codes from this version or attach the entire list.');
      }
    },
  };
}
