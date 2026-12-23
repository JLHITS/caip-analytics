import { addDoc, collection, getDocsFromServer, limit, orderBy, query, serverTimestamp } from 'firebase/firestore';
import { db } from '../../../firebase/config';

const COLLECTION = 'surgeryRunner3dPlays';

/** Fire and forget: counting plays must never interrupt one. */
export async function recordPlay(record) {
  try {
    await addDoc(collection(db, COLLECTION), { ...record, createdAt: serverTimestamp() });
  } catch {
    /* the play simply goes uncounted */
  }
}

/** Newest first. Only administrators may read these. */
export async function listRecentPlays(max = 2000) {
  const snap = await getDocsFromServer(query(collection(db, COLLECTION), orderBy('createdAt', 'desc'), limit(max)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
