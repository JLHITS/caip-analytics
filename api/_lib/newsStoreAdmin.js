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

/**
 * Server-side fetch of specific news items by id, in the same sort order as
 * listActiveNewsAdmin. Unlike that function this ignores the `active` flag —
 * the admin has explicitly chosen these items, and an item can legitimately be
 * emailed at the moment it is published or after it has been retired from the
 * on-site noticeboard. Missing ids are skipped silently.
 */
export async function listNewsByIdsAdmin(ids = []) {
  const wanted = [...new Set(ids.map(id => String(id || '').trim()).filter(Boolean))];
  if (wanted.length === 0) return [];

  const db = getAdminDb();
  const snaps = await db.getAll(...wanted.map(id => db.collection(COLLECTION).doc(id)));

  const items = snaps
    .filter(snap => snap.exists)
    .map(snap => {
      const n = snap.data();
      return {
        id: snap.id,
        headline: String(n.headline || '').trim(),
        body: String(n.body || '').trim(),
        priority: Number(n.priority || 0),
        createdAtMs: n.createdAt?.toMillis?.() ?? 0,
      };
    })
    .filter(n => n.headline || n.body);

  items.sort((a, b) => (b.priority - a.priority) || (b.createdAtMs - a.createdAtMs));
  return items;
}
