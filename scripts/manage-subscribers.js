/**
 * Maintenance script for the emailSubscriptions collection.
 *
 * Usage:
 *   node scripts/manage-subscribers.js diagnose
 *   node scripts/manage-subscribers.js approve-pending            (dry run)
 *   node scripts/manage-subscribers.js approve-pending --apply    (writes)
 *
 * Credentials: uses FIREBASE_SERVICE_ACCOUNT (JSON or base64) if set, otherwise
 * falls back to the local gitignored service-account JSON in the repo root.
 */
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const SUBS = 'emailSubscriptions';

function loadServiceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (raw) {
    const json = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    return JSON.parse(json);
  }
  const file = readdirSync(ROOT).find(f => /firebase-adminsdk.*\.json$/i.test(f));
  if (!file) throw new Error('No FIREBASE_SERVICE_ACCOUNT env var and no service-account JSON found in repo root.');
  return JSON.parse(readFileSync(join(ROOT, file), 'utf8'));
}

function getDb() {
  if (getApps().length === 0) initializeApp({ credential: cert(loadServiceAccount()) });
  return getFirestore();
}

function odsOf(s) {
  if (s.odsCode) return String(s.odsCode).toUpperCase();
  if (Array.isArray(s.practices) && s.practices.length) return String(s.practices[0]).toUpperCase();
  return null;
}

// A pending (never-confirmed) subscription: not verified and never unsubscribed.
function isPending(s) {
  return s.verified !== true && !s.unsubscribedAt;
}

async function loadAll(db) {
  const snap = await db.collection(SUBS).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function diagnose(db) {
  const all = await loadAll(db);
  const verified = all.filter(s => s.verified === true);
  const pending = all.filter(isPending);
  const unsubscribed = all.filter(s => s.verified !== true && s.unsubscribedAt);

  const verifiedOdsOnly = verified.filter(s => {
    const ods = odsOf(s);
    const name = String(s.practiceName || '').trim();
    return !name || name.toUpperCase() === (ods || '').toUpperCase();
  });

  console.log('--- emailSubscriptions diagnosis ---');
  console.log('total docs           :', all.length);
  console.log('verified (confirmed) :', verified.length);
  console.log('pending (to approve) :', pending.length);
  console.log('unsubscribed         :', unsubscribed.length);
  console.log('');
  console.log('verified subs whose stored name is missing or == ODS code (would show ODS in email):', verifiedOdsOnly.length);
  if (verifiedOdsOnly.length) {
    console.log('  sample:', verifiedOdsOnly.slice(0, 10).map(s => `${s.email} [${odsOf(s)}] name=${JSON.stringify(s.practiceName || null)}`));
  }
  if (pending.length) {
    console.log('');
    console.log('pending sample:', pending.slice(0, 10).map(s => `${s.email} [${odsOf(s) || 'no-ods'}]`));
  }
}

async function approvePending(db, apply) {
  const all = await loadAll(db);
  const pending = all.filter(isPending);

  console.log(`Found ${pending.length} pending subscription(s) to confirm.`);
  pending.forEach(s => console.log(`  - ${s.email} [${odsOf(s) || 'no-ods'}]`));

  if (!apply) {
    console.log('\nDRY RUN — no changes written. Re-run with --apply to confirm these.');
    return;
  }
  if (pending.length === 0) return;

  let done = 0;
  // Firestore batches are capped at 500 ops.
  for (let i = 0; i < pending.length; i += 400) {
    const batch = db.batch();
    for (const s of pending.slice(i, i + 400)) {
      batch.update(db.collection(SUBS).doc(s.id), {
        verified: true,
        verifiedAt: s.verifiedAt || FieldValue.serverTimestamp(),
        verificationToken: FieldValue.delete(),
        approvedViaBackfill: true,
      });
      done++;
    }
    await batch.commit();
  }
  console.log(`\nConfirmed ${done} subscription(s).`);
}

async function main() {
  const [cmd] = process.argv.slice(2);
  const apply = process.argv.includes('--apply');
  const db = getDb();

  if (cmd === 'diagnose') return diagnose(db);
  if (cmd === 'approve-pending') return approvePending(db, apply);

  console.log('Usage: node scripts/manage-subscribers.js <diagnose|approve-pending> [--apply]');
  process.exit(1);
}

main().then(() => process.exit(0)).catch(err => {
  console.error('ERROR:', err.message);
  process.exit(1);
});
