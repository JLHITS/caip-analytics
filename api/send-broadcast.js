// POST /api/send-broadcast  Sends an email written in the admin editor. Administrators only.
//
//   { dryRun: true }         how many subscribers would get it
//   { testEmail, email }     one copy to that address, which is not recorded
//   { id, email }            every subscriber. `id` is the saved email, which goes out once
//   { id, resume: true }     the people a sent email did not reach
//
// `email` is what the editor holds: { label, heading, subject, previewText, doc }.

import { requireAdmin } from './_lib/auth/guards.js';
import { recordAction } from './_lib/auditLog.js';
import { EmailError, broadcastEmail, emailProblems, newsIdsIn, readEmail } from './_lib/broadcastEmail.js';
import { getDb } from './_lib/db/client.js';
import { finishSending, readSavedEmail, startSending } from './_lib/emailLibraryStore.js';
import { sendMailing, sendTestCopy, setRecipients } from './_lib/mailings.js';
import { newsByIds } from './_lib/news.js';
import { getAppUrl, sendEmail } from './_lib/sendEmail.js';
import { activeSubscribers } from './_lib/subscriptionStore.js';

const NEWS_DELETED = 'The news in this email has been deleted, so it can’t be sent to anyone else.';

/** News is read from the database, not the request, so an email can only carry the published wording. */
const newsIn = async (db, { doc }) => new Map((await newsByIds(db, newsIdsIn(doc))).map((item) => [item.id, item]));

/** The email as it will go out. Refused if it is not finished. */
async function finished(db, value) {
  const email = readEmail(value);
  const news = await newsIn(db, email);
  const problem = emailProblems(email, { news }).find(({ level }) => level === 'error');
  if (problem) throw new EmailError(problem.text);
  return { email, news };
}

async function sendTest({ db, body, send }) {
  const { email, news } = await finished(db, body.email);
  const sent = await sendTestCopy(body.testEmail, (to) => broadcastEmail({
    email, news, appUrl: getAppUrl(), to, unsubscribeToken: 'test-unsubscribe-token',
  }), send);
  return { test: true, email: sent.to, subject: sent.subject };
}

/** Send a saved email that has been marked as going out, and record how it went. */
async function deliver({ db, admin, id, email, news, recipients, sending }) {
  const appUrl = getAppUrl();
  try {
    if (recipients) await setRecipients(db, id, recipients);
    const result = await sendMailing(db, {
      mailing: id,
      type: email.label === 'news' ? 'news-digest' : 'custom-update',
      by: admin.email,
      detail: { heading: email.heading, subject: email.subject, newsIds: [...news.keys()] },
      write: (person) => broadcastEmail({ email, news, appUrl, to: person.email, unsubscribeToken: person.unsubscribeToken }),
    }, sending);
    await recordAction(db, admin, 'Emailed subscribers', email.heading, { id, sent: result.sent, failed: result.failed });
    return result;
  } finally {
    await finishSending(db, id).catch((error) => console.error('How sending an email went could not be recorded:', error));
  }
}

async function sendToEveryone({ db, admin, body: { id, email: value }, sending }) {
  const { email, news } = await finished(db, value);
  const people = await activeSubscribers(db);
  if (people.length === 0) throw new EmailError('There are no verified subscribers to send this to.');
  await startSending(db, { id, email, by: admin.email });
  return deliver({ db, admin, id, email, news, recipients: people.map((person) => person.id), sending });
}

async function resume({ db, admin, body: { id }, sending }) {
  const saved = await readSavedEmail(db, id);
  if (!saved || saved.status === 'draft') throw new EmailError('We couldn’t find that email.', 404);
  if (saved.status === 'sending') throw new EmailError('This email is already being sent.', 409);
  if (saved.unsent === 0) throw new EmailError('There is nobody left to send this email to.', 409);
  const news = await newsIn(db, saved.email);
  if (newsIdsIn(saved.email.doc).some((newsId) => !news.has(newsId))) throw new EmailError(NEWS_DELETED, 409);
  return deliver({ db, admin, id, email: saved.email, news, sending });
}

function jobFor({ dryRun, testEmail, resume: carryOn }) {
  if (dryRun) return async ({ db }) => ({ dryRun: true, targeted: (await activeSubscribers(db)).length });
  if (testEmail) return sendTest;
  return carryOn ? resume : sendToEveryone;
}

/** `sending` changes how `sendMailing` sends, for tests. */
export function createSendBroadcastHandler({ send = sendEmail, ...sending } = {}) {
  return async function handler(req, res) {
    const admin = await requireAdmin(req, res);
    if (!admin) return undefined;
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    const body = req.body || {};
    try {
      return res.status(200).json(await jobFor(body)({ db: getDb(), admin, body, send, sending }));
    } catch (error) {
      if (error instanceof EmailError) return res.status(error.status).json({ error: error.message });
      console.error('An email to subscribers failed:', error);
      return res.status(500).json({ error: 'Something went wrong, so this email may not have been sent.' });
    }
  };
}

export default createSendBroadcastHandler();
