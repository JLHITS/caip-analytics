// Made-up subscribers, published data and a stand-in for OpenAI, for testing analyses.

import { loadCaipNationalContext } from '../../api/_lib/caipNationalData.js';
import { fetchPublished, publishSampleData } from './nationalData.js';

export const MONTH = 'October 2026';
export const LAST_MONTH = 'September 2026';

export const ANALYSIS_TEXT = `## Whats working well
- **DNA rate** is low.

## Room for improvement
- The missed call rate is high.

## Actions / Considerations
1. Review telephony capacity.`;

/** Publish both months for three practices: A00001 and B00002, which make up PCN-U00001, and C00003. */
export const publishBothMonths = (db) => publishSampleData(db, ['2026-09', '2026-10'], (position) => ({ scale: 10 + position }));

/** The national data, read from what has been published as the site reads it. */
export const loadContext = (options) => loadCaipNationalContext({ ...options, origin: 'https://caip.app', fetchImpl: fetchPublished });

/**
 * The OpenAI Responses API. Background requests wait in `created` until
 * `finish(odsCode)`; any other is answered straight away.
 */
export function fakeOpenAI({ rejectWindow = false } = {}) {
  const created = [];
  const cancelled = [];
  const states = new Map();
  let fault = null;
  const answer = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
  const written = (text = ANALYSIS_TEXT) => ({
    status: 'completed',
    output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }],
    usage: { input_tokens: 4000, output_tokens: 2500, output_tokens_details: { reasoning_tokens: 1500 } },
  });

  const fetchImpl = async (url, options = {}) => {
    const path = new URL(url).pathname;
    const broken = fault && await fault(path, options);
    if (broken) return answer(broken.body, broken.status);
    if (options.method === 'POST' && path === '/v1/responses') {
      const body = JSON.parse(options.body);
      if (rejectWindow && body.background_options) {
        return answer({ error: { message: 'completion_window unsupported', param: 'background_options.completion_window' } }, 400);
      }
      const id = `resp_${created.length + 1}`;
      created.push({ id, body });
      states.set(id, body.background ? { status: 'queued' } : written());
      return answer({ id, model: body.model, ...states.get(id) });
    }
    const [, id, cancel] = path.match(/^\/v1\/responses\/([^/]+)(\/cancel)?$/) || [];
    if (!id) throw new Error(`Unexpected request: ${options.method || 'GET'} ${url}`);
    if (cancel) {
      cancelled.push(id);
      if (states.get(id).status === 'queued') states.set(id, { status: 'cancelled' });
    }
    return answer({ id, model: 'gpt-6.2-astra', ...states.get(id) });
  };

  const asked = () => created.map(({ body }) => body.metadata.ods_code);
  return {
    fetchImpl,
    created,
    cancelled,
    /** The codes of the practices it has been asked about, in order. */
    asked,
    finish: (odsCode, state = written()) => states.set(created[asked().lastIndexOf(odsCode)].id, state),
    written,
    /** `fault(path, options)` may give `{ status, body }` or throw. Null mends it. */
    breakWith: (next) => { fault = next; },
  };
}

/** Add a subscriber and return their id. */
export async function subscribe(db, email, odsCode, { status = 'active', practiceName = `${odsCode} SURGERY` } = {}) {
  const { rows: [{ id }] } = await db.query(`
    INSERT INTO app.analysis_subscriptions (email, ods_code, practice_name, status, unsubscribe_token, confirmed_at, code_sent_at)
    VALUES ($1, $2, $3, $4, left(encode(sha256(convert_to($1 || $2, 'UTF8')), 'hex'), 48), now(), now() - interval '1 day') RETURNING id
  `, [email, odsCode, practiceName, status]);
  return id;
}

/** Empty everything to do with analyses, so each test starts from nothing. */
export async function clearAnalyses(db) {
  await db.exec(`
    TRUNCATE app.analyses, app.archived_analyses, app.analysis_subscriptions, app.analysis_runs,
      app.analysis_jobs, app.analysis_emails, app.rate_limits, app.audit_log, app.practice_usage, app.usage_events
  `);
  for (const key of db.cache.values.keys()) if (key.startsWith('analyses:')) db.cache.values.delete(key);
}

/** Record that a practice has been opened `times` times, the last of them `daysAgo`. */
export const openedBefore = (db, odsCode, times, daysAgo = 1) => db.query(
  `INSERT INTO app.practice_usage (ods_code, practice_name, look_ups, last_used_at)
   VALUES ($1, $1 || ' SURGERY', $2, now() - make_interval(days => $3))`,
  [odsCode, times, daysAgo],
);

/** The analyses counted in the usage records. */
export const countedAnalyses = async (db) => (await db.query(`
  SELECT ods_code AS "odsCode", practice_name AS "practiceName", pcn_name AS "pcnName", icb_name AS "icbName",
    month, scope, prompt_version AS "promptVersion", source
  FROM app.usage_events WHERE kind = 'analysis' ORDER BY created_at
`)).rows;

/** Count the statements that reach the database while `work` runs. */
export async function statementsDuring(db, work) {
  const { query } = db;
  let count = 0;
  db.query = (...args) => { count += 1; return query(...args); };
  try {
    await work();
  } finally {
    db.query = query;
  }
  return count;
}
