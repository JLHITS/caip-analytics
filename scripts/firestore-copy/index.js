// What is copied out of Firestore, and where each collection goes.
//
// The copy runs more than once: to try it, and again just before the site starts
// using the database. It may even run after that, to pick up a last change made
// on the old version. So a `save` must leave the same result however often it runs,
// and must never undo something newer:
//
//   - a document that can change replaces its row only if it is newer;
//   - a counter keeps whichever number is larger;
//   - a document that never changes is inserted once (ON CONFLICT DO NOTHING).
//
// Each entry is:
//
//   {
//     collection: 'news',       or `group: 'jobs'` for a subcollection of that name
//     grows: 'createdAt',       only if documents are added but never changed, and
//                               every one has this timestamp
//     held: 'app.news',         a table, or part of a query after FROM, that ends up
//                               with one row for each document
//     save: async (db, documents) => …
//   }
//
// `documents` is up to 400 of `{ id, path, data }`, with timestamps as Dates.
// `save` returns how many it left out because they could not be used, if any. It
// must not print anything from a document: the output is kept in the build log.

import { ANALYSIS_COLLECTIONS } from './analyses.js';
import { newsAndEmail } from './newsAndEmail.js';
import { practiceInspector } from './practiceInspector.js';
import { retired } from './retired.js';
import { usageSharingGames } from './usageSharingGames.js';

export const COLLECTIONS = [
  ...ANALYSIS_COLLECTIONS,
  // Invitation codes from the trial of CAIP Analysis, and the first telephony counter.
  retired('beta-access-codes'),
  retired('telephonyStats'),
  ...usageSharingGames,
  ...newsAndEmail,
  ...practiceInspector,
];
