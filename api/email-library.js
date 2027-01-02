// Pictures and saved emails for the admin email editor. Administrators only.
//
//   GET  ?view=images                                pictures already uploaded
//   GET  ?view=emails                                drafts and sent emails
//   POST { action: 'upload-image', data, name }      data is base64
//   POST { action: 'hide-image', id }                take a picture out of the library
//   POST { action: 'save-draft', id, email }
//   POST { action: 'delete-draft', id }

import { requireAdmin } from './_lib/auth/guards.js';
import { EmailError } from './_lib/broadcastEmail.js';
import { getDb } from './_lib/db/client.js';
import { deleteDraft, hideImage, listEmails, listImages, saveDraft, saveImage } from './_lib/emailLibraryStore.js';

const VIEWS = {
  images: async (db) => ({ images: await listImages(db) }),
  emails: async (db) => ({ emails: await listEmails(db) }),
};

const ACTIONS = {
  'upload-image': async (db, admin, { data, name }) => ({ image: await saveImage(db, { data, name, by: admin.email }) }),
  'hide-image': async (db, admin, { id }) => { await hideImage(db, id); return { ok: true }; },
  'save-draft': (db, admin, { id, email }) => saveDraft(db, { id, email, by: admin.email }),
  'delete-draft': async (db, admin, { id }) => { await deleteDraft(db, admin, id); return { ok: true }; },
};

export default async function handler(req, res) {
  const admin = await requireAdmin(req, res);
  if (!admin) return undefined;
  try {
    if (req.method === 'GET') {
      const { view } = req.query;
      if (!Object.hasOwn(VIEWS, view)) return res.status(400).json({ error: 'Ask for images or emails.' });
      return res.status(200).json(await VIEWS[view](getDb()));
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    const { action, ...details } = req.body || {};
    if (!Object.hasOwn(ACTIONS, action)) return res.status(400).json({ error: 'Unknown request.' });
    return res.status(200).json(await ACTIONS[action](getDb(), admin, details));
  } catch (error) {
    if (error instanceof EmailError) return res.status(error.status).json({ error: error.message });
    console.error('Email library request failed:', error);
    return res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }
}
