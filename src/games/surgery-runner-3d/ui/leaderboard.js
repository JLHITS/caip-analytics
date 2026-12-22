import { addDoc, collection, getDocsFromServer, limit, orderBy, query, serverTimestamp } from 'firebase/firestore';
import { db } from '../../../firebase/config';
import { cleanName } from '../../../utils/gameLeaderboard';

// Kept apart from the classic game: the two scores do not mean the same thing.
const COLLECTION = 'surgeryRunner3dScores';

/** Firestore can wait a long time for a lost connection, so give up for it. */
export const within = (ms, promise) => {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};

/** Career scores only go up, so show each name once, at its best. */
export function bestPerName(rows, max = 10) {
  const best = new Map();
  rows.forEach((r) => {
    if (!best.has(r.name) || best.get(r.name).score < r.score) best.set(r.name, r);
  });
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, max);
}

export async function topScores(max = 10) {
  // Not getDocs: offline that reads an empty cache, and the board would look bare.
  const snap = await within(7000, getDocsFromServer(query(collection(db, COLLECTION), orderBy('score', 'desc'), limit(100))));
  return bestPerName(
    snap.docs.map((d) => ({ id: d.id, ...d.data() })),
    max,
  );
}

export async function submitScore({ name, score, levels }) {
  const row = { name: cleanName(name) || 'GP', score: Math.max(0, Math.floor(score)), levels: Math.max(0, Math.floor(levels)) };
  await within(9000, addDoc(collection(db, COLLECTION), { ...row, createdAt: serverTimestamp() }));
  return row;
}
