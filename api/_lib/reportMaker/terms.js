import { Buffer } from 'node:buffer';
import { createHash, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { inputWarning } from '../../../src/utils/reportRequest.js';

// Public terminology only. No participant data, codelist uploads, arbitrary URLs or search terms go upstream.
export const sources = [
  { id: '7128', name: 'CTV3', size: 13006321, count: 332112, sha: '840b55a610970e7712b3c3bb2b13d900059a9eff67b5b36cc28332bb2269a5f1' },
  { id: '8708', name: 'TPP', size: 232095, count: 6036, sha: '62b00c236ffb1ff4ac14f3c777dcc5e760c515116729f33bd4e69a1b89cda4ec' },
];
const origin = 'https://biobank.ndph.ox.ac.uk/showcase/';
export const edition = sources.map(s => s.sha.slice(0, 12)).join('-');
export const phrase = z.string().trim().min(2).max(72).regex(/^[a-zA-Z0-9][a-zA-Z0-9' ()./+-]*$/)
  .refine(s => !inputWarning(s) && s.split(/\s+/).length <= 9);
const codeShape = /^[A-Za-z0-9.]{5}$/;
const codes = z.array(z.string().regex(codeShape)).min(1).max(500);
export const pick = z.union([
  z.strictObject({ codes, edition: z.literal(edition) }),
  z.strictObject({ placeholder: z.literal(true) }),
]);
export const termLookup = z.strictObject({ lookup: z.literal('terms'), query: phrase, expand: z.boolean().optional() });
export const confirmSchema = z.strictObject({ ticket: z.string().max(16000), picks: z.array(pick).min(1).max(14) });
export const individualAttachment = z.strictObject({
  kind: z.literal('individual'), label: phrase, role: z.enum(['include', 'exclude']), pick,
});

export class TermError extends Error {}
const normalize = s => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const context = /\b(no|not|never|none|without|absent|absence|negat(?:ive|ed)|denie[sd]|resolved|excluding|excluded|declined|refused|ruled out|free of|no longer|remission)\b/i;
const related = /\b(family hist|family history|fh|h o|history of|suspected|screening|screen|risk of|site of|type of|o e|advice|review of|referral|monitoring|test for|query|possible)\b/i;

async function fetchTable(info, fetchImpl) {
  const response = await fetchImpl(origin + 'codown.cgi', {
    method: 'POST', redirect: 'error', credentials: 'omit', body: new URLSearchParams({ id: info.id }),
    headers: { 'User-Agent': 'SystmOneReportMaker/1.0 (+https://caip.app)' },
    signal: AbortSignal.timeout(30000),
  });
  if (response.status !== 200 || response.headers.get('content-type')?.split(';')[0] !== 'text/tab-separated-values') {
    await response.body?.cancel();
    throw new Error('Terminology download failed');
  }
  const data = Buffer.alloc(info.size);
  let offset = 0;
  for await (const chunk of response.body) {
    if (offset + chunk.length > data.length) throw new Error('Terminology release changed');
    data.set(chunk, offset);
    offset += chunk.length;
  }
  if (offset !== info.size || createHash('sha256').update(data).digest('hex') !== info.sha) {
    throw new Error('Unrecognised terminology release');
  }
  return data.toString('utf8');
}

export function indexTable(index, text, info) {
  const lines = text.split('\n');
  if (lines.shift() !== 'coding\tmeaning') throw new Error('Unknown dictionary columns');
  const before = index.size;
  for (const row of lines) {
    if (!row) continue;
    const [code, term, extra] = row.split('\t');
    if (['-1', '-2', '.....'].includes(code)) continue;
    if (!codeShape.test(code) || !term?.trim() || extra !== undefined || index.has(code)) throw new Error('Invalid dictionary row');
    index.set(code, { code, term, source: info.name, normal: normalize(term) });
  }
  if (index.size - before !== info.count) throw new Error('Incomplete dictionary');
}

export function createDictionary(fetchImpl = fetch) {
  let loaded;
  return () => {
    loaded ??= Promise.all(sources.map(s => fetchTable(s, fetchImpl))).then(tables => {
      const index = new Map();
      tables.forEach((text, i) => indexTable(index, text, sources[i]));
      return index;
    }).catch(() => { loaded = null; throw new TermError('The pinned terminology could not be verified. Retry or use a clearly marked placeholder.'); });
    return loaded;
  };
}

export function searchTerms(index, query, variants = []) {
  const aliases = [query, ...variants.filter(s => phrase.safeParse(s).success)]
    .map(normalize).filter(Boolean);
  const names = [...new Set(aliases)].slice(0, 7);
  const patterns = names.map((s, i) => ({
    phrase: s, words: s.split(' '), weight: i ? 1 : 0,
  }));
  const results = [], matched = new Set();
  for (const row of index.values()) {
    const exact = row.code === query;
    let best = exact ? -1 : Infinity, via = '';
    for (const p of patterns) {
      if (!row.normal.includes(p.words[0])) continue;
      const padded = ' ' + row.normal + ' ';
      if (!p.words.every(word => padded.includes(' ' + word + ' '))) continue;
      const score = (row.normal === p.phrase ? 0 : padded.includes(' ' + p.phrase + ' ') ? 2 : 4) + p.weight;
      if (score < best) { best = score; via = p.phrase; }
    }
    if (!Number.isFinite(best)) continue;
    const warning = context.test(row.normal) ? 'Check negation or resolution'
      : related.test(row.normal) ? 'Check context' : '';
    if (via && via !== names[0]) matched.add(via);
    results.push({ code: row.code, source: row.source, term: row.term, warning, via,
      score: best + (warning && !exact ? 10 : 0) });
  }
  results.sort((a, b) => a.score - b.score || a.term.length - b.term.length || a.code.localeCompare(b.code));
  return { edition, total: results.length, variants: [...matched], rows: results.slice(0, 100) };
}

export function resolvePick(index, choice, name, role) {
  if (choice.placeholder) return { placeholder: true, name, role };
  if (choice.edition !== edition || new Set(choice.codes).size !== choice.codes.length) throw new TermError('Review the selected codes again.');
  const rows = choice.codes.map(code => index.get(code));
  if (rows.some(row => !row)) throw new TermError('Unrecognised code. Review your selection again.');
  const evidence = sources.filter(s => rows.some(r => r.source === s.name)).map(s =>
    `${s.name} ${origin}coding.cgi?id=${s.id} SHA-256 ${s.sha}`).join(' | ');
  const source = `Individual codes | ${name} | UK Biobank published terminology | ${evidence}`;
  return {
    role, name, codes: choice.codes, source, terms: rows.map(r => [r.code, r.term]),
    because: source + ' | ' + rows.map(r => r.code + ' ' + r.term).join(' | '),
    caution: 'Review exact entries for ' + name + ' in your unit. No descendant expansion. ' +
      'Source dictionaries are historical. ' + rows.map(r => r.code + ' ' + r.term).join(' | '),
  };
}

// Bind a reviewed plan to this administrator, request and edition. The browser
// returns choices, never replacement report logic. No conversation database.
function signature(key, uid, request, payload) {
  const scoped = hkdfSync('sha256', key, 'caip-report-maker', 'term-review-v1', 32);
  return createHmac('sha256', scoped).update(JSON.stringify([uid, request, edition, payload])).digest();
}
export function signReview(key, uid, request, decision) {
  const payload = Buffer.from(JSON.stringify([Date.now() + 30 * 60000, decision])).toString('base64url');
  return payload + '.' + signature(key, uid, request, payload).toString('base64url');
}
export function readReview(key, uid, request, ticket) {
  const [payload, sig, ...extra] = ticket.split('.');
  const received = Buffer.from(sig || '', 'base64url');
  const invalid = new TermError('This review expired or changed. Edit your request and submit it again.');
  if (!payload || extra.length || received.length !== 32 ||
      !timingSafeEqual(received, signature(key, uid, request, payload))) throw invalid;
  const [expires, decision] = JSON.parse(Buffer.from(payload, 'base64url').toString());
  if (expires <= Date.now()) throw invalid;
  return decision;
}
