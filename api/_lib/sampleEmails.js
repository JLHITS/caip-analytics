// CAIP's emails filled in with a sample practice, for previews and test sends.

import { CODE_MINUTES as SIGN_IN_MINUTES } from './auth/codes.js';
import { scheduleCodeEmail } from './caipScheduleEmails.js';
import { CODE_MINUTES as ANALYSIS_MINUTES } from './caipScheduleStore.js';
import { signInCodeEmail } from './codeEmail.js';
import {
  allDataReleaseEmail, monthlyUpdateEmail, newsBlastEmail, practiceDataEmail, verificationEmail,
} from './emailTemplates.js';
import { getAppUrl } from './sendEmail.js';
import { signUpSummary } from './subscriptionStore.js';

const PRACTICE = { practiceName: 'Riverside Medical Centre', odsCode: 'C84025' };
const UNSUBSCRIBE = { unsubscribeToken: 'test-unsubscribe-token' };

const CODE = '123456';

/** Each takes `{ email, month, newsItems }` and returns `{ subject, html, text }`, or a promise of it. */
export const SAMPLES = {
  'sign-in-code': {
    label: 'Sign-in code',
    write: () => signInCodeEmail({ appUrl: getAppUrl(), code: CODE, minutes: SIGN_IN_MINUTES }),
  },
  'analysis-code': {
    label: 'Confirmation code',
    write: () => scheduleCodeEmail({ appUrl: getAppUrl(), code: CODE, minutes: ANALYSIS_MINUTES, ...PRACTICE }),
  },
  verification: {
    label: 'Verification email',
    write: () => verificationEmail({
      appUrl: getAppUrl(),
      verificationToken: 'test-verification-token',
      summary: signUpSummary(PRACTICE),
    }),
  },
  'monthly-update': {
    label: 'Monthly update email',
    write: ({ email, month, newsItems }) => monthlyUpdateEmail({ appUrl: getAppUrl(), month, newsItems, email, ...PRACTICE, ...UNSUBSCRIBE }),
  },
  'practice-data': {
    label: 'Practice data release email',
    write: ({ email, month }) => practiceDataEmail({
      appUrl: getAppUrl(), dataset: 'appointments', month, wantsAIAnalysis: true, email, ...PRACTICE, ...UNSUBSCRIBE,
    }),
  },
  'all-data': {
    label: 'All-data digest email',
    write: ({ email, month }) => allDataReleaseEmail({ appUrl: getAppUrl(), dataset: 'appointments', month, email, ...UNSUBSCRIBE }),
  },
  'news-blast': {
    label: 'News blast email',
    write: ({ email }) => newsBlastEmail({
      appUrl: getAppUrl(),
      headline: 'Test update from CAIP Analytics',
      newsBody: 'This is a test platform update sent from the admin panel.\n\nUse this to confirm the layout, branding, and delivery are working as expected.',
      email,
      ...UNSUBSCRIBE,
    }),
  },
};
