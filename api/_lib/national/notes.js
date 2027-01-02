// What NHS England says about a month's figures. Administrators add the notes in
// the portal and the dashboards show them beside the figures they affect.

import { isoMonthToLabel } from '../../../src/data/appointmentTrendSchema.js';
import { recordAction } from '../auditLog.js';
import { DASHBOARD_DATASETS } from './records.js';

export class DataNoteError extends Error {}

const COLUMNS = 'id, months, datasets, title, summary, detail, affected_systems, new_systems';

const fromRow = (row) => ({
  id: row.id,
  months: row.months,
  datasets: row.datasets,
  title: row.title,
  summary: row.summary,
  detail: row.detail || '',
  affectedSystems: row.affected_systems,
  newSystems: row.new_systems,
});

/** Every note, in the order NHS England published them. */
export async function listDataNotes(db) {
  const { rows } = await db.query(`
    SELECT ${COLUMNS} FROM national.data_notes
    ORDER BY (SELECT max(month) FROM unnest(months) AS month), id
  `);
  return rows.map(fromRow);
}

/** The notes as the dashboards use them, with months in words. */
export const publicNotes = (notes) => notes.map((note) => ({ ...note, months: note.months.map(isoMonthToLabel) }));

const text = (value, name, longest, { optional = false } = {}) => {
  const trimmed = String(value ?? '').trim();
  if (!trimmed && !optional) throw new DataNoteError(`Enter the ${name}.`);
  if (trimmed.length > longest) throw new DataNoteError(`The ${name} can be up to ${longest.toLocaleString('en-GB')} characters.`);
  return trimmed || null;
};

const list = (value, accepts, problem) => {
  const items = [...new Set(Array.isArray(value) ? value.map(String) : [])];
  if (!items.every(accepts)) throw new DataNoteError(problem);
  return items;
};

const isMonth = (value) => /^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
const isSystem = (value) => /^[a-z0-9-]{1,80}$/.test(value);

function checked(note) {
  const months = list(note?.months, isMonth, 'Choose months from the list.').sort();
  if (months.length === 0 || months.length > 24) throw new DataNoteError('Choose the month or months the note is about.');
  const datasets = list(note.datasets, (value) => DASHBOARD_DATASETS.includes(value), 'Choose datasets from the list.');
  if (datasets.length === 0) throw new DataNoteError('Choose at least one dataset the note affects.');
  return [
    months,
    DASHBOARD_DATASETS.filter((dataset) => datasets.includes(dataset)),
    text(note.title, 'title', 120),
    text(note.summary, 'summary', 1000),
    text(note.detail, 'longer explanation', 3000, { optional: true }),
    list(note.affectedSystems, isSystem, 'Choose systems from the list.'),
    list(note.newSystems, isSystem, 'Choose systems from the list.'),
  ];
}

/** Add a note, or change the one with this `id`. */
export async function saveDataNote(db, admin, note) {
  const values = [...checked(note), admin.email];
  const { rows: [row] } = note.id
    ? await db.query(
      `UPDATE national.data_notes SET
         months = $1, datasets = $2, title = $3, summary = $4, detail = $5,
         affected_systems = $6, new_systems = $7, updated_by = $8, updated_at = now()
       WHERE id = $9 RETURNING ${COLUMNS}`,
      [...values, Number(note.id) || 0],
    )
    : await db.query(
      `INSERT INTO national.data_notes
         (months, datasets, title, summary, detail, affected_systems, new_systems, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${COLUMNS}`,
      values,
    );
  if (!row) throw new DataNoteError('That note has been deleted.');
  await recordAction(db, admin, note.id ? 'Changed a data note' : 'Added a data note', row.title, { months: row.months });
  return fromRow(row);
}

export async function deleteDataNote(db, admin, id) {
  const { rows: [row] } = await db.query(
    'DELETE FROM national.data_notes WHERE id = $1 RETURNING title, months',
    [Number(id) || 0],
  );
  if (!row) throw new DataNoteError('That note has already been deleted.');
  await recordAction(db, admin, 'Deleted a data note', row.title, { months: row.months });
}
