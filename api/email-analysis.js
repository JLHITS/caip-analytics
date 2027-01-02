// Emails the saved analysis of a practice or PCN to an NHS inbox.
//
//   POST /api/email-analysis { to, odsCode }

import { PROMPT_VERSION } from '../src/constants/caipAnalysisVersion.js';
import { analysisEmail } from './_lib/analysisEmail.js';
import { isFromThisSite } from './_lib/auth/guards.js';
import { ENTITY_CODE_PATTERN, savedAnalysis } from './_lib/caipAnalyses.js';
import { fillInEvidence } from './_lib/caipAnalysisEvidence.js';
import { isPcnEntityCode } from './_lib/caipNationalData.js';
import { getDb } from './_lib/db/client.js';
import { NHS_NET_OR_UK_EMAIL_ERROR, isNhsNetOrUkEmail } from './_lib/nhsEmail.js';
import { countUse, visitorKey } from './_lib/rateLimits.js';
import { getAppUrl, isEmailConfigured, sendEmail } from './_lib/sendEmail.js';
import { keyedHash } from './_lib/serverSecret.js';

const HOUR = 60 * 60;

// Anyone can send these, so no inbox can be flooded. The limit for a visitor is
// generous because whole NHS sites often share one network address.
export const EMAIL_LIMITS = (to, visitor) => [
  { key: `analysis-email:${keyedHash('analysis-email', to)}`, limit: 5, seconds: HOUR },
  { key: `analysis-email:visitor:${visitor}`, limit: 30, seconds: HOUR },
  { key: 'analysis-email:everyone', limit: 500, seconds: 24 * HOUR },
];

async function isWithinLimits(db, rules) {
  for (const { key, ...rule } of rules) {
    if (!(await countUse(db, key, rule)).allowed) return false;
  }
  return true;
}

export function createEmailAnalysisHandler({ send = sendEmail, emailConfigured = isEmailConfigured, loadContext = undefined } = {}) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return res.status(405).json({ error: 'Method not allowed.' });
    }
    if (!isFromThisSite(req)) return res.status(403).json({ error: 'This request did not come from CAIP.' });
    const { to: address, odsCode } = req.body || {};
    const to = String(address ?? '').trim().toLowerCase();
    if (!isNhsNetOrUkEmail(to)) return res.status(400).json({ error: NHS_NET_OR_UK_EMAIL_ERROR });
    if (!ENTITY_CODE_PATTERN.test(odsCode)) {
      return res.status(400).json({ error: 'Open a practice’s analysis before emailing it.' });
    }
    if (!emailConfigured()) {
      console.error('An analysis was not emailed: no email provider is configured.');
      return res.status(503).json({ error: 'Emailing analyses is not available right now. Please try again later.' });
    }

    try {
      const db = getDb();
      if (!(await savedAnalysis(db, odsCode))) {
        return res.status(404).json({ error: 'No saved analysis was found for this practice. Generate it again, then retry.' });
      }
      if (!(await isWithinLimits(db, EMAIL_LIMITS(to, visitorKey(req))))) {
        return res.status(429).json({ error: 'Too many analysis emails have been sent recently. Please try again later.' });
      }
      await fillInEvidence(db, { odsCode }, { loadContext });
      const { practiceName, month, generatedAt, analysis, evidence, promptVersion } = await savedAnalysis(db, odsCode);
      await send({
        to,
        ...analysisEmail({
          appUrl: getAppUrl(),
          recipient: to,
          practiceName,
          odsCode,
          entityType: isPcnEntityCode(odsCode) ? 'pcn' : 'practice',
          month,
          generatedAt,
          text: analysis,
          evidence,
          isStale: promptVersion !== PROMPT_VERSION,
        }),
      });
      return res.status(200).json({ ok: true });
    } catch (error) {
      // A provider's own words can include the address, so they stay out of the log.
      console.error('An analysis could not be emailed:', error.status ? `the provider answered ${error.status}` : error);
      return res.status(502).json({ error: 'The email could not be sent. Please try again shortly.' });
    }
  };
}

export default createEmailAnalysisHandler();
