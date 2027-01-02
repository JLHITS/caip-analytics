// The notices on the home page, which also go out in emails to subscribers.

import { recordAction } from './auditLog.js';

export class NewsError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'NewsError';
    this.status = status;
  }
}

const SHOWN = 'id, headline, body, priority, created_at AS "createdAt"';
const MANAGED = `${SHOWN}, active, updated_at AS "updatedAt"`;
const MOST_IMPORTANT_FIRST = 'ORDER BY priority DESC, created_at DESC, id';

/** What visitors see: `[{ id, headline, body, priority, createdAt }]`, most important first. */
export async function activeNews(db) {
  return (await db.query(`SELECT ${SHOWN} FROM app.news WHERE active ${MOST_IMPORTANT_FIRST}`)).rows;
}

/** Chosen items, in the same form and order, whether or not visitors can see them. */
export async function newsByIds(db, ids) {
  if (ids.length === 0) return [];
  return (await db.query(`SELECT ${SHOWN} FROM app.news WHERE id = ANY($1::text[]) ${MOST_IMPORTANT_FIRST}`, [ids])).rows;
}

/** Every item, newest first, for the admin portal. */
export async function listNews(db) {
  return (await db.query(`SELECT ${MANAGED} FROM app.news ORDER BY created_at DESC, id`)).rows;
}

const HEADLINE_LENGTH = 200;
const BODY_LENGTH = 10_000;

function checked({ headline, body, active, priority }) {
  const words = { headline: String(headline ?? '').trim(), body: String(body ?? '').trim() };
  if (!words.headline) throw new NewsError('Enter a headline.');
  if (!words.body) throw new NewsError('Enter what the news is.');
  if (words.headline.length > HEADLINE_LENGTH) throw new NewsError(`The headline can be up to ${HEADLINE_LENGTH} characters.`);
  if (words.body.length > BODY_LENGTH) throw new NewsError(`The news can be up to ${BODY_LENGTH.toLocaleString('en-GB')} characters.`);
  if (!Number.isInteger(priority) || Math.abs(priority) > 1000) throw new NewsError('The priority must be a whole number.');
  return [words.headline, words.body, active === true, priority];
}

/** Add an item, or change the one with this `id`. */
export async function saveNews(db, admin, item) {
  const values = checked(item);
  const { rows: [saved] } = item.id
    ? await db.query(
      `UPDATE app.news SET headline = $1, body = $2, active = $3, priority = $4, updated_at = now()
       WHERE id = $5 RETURNING ${MANAGED}`,
      [...values, String(item.id)],
    )
    : await db.query(
      `INSERT INTO app.news (headline, body, active, priority) VALUES ($1, $2, $3, $4) RETURNING ${MANAGED}`,
      values,
    );
  if (!saved) throw new NewsError('That news item has been deleted.', 404);
  await recordAction(db, admin, item.id ? 'Changed a news item' : 'Added a news item', saved.headline, { id: saved.id });
  return saved;
}

/** Show an item to visitors, or stop showing it. */
export async function setNewsActive(db, admin, id, active) {
  const { rows: [saved] } = await db.query(
    `UPDATE app.news SET active = $2, updated_at = now() WHERE id = $1 RETURNING ${MANAGED}`,
    [String(id), active === true],
  );
  if (!saved) throw new NewsError('That news item has been deleted.', 404);
  await recordAction(db, admin, saved.active ? 'Showed a news item' : 'Hid a news item', saved.headline, { id: saved.id });
  return saved;
}

export async function deleteNews(db, admin, id) {
  const { rows: [deleted] } = await db.query('DELETE FROM app.news WHERE id = $1 RETURNING id, headline', [String(id)]);
  if (!deleted) throw new NewsError('That news item has already been deleted.', 404);
  await recordAction(db, admin, 'Deleted a news item', deleted.headline, { id: deleted.id });
}
