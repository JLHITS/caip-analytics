import { recordAction } from '../auditLog.js';
import { resolveAlert } from '../alerts.js';
import { definition, ensure, issues, runCases, topicId, usable } from './rules.js';

export const currentSql =
  'SELECT DISTINCT ON (topic) * FROM app.clinical_definitions ORDER BY topic, revision DESC';

export const current = async (db, topic) =>
  (await db.query('SELECT * FROM app.clinical_definitions WHERE topic=$1 ORDER BY revision DESC LIMIT 1', [topic]))
    .rows[0];

export function view(row) {
  const errors = issues(row.body);
  return { ...row, issues: errors, cases: runCases(row.body), active: !!usable(row) && !errors.length };
}

export async function activity(db, event, topic = '', cost = 0, searches = 0) {
  await db.query(
    `INSERT INTO app.clinical_activity AS a(event,topic,hits,cost_gbp,searches)
    VALUES ($1,$2,1,$3,$4) ON CONFLICT (day,event,topic) DO UPDATE SET
    hits=a.hits+1, cost_gbp=a.cost_gbp+excluded.cost_gbp, searches=a.searches+excluded.searches`,
    [event, topic, cost, searches],
  );
}

export const usage = async (db) =>
  (
    await db.query(`SELECT event,topic,sum(hits) AS hits,
  sum(cost_gbp) AS gbp,sum(searches) AS searches FROM app.clinical_activity
  WHERE day >= (now() AT TIME ZONE 'Europe/London')::date - 29 GROUP BY event,topic ORDER BY hits DESC`)
  ).rows;

// Serialise the very small number of catalogue writes including first insertion.
// External work (fetch, research, email, compilation) always happens outside.
export function change(db, actor, topic, revision, action, work) {
  ensure(topicId.safeParse(topic).success && Number.isInteger(revision), 'Choose a valid definition.');
  return db.transaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock(7204412)');
    const row = await current(tx, topic);
    ensure((row?.revision ?? 0) === revision, 'This definition changed. Refresh to see the latest version.', 409);
    const result = await work(tx, row);
    if (action)
      await recordAction(tx, actor, 'Clinical knowledge • ' + action, topic, { revision: result.revision });
    return result;
  });
}

export async function save(db, actor, { topic, revision, body }) {
  const parsed = definition.safeParse(body);
  ensure(parsed.success, 'Check the definition. Invalid field — ' + parsed.error?.issues[0].path.join('.'));
  return change(db, actor, topic, revision, 'saved draft', async (tx, previous) => {
    const aliases = parsed.data.aliases.map((a) => a.trim().toLowerCase());
    const others = (await tx.query(currentSql)).rows.filter((r) => r.topic !== topic);
    ensure(
      !others.some((r) => r.body.aliases.some((a) => aliases.includes(a.toLowerCase()))),
      'This alias is already in use by another definition.',
    );
    const result = await tx.query(
      `INSERT INTO app.clinical_definitions
      (topic,revision,body,author,research) VALUES ($1,$2,$3::jsonb,$4,$5::jsonb) RETURNING *`,
      [
        topic,
        revision + 1,
        JSON.stringify(parsed.data),
        actor.email,
        previous?.research && previous.body.title === parsed.data.title ? JSON.stringify(previous.research) : null,
      ],
    );
    return result.rows[0];
  });
}

export async function suspend(db, actor, topic, revision) {
  return change(db, actor, topic, revision, 'suspended', async (tx, row) => {
    ensure(row?.state === 'approved', 'Only an approved definition can be suspended.');
    return (
      await tx.query(
        `UPDATE app.clinical_definitions SET state='suspended',reason='Suspended by administrator'
      WHERE topic=$1 AND revision=$2 RETURNING *`,
        [topic, revision],
      )
    ).rows[0];
  });
}

export async function approve(db, actor, { topic, revision, attested, digests }, observed) {
  ensure(attested === true, 'Confirm the clinical review, code mappings and test results.');
  return change(db, actor, topic, revision, 'approved', async (tx, row) => {
    ensure(row?.state === 'draft', 'Save a new draft before approval.');
    const problems = issues(definition.parse(row.body));
    ensure(!problems.length, problems[0]);
    ensure(
      row.observation &&
        observed.length === row.body.sources.length &&
        observed.every(
          (s, i) =>
            s.url === row.body.sources[i] &&
            !!s.digest &&
            s.digest === row.observation[i]?.digest &&
            s.digest === digests?.[i],
        ),
      'Guidance changed or was unavailable. Check the sources again before approving.',
      409,
    );
    const result = await tx.query(
      `UPDATE app.clinical_definitions SET state='approved',reviewer=$3,approved_at=now(),
      baseline=$4::jsonb,checked_at=now(),observation=$4::jsonb,reason=NULL WHERE topic=$1 AND revision=$2 RETURNING *`,
      [topic, revision, actor.email, JSON.stringify(observed)],
    );
    await resolveAlert(tx, 'clinical:' + topic);
    return result.rows[0];
  });
}
