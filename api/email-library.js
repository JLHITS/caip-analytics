import { requireAdmin } from './_lib/requireAdmin.js';
import { createEmailLibrary } from './_lib/emailLibraryStore.js';

// Pictures and saved emails for the admin email editor. Administrators only.
//
//   GET  ?view=images                                pictures already uploaded
//   GET  ?view=emails                                drafts and sent emails
//   POST { action: 'upload-image', data, name }      data is base64
//   POST { action: 'hide-image', id }                take a picture out of the library
//   POST { action: 'save-draft', id, email }
//   POST { action: 'delete-draft', id }

export function createEmailLibraryHandler({ authenticate = requireAdmin, library = createEmailLibrary(), logger = console } = {}) {
  return async function handler(req, res) {
    const admin = await authenticate(req, res);
    if (!admin) return undefined;
    res.setHeader('Cache-Control', 'private, no-store');
    const by = admin.email || admin.uid;

    try {
      if (req.method === 'GET') {
        if (req.query?.view === 'images') return res.status(200).json({ images: await library.listImages() });
        if (req.query?.view === 'emails') return res.status(200).json({ emails: await library.listEmails() });
        return res.status(400).json({ error: 'view must be images or emails.' });
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Method not allowed.' });
      }
      const { action, id, ...body } = req.body || {};
      switch (action) {
        case 'upload-image':
          return res.status(200).json({ image: await library.saveImage({ data: body.data, name: body.name, by }) });
        case 'hide-image':
          await library.hideImage(id);
          return res.status(200).json({ ok: true });
        case 'save-draft':
          return res.status(200).json(await library.saveDraft({ id, email: body.email, by }));
        case 'delete-draft':
          await library.deleteDraft(id);
          return res.status(200).json({ ok: true });
        default:
          return res.status(400).json({ error: 'Unknown action.' });
      }
    } catch (error) {
      if (error.expose) return res.status(error.status).json({ error: error.message });
      logger.error('email-library error', error);
      return res.status(500).json({ error: 'Something went wrong. Try again.' });
    }
  };
}

export default createEmailLibraryHandler();
