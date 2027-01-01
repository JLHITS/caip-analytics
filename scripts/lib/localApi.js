// Runs the functions in api/ inside `npm run dev` and `npm run preview`, so the
// whole site works on one computer, database included.
//
// Without DATABASE_URL it uses a database in the .pglite folder, created and
// brought up to date on first use. Emails are printed here instead of being sent.
//
// This file plays the part Vercel plays in production: it applies the rewrites
// in vercel.json that lead to /api/ and adds the same helpers to each request.

import { Buffer } from 'node:buffer';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const MAXIMUM_BODY = 4.5 * 1024 * 1024;

const readBody = async (req) => {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > MAXIMUM_BODY) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
};

const parseBody = (raw, contentType) => {
  if (raw.length === 0) return undefined;
  if (contentType.includes('application/json')) return JSON.parse(raw.toString('utf8'));
  if (contentType.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(raw.toString('utf8')));
  }
  return contentType.startsWith('text/') ? raw.toString('utf8') : raw;
};

const parseCookies = (header) => Object.fromEntries(
  String(header || '').split(';').filter((item) => item.includes('=')).map((item) => {
    const split = item.indexOf('=');
    return [item.slice(0, split).trim(), decodeURIComponent(item.slice(split + 1).trim())];
  }),
);

function addResponseHelpers(res) {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (value) => {
    if (!res.hasHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(value));
    return res;
  };
  res.send = (value) => {
    if (value !== null && typeof value === 'object' && !Buffer.isBuffer(value)) return res.json(value);
    res.end(value);
    return res;
  };
  res.redirect = (first, second) => {
    const [code, location] = second === undefined ? [307, first] : [first, second];
    res.statusCode = code;
    res.setHeader('Location', location);
    res.end();
    return res;
  };
}

/** The vercel.json rewrites that end in a function: `[{ pattern, destination }]`. */
export function functionRewrites(configuration) {
  return (configuration.rewrites || [])
    .filter((rewrite) => rewrite.destination.startsWith('/api/'))
    .map((rewrite) => ({ pattern: new RegExp(`^${rewrite.source}$`), destination: rewrite.destination }));
}

export function resolveFunction(url, rewrites) {
  const requested = new URL(url, 'http://localhost');
  let target = requested;
  for (const { pattern, destination } of rewrites) {
    const match = pattern.exec(requested.pathname);
    if (match) {
      target = new URL(destination.replace(/\$(\d)/g, (_, group) => encodeURIComponent(match[group])), requested);
      requested.searchParams.forEach((value, key) => target.searchParams.append(key, value));
      break;
    }
  }
  const name = /^\/api\/([a-z0-9/-]+)$/.exec(target.pathname)?.[1];
  return name ? { name, query: Object.fromEntries(target.searchParams) } : null;
}

async function openLocalDatabase(root, load) {
  const [{ setDatabase }, { migrate }, { readMigrationFiles }, { openDatabase }] = await Promise.all([
    load('api/_lib/db/client.js'),
    load('api/_lib/db/migrate.js'),
    load('scripts/migrate-database.js'),
    load('scripts/lib/localDatabase.js'),
  ]);
  const url = process.env.DATABASE_URL || `pglite:${join(root, '.pglite')}`;
  const db = setDatabase(await openDatabase(url));
  // A shared database is migrated by its own deployment, never from here.
  if (db.kind !== 'neon') await migrate(db, readMigrationFiles(), { log: console.log });
  console.log(db.kind === 'pglite' ? 'Using the database in .pglite' : `Using the ${db.kind} database in DATABASE_URL`);
}

function createMiddleware(root) {
  process.env.EMAIL_LOG_ONLY ||= '1';
  const rewrites = functionRewrites(JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')));
  // By file address, because Vite bundles its own copy of anything this file
  // names directly, and the functions would not share that copy's database.
  const load = (file) => import(pathToFileURL(join(root, file)).href);
  let ready = null;

  return async (req, res, next) => {
    const target = resolveFunction(req.url, rewrites);
    const file = target && join(root, 'api', `${target.name}.js`);
    if (!file || !existsSync(file)) return next();

    addResponseHelpers(res);
    try {
      ready ||= openLocalDatabase(root, load);
      await ready;
      const raw = await readBody(req);
      if (!raw) return res.status(413).json({ error: 'That is too large to send in one request.' });
      req.query = target.query;
      req.cookies = parseCookies(req.headers.cookie);
      req.body = parseBody(raw, String(req.headers['content-type'] || ''));
      const { default: handler } = await load(`api/${target.name}.js`);
      await handler(req, res);
    } catch (error) {
      console.error(`/api/${target.name} failed:`, error);
      if (!res.headersSent) res.status(500).json({ error: error.message });
      else res.end();
    }
    return undefined;
  };
}

export function localApi() {
  const attach = (server) => { server.middlewares.use(createMiddleware(server.config.root)); };
  return { name: 'caip-local-api', configureServer: attach, configurePreviewServer: attach };
}
