// Reads publication pages and data files from NHS England's website.
//
// Requests say who they are and are made once. If the website does not want
// automatic visitors, CAIP does not press the point: the page's problem is
// recorded and an administrator adds the file in the portal.

import { Buffer } from 'node:buffer';
import { load } from 'cheerio';
import { datasetForFileName, monthInText, plainFileName } from './datasets.js';

const SITES = new Set(['digital.nhs.uk', 'files.digital.nhs.uk']);
const AGENT = 'CAIP.app data importer (+https://caip.app)';
const LARGEST_PAGE = 5 * 1024 * 1024;
const LARGEST_FILE = 60 * 1024 * 1024;
const MOVED = new Set([301, 302, 303, 307, 308]);
export const REFUSED = 'NHS England’s website does not let CAIP read its pages automatically.';

export class NhsSiteError extends Error {
  constructor(message, { refused = false } = {}) {
    super(message);
    this.name = 'NhsSiteError';
    this.refused = refused;
  }
}

/** A checked address on NHS England's own website. Anything else is an error. */
export function nhsAddress(value, base) {
  const address = URL.canParse(String(value), base) ? new URL(String(value), base) : null;
  if (address?.protocol !== 'https:' || !SITES.has(address.hostname) || address.port || address.username) {
    throw new NhsSiteError('That is not an address on digital.nhs.uk or files.digital.nhs.uk.');
  }
  return address;
}

async function readUpTo(response, limit) {
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > limit) throw new NhsSiteError('The file is far larger than expected.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The answer to a request, with its checked address. Anything but success is an error. */
async function open(value, { seconds, fetchImpl, headers = {} }) {
  let address = nhsAddress(value);
  for (let hop = 0; hop < 5; hop += 1) {
    let response;
    try {
      response = await fetchImpl(address, {
        redirect: 'manual', headers: { 'User-Agent': AGENT, ...headers }, signal: AbortSignal.timeout(seconds * 1000),
      });
    } catch (error) {
      throw new NhsSiteError(`NHS England’s website did not answer (${error.cause?.code || error.name}).`);
    }
    if (MOVED.has(response.status)) {
      address = nhsAddress(response.headers.get('location'), address);
      continue;
    }
    if ([401, 403, 429].includes(response.status)) {
      throw new NhsSiteError(REFUSED, { refused: true });
    }
    if (response.status === 404) throw new NhsSiteError('NHS England has not put this page up yet.');
    if (!response.ok) throw new NhsSiteError(`NHS England’s website answered with an error (${response.status}).`);
    return { address, response };
  }
  throw new NhsSiteError('NHS England’s website kept sending CAIP to another address.');
}

async function get(value, { limit, ...options }) {
  const { address, response } = await open(value, options);
  return { address, content: await readUpTo(response, limit) };
}

/** The practice-level file among a page's links: `{ url, fileName }`, or null. */
export function findFile(dataset, month, html, pageUrl) {
  const page = load(html);
  const files = page('a[href]').toArray().flatMap((link) => {
    const href = page(link).attr('href');
    if (!URL.canParse(href, pageUrl)) return [];
    const url = new URL(href, pageUrl);
    const fileName = url.pathname.split('/').at(-1);
    return url.hostname === 'files.digital.nhs.uk' && datasetForFileName(fileName) === dataset
      ? [{ url: url.href, fileName: decodeURIComponent(fileName) }]
      : [];
  });
  // A page can also link to last month's file.
  return files.find(({ fileName }) => monthInText(plainFileName(fileName)) === month) || files[0] || null;
}

export async function readPublicationPage(dataset, month, pageUrl, { fetchImpl = fetch } = {}) {
  const { content } = await get(pageUrl, { limit: LARGEST_PAGE, seconds: 30, fetchImpl });
  const file = findFile(dataset, month, content.toString('utf8'), pageUrl);
  if (!file) throw new NhsSiteError('The page is up, but CAIP could not find the practice-level file on it.');
  return file;
}

/** `{ content, fileName }` for a file's address. */
export async function downloadFile(url, { fetchImpl = fetch } = {}) {
  const { address, content } = await get(url, { limit: LARGEST_FILE, seconds: 120, fetchImpl });
  return { content, fileName: decodeURIComponent(address.pathname.split('/').at(-1)) };
}

/** Ask for the first byte of a file, to see whether CAIP may download it. Fails if not. */
export async function tryDownload(url, { fetchImpl = fetch } = {}) {
  const { response } = await open(url, { seconds: 30, fetchImpl, headers: { Range: 'bytes=0-0' } });
  await response.body?.cancel();
}
