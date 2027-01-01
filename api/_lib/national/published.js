// What the dashboards are allowed to see: the current release and its files.
//
// Reads go to the shared cache first and the database second. A file never
// changes, so once cached it is good for as long as the cache keeps it. The
// release is refreshed whenever one is published, and checked against the
// database a few times a day in case that was ever missed.

import { Buffer } from 'node:buffer';
import { promisify } from 'node:util';
import { brotliDecompress } from 'node:zlib';
import { invalidateByTag } from '@vercel/functions';
import { getDb } from '../db/client.js';
import { keep, readCache, remember, writeCache } from '../sharedCache.js';
import { listDataNotes, publicNotes } from './notes.js';
import { WORKFORCE_DEFINITIONS_PATH, readCurrentRelease, readFile } from './store.js';

export const INDEX_TAG = 'national-indexes';
const RELEASE_KEY = 'national:release';
const DEFINITIONS_KEY = 'national:workforce-definitions';
const NOTES_KEY = 'national:notes';
const HOUR = 60 * 60;
const decompress = promisify(brotliDecompress);

// The cache holds items of up to 2 MB, and the largest files are a little more.
const PART_LENGTH = 1_800_000;

/** Every dataset's index and the manifest, as JSON text. Null before the first release. */
export const currentRelease = () => remember(RELEASE_KEY, 6 * HOUR, () => readCurrentRelease(getDb()));

const clearCdn = () => invalidateByTag(INDEX_TAG).catch((error) => {
  // Outside Vercel there is no CDN to clear. Elsewhere it catches up within minutes.
  console.warn(`The CDN was not cleared: ${error.message}`);
});

/** Call after changing the current release, so visitors see it at once. */
export async function refreshCurrentRelease() {
  const release = await readCurrentRelease(getDb());
  await keep(RELEASE_KEY, release);
  await clearCdn();
  return release;
}

const loadNotes = async () => JSON.stringify({ notes: publicNotes(await listDataNotes(getDb())) });

/** NHS England's notes about the figures, as JSON text. */
export const dataNotes = () => remember(NOTES_KEY, 6 * HOUR, loadNotes);

/** Call after changing a note. */
export async function refreshDataNotes() {
  await keep(NOTES_KEY, await loadNotes());
  await clearCdn();
}

async function readCachedFile(path) {
  const summary = await readCache(`national:file:${path}`);
  if (!summary) return null;
  const parts = await Promise.all(Array.from(
    { length: summary.parts },
    (_, index) => readCache(`national:file:${path}:${index}`),
  ));
  // One part may have been dropped while another was kept.
  const content = parts.every(Boolean) ? parts.join('') : '';
  return content.length === summary.length ? content : null;
}

async function cacheFile(path, content) {
  const parts = Math.ceil(content.length / PART_LENGTH);
  await Promise.all(Array.from({ length: parts }, (_, index) => (
    writeCache(`national:file:${path}:${index}`, content.slice(index * PART_LENGTH, (index + 1) * PART_LENGTH))
  )));
  await writeCache(`national:file:${path}`, { parts, length: content.length });
}

/** A published file as compressed bytes, or null if there is no such file. */
export async function publishedFile(path) {
  const cached = await readCachedFile(path);
  if (cached) return Buffer.from(cached, 'base64');
  const file = await readFile(getDb(), path);
  if (!file) return null;
  await cacheFile(path, file.content);
  return Buffer.from(file.content, 'base64');
}

/** What a published file says. `url` is its address on the site. */
export async function publishedJson(url) {
  const content = await publishedFile(url.replace(/^\/data\//, ''));
  if (!content) throw new Error(`${url} is not in the database.`);
  return JSON.parse(await decompress(content));
}

/** The workforce column definitions, as compressed bytes, or null. */
export async function workforceDefinitions() {
  const content = await remember(DEFINITIONS_KEY, 24 * HOUR, async () => (
    (await readFile(getDb(), WORKFORCE_DEFINITIONS_PATH))?.content ?? null
  ));
  return content && Buffer.from(content, 'base64');
}
