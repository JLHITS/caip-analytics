// Looks at the list of people who get CAIP's updates and news, and puts it right.
//
//   node scripts/manage-subscribers.js diagnose
//   node scripts/manage-subscribers.js approve-pending           who it would confirm
//   node scripts/manage-subscribers.js approve-pending --apply   confirm them
//   node scripts/manage-subscribers.js reactivate-unsubscribed           who it would bring back
//   node scripts/manage-subscribers.js reactivate-unsubscribed --apply   bring them back
//
// It works on the database in DATABASE_URL. Bringing people back is for when they
// were unsubscribed by accident, as when link scanners opened the links in emails.
// Their practice was forgotten when they left, so they get the national version.

import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { recordAction } from '../api/_lib/auditLog.js';
import { databaseUrl } from '../api/_lib/db/client.js';
import { subscriberTotals } from '../api/_lib/subscriptionStore.js';
import { openDatabase } from './lib/localDatabase.js';

const SAMPLE = 10;

const described = ({ email, ods_code: odsCode, unsubscribed_at: left }) => (
  `  - ${email} [${odsCode || 'no practice'}]${left ? ` unsubscribed on ${left.toISOString().slice(0, 10)}` : ''}`
);

export async function diagnose(db, log = console.log) {
  const { verified, pending, unsubscribed } = await subscriberTotals(db);
  const { rows: unnamed } = await db.query(`
    SELECT email, ods_code FROM app.email_subscribers
    WHERE status = 'active' AND upper(coalesce(practice_name, ods_code)) = ods_code ORDER BY email
  `);
  const { rows: waiting } = await db.query("SELECT email, ods_code FROM app.email_subscribers WHERE status = 'pending' ORDER BY email");
  log(`${verified + pending + unsubscribed} people: ${verified} confirmed, ${pending} waiting to confirm, ${unsubscribed} unsubscribed.`);
  for (const [people, heading] of [
    [unnamed, 'confirmed with a practice code but no practice name, which is looked up when an email is sent'],
    [waiting, 'waiting to confirm'],
  ]) {
    log(`\n${people.length} ${heading}${people.length > SAMPLE ? `. The first ${SAMPLE}` : ''}:`);
    people.slice(0, SAMPLE).forEach((person) => log(described(person)));
  }
}

const CHANGES = {
  'approve-pending': { from: 'pending', who: 'waiting to confirm', done: 'Confirmed subscribers who were waiting' },
  'reactivate-unsubscribed': { from: 'unsubscribed', who: 'unsubscribed', done: 'Brought back people who had unsubscribed' },
};

/** Make everyone who is waiting, or who has left, a confirmed subscriber. Without `apply` it only lists them. */
export async function confirmEveryone(db, command, { apply = false, log = console.log } = {}) {
  const { from, who, done } = CHANGES[command];
  const { rows: people } = await db.query(
    'SELECT email, ods_code, unsubscribed_at FROM app.email_subscribers WHERE status = $1 ORDER BY email', [from],
  );
  log(`${people.length} ${who}:`);
  people.forEach((person) => log(described(person)));
  if (!apply) {
    log('\nNothing has been changed. Run this again with --apply to confirm them.');
    return;
  }
  const { rowCount } = await db.query(`
    UPDATE app.email_subscribers
    SET status = 'active', verified_at = coalesce(verified_at, now()), verification_token = NULL, updated_at = now()
    WHERE status = $1
  `, [from]);
  await recordAction(db, null, done, `${rowCount} ${rowCount === 1 ? 'person' : 'people'}`);
  log(`\n${rowCount} confirmed.`);
}

async function main() {
  const [command] = process.argv.slice(2);
  if (command !== 'diagnose' && !Object.hasOwn(CHANGES, command)) {
    throw new Error(`Choose what to do: ${['diagnose', ...Object.keys(CHANGES)].join(', ')}.`);
  }
  if (!databaseUrl()) throw new Error('Set DATABASE_URL first.');
  const db = await openDatabase(databaseUrl());
  try {
    await (command === 'diagnose' ? diagnose(db) : confirmEveryone(db, command, { apply: process.argv.includes('--apply') }));
  } finally {
    await db.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
