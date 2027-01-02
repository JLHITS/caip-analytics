// /api/admin/data-notes  NHS England's notes about the national figures.
//   GET     every note, with the months and online consultation suppliers to choose from
//   POST    { note } adds a note, or changes it if it has an id
//   DELETE  { id }

import { requireAdmin } from '../_lib/auth/guards.js';
import { getDb } from '../_lib/db/client.js';
import { DataNoteError, deleteDataNote, listDataNotes, saveDataNote } from '../_lib/national/notes.js';
import { refreshDataNotes } from '../_lib/national/published.js';

async function choices(db) {
  const { rows: months } = await db.query(
    "SELECT DISTINCT to_char(month, 'YYYY-MM') AS id FROM national.dataset_months WHERE dataset <> 'population' ORDER BY id DESC",
  );
  const { rows: suppliers } = await db.query(`
    SELECT DISTINCT unnest(suppliers) AS name FROM national.online_consultations
    WHERE month = (SELECT max(month) FROM national.online_consultations) ORDER BY name
  `);
  return { months: months.map(({ id }) => id), suppliers: suppliers.map(({ name }) => name) };
}

export default async function handler(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  const db = getDb();
  try {
    if (req.method === 'GET') {
      const [notes, { months, suppliers }] = await Promise.all([listDataNotes(db), choices(db)]);
      return res.status(200).json({ notes, months, suppliers });
    }
    if (req.method === 'POST') {
      const note = await saveDataNote(db, admin, req.body?.note);
      await refreshDataNotes();
      return res.status(200).json({ note });
    }
    if (req.method === 'DELETE') {
      await deleteDataNote(db, admin, req.body?.id);
      await refreshDataNotes();
      return res.status(200).json({ deleted: true });
    }
    res.setHeader('Allow', 'GET, POST, DELETE');
    return res.status(405).json({ error: 'That request is not supported.' });
  } catch (error) {
    if (error instanceof DataNoteError) return res.status(400).json({ error: error.message });
    console.error('Data notes request failed:', error);
    return res.status(500).json({ error: 'The data notes could not be read or saved. Please try again.' });
  }
}
