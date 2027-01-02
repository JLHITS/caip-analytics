// Dashboards shared by link, and comparisons of them. Anyone registered can open what
// a link leads to. Nobody can list them, or remove one before it expires.

import { randomInt } from 'node:crypto';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';

const LINK_DAYS = 365;
const MAX_KB = 900;
const MAX_COMPARED = 15;
export const SHARED_TYPES = ['demand-capacity', 'triage-slots'];

/** Something the person can act on, with the status to answer with. */
export class ShareError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// Base58, which leaves out characters that are easily mistaken for each other.
const CHARACTERS = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const newId = () => Array.from({ length: 8 }, () => CHARACTERS[randomInt(CHARACTERS.length)]).join('');

const brotli = promisify(brotliCompress);

/** A dashboard as it is kept. Level 9 is nearly as small as 11, in a fraction of the time. */
export async function packDashboard(json) {
  const content = await brotli(json, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } });
  const size = Math.ceil(content.length / 1024);
  if (size > MAX_KB) {
    throw new ShareError(`Dashboard too large (${size}KB). Maximum is ${MAX_KB}KB. Use Excel export instead.`, 413);
  }
  return content;
}

function dashboardType(json) {
  let dashboard;
  try {
    dashboard = JSON.parse(json);
  } catch {
    dashboard = null;
  }
  if (!SHARED_TYPES.includes(dashboard?.type)) throw new ShareError('There is no dashboard here to share.');
  return dashboard.type;
}

/** Share a dashboard, given as JSON that says its `type`. Returns `{ id, expiresAt }`. */
export async function createShare(db, json) {
  const type = dashboardType(json);
  const content = await packDashboard(json);
  const { rows: [share] } = await db.query(`
    INSERT INTO app.shared_dashboards (id, type, content, expires_at)
    VALUES ($1, $2, $3, now() + make_interval(days => $4))
    RETURNING id, expires_at AS "expiresAt"
  `, [newId(), type, content, LINK_DAYS]);
  return share;
}

/** Open a shared dashboard and count the view. Returns its JSON, compressed with Brotli. */
export async function openShare(db, id) {
  const { rows: [share] } = await db.query(`
    UPDATE app.shared_dashboards SET views = views + 1, last_viewed_at = now()
    WHERE id = $1 RETURNING expires_at > now() AS current, content
  `, [id]);
  if (!share) throw new ShareError('Share link not found. It may have expired or been deleted.', 404);
  if (!share.current) throw new ShareError('This share link has expired.', 410);
  return share.content;
}

/** Put shared dashboards side by side under a link of their own. Returns `{ id, expiresAt }`. */
export async function createComparison(db, { name, shareIds }) {
  if (!Array.isArray(shareIds) || shareIds.length < 2) throw new ShareError('A comparison requires at least 2 practices.');
  if (shareIds.length > MAX_COMPARED) throw new ShareError(`Maximum ${MAX_COMPARED} practices allowed in a comparison.`);
  const ids = shareIds.map(String);

  const { rows } = await db.query(
    'SELECT id, type, expires_at > now() AS current FROM app.shared_dashboards WHERE id = ANY($1)',
    [ids],
  );
  const shares = new Map(rows.map((share) => [share.id, share]));
  const problems = ids.flatMap((id) => {
    const share = shares.get(id);
    if (!share) return `Share '${id}' not found`;
    if (share.type !== 'demand-capacity') return `Share '${id}' is not a Demand & Capacity dashboard`;
    return share.current ? [] : `Share '${id}' has expired`;
  });
  if (problems.length) throw new ShareError(`Invalid shares: ${problems.join('; ')}`);

  const { rows: [comparison] } = await db.query(`
    INSERT INTO app.comparison_sets (id, name, share_ids, expires_at)
    VALUES ($1, $2, $3, now() + make_interval(days => $4))
    RETURNING id, expires_at AS "expiresAt"
  `, [newId(), String(name || '').trim().slice(0, 200) || 'Comparison', ids, LINK_DAYS]);
  return comparison;
}

/** Open a comparison and count the view. Returns `{ name, shareIds, expiresAt }`. */
export async function openComparison(db, id) {
  const { rows: [comparison] } = await db.query(`
    UPDATE app.comparison_sets SET views = views + 1, last_viewed_at = now()
    WHERE id = $1 RETURNING expires_at > now() AS current, name, share_ids AS "shareIds", expires_at AS "expiresAt"
  `, [id]);
  if (!comparison) throw new ShareError('Comparison not found. It may have expired or been deleted.', 404);
  if (!comparison.current) throw new ShareError('This comparison has expired.', 410);
  const { name, shareIds, expiresAt } = comparison;
  return { name, shareIds, expiresAt };
}
