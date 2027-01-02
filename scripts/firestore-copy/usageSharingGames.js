// How much CAIP is used, the dashboards people shared, and the Surgery Runner scores.

import { createHash } from 'node:crypto';
import LZString from 'lz-string';
import { insertRows } from '../../api/_lib/db/bulkInsert.js';
import { packDashboard, SHARED_TYPES } from '../../api/_lib/shares.js';

// Where a document holds something its table would refuse, such as a blank name or
// a score that is not a number, these give the nearest thing the table accepts.
const text = (value, longest = Infinity) => (
  typeof value === 'string' ? [...value.replaceAll('\0', '').trim()].slice(0, longest).join('') : ''
) || null;
const whole = (value, most = 2 ** 31 - 1) => Math.min(Math.max(Math.trunc(value) || 0, 0), most);

const isDate = (value) => value instanceof Date && !Number.isNaN(value.getTime());

/** The same uuid for a document every time, so that a second copy finds the first. */
const uuidOf = ({ path }) => createHash('md5').update(path).digest('hex');

/**
 * Saves documents that never change. `columns` holds `[name, type, valueOf(data)]`.
 * One without a date is left out, as no chart or list could place it.
 */
const saveOnce = (table, columns) => async (db, documents) => {
  const dated = documents.filter(({ data }) => isDate(data.createdAt));
  await insertRows(
    db,
    table,
    [['id', 'uuid'], ['created_at', 'timestamptz'], ...columns].map(([name, type]) => ({ name, type })),
    dated.map((document) => [
      uuidOf(document),
      document.data.createdAt.toISOString(),
      ...columns.map(([, , valueOf]) => valueOf(document.data)),
    ]),
    'ON CONFLICT (id) DO NOTHING',
  );
  return documents.length - dated.length;
};

const networkColumns = [
  ['ods_code', 'text', (data) => text(data.odsCode)],
  ['practice_name', 'text', (data) => text(data.gpName) || text(data.practiceName)],
  ['pcn_name', 'text', (data) => text(data.pcnName)],
  ['icb_name', 'text', (data) => text(data.icbName)],
];

const saveLookUps = saveOnce('app.usage_events', [['kind', 'text', () => 'look_up'], ...networkColumns]);

const saveAnalyses = saveOnce('app.usage_events', [
  ['kind', 'text', () => 'analysis'],
  ...networkColumns,
  ['month', 'text', (data) => text(data.month)],
  ['scope', 'text', (data) => text(data.scope)],
  ['prompt_version', 'text', (data) => text(data.promptVersion)],
  ['source', 'text', (data) => text(data.source)],
]);

const saveToolEvents = saveOnce('app.tool_events', [
  ['tool', 'text', (data) => text(data.tool) || 'unknown'],
  ['action', 'text', (data) => text(data.action) || 'unknown'],
  ['surface', 'text', (data) => text(data.surface)],
  ['source', 'text', (data) => text(data.source)],
  ['system', 'text', (data) => text(data.system)],
]);

const isToolEvent = ({ data }) => data.eventType === 'local_tool';

async function saveTotals(db, documents) {
  const totals = documents.filter(({ id }) => id === 'global');
  for (const { data } of totals) {
    await db.query(
      'UPDATE app.usage_totals SET look_ups = greatest(look_ups, $1), analyses = greatest(analyses, $2)',
      [whole(data.totalChecks), whole(data.totalAnalyses)],
    );
  }
  return documents.length - totals.length;
}

const ifNewer = (column) => (
  `${column} = CASE WHEN excluded.last_used_at > held.last_used_at THEN excluded.${column} ELSE held.${column} END`
);

async function savePracticeUsage(db, documents) {
  await insertRows(
    db,
    'app.practice_usage AS held',
    [
      { name: 'ods_code', type: 'text' },
      { name: 'practice_name', type: 'text' },
      { name: 'pcn_name', type: 'text' },
      { name: 'icb_name', type: 'text' },
      { name: 'look_ups', type: 'integer' },
      { name: 'last_used_at', type: 'timestamptz' },
    ],
    documents.map(({ id, data }) => [
      id,
      text(data.gpName),
      text(data.pcnName),
      text(data.icbName) || text(data.subICBName),
      whole(data.count),
      isDate(data.lastUsed) ? data.lastUsed.toISOString() : null,
    ]),
    `ON CONFLICT (ods_code) DO UPDATE SET
      ${['practice_name', 'pcn_name', 'icb_name'].map(ifNewer).join(',\n      ')},
      look_ups = greatest(held.look_ups, excluded.look_ups),
      last_used_at = greatest(held.last_used_at, excluded.last_used_at)`,
  );
}

