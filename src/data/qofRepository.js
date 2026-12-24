/**
 * Browser access to the published QOF results.
 *
 * One practice needs three small files: the index, the practice directory and
 * its sub-ICB's results. Each is fetched once per visit and shared by callers.
 */
import { AsyncRequestCache, createAbortError } from './cachePrimitives.js';
import {
  QOF_DIRECTORY_SCHEMA_ID, QOF_SCHEMA_VERSION, QOF_SHARD_SCHEMA_ID, hydrateDirectory, hydratePracticeResults,
} from './qofDataSchema.js';

export const QOF_INDEX_URL = '/data/v2/qof/index.json';
const INDEX_SCHEMA = 'caip.app/national-data-index';

export class QofDataError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'QofDataError';
    this.code = code;
    Object.assign(this, details);
  }
}

const requests = new AsyncRequestCache();
export const clearQofRepository = () => requests.clear();

async function fetchJson(url, signal) {
  let response;
  try {
    response = await fetch(url, { signal });
  } catch (error) {
    if (signal?.aborted || error?.name === 'AbortError') throw createAbortError(signal?.reason || error);
    throw new QofDataError('network-error', `Unable to fetch ${url}`, { url });
  }
  if (!response.ok) throw new QofDataError('http-error', `${url} returned ${response.status}`, { url, status: response.status });
  try {
    return await response.json();
  } catch (error) {
    if (signal?.aborted || error?.name === 'AbortError') throw createAbortError(signal?.reason || error);
    // A missing file can come back as the app's own page with a 200 status.
    throw new QofDataError('invalid-json', `${url} is not valid JSON`, { url });
  }
}

const isOwnUrl = (descriptor, folder) => (
  typeof descriptor?.url === 'string'
  && descriptor.url.startsWith(`/data/v2/qof/${folder}/`)
  && !descriptor.url.includes('..')
);

const validIndex = (index) => (
  index?.schema === INDEX_SCHEMA && index.dataset === 'qof'
  && Array.isArray(index.years) && index.years.length > 0 && index.years.every((year) => year.national?.listSize > 0)
  && isOwnUrl(index.directory, 'directory')
  && Object.values(index.shards || {}).length > 0
  && Object.values(index.shards).every((descriptor) => isOwnUrl(descriptor, 'shards'))
);

export const loadQofIndex = (options) => requests.get('index', async ({ signal }) => {
  const index = await fetchJson(QOF_INDEX_URL, signal);
  if (!validIndex(index)) throw new QofDataError('invalid-index', 'The QOF data index is not supported');
  return index;
}, options);

export const loadQofDirectory = (options) => requests.get('directory', async ({ signal }) => {
  const index = await loadQofIndex({ signal });
  const packed = await fetchJson(index.directory.url, signal);
  if (packed?.schema !== QOF_DIRECTORY_SCHEMA_ID || packed.version !== QOF_SCHEMA_VERSION) {
    throw new QofDataError('invalid-directory', 'The QOF practice list is not supported');
  }
  const directory = hydrateDirectory(packed);
  return { ...directory, byCode: new Map(directory.practices.map((practice) => [practice.odsCode, practice])) };
}, options);

const loadShard = (code, options) => requests.get(`shard:${code}`, async ({ signal }) => {
  const index = await loadQofIndex({ signal });
  const descriptor = index.shards[code];
  if (!descriptor) throw new QofDataError('missing-shard', `No QOF results are published for ${code}`);
  const shard = await fetchJson(descriptor.url, signal);
  if (shard?.schema !== QOF_SHARD_SCHEMA_ID || shard.version !== QOF_SCHEMA_VERSION) {
    throw new QofDataError('invalid-shard', 'These QOF results are not supported');
  }
  return shard;
}, options);

const withResults = async (practice, options) => ({
  practice,
  // Practices that opened after the last QOF year have no published results.
  results: practice.shard ? hydratePracticeResults(await loadShard(practice.shard, options), practice.odsCode) : null,
});

/** @returns {{index, practice, results}} */
export async function loadQofPractice(odsCode, options) {
  const [index, directory] = await Promise.all([loadQofIndex(options), loadQofDirectory(options)]);
  const practice = directory.byCode.get(String(odsCode).toUpperCase());
  if (!practice) throw new QofDataError('unknown-practice', `${odsCode} is not an open practice in England`);
  return { index, ...await withResults(practice, options) };
}

/** Every open practice in a network, largest first. */
export async function loadQofNetwork(pcnCode, options) {
  const [index, directory] = await Promise.all([loadQofIndex(options), loadQofDirectory(options)]);
  const members = directory.practices
    .filter((practice) => practice.pcnCode === pcnCode)
    .sort((a, b) => b.listSize - a.listSize);
  return { index, members: await Promise.all(members.map((practice) => withResults(practice, options))) };
}

const normalise = (value) => String(value || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Matches name, ODS code, postcode or network. Every word has to appear somewhere. */
export function searchQofPractices(directory, query, limit = 8) {
  const text = normalise(query);
  if (text.length < 2) return [];
  const joined = text.replace(/ /g, '');
  const words = text.split(' ');
  const scored = [];
  directory.practices.forEach((practice) => {
    const name = normalise(practice.name);
    const postcode = normalise(practice.postcode).replace(/ /g, '');
    let score = null;
    if (practice.odsCode.toLowerCase() === joined) score = 0;
    else if (name.startsWith(text)) score = 1;
    else if (words.every((word) => name.includes(word))) score = 2;
    else if (joined.length >= 3 && (postcode.startsWith(joined) || practice.odsCode.toLowerCase().startsWith(joined))) score = 3;
    else {
      const all = `${name} ${normalise(practice.pcnName)}`;
      if (words.every((word) => all.includes(word))) score = 4;
    }
    if (score !== null) scored.push([score, practice]);
  });
  return scored
    .sort(([a, left], [b, right]) => a - b || left.name.localeCompare(right.name))
    .slice(0, limit)
    .map(([, practice]) => practice);
}
