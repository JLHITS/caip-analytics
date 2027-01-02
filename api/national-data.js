// GET /data/…  The files behind the national dashboards.
//
// vercel.json sends every /data/ address here. The addresses are the same ones
// the site has always used, when they were files built into each deployment.

import { Readable } from 'node:stream';
import { createBrotliDecompress } from 'node:zlib';
import { organisations } from './_lib/national/organisations.js';
import {
  INDEX_TAG,
  currentRelease,
  dataNotes,
  publishedFile,
  workforceDefinitions,
} from './_lib/national/published.js';
import { WORKFORCE_DEFINITIONS_PATH } from './_lib/national/store.js';

const INDEX = /^v2\/([a-z-]+)\/index\.json$/;
const HASHED_FILE = /^v2\/[a-z-]+\/[a-z]+\/[A-Za-z0-9-]+\.[a-f0-9]{12}\.json$/;

// Browsers check for a new index on every visit. The CDN answers them, looking
// for changes in the background, and carries on with what it has if CAIP cannot.
const CHANGES = {
  'Cache-Control': 'public, max-age=0, must-revalidate',
  'Vercel-CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=86400, stale-if-error=2592000',
  'Vercel-Cache-Tag': INDEX_TAG,
};
const NEVER_CHANGES = { 'Cache-Control': 'public, max-age=31536000, immutable' };
const NOT_CACHED = { 'Cache-Control': 'no-store' };

const applyHeaders = (res, headers) => {
  Object.entries(headers).forEach(([name, value]) => res.setHeader(name, value));
};

function sendText(res, text) {
  applyHeaders(res, { ...CHANGES, 'Content-Type': 'application/json; charset=utf-8' });
  res.statusCode = 200;
  res.end(text);
}

/** Files are held compressed. Every browser accepts that; a few tools do not. */
function sendCompressed(req, res, content, caching) {
  applyHeaders(res, { ...caching, 'Content-Type': 'application/json; charset=utf-8', Vary: 'Accept-Encoding' });
  res.statusCode = 200;
  if (/\bbr\b/.test(String(req.headers['accept-encoding'] || ''))) {
    res.setHeader('Content-Encoding', 'br');
    res.setHeader('Content-Length', content.length);
    res.end(content);
    return null;
  }
  return new Promise((resolve, reject) => {
    Readable.from([content]).pipe(createBrotliDecompress()).on('error', reject)
      .pipe(res)
      .on('finish', resolve)
      .on('error', reject);
  });
}

function sendProblem(res, status, error) {
  applyHeaders(res, NOT_CACHED);
  res.status(status).json({ error });
}

export default async function handler(req, res) {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.setHeader('Allow', 'GET, HEAD');
    return sendProblem(res, 405, 'Only GET requests are accepted.');
  }

  const path = String(req.query.file || '');
  try {
    if (HASHED_FILE.test(path)) {
      const content = await publishedFile(path);
      return content
        ? await sendCompressed(req, res, content, NEVER_CHANGES)
        : sendProblem(res, 404, 'There is no such data file.');
    }

    if (path === WORKFORCE_DEFINITIONS_PATH) {
      const content = await workforceDefinitions();
      return content
        ? await sendCompressed(req, res, content, CHANGES)
        : sendProblem(res, 404, 'There is no such data file.');
    }

    if (path === 'notes.json') return sendText(res, await dataNotes());
    if (path === 'organisations.json') return sendText(res, await organisations());

    const dataset = INDEX.exec(path)?.[1];
    if (dataset || path === 'v2/manifest.json') {
      const release = await currentRelease();
      const text = dataset ? release?.indexes[dataset] : release?.manifest;
      return text ? sendText(res, text) : sendProblem(res, 404, 'There is no such dataset.');
    }

    return sendProblem(res, 404, 'There is no such data file.');
  } catch (error) {
    console.error(`National data request failed for ${path}:`, error);
    return sendProblem(res, 503, 'The national data is not available at the moment. Please try again shortly.');
  }
}