/** A shared dashboard as it is kept now, with its type inside, or null if its link no longer opened anything. */
async function repack({ data, type, expiresAt }) {
  if (!SHARED_TYPES.includes(type) || !isDate(expiresAt) || expiresAt <= new Date()) return null;
  try {
    const dashboard = JSON.parse(LZString.decompressFromBase64(data));
    return dashboard && await packDashboard(JSON.stringify({ ...dashboard, type }));
  } catch {
    return null;
  }
}

async function saveShares(db, documents) {
  let leftOut = 0;
  for (const { id, data } of documents) {
    const content = await repack(data);
    if (!content) {
      leftOut += 1;
      continue;
    }
    await db.query(`
      INSERT INTO app.shared_dashboards AS held (id, type, content, created_at, expires_at, views, last_viewed_at)
      VALUES ($1, $2, $3, coalesce($4, now()), $5, $6, $7)
      ON CONFLICT (id) DO UPDATE SET
        views = greatest(held.views, excluded.views),
        last_viewed_at = greatest(held.last_viewed_at, excluded.last_viewed_at)
    `, [
      id, data.type, content, isDate(data.createdAt) ? data.createdAt : null, data.expiresAt,
      whole(data.views), isDate(data.lastViewedAt) ? data.lastViewedAt : null,
    ]);
  }
  return leftOut;
}

const playerName = ['name', 'text', (data) => text(data.name, 10) || 'ANON'];

export const usageSharingGames = [
  { collection: 'usageStatsV3', held: 'app.usage_totals', save: saveTotals },
  { collection: 'practiceUsage', held: 'app.practice_usage', save: savePracticeUsage },
  {
    // Look-ups in the national dashboards, and what people do in the local tools.
    collection: 'usageEvents',
    grows: 'createdAt',
    held: `(SELECT id FROM app.usage_events WHERE kind = 'look_up' UNION ALL SELECT id FROM app.tool_events) AS copied`,
    save: async (db, documents) => (
      await saveLookUps(db, documents.filter((document) => !isToolEvent(document)))
      + await saveToolEvents(db, documents.filter(isToolEvent))
    ),
  },
  {
    // Not `grows`: the monthly runs date these from when the analysis was written,
    // so one can arrive behind another that has already been copied.
    collection: 'analysisEvents',
    held: `app.usage_events WHERE kind = 'analysis'`,
    save: saveAnalyses,
  },
  { collection: 'sharedDashboards', held: 'app.shared_dashboards', save: saveShares },
  {
    collection: 'surgeryRunnerScores',
    held: 'app.surgery_runner_scores',
    save: saveOnce('app.surgery_runner_scores', [
      playerName,
      ['score', 'bigint', (data) => whole(data.score, Number.MAX_SAFE_INTEGER)],
      ['days', 'integer', (data) => whole(data.days)],
    ]),
  },
  {
    collection: 'surgeryRunnerPlays',
    grows: 'createdAt',
    held: 'app.surgery_runner_plays',
    save: saveOnce('app.surgery_runner_plays', [
      ['score', 'bigint', (data) => whole(data.score, Number.MAX_SAFE_INTEGER)],
      ['days', 'integer', (data) => whole(data.days)],
      ['patients', 'integer', (data) => (data.patients === undefined ? null : whole(data.patients))],
      ['hit_by', 'text', (data) => text(data.hitBy, 24)],
      ['max_combo', 'integer', (data) => whole(data.maxCombo)],
      ['power_hours', 'integer', (data) => whole(data.powerHours)],
    ]),
  },
  {
    collection: 'surgeryRunner3dScores',
    held: 'app.surgery_runner_3d_scores',
    save: saveOnce('app.surgery_runner_3d_scores', [
      playerName,
      ['score', 'integer', (data) => whole(data.score, 3_750_000)],
      ['levels', 'smallint', (data) => whole(data.levels, 15)],
    ]),
  },
  {
    collection: 'surgeryRunner3dPlays',
    grows: 'createdAt',
    held: 'app.surgery_runner_3d_plays',
    save: saveOnce('app.surgery_runner_3d_plays', [
      ['level', 'text', (data) => text(data.level, 8) || '?'],
      ['outcome', 'text', (data) => (['cleared', 'burnout'].includes(data.outcome) ? data.outcome : 'left')],
      ['score', 'integer', (data) => whole(data.score, 250_000)],
      ['seconds', 'integer', (data) => whole(data.seconds, 36_000)],
      ['cards', 'smallint', (data) => whole(data.cards, 3)],
      ['deaths', 'smallint', (data) => whole(data.deaths, 999)],
      ['lost_to', 'text', (data) => text(data.lostTo, 200) || ''],
      ['new_visit', 'boolean', (data) => data.newVisit === true],
    ]),
  },
];
