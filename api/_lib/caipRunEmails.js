// Emails that carry a practice's monthly analysis to the people who follow it,
// and the summary an administrator gets when a run is finished.

import { PROMPT_VERSION } from '../../src/constants/caipAnalysisVersion.js';
import { previousMonthLabel } from '../../src/utils/caipAnalysisHistory.js';
import { compareAnalysisEvidence } from '../../src/utils/nationalAnalysisPresentation.js';
import { analysisEmail } from './analysisEmail.js';
import { archivedAnalysis, savedAnalysis } from './caipAnalyses.js';
import { isPcnEntityCode } from './caipNationalData.js';
import {
  claimEmail,
  claimSummary,
  completeJob,
  emailFailed,
  emailSent,
  jobsInFull,
  jobsWithStatus,
  moveJob,
  runsInFull,
  subscribersWaiting,
  summaryNotSent,
} from './caipRunStore.js';
import { runSummaryEmail, scheduleUnsubscribeUrl } from './caipScheduleEmails.js';
import { activeNews } from './news.js';

const DEFAULT_SUMMARY_RECIPIENT = 'jason.gomez@nhs.net';
const NEWS_ITEMS = 3;
const CHANGES = 6;
const SENDS_IN_A_ROW = 3;

const sleep = (milliseconds) => new Promise((resolve) => { setTimeout(resolve, milliseconds); });

// A provider that answered "not now" has not sent the email. If one gave no answer
// it may have gone, so it is not sent again.
const canTryAgain = (error) => (
  error.retryable !== false && (error.providerErrors || [error]).every(({ status }) => status)
);

export function createAnalysisMailer({ env, send, appUrl, gapMs = 250 }) {
  async function deliver(message) {
    for (let sends = 1; ; sends += 1) {
      try {
        return await send(message);
      } catch (error) {
        if (!canTryAgain(error) || sends === SENDS_IN_A_ROW) throw error;
        await sleep(error.retryAfterMs || 1000 * 2 ** (sends - 1));
      }
    }
  }

  /** How the figures have moved since last month, if last month's analysis was kept. */
  async function changesSince(db, analysis) {
    const month = previousMonthLabel(analysis.month);
    const previous = await archivedAnalysis(db, analysis.odsCode, month);
    const rows = previous?.evidence.length ? compareAnalysisEvidence(previous.evidence, analysis.evidence) : [];
    return rows.length ? { month, rows: rows.slice(0, CHANGES) } : null;
  }

  function messageFor(analysis, subscriber, { changes, newsItems }) {
    const unsubscribeUrl = scheduleUnsubscribeUrl(appUrl, subscriber.unsubscribeToken);
    return {
      to: subscriber.email,
      ...analysisEmail({
        appUrl,
        recipient: subscriber.email,
        practiceName: analysis.practiceName,
        odsCode: analysis.odsCode,
        entityType: isPcnEntityCode(analysis.odsCode) ? 'pcn' : 'practice',
        month: analysis.month,
        generatedAt: analysis.generatedAt,
        text: analysis.analysis,
        evidence: analysis.evidence,
        isStale: analysis.promptVersion !== PROMPT_VERSION,
        subscription: { unsubscribeUrl },
        changes,
        newsItems,
      }),
      headers: {
        'List-Unsubscribe': `<${unsubscribeUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      },
    };
  }

  /**
   * Email an analysis to subscribers, leaving out anyone who has had this edition.
   * Each email is claimed before it goes, so nobody is ever sent it twice.
   * Returns how many were sent.
   */
  async function emailAnalysis(db, analysis, subscribers, { edition, runId = null, newsItems }) {
    if (subscribers.length === 0) return 0;
    const changes = await changesSince(db, analysis);
    let sent = 0;
    for (const subscriber of subscribers) {
      const email = { subscriptionId: subscriber.id, edition, runId };
      if (!(await claimEmail(db, email))) continue;
      try {
        await deliver(messageFor(analysis, subscriber, { changes, newsItems }));
      } catch (error) {
        await emailFailed(db, email, { error: String(error.message).slice(0, 300), final: !canTryAgain(error) });
        // A provider's own words can include the address, so they stay out of the log.
        console.error(`An email of the ${analysis.odsCode} analysis was not sent: ${error.status ? `the provider answered ${error.status}` : error.name}`);
        continue;
      }
      await emailSent(db, email);
      sent += 1;
      await sleep(gapMs);
    }
    return sent;
  }

  /** The news that goes under the analysis. The email is worth sending without it. */
  const newsForEmails = (db) => activeNews(db).then((news) => news.slice(0, NEWS_ITEMS), (error) => {
    console.error('The news could not be added to the monthly emails:', error);
    return [];
  });

  async function emailJob(db, run, job, { progress, newsItems }) {
    const analysis = await savedAnalysis(db, job.odsCode);
    if (analysis?.month !== run.month) {
      await moveJob(db, job, { status: 'failed', error: 'The saved analysis was removed before it could be emailed.' });
      progress.failed += 1;
      return;
    }
    const waiting = await subscribersWaiting(db, job.odsCode, run.edition);
    progress.emailed += await emailAnalysis(db, analysis, waiting, { edition: run.edition, runId: run.id, newsItems });
    await completeJob(db, job, run.edition);
  }

  /** Email the finished analyses of a run. */
  async function emailFinished(db, run, { deadline, progress }) {
    const jobs = await jobsWithStatus(db, run.id, 'notifying');
    if (jobs.length === 0) return;
    const newsItems = await newsForEmails(db);
    for (const job of jobs) {
      if (deadline - Date.now() < 15_000) return;
      await emailJob(db, run, job, { progress, newsItems }).catch((error) => {
        console.error(`The monthly analysis of ${job.odsCode} could not be emailed:`, error);
      });
    }
  }

  /** Tell the administrator how a run went. This happens once. */
  async function emailSummary(db, runId) {
    if (!(await claimSummary(db, runId))) return;
    const [[run], jobs] = await Promise.all([runsInFull(db, { id: runId }), jobsInFull(db, runId)]);
    try {
      await deliver({
        to: env.CAIP_SCHEDULE_ALERT_EMAIL || DEFAULT_SUMMARY_RECIPIENT,
        ...runSummaryEmail({ appUrl, run, jobs }),
      });
    } catch (error) {
      console.error('The summary of a monthly run was not sent:', error);
      await summaryNotSent(db, runId);
    }
  }

  return { emailAnalysis, emailFinished, emailSummary, newsForEmails };
}
