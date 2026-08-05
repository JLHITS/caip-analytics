import { db } from '../firebase/config';
import { collection, addDoc, getDocs, serverTimestamp, query, orderBy, limit } from 'firebase/firestore';

const COLLECTION = 'surgeryRunnerScores';
const PLAYS_COLLECTION = 'surgeryRunnerPlays';

// Old-school arcade style: short, one-word names only.
export const NAME_MAX_LEN = 10;

/**
 * Sanitise a player name into a single uppercase word (arcade style).
 * Strips whitespace/symbols and clamps to NAME_MAX_LEN characters.
 */
export function cleanName(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, NAME_MAX_LEN);
}

/**
 * Fetch the top scores, highest first.
 */
export async function listTopScores(max = 5) {
  const q = query(collection(db, COLLECTION), orderBy('score', 'desc'), limit(max));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * Submit a new score to the global leaderboard.
 * Returns the saved record (without waiting for it to re-appear in a query).
 */
export async function submitScore({ name, score, days = 0 }) {
  const cleaned = cleanName(name) || 'GP';
  const data = {
    name: cleaned,
    score: Math.max(0, Math.floor(Number(score) || 0)),
    days: Math.max(0, Math.floor(Number(days) || 0)),
    createdAt: serverTimestamp(),
  };
  const ref = await addDoc(collection(db, COLLECTION), data);
  return { id: ref.id, ...data };
}

/**
 * Would the given score make it onto the top-N board?
 * Used to decide whether to prompt the player for their name.
 */
export function isHighScore(score, topScores, max = 5) {
  if (score <= 0) return false;
  if (topScores.length < max) return true;
  return score > (topScores[topScores.length - 1]?.score ?? 0);
}

/**
 * Log a completed game (every play, not just high scores) so the admin
 * dashboard can report on engagement. Append-only and anonymous.
 * Fire-and-forget — never block or break the game on a write failure.
 */
export async function recordPlay({ score, days = 0, hitBy = '', maxCombo = 0, powerHours = 0 }) {
  try {
    await addDoc(collection(db, PLAYS_COLLECTION), {
      score: Math.max(0, Math.floor(Number(score) || 0)),
      days: Math.max(0, Math.floor(Number(days) || 0)),
      hitBy: String(hitBy || '').slice(0, 24),
      maxCombo: Math.max(0, Math.floor(Number(maxCombo) || 0)),
      powerHours: Math.max(0, Math.floor(Number(powerHours) || 0)),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Ignore — analytics must never interrupt play.
  }
}

/**
 * Fetch recent plays for the admin dashboard, newest first.
 */
export async function listRecentPlays(max = 1000) {
  const q = query(collection(db, PLAYS_COLLECTION), orderBy('createdAt', 'desc'), limit(max));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
