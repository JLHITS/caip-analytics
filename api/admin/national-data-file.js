// /api/admin/national-data-file  A data file an administrator is adding by hand.
//   POST ?upload=<id>&part=<n>   one part of the file, as raw bytes
//   POST { upload, parts, fileName, dataset?, replace? }   join the parts and import it
//
// The files are larger than one request may be, so the browser sends them in
// parts, compressed first if they are text.

import { Buffer } from 'node:buffer';
import { isoMonthToLabel } from '../../src/data/appointmentTrendSchema.js';
import { recordAction } from '../_lib/auditLog.js';
import { requireAdmin } from '../_lib/auth/guards.js';
import { getDb } from '../_lib/db/client.js';
import { gunzip, isGzip } from '../_lib/releases/archive.js';
import { datasetName, releaseDataset } from '../_lib/releases/datasets.js';
import { RunError, addDataFile, readRun } from '../_lib/releases/runs.js';
import { wakeScheduledCheck } from '../_lib/releases/watch.js';

const MOST_PARTS = 15;
const isId = (value) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);

async function savePart(db, { upload, part }, content) {
  if (!isId(upload) || !/^\d{1,2}$/.test(part) || Number(part) >= MOST_PARTS || !Buffer.isBuffer(content)) {
    throw new RunError('That part of the file did not arrive properly. Please try again.');
  }
  await db.query(
    `INSERT INTO national.upload_parts (upload_id, part, content) VALUES ($1, $2, decode($3, 'base64'))
     ON CONFLICT (upload_id, part) DO UPDATE SET content = excluded.content, created_at = now()`,
    [upload, Number(part), content.toString('base64')],
  );
}

async function joinParts(db, upload, parts) {
  const found = await Promise.all(Array.from({ length: parts }, async (_, part) => {
    const { rows: [row] } = await db.query(
      "SELECT encode(content, 'base64') AS content FROM national.upload_parts WHERE upload_id = $1 AND part = $2", [upload, part],
    );
    if (!row) throw new RunError('Part of the file is missing. Please add it again.');
    return Buffer.from(row.content, 'base64');
  }));
  const content = Buffer.concat(found);
  return isGzip(content) ? gunzip(content) : content;
}

async function addFile(db, { upload, parts, fileName, dataset, replace }, admin) {
  if (!isId(upload) || !Number.isInteger(parts) || parts < 1 || parts > MOST_PARTS || !fileName || (dataset && !releaseDataset(dataset))) {
    throw new RunError('The file did not arrive properly. Please add it again.');
  }
  const added = await addDataFile(db, {
    dataset: dataset || null,
    fileName: String(fileName).slice(0, 200),
    content: await joinParts(db, upload, parts),
    addedBy: admin.email,
    replace: replace === true,
  });
  await db.query('DELETE FROM national.upload_parts WHERE upload_id = $1', [upload]);
  await recordAction(db, admin, 'Added a national data file', `${datasetName(added.dataset)}, ${isoMonthToLabel(added.month)}`, { fileName });
  return { ...added, run: await readRun(db, added.runId) };
}

export default async function handler(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'That request is not supported.' });
  }
  const db = getDb();
  try {
    if (req.query.part !== undefined) {
      await savePart(db, req.query, req.body);
      return res.status(200).json({ saved: true });
    }
    const result = await addFile(db, req.body || {}, admin);
    await wakeScheduledCheck();
    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof RunError) {
      const { message, status } = error;
      return res.status(status).json({ error: message, canReplace: status === 409, needsDataset: status === 422 });
    }
    console.error('A data file could not be added:', error);
    return res.status(500).json({ error: `The file could not be added. ${error.message}` });
  }
}
