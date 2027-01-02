// The CAIP Analysis of each practice and PCN: the one its page shows, and those
// kept from earlier months.

import { isoMonthToLabel } from '../../src/data/appointmentTrendSchema.js';
import { analysisMonthId } from '../../src/utils/caipAnalysisHistory.js';

/** Anything on the dashboard: a practice, a PCN, or PCN-U, the practices in no PCN. */
export const ENTITY_CODE_PATTERN = /^(?:[A-Z][0-9]{5}|PCN-U(?:[0-9]{5})?)$/;

/** What the usage records call an analysis of one month and the trend before it. There is no other kind now. */
export const ANALYSIS_SCOPE = 'entire_timeframe';

/** "October 2026" → "2026-10-01", or null if it is not a month. */
export const monthDate = (label) => {
  const id = analysisMonthId(label);
  return id && `${id}-01`;
};

/** "2026-10-01" → "October 2026". Null stays null. */
export const monthLabel = (date) => date && isoMonthToLabel(date.slice(0, 7));

const FIELDS = `ods_code, practice_name, month, analysis, evidence, prompt_version, model, source, generated_at`;

const toAnalysis = (row) => row && {
  odsCode: row.ods_code,
  practiceName: row.practice_name,
  month: monthLabel(row.month),
  analysis: row.analysis,
  evidence: row.evidence,
  promptVersion: row.prompt_version,
  model: row.model,
  source: row.source,
  generatedAt: row.generated_at,
};

/** The analysis this practice's page shows, or undefined. */
export async function savedAnalysis(db, odsCode) {
  const { rows } = await db.query(`SELECT ${FIELDS} FROM app.analyses WHERE ods_code = $1`, [odsCode]);
  return toAnalysis(rows[0]);
}

/** The one kept from an earlier month, or undefined. */
export async function archivedAnalysis(db, odsCode, month) {
  const { rows } = await db.query(
    `SELECT ${FIELDS} FROM app.archived_analyses WHERE ods_code = $1 AND month = $2`,
    [odsCode, monthDate(month)],
  );
  return toAnalysis(rows[0]);
}

/**
 * Save an analysis as the one its page shows. It never takes the place of one
 * for a later month. Returns what the page shows afterwards.
 */
export async function saveAnalysis(db, {
  odsCode, practiceName, month, analysis, evidence, promptVersion, model, source,
}) {
  const { rows } = await db.query(`
    INSERT INTO app.analyses AS held (ods_code, practice_name, month, analysis, evidence, prompt_version, model, source)
    VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)
    ON CONFLICT (ods_code) DO UPDATE SET
      practice_name = excluded.practice_name, month = excluded.month, analysis = excluded.analysis,
      evidence = excluded.evidence, prompt_version = excluded.prompt_version, model = excluded.model,
      source = excluded.source, generated_at = excluded.generated_at
    WHERE held.month IS NULL OR held.month <= excluded.month
    RETURNING ${FIELDS}
  `, [odsCode, practiceName, monthDate(month), analysis, JSON.stringify(evidence || []), promptVersion, model, source]);
  return rows.length ? toAnalysis(rows[0]) : savedAnalysis(db, odsCode);
}

/**
 * Move analyses out of the pages that show them and into the archive: one month's
 * (`month`), or every month's except one (`except`). Those with no month cannot be
 * compared with anything, so they are only removed.
 */
export async function archiveAnalyses(db, { month = null, except = null }) {
  const { rows: [{ cleared, archived }] } = await db.query(`
    WITH cleared AS (
      DELETE FROM app.analyses WHERE CASE WHEN $1::date IS NULL THEN month IS DISTINCT FROM $2::date ELSE month = $1 END
      RETURNING ${FIELDS}
    ), archived AS (
      INSERT INTO app.archived_analyses (${FIELDS}) SELECT ${FIELDS} FROM cleared WHERE month IS NOT NULL
      ON CONFLICT (ods_code, month) DO UPDATE SET
        practice_name = excluded.practice_name, analysis = excluded.analysis, evidence = excluded.evidence,
        prompt_version = excluded.prompt_version, model = excluded.model, source = excluded.source,
        generated_at = excluded.generated_at, archived_at = now()
      RETURNING 1
    )
    SELECT (SELECT count(*) FROM cleared) AS cleared, (SELECT count(*) FROM archived) AS archived
  `, [monthDate(month), monthDate(except)]);
  return { cleared, archived };
}

const removed = async (query) => (await query).rowCount;

/** Delete what one practice's page shows. The archive is left alone by all three of these. */
export const deleteAnalysis = (db, odsCode) => (
  removed(db.query('DELETE FROM app.analyses WHERE ods_code = $1', [odsCode]))
);

/** Delete every analysis of one month, or, given null, those with no month recorded. */
export const deleteMonth = (db, month) => (
  removed(db.query('DELETE FROM app.analyses WHERE month IS NOT DISTINCT FROM $1::date', [monthDate(month)]))
);

export const deleteEveryAnalysis = (db) => removed(db.query('DELETE FROM app.analyses'));

export async function countAnalyses(db) {
  return (await db.query('SELECT count(*) AS count FROM app.analyses')).rows[0].count;
}

/** Every saved analysis, newest first, without its text. */
export async function listAnalyses(db) {
  const { rows } = await db.query(`
    SELECT ods_code AS "odsCode", practice_name AS "practiceName", month, generated_at AS "generatedAt",
      prompt_version AS "promptVersion", source
    FROM app.analyses ORDER BY generated_at DESC, ods_code
  `);
  return rows.map((row) => ({ ...row, month: monthLabel(row.month) }));
}

/** How many analyses are saved and archived for each month, newest month first. */
export async function analysesByMonth(db) {
  const { rows } = await db.query(`
    SELECT month, coalesce(saved.count, 0) AS count, coalesce(saved.scheduled, 0) AS scheduled,
      saved.first AS "firstGeneratedAt", saved.last AS "lastGeneratedAt", coalesce(archived.count, 0) AS archived
    FROM (
      SELECT month, count(*) AS count, count(*) FILTER (WHERE source = 'scheduled') AS scheduled,
        min(generated_at) AS first, max(generated_at) AS last
      FROM app.analyses GROUP BY month
    ) AS saved
    FULL JOIN (SELECT month, count(*) AS count FROM app.archived_analyses GROUP BY month) AS archived USING (month)
    ORDER BY month DESC NULLS LAST
  `);
  return rows.map((row) => ({ ...row, month: monthLabel(row.month) }));
}

/** The analyses, all of them or one practice's, that were saved without their figures. */
export async function analysesWithoutEvidence(db, { odsCode = null, month = null, except = null } = {}) {
  const { rows } = await db.query(`
    SELECT ods_code AS "odsCode", month FROM app.analyses
    WHERE evidence = '[]' AND month IS NOT NULL
      AND ($1::text IS NULL OR ods_code = $1) AND ($2::date IS NULL OR month = $2)
      AND ($3::date IS NULL OR month <> $3)
  `, [odsCode, monthDate(month), monthDate(except)]);
  return rows.map((row) => ({ ...row, month: monthLabel(row.month) }));
}

/** Add the figures behind analyses of one month: `{ A81002: [{ key, value, percentile }] }`. */
export async function addEvidence(db, month, evidenceByCode) {
  await db.query(`
    UPDATE app.analyses SET evidence = given.value
    FROM jsonb_each($2::jsonb) AS given
    WHERE ods_code = given.key AND month = $1 AND evidence = '[]'
  `, [monthDate(month), JSON.stringify(evidenceByCode)]);
}
