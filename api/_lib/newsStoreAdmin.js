import { getAdminDb } from './firebaseAdmin.js';

const COLLECTION = 'news';

/**
 * Server-side fetch of currently active news items, sorted by priority
 * (high first), then most recent. Returns a plain-object list safe to
 * embed in emails.
 */
export async function listActiveNewsAdmin() {
  const db = getAdminDb();
  const snap = await db.collection(COLLECTION).get();
  const items = snap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter(n => n.active === true)
    .map(n => ({
      id: n.id,
      headline: String(n.headline || '').trim(),
      body: String(n.body || '').trim(),
      priority: Number(n.priority || 0),
      createdAtMs: n.createdAt?.toMillis?.() ?? 0,
    }))
    .filter(n => n.headline || n.body);

  items.sort((a, b) => (b.priority - a.priority) || (b.createdAtMs - a.createdAtMs));
  return items;
}
