// Pictures and saved emails for the admin email editor.

import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { recordAction } from './auditLog.js';
import { EmailError, readEmail } from './broadcastEmail.js';
import { isBeingSent, stillToSend } from './mailings.js';

// The editor shrinks pictures before sending them here.
export const MAX_IMAGE_BYTES = 900_000;
const MAX_IMAGE_SIDE = 4000;

const isImageId = (value) => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
const isEmailId = (value) => typeof value === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(value);

/* -------------------------------- Pictures -------------------------------- */

/** The real type and size of a picture, read from its bytes rather than its name. */
export function inspectImage(bytes) {
  if (bytes.length > 24 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { type: 'image/png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length > 10 && /^GIF8[79]a$/.test(bytes.toString('latin1', 0, 6))) {
    return { type: 'image/gif', width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    // Walk the JPEG segments to the frame header, which holds the size.
    for (let at = 2; at + 9 < bytes.length && bytes[at] === 0xff;) {
      const marker = bytes[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { type: 'image/jpeg', width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
      }
      at += 2 + bytes.readUInt16BE(at + 2);
    }
  }
  return null;
}

const IMAGE = `id, '/api/email-image?id=' || id AS src, name, width, height, created_at AS "createdAt"`;

/** Keep a picture, sent as base64. The same picture is only ever kept once. */
export async function saveImage(db, { data, name, by }) {
  if (typeof data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new EmailError('That file isn’t a picture we can use.');
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length > MAX_IMAGE_BYTES) throw new EmailError('That picture is too big to email. Use one under 900 KB.', 413);
  const image = inspectImage(bytes);
  if (!image?.width || !image.height) throw new EmailError('That file isn’t a picture we can use. Use a PNG, JPEG or GIF.');
  if (Math.max(image.width, image.height) > MAX_IMAGE_SIDE) throw new EmailError(`That picture is too large. Keep it under ${MAX_IMAGE_SIDE} pixels a side.`);
  const { rows: [saved] } = await db.query(
    `INSERT INTO app.email_images (id, type, width, height, name, bytes, created_by)
     VALUES ($1, $2, $3, $4, $5, decode($6, 'base64'), $7)
     ON CONFLICT (id) DO UPDATE SET
       hidden = false, name = excluded.name, created_at = excluded.created_at, created_by = excluded.created_by
     RETURNING ${IMAGE}`,
    [
      createHash('sha256').update(bytes).digest('hex').slice(0, 32),
      image.type, image.width, image.height, String(name ?? '').trim().slice(0, 120), bytes.toString('base64'), by,
    ],
  );
  return saved;
}

/** A picture's `{ type, bytes }`, or null. It travels as base64, which is smaller than Postgres's own way of writing bytes. */
export async function readImage(db, id) {
  if (!isImageId(id)) return null;
  const { rows: [image] } = await db.query("SELECT type, encode(bytes, 'base64') AS data FROM app.email_images WHERE id = $1", [id]);
  return image ? { type: image.type, bytes: Buffer.from(image.data, 'base64') } : null;
}

export async function listImages(db) {
  return (await db.query(`SELECT ${IMAGE} FROM app.email_images WHERE NOT hidden ORDER BY created_at DESC LIMIT 100`)).rows;
}

/** Take a picture out of the library. Emails that use it still show it. */
export async function hideImage(db, id) {
  const { rowCount } = await db.query('UPDATE app.email_images SET hidden = true WHERE id = $1', [String(id)]);
  if (rowCount === 0) throw new EmailError('We couldn’t find that picture.', 404);
}

/* ------------------------------- Saved emails ------------------------------ */

// `stopped` is an email that was cut short while it was going out.
const SAVED = `
  saved.id, saved.email, saved.created_at AS "createdAt", saved.updated_at AS "updatedAt", saved.updated_by AS "updatedBy",
  saved.sent_at AS "sentAt", saved.targeted, saved.sent,
  CASE WHEN saved.status = 'sending' AND NOT ${isBeingSent('saved.id')} THEN 'stopped' ELSE saved.status END AS status,
  (SELECT count(*) FROM ${stillToSend('saved.id')}) AS unsent`;

/** Drafts and sent emails, the latest first. */
export async function listEmails(db) {
  return (await db.query(`SELECT ${SAVED} FROM app.saved_emails AS saved ORDER BY saved.updated_at DESC LIMIT 60`)).rows;
}

/** One saved email, or null. */
export async function readSavedEmail(db, id) {
  return (await db.query(`SELECT ${SAVED} FROM app.saved_emails AS saved WHERE saved.id = $1`, [String(id)])).rows[0] || null;
}

/** Save a draft. A sent email is a record of what went out, so it can't be changed. */
export async function saveDraft(db, { id, email, by }) {
  if (!isEmailId(id)) throw new EmailError('This draft couldn’t be saved.');
  const { rows: [saved] } = await db.query(
    `INSERT INTO app.saved_emails AS held (id, email, updated_by) VALUES ($1, $2::json, $3)
     ON CONFLICT (id) DO UPDATE SET email = excluded.email, updated_by = excluded.updated_by, updated_at = now()
     WHERE held.status = 'draft'
     RETURNING id, updated_at AS "updatedAt"`,
    [id, JSON.stringify(readEmail(email)), by],
  );
  if (!saved) throw new EmailError('This email has already been sent. Start a new one from it to make changes.', 409);
  return saved;
}

export async function deleteDraft(db, admin, id) {
  const { rows: [draft] } = await db.query(
    "DELETE FROM app.saved_emails WHERE id = $1 AND status = 'draft' RETURNING email->>'heading' AS heading", [String(id)],
  );
  if (draft) return recordAction(db, admin, 'Deleted a draft email', draft.heading || 'No headline', { id });
  if (await readSavedEmail(db, id)) throw new EmailError('Sent emails are kept as a record.', 409);
  return undefined;
}

/** Fix an email as it is and mark it as going out. Refuses if that has been done, so a second press does nothing. */
export async function startSending(db, { id, email, by }) {
  if (!isEmailId(id)) throw new EmailError('Save this email before sending it.');
  const { rowCount } = await db.query(
    `INSERT INTO app.saved_emails AS held (id, status, email, updated_by) VALUES ($1, 'sending', $2::json, $3)
     ON CONFLICT (id) DO UPDATE SET
       status = 'sending', email = excluded.email, updated_by = excluded.updated_by, updated_at = now()
     WHERE held.status = 'draft'`,
    [id, JSON.stringify(email), by],
  );
  if (rowCount > 0) return;
  const { status } = await readSavedEmail(db, id);
  throw new EmailError(status === 'sending' ? 'This email is already being sent.' : 'This email has already been sent.', 409);
}

/** Record how sending went. If nobody was sent it, it goes back to being a draft. */
export async function finishSending(db, id) {
  await db.query(`
    UPDATE app.saved_emails AS saved SET
      status = CASE WHEN went > 0 THEN 'sent' ELSE 'draft' END,
      sent_at = CASE WHEN went > 0 THEN coalesce(sent_at, now()) END,
      targeted = CASE WHEN went > 0 THEN people END,
      sent = CASE WHEN went > 0 THEN delivered END,
      updated_at = now()
    FROM (
      SELECT count(*) AS people, count(*) FILTER (WHERE status = 'sent') AS delivered,
        count(*) FILTER (WHERE status IN ('sent', 'sending')) AS went
      FROM app.email_deliveries WHERE mailing = $1
    ) AS totals
    WHERE saved.id = $1
  `, [id]);
}
